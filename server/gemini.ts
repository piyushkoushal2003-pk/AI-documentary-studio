import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  NARRATOR_VOICES,
  getTargetChapterSpec,
  type Chapter,
  type DocumentaryProject,
  type MotionEffect,
  type ResearchData,
  type ResearchSource,
  type RoutingMode,
} from '../shared/types.ts';
import {
  callOmniRouteChat,
  isOmniRouteConfigured,
} from './omniroute.ts';

export const DEFAULT_TEXT_MODEL = 'gemini-4-hydrogen';
export const FALLBACK_TEXT_MODEL = 'gemini-3.1-flash-lite';
export const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Please add a valid Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

export function formatGeminiError(err: unknown): string {
  let raw = err instanceof Error ? err.message : String(err);
  // Unwrap JSON error payloads returned by the SDK
  try {
    const parsed = JSON.parse(raw) as { error?: { code?: number; message?: string; status?: string } };
    if (parsed?.error?.message) {
      raw = `${parsed.error.status || parsed.error.code || 'API Error'}: ${parsed.error.message}`;
    }
  } catch {
    // Keep original string if not JSON
  }

  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return 'Gemini API authentication failed (403/invalid key). Check your GEMINI_API_KEY in Settings > Secrets.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return 'Gemini API rate limit or free-tier quota reached (429). Wait a moment and click Resume to continue from the last saved chapter.';
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return 'Gemini API is temporarily experiencing high demand (503 UNAVAILABLE). Wait a moment and click Retry or Resume.';
  }
  if (raw.includes('NOT_FOUND') || raw.includes('404')) {
    return `Requested Gemini model was not found or unavailable for this API key: ${raw.slice(0, 180)}`;
  }
  return raw.length > 320 ? `${raw.slice(0, 320)}...` : raw;
}

function isTransientOverload(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('ECONNRESET')
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 4): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isRateLimit = msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
      const isRetryable = isTransientOverload(err) || isRateLimit;
      if (!isRetryable || attempt === maxAttempts) {
        throw err;
      }
      // Longer exponential backoff for 429 quota bursts during 50-minute multi-chapter runs
      const baseMs = isRateLimit ? 3500 : 1500;
      const delayMs = Math.min(15000, baseMs * Math.pow(2, attempt - 1));
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

/**
 * Calls DEFAULT_TEXT_MODEL (gemini-4-hydrogen) with retry; if that model is experiencing
 * temporary 503 high demand, automatically retries using the free-tier FALLBACK_TEXT_MODEL
 * (gemini-3.1-flash-lite). Never returns fake data if both fail.
 */
async function generateTextWithFallback(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>
): Promise<{ response: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>; modelUsed: string }> {
  try {
    const response = await withRetry(
      () =>
        ai.models.generateContent({
          model: DEFAULT_TEXT_MODEL,
          ...params,
          config: {
            ...params.config,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
      3
    );
    return { response, modelUsed: DEFAULT_TEXT_MODEL };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const shouldFallback = isTransientOverload(err) || msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED');
    if (!shouldFallback) {
      throw err;
    }
    const response = await withRetry(
      () =>
        ai.models.generateContent({
          model: FALLBACK_TEXT_MODEL,
          ...params,
        }),
      3
    );
    return { response, modelUsed: FALLBACK_TEXT_MODEL };
  }
}

/**
 * Routes standard text/JSON tasks (chapter outlines, Hindi scripts, storyboard plans)
 * across OmniRoute and Gemini based on the project's routingMode:
 * - 'hybrid': prefers OmniRoute when configured to preserve Gemini tokens, falls back to Gemini automatically.
 * - 'omniroute_only': strictly calls OmniRoute (never silently falls back; surfaces real OmniRoute error).
 * - 'gemini_only': calls Gemini directly.
 */
async function runRoutedTextTask(options: {
  routingMode?: RoutingMode;
  systemPrompt: string;
  userPrompt: string;
  jsonMode?: boolean;
  maxTokens?: number;
  geminiCall: () => Promise<{ text: string; modelUsed: string }>;
}): Promise<{ text: string; providerUsed: string }> {
  const mode: RoutingMode = options.routingMode || 'hybrid';

  if (mode === 'omniroute_only') {
    const result = await callOmniRouteChat({
      systemPrompt: options.systemPrompt,
      userPrompt: options.userPrompt,
      jsonMode: options.jsonMode,
      maxTokens: options.maxTokens,
    });
    return {
      text: result.text,
      providerUsed: `OmniRoute (${result.modelUsed})`,
    };
  }

  if (mode === 'hybrid' && isOmniRouteConfigured()) {
    try {
      const result = await callOmniRouteChat({
        systemPrompt: options.systemPrompt,
        userPrompt: options.userPrompt,
        jsonMode: options.jsonMode,
        maxTokens: options.maxTokens,
      });
      return {
        text: result.text,
        providerUsed: `OmniRoute (${result.modelUsed})`,
      };
    } catch (omniErr) {
      if (!isGeminiConfigured()) {
        throw omniErr;
      }
      const gem = await options.geminiCall();
      return {
        text: gem.text,
        providerUsed: `Gemini Fallback (${gem.modelUsed})`,
      };
    }
  }

  const gem = await options.geminiCall();
  return {
    text: gem.text,
    providerUsed: `Gemini (${gem.modelUsed})`,
  };
}

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  // Try fenced ```json block first
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Could not parse structured JSON from Gemini response.');
  }
}

/**
 * STAGE 1: RESEARCH WITH GOOGLE SEARCH GROUNDING
 * Never fabricates source URLs — extracts authentic URLs from groundingChunks.
 */
export async function generateDocumentaryResearch(
  project: DocumentaryProject
): Promise<ResearchData> {
  const ai = getAiClient();

  const prompt = `You are a meticulous historical documentary researcher preparing an archival fact-checking dossier for a ${project.durationMinutes}-minute documentary in ${project.language} on the topic:
"${project.topic}"
Documentary Style: ${project.style}

STRICT INTEGRITY RULES:
1. NEVER invent URLs, book citations, archive file numbers, or verbatim historical quotations.
2. Only state dates, people, official commissions, and facts supported by established historical records or search results.
3. Explicitly separate well-documented facts from disputed, contested, or unverified claims (e.g., competing commission reports, unverified sightings, or conspiracy theories).
4. Write the summary, timeline events, facts, and disputed claims clearly in English (with key Hindi/regional proper nouns where helpful) so the editorial team can audit every fact before scripting.

Return ONLY a valid JSON object wrapped in a \`\`\`json code fence with this exact structure:
{
  "summary": "3-4 sentence scholarly overview of the topic and why it remains historically significant.",
  "timeline": [
    { "date": "YYYY or Month DD, YYYY", "event": "Short event title", "significance": "1-2 sentence factual context" }
  ],
  "facts": [
    { "fact": "Specific verified historical fact with concrete dates/names", "date": "Year or date", "sourceTitle": "Known historical record or commission name (never fabricate URL)", "confidence": "Documented" }
  ],
  "disputedClaims": [
    { "claim": "Specific disputed or unverified claim", "perspectives": "Balanced summary of official findings vs counter-claims and why evidence remains contested", "status": "Disputed" }
  ]
}
Provide 8-12 timeline entries, 10-14 documented facts, and 4-7 disputed/unverified claims. Allowed confidence values: "Documented", "Historical Consensus", "Archival Record". Allowed status values: "Disputed", "Unverified", "Contested Official Account".`;

  let groundedWithSearch = false;
  let response;

  try {
    const res = await generateTextWithFallback(ai, {
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });
    response = res.response;
    groundedWithSearch = true;
  } catch (searchErr) {
    // If Google Search tool is unavailable on this key/quota, fall back to non-search Gemini text with clear disclosure
    const msg = searchErr instanceof Error ? searchErr.message : String(searchErr);
    if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
      throw searchErr;
    }
    const res = await generateTextWithFallback(ai, {
      contents: prompt,
    });
    response = res.response;
    groundedWithSearch = false;
  }

  const rawText = response.text ?? '';
  if (!rawText.trim()) {
    throw new Error('Gemini returned an empty research response.');
  }

  // Extract genuine URLs ONLY from Google Search grounding metadata
  const sourcesMap = new Map<string, ResearchSource>();
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (Array.isArray(chunks)) {
    for (const chunk of chunks) {
      const web = (chunk as { web?: { uri?: string; title?: string } }).web;
      if (web?.uri && /^https?:\/\//i.test(web.uri)) {
        let domain = '';
        try {
          domain = new URL(web.uri).hostname.replace(/^www\./, '');
        } catch {
          domain = '';
        }
        sourcesMap.set(web.uri, {
          title: web.title?.trim() || domain || web.uri,
          url: web.uri,
          domain,
        });
      }
    }
  }

  const parsed = extractJsonObject(rawText) as {
    summary?: string;
    timeline?: Array<{ date?: string; event?: string; significance?: string }>;
    facts?: Array<{ fact?: string; date?: string; sourceTitle?: string; confidence?: string }>;
    disputedClaims?: Array<{ claim?: string; perspectives?: string; status?: string }>;
  };

  const sources = Array.from(sourcesMap.values());

  return {
    summary: String(parsed.summary || '').trim(),
    timeline: Array.isArray(parsed.timeline)
      ? parsed.timeline
          .filter((t) => t && (t.date || t.event))
          .map((t) => ({
            date: String(t.date || '').trim(),
            event: String(t.event || '').trim(),
            significance: String(t.significance || '').trim(),
          }))
      : [],
    facts: Array.isArray(parsed.facts)
      ? parsed.facts
          .filter((f) => f && f.fact)
          .map((f, idx) => {
            const matchedSource = sources[idx % Math.max(1, sources.length)];
            const conf =
              f.confidence === 'Historical Consensus' || f.confidence === 'Archival Record'
                ? f.confidence
                : 'Documented';
            return {
              fact: String(f.fact || '').trim(),
              date: f.date ? String(f.date).trim() : undefined,
              sourceTitle: f.sourceTitle
                ? String(f.sourceTitle).trim()
                : matchedSource?.title,
              sourceUrl: matchedSource?.url,
              confidence: conf,
            };
          })
      : [],
    disputedClaims: Array.isArray(parsed.disputedClaims)
      ? parsed.disputedClaims
          .filter((d) => d && d.claim)
          .map((d) => {
            const st =
              d.status === 'Unverified' || d.status === 'Contested Official Account'
                ? d.status
                : 'Disputed';
            return {
              claim: String(d.claim || '').trim(),
              perspectives: String(d.perspectives || '').trim(),
              status: st,
            };
          })
      : [],
    sources,
    groundedWithSearch: groundedWithSearch && sources.length > 0,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * STAGE 2A: GENERATE CHAPTER OUTLINE (10-12 CHAPTERS FOR 50 MIN)
 */
export async function generateChapterOutline(
  project: DocumentaryProject
): Promise<{
  chapters: Array<{ index: number; title: string; englishTitle: string; summary: string; targetWords: number }>;
  providerUsed: string;
}> {
  const spec = getTargetChapterSpec(project.durationMinutes);

  const researchContext = project.research
    ? `RESEARCH SUMMARY: ${project.research.summary}\nKEY TIMELINE:\n${project.research.timeline
        .map((t) => `- ${t.date}: ${t.event} (${t.significance})`)
        .join('\n')}\nDISPUTED CLAIMS TO COVER RESPONSIBLY:\n${project.research.disputedClaims
        .map((d) => `- [${d.status}] ${d.claim}`)
        .join('\n')}`
    : `Topic: ${project.topic}`;

  const prompt = `Create a gripping, historically faithful ${spec.chapterCount}-chapter documentary outline for a ${project.durationMinutes}-minute documentary in ${project.language}.
Topic: "${project.topic}"
Style: ${project.style}
Total Target Word Count: approximately ${spec.totalTargetWords} words (~${spec.wordsPerChapter} words per chapter).

${researchContext}

RULES:
- Produce EXACTLY ${spec.chapterCount} chapters forming a complete cinematic documentary arc (Prologue/Hook -> Historical Context -> Escalation -> Turning Point -> Investigation/Evidence -> Disputed Theories -> Legacy & Epilogue).
- "title" MUST be written in ${project.language} (if Hindi (Devanagari), write authentic natural Hindi Devanagari).
- "englishTitle" MUST be in concise English (used for Wikimedia archival searches and editor navigation).
- "summary" should clearly state the historical beats, dates, and tone of the chapter (2-3 sentences).
- Return ONLY valid JSON with the shape: { "chapters": [ { "title": "...", "englishTitle": "...", "summary": "..." } ] }.`;

  const routed = await runRoutedTextTask({
    routingMode: project.routingMode,
    systemPrompt:
      'You are an experienced historical documentary showrunner. Always return strictly valid JSON matching the requested schema.',
    userPrompt: prompt,
    jsonMode: true,
    maxTokens: 3200,
    geminiCall: async () => {
      const ai = getAiClient();
      const { response, modelUsed } = await generateTextWithFallback(ai, {
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              chapters: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    englishTitle: { type: Type.STRING },
                    summary: { type: Type.STRING },
                  },
                  required: ['title', 'englishTitle', 'summary'],
                },
              },
            },
            required: ['chapters'],
          },
        },
      });
      return { text: (response.text ?? '{}').trim(), modelUsed };
    },
  });

  const parsed = extractJsonObject(routed.text) as {
    chapters?: Array<{ title: string; englishTitle: string; summary: string }>;
  };

  if (!Array.isArray(parsed.chapters) || parsed.chapters.length === 0) {
    throw new Error('Failed to generate a valid chapter outline.');
  }

  return {
    chapters: parsed.chapters.slice(0, Math.max(spec.chapterCount, 3)).map((ch, i) => ({
      index: i + 1,
      title: String(ch.title || `Chapter ${i + 1}`).trim(),
      englishTitle: String(ch.englishTitle || `Chapter ${i + 1}`).trim(),
      summary: String(ch.summary || '').trim(),
      targetWords: spec.wordsPerChapter,
    })),
    providerUsed: routed.providerUsed,
  };
}

/**
 * STAGE 2B: GENERATE SINGLE CHAPTER SCRIPT
 * Generates chapter-by-chapter so a 50-minute Hindi documentary reaches 6,500-7,000 Devanagari words cleanly without truncation.
 */
export async function generateChapterScript(
  project: DocumentaryProject,
  chapter: Chapter,
  previousChapterEnding?: string
): Promise<{ script: string; providerUsed: string }> {
  const factsBlock = project.research
    ? `VERIFIED HISTORICAL FACTS:\n${project.research.facts
        .map((f) => `- ${f.date ? `[${f.date}] ` : ''}${f.fact}`)
        .join('\n')}\n\nDISPUTED / UNVERIFIED CLAIMS (MUST BE FRAMED AS DISPUTED OR UNVERIFIED, NEVER AS PROVEN FACT):\n${project.research.disputedClaims
        .map((d) => `- [${d.status}] ${d.claim}: ${d.perspectives}`)
        .join('\n')}`
    : '';

  const outlineList = project.chapters
    .map((c) => `Chapter ${c.index}: ${c.englishTitle} — ${c.summary}`)
    .join('\n');

  const languageRules =
    project.language === 'Hindi (Devanagari)'
      ? `LANGUAGE REQUIREMENT (CRITICAL):
- Write 100% pure, eloquent, broadcast-grade Hindi in Devanagari script (हिन्दी देवनागरी), suitable for a deep-voiced cinema documentary narrator (like BBC Hindi / Discovery / National Geographic India).
- Use evocative yet clear Hindi vocabulary with natural rhythm and Devanagari purna viram (।) punctuation.
- Avoid awkward literal translations or robotic phrasing. Do NOT include English translations or stage directions in brackets.`
      : project.language === 'Hinglish (Hindi-English)'
        ? `Write natural conversational Hinglish documentary narration in Devanagari/Roman mix suited for Indian digital documentary audiences.`
        : `Write compelling, authoritative cinema documentary narration in clear English.`;

  const prompt = `Write the COMPLETE spoken voiceover narration script for Chapter ${chapter.index} of ${project.chapters.length} of the documentary "${project.topic}".

DOCUMENTARY STYLE: ${project.style}
CHAPTER ${chapter.index} TITLE: ${chapter.title} (${chapter.englishTitle})
CHAPTER BEAT SUMMARY: ${chapter.summary}
TARGET WORD COUNT: Write approximately ${chapter.targetWords} words (strictly between ${Math.round(
    chapter.targetWords * 0.92
  )} and ${Math.round(chapter.targetWords * 1.12)} words) so the full ${
    project.durationMinutes
  }-minute documentary reaches its target runtime.

FULL DOCUMENTARY ARC (do not repeat beats belonging to other chapters):
${outlineList}

${previousChapterEnding ? `PREVIOUS CHAPTER ENDING (for seamless narrative transition):\n"${previousChapterEnding}"\n` : ''}
${factsBlock}

${languageRules}

NARRATION FORMAT RULES:
- Output ONLY the spoken narration prose broken into well-paced paragraphs.
- Do NOT write camera cues like [CUT TO], [MUSIC SWELLS], "Narrator:", or markdown headers/bullet lists — this text goes directly to the voice narrator and subtitles.
- Never fabricate historical quotes or cite non-existent documents. Whenever touching on a disputed claim, explicitly attribute it as disputed, contested, or unverified in the narration.
- Maintain rich historical detail, atmospheric pacing, and emotional restraint worthy of theatrical documentary cinema.`;

  const systemInstruction =
    'You are an acclaimed documentary screenwriter and historian. Write rich, historically accurate spoken narration matching the requested language and target word count without stage directions or markdown formatting.';

  const routed = await runRoutedTextTask({
    routingMode: project.routingMode,
    systemPrompt: systemInstruction,
    userPrompt: prompt,
    jsonMode: false,
    maxTokens: 4096,
    geminiCall: async () => {
      const ai = getAiClient();
      const { response, modelUsed } = await generateTextWithFallback(ai, {
        contents: prompt,
        config: {
          systemInstruction,
        },
      });
      return { text: response.text ?? '', modelUsed };
    },
  });

  const scriptText = routed.text
    .replace(/^#+\s.*$/gm, '')
    .replace(/\*\*/g, '')
    .trim();

  if (!scriptText || scriptText.length < 120) {
    throw new Error('AI returned an unexpectedly short or empty chapter script.');
  }
  return {
    script: scriptText,
    providerUsed: routed.providerUsed,
  };
}

/**
 * STAGE 3: VOICE GENERATION USING GEMINI TTS
 * Splits chapter script into clean sentence chunks, calls Gemini TTS per chunk,
 * and returns raw WAV buffers (which the caller concatenates via FFmpeg).
 */
export function splitScriptForTts(script: string, maxChars = 900): string[] {
  const cleaned = script.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];

  // Split by paragraphs first, then Devanagari/standard sentence punctuation
  const paragraphs = cleaned
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    if (current.trim()) {
      chunks.push(current.trim());
      current = '';
    }
  };

  for (const para of paragraphs) {
    if ((current + '\n' + para).length <= maxChars) {
      current = current ? `${current}\n${para}` : para;
      continue;
    }

    // Split paragraph by sentence endings (Devanagari danda ।, ., ?, !)
    const sentences = para.match(/[^।.?!]+[।.?!]*/g) || [para];
    for (const sentence of sentences) {
      const s = sentence.trim();
      if (!s) continue;
      if ((current + ' ' + s).length <= maxChars) {
        current = current ? `${current} ${s}` : s;
      } else {
        pushCurrent();
        if (s.length <= maxChars) {
          current = s;
        } else {
          // Hard split very long clause by words
          const words = s.split(/\s+/);
          let part = '';
          for (const w of words) {
            if ((part + ' ' + w).length > maxChars) {
              if (part.trim()) chunks.push(part.trim());
              part = w;
            } else {
              part = part ? `${part} ${w}` : w;
            }
          }
          if (part.trim()) current = part.trim();
        }
      }
    }
  }
  pushCurrent();
  return chunks;
}

export async function synthesizeSpeechChunk(options: {
  text: string;
  voiceName: string;
  ttsModel: 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts';
  language: string;
}): Promise<Buffer> {
  const ai = getAiClient();
  const voiceDef =
    NARRATOR_VOICES.find((v) => v.id === options.voiceName) || NARRATOR_VOICES[0];

  const primaryModel = options.ttsModel || DEFAULT_TTS_MODEL;
  const altModel =
    primaryModel === 'gemini-3.8-flash-lite-tts'
      ? 'gemini-3.8-flash-tts'
      : 'gemini-3.8-flash-lite-tts';

  const makeTtsRequest = (model: string) =>
    ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: options.text,
              speechMetadata: {
                style: `${voiceDef.stylePrompt} Spoken language: ${options.language}.`,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voiceDef.id,
            },
          },
        },
      },
    });

  let response;
  try {
    response = await withRetry(() => makeTtsRequest(primaryModel), 2);
  } catch (err) {
    if (!isTransientOverload(err)) {
      throw err;
    }
    response = await withRetry(() => makeTtsRequest(altModel), 2);
  }

  const parts = response.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  const base64Audio = audioPart?.inlineData?.data;

  if (!base64Audio) {
    throw new Error(
      `Gemini TTS model (${options.ttsModel}) did not return audio data for this segment.`
    );
  }

  return Buffer.from(base64Audio, 'base64');
}

/**
 * STAGE 4A: PLAN STORYBOARD SCENES & WIKIMEDIA ARCHIVAL SEARCH QUERIES
 */
export async function planChapterStoryboard(
  project: DocumentaryProject,
  chapter: Chapter
): Promise<
  Array<{
    type: 'wikimedia' | 'title_card' | 'map_card';
    caption: string;
    narrationExcerpt: string;
    searchQuery: string;
    motionEffect: MotionEffect;
  }>
> {
  const prompt = `Create a visual documentary storyboard of 5 to 6 scenes for Chapter ${chapter.index} ("${chapter.englishTitle}") of the documentary "${project.topic}".

CHAPTER SCRIPT EXCERPT:
${chapter.script.slice(0, 4000)}

RULES:
1. Scene 1 MUST be a "title_card" introducing Chapter ${chapter.index} with a concise cinematic caption in ${project.language} (e.g., "${chapter.title}").
2. Scenes 2 through 5/6 should mostly be "wikimedia" scenes targeting REAL historical photographs, archival documents, portraits, cities, or historic monuments available on Wikimedia Commons. You may include 1 "map_card" if describing a geographic journey/route.
3. For every "wikimedia" scene, provide a focused, simple ENGLISH search query (2 to 5 keywords, e.g., "Subhas Chandra Bose", "Indian National Army", "Calcutta 1940s", "Taihoku airfield", "Netaji Berlin") that is highly likely to return authentic public-domain or CC-licensed historical photographs on Wikimedia Commons.
4. "caption" should be a short 4-10 word documentary caption in ${project.language}.
5. "narrationExcerpt" should be a short 1-sentence excerpt from the chapter script that aligns with this visual.
6. "motionEffect" must be one of: "zoom_in", "zoom_out", "pan_left", "pan_right", "static".
7. Return ONLY valid JSON with the shape: { "scenes": [ { "type": "...", "caption": "...", "narrationExcerpt": "...", "searchQuery": "...", "motionEffect": "..." } ] }.`;

  const routed = await runRoutedTextTask({
    routingMode: project.routingMode,
    systemPrompt:
      'You are an archival documentary visual researcher. Always return strictly valid JSON matching the requested schema.',
    userPrompt: prompt,
    jsonMode: true,
    maxTokens: 2048,
    geminiCall: async () => {
      const ai = getAiClient();
      const { response, modelUsed } = await generateTextWithFallback(ai, {
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING },
                    caption: { type: Type.STRING },
                    narrationExcerpt: { type: Type.STRING },
                    searchQuery: { type: Type.STRING },
                    motionEffect: { type: Type.STRING },
                  },
                  required: ['type', 'caption', 'narrationExcerpt', 'searchQuery', 'motionEffect'],
                },
              },
            },
            required: ['scenes'],
          },
        },
      });
      return { text: (response.text ?? '{}').trim(), modelUsed };
    },
  });

  const parsed = extractJsonObject(routed.text) as {
    scenes?: Array<{
      type?: string;
      caption?: string;
      narrationExcerpt?: string;
      searchQuery?: string;
      motionEffect?: string;
    }>;
  };

  if (!Array.isArray(parsed.scenes) || parsed.scenes.length === 0) {
    throw new Error('AI returned an empty storyboard plan.');
  }

  const validMotions: MotionEffect[] = ['zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'static'];
  return parsed.scenes.slice(0, 7).map((s, idx) => {
    const type: 'wikimedia' | 'title_card' | 'map_card' =
      idx === 0
        ? 'title_card'
        : s.type === 'map_card'
          ? 'map_card'
          : s.type === 'title_card'
            ? 'title_card'
            : 'wikimedia';
    const motionEffect = validMotions.includes(s.motionEffect as MotionEffect)
      ? (s.motionEffect as MotionEffect)
      : idx % 2 === 0
        ? 'zoom_in'
        : 'pan_right';
    return {
      type,
      caption: (s.caption || chapter.title).trim().slice(0, 120),
      narrationExcerpt: (s.narrationExcerpt || '').trim().slice(0, 220),
      searchQuery: (s.searchQuery || project.topic).trim().slice(0, 80),
      motionEffect,
    };
  });
}
