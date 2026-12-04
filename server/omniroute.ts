export interface OmniRouteConfig {
  configured: boolean;
  baseUrl: string;
  baseHost: string;
  apiKey: string;
  model: string;
}

export function getOmniRouteConfig(): OmniRouteConfig {
  const rawUrl = process.env.OMNIROUTE_BASE_URL?.trim() || '';
  const apiKey = process.env.OMNIROUTE_API_KEY?.trim() || '';
  const model = process.env.OMNIROUTE_MODEL?.trim() || 'auto';

  if (!rawUrl) {
    return {
      configured: false,
      baseUrl: '',
      baseHost: '',
      apiKey: '',
      model,
    };
  }

  let normalized = rawUrl.replace(/\/+$/, '');
  let baseHost = '';
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { configured: false, baseUrl: '', baseHost: '', apiKey: '', model };
    }
    baseHost = parsed.host;
    // Append /v1 automatically if the user supplied root host only
    if (!parsed.pathname || parsed.pathname === '/') {
      normalized = `${normalized}/v1`;
    }
  } catch {
    return { configured: false, baseUrl: '', baseHost: '', apiKey: '', model };
  }

  return {
    configured: true,
    baseUrl: normalized,
    baseHost,
    apiKey,
    model,
  };
}

export function isOmniRouteConfigured(): boolean {
  return getOmniRouteConfig().configured;
}

export async function testOmniRouteConnection(): Promise<{
  ok: boolean;
  latencyMs: number;
  baseHost: string;
  model: string;
  availableModels: string[];
  error?: string;
}> {
  const cfg = getOmniRouteConfig();
  if (!cfg.configured) {
    return {
      ok: false,
      latencyMs: 0,
      baseHost: '',
      model: cfg.model,
      availableModels: [],
      error:
        'OMNIROUTE_BASE_URL is not configured in server Secrets. Add OMNIROUTE_BASE_URL (e.g. https://your-omniroute-host/v1), OMNIROUTE_API_KEY, and OMNIROUTE_MODEL in Settings > Secrets.',
    };
  }

  const t0 = Date.now();
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  }

  try {
    const res = await fetch(`${cfg.baseUrl}/models`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(12000),
    });
    const latencyMs = Date.now() - t0;
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return {
        ok: false,
        latencyMs,
        baseHost: cfg.baseHost,
        model: cfg.model,
        availableModels: [],
        error: `OmniRoute returned HTTP ${res.status}: ${txt.slice(0, 180) || res.statusText}`,
      };
    }

    const body = (await res.json().catch(() => ({}))) as {
      data?: Array<{ id?: string }>;
    };
    const availableModels = Array.isArray(body.data)
      ? body.data
          .map((m) => m.id)
          .filter((id): id is string => typeof id === 'string')
          .slice(0, 20)
      : [];

    return {
      ok: true,
      latencyMs,
      baseHost: cfg.baseHost,
      model: cfg.model,
      availableModels,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - t0,
      baseHost: cfg.baseHost,
      model: cfg.model,
      availableModels: [],
      error:
        err instanceof Error
          ? `Could not reach OmniRoute (${cfg.baseHost}): ${err.message}`
          : 'Could not reach OmniRoute gateway.',
    };
  }
}

/**
 * Calls an OpenAI-compatible OmniRoute /chat/completions endpoint for normal text tasks
 * (chapter outlines, Hindi scripts, storyboard planning) to maximize free-tier token quotas.
 */
export async function callOmniRouteChat(options: {
  systemPrompt: string;
  userPrompt: string;
  jsonMode?: boolean;
  maxTokens?: number;
}): Promise<{ text: string; modelUsed: string }> {
  const cfg = getOmniRouteConfig();
  if (!cfg.configured) {
    throw new Error(
      'OmniRoute is not configured on the server. Set OMNIROUTE_BASE_URL in Settings > Secrets.'
    );
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  }

  const payload: Record<string, unknown> = {
    model: cfg.model,
    messages: [
      { role: 'system', content: options.systemPrompt },
      { role: 'user', content: options.userPrompt },
    ],
    temperature: 0.65,
  };
  if (options.maxTokens) {
    payload.max_tokens = options.maxTokens;
  }
  if (options.jsonMode) {
    payload.response_format = { type: 'json_object' };
  }

  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(90000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        // If response_format json_object isn't supported by an upstream model, retry once without it
        if (res.status === 400 && options.jsonMode && payload.response_format) {
          delete payload.response_format;
          continue;
        }
        throw new Error(
          `OmniRoute HTTP ${res.status}: ${errText.slice(0, 240) || res.statusText}`
        );
      }

      const data = (await res.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim() || '';
      if (!text) {
        throw new Error('OmniRoute returned an empty response.');
      }
      return {
        text,
        modelUsed: data.model || cfg.model,
      };
    } catch (err) {
      lastErr = err;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1800));
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
