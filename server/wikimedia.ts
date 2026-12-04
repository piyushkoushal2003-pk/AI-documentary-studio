import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { WikimediaSearchResult } from '../shared/types.ts';
import { getProjectSubdir, resolveSafePath } from './storage.ts';

const WIKIMEDIA_API = 'https://commons.wikimedia.org/w/api.php';
const USER_AGENT = 'AIDocumentaryStudio/1.0 (Educational Documentary Production Tool)';

const ALLOWED_IMAGE_HOSTS = new Set([
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
  'commons.wikimedia.org',
]);

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export async function searchWikimediaCommons(
  query: string,
  limit = 10
): Promise<WikimediaSearchResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const params = new URLSearchParams({
    action: 'query',
    generator: 'search',
    gsrsearch: `${cleanQuery} filetype:bitmap`,
    gsrnamespace: '6',
    gsrlimit: String(Math.min(20, Math.max(4, limit))),
    prop: 'imageinfo',
    iiprop: 'url|extmetadata|mime|size',
    iiurlwidth: '1280',
    format: 'json',
    origin: '*',
  });

  const res = await fetch(`${WIKIMEDIA_API}?${params.toString()}`, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) {
    throw new Error(`Wikimedia Commons search failed (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as {
    query?: {
      pages?: Record<
        string,
        {
          title?: string;
          imageinfo?: Array<{
            url?: string;
            thumburl?: string;
            descriptionurl?: string;
            mime?: string;
            width?: number;
            height?: number;
            extmetadata?: Record<string, { value?: string }>;
          }>;
        }
      >;
    };
  };

  const pages = data.query?.pages;
  if (!pages) return [];

  const results: WikimediaSearchResult[] = [];
  for (const page of Object.values(pages)) {
    const info = page.imageinfo?.[0];
    if (!info || !info.url) continue;

    const mime = info.mime || '';
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) continue;
    if ((info.width || 0) < 350 || (info.height || 0) < 250) continue;

    const meta = info.extmetadata || {};
    const license = stripHtml(meta.LicenseShortName?.value || 'Wikimedia Commons License');
    const licenseUrl = meta.LicenseUrl?.value || '';
    const author = stripHtml(meta.Artist?.value || meta.Credit?.value || 'Archival Contributor');
    const description = stripHtml(
      meta.ImageDescription?.value || meta.ObjectName?.value || page.title || ''
    );

    results.push({
      title: (page.title || '').replace(/^File:/, ''),
      imageUrl: info.url,
      thumbUrl: info.thumburl || info.url,
      sourcePageUrl: info.descriptionurl || '',
      author: author.slice(0, 120) || 'Archival Contributor',
      license: license.slice(0, 80) || 'Public / Open License',
      licenseUrl,
      description: description.slice(0, 260),
      width: info.width || 0,
      height: info.height || 0,
      mime,
    });
  }

  return results;
}

/**
 * Downloads an image ONLY from allowed Wikimedia Commons hosts (SSRF-safe).
 */
export async function downloadWikimediaImage(
  projectId: string,
  imageUrl: string,
  prefix: string
): Promise<{ localFile: string; fullPath: string }> {
  let parsed: URL;
  try {
    parsed = new URL(imageUrl);
  } catch {
    throw new Error('Invalid Wikimedia image URL.');
  }

  if (parsed.protocol !== 'https:' || !ALLOWED_IMAGE_HOSTS.has(parsed.hostname)) {
    throw new Error('Only official Wikimedia Commons HTTPS image URLs are permitted.');
  }

  const res = await fetch(parsed.toString(), {
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'follow',
    signal: AbortSignal.timeout(20000),
  });

  if (!res.ok) {
    throw new Error(`Failed to download Wikimedia image (HTTP ${res.status}).`);
  }

  // Verify final redirected URL is still on Wikimedia allowlist
  const finalUrl = new URL(res.url);
  if (finalUrl.protocol !== 'https:' || !ALLOWED_IMAGE_HOSTS.has(finalUrl.hostname)) {
    throw new Error('Image download redirected outside allowed Wikimedia host.');
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  let ext = '.jpg';
  if (contentType.includes('png')) ext = '.png';
  else if (contentType.includes('webp')) ext = '.webp';
  else if (!contentType.includes('jpeg') && !contentType.includes('jpg')) {
    throw new Error(`Unsupported Wikimedia image content type: ${contentType}`);
  }

  const arrayBuf = await res.arrayBuffer();
  if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > 18 * 1024 * 1024) {
    throw new Error('Downloaded Wikimedia image is empty or exceeds 18 MB limit.');
  }

  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'scene';
  const localFile = `${safePrefix}_${crypto.randomBytes(4).toString('hex')}${ext}`;
  const visualsDir = getProjectSubdir(projectId, 'visuals');
  const fullPath = resolveSafePath(visualsDir, localFile);

  fs.writeFileSync(fullPath, Buffer.from(arrayBuf));
  return { localFile, fullPath };
}

export function getVisualMediaPath(projectId: string, localFile: string): string {
  const visualsDir = getProjectSubdir(projectId, 'visuals');
  return path.resolve(visualsDir, localFile);
}
