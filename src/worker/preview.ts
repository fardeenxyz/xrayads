/**
 * Same-origin copies of Google's own ad previews.
 *
 * Google's Ads Transparency Center renders every Search/Display ad as a PNG on tpc.googlesyndication.com. Ad
 * blockers block that host outright, which hid every Google ad in the dashboard. This endpoint serves exactly
 * those images and nothing else: the path carries only the numeric preview id, the upstream URL is rebuilt
 * from a fixed host and path, redirects are refused, and only small raster images (checked by content type and
 * magic bytes) are passed through. It is not a general proxy.
 */

const PREVIEW_ID = /^\d{6,24}$/;
const MAX_BYTES = 3_000_000;
const RASTER_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const WEEK_SECONDS = 7 * 24 * 3600;

function fail(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': status === 404 ? 'public, max-age=3600' : 'no-store' },
  });
}

/** PNG, JPEG, GIF or WebP by signature — the content-type header alone is not trusted. */
function isRaster(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true; // PNG
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true; // JPEG
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return true; // GIF8
  return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50; // RIFF…WEBP
}

async function readCapped(body: ReadableStream<Uint8Array>, max: number): Promise<Uint8Array | null> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/** GET /api/preview/g/:id — Google's rendered preview for one ad, by its numeric preview id. */
export async function googlePreview(request: Request, id: string, ctx: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
  if (!PREVIEW_ID.test(id)) return fail(404, 'Not found');

  // Edge cache (a no-op on workers.dev; active once the app runs on its own domain). Keyed on this URL only.
  const cacheKey = new Request(new URL(`/api/preview/g/${id}`, request.url).toString(), { method: 'GET' });
  const cache = (globalThis as { caches?: CacheStorage & { default?: Cache } }).caches?.default;
  if (cache) {
    const hit = await cache.match(cacheKey).catch(() => undefined);
    if (hit) return hit;
  }

  let upstream: Response;
  try {
    upstream = await fetch(`https://tpc.googlesyndication.com/archive/simgad/${id}`, {
      redirect: 'manual',
      headers: { accept: 'image/webp,image/png,image/jpeg,image/gif;q=0.8' },
      signal: AbortSignal.timeout(8_000),
      cf: { cacheEverything: true, cacheTtl: WEEK_SECONDS },
    });
  } catch {
    return fail(502, 'Preview unavailable');
  }
  if (upstream.status !== 200 || !upstream.body) {
    await upstream.body?.cancel().catch(() => {});
    return fail(upstream.status === 404 ? 404 : 502, 'Preview unavailable');
  }
  const type = (upstream.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  const declared = Number(upstream.headers.get('content-length') ?? '0');
  if (!RASTER_TYPES.has(type) || declared > MAX_BYTES) {
    await upstream.body.cancel().catch(() => {});
    return fail(415, 'Preview unavailable');
  }
  const bytes = await readCapped(upstream.body, MAX_BYTES).catch(() => null);
  if (!bytes || !isRaster(bytes)) return fail(415, 'Preview unavailable');

  const res = new Response(bytes, {
    headers: {
      'content-type': type,
      'cache-control': `public, max-age=${WEEK_SECONDS}, immutable`,
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
      // Same-origin only: the dashboard may embed it, other sites may not hotlink through us.
      'cross-origin-resource-policy': 'same-origin',
    },
  });
  if (cache) ctx.waitUntil(cache.put(cacheKey, res.clone()).catch(() => {}));
  return res;
}
