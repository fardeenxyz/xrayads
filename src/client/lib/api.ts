import type { AppConfig } from '../../shared/types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/*
 * Owner key: open the dashboard once with #key=<ADMIN_KEY> (or ?key=) and it is kept in localStorage and removed
 * from the address bar; every API call then sends it, which skips the public per-IP and burst limits. An empty
 * key= clears it. Prefer #key=: a fragment is never sent to the server, so it can't end up in request logs.
 */
const KEY_STORAGE = 'xrayads.key';
if (typeof window !== 'undefined') {
  const url = new URL(window.location.href);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  const key = hash.get('key') ?? url.searchParams.get('key');
  if (key !== null) {
    url.searchParams.delete('key');
    hash.delete('key');
    const rest = hash.toString();
    // Strip it first, whatever happens to storage, so the key never lingers in the address bar or history.
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${rest ? `#${rest}` : ''}`);
    try {
      // Only a value that is valid in an HTTP header is kept (anything else would break every request).
      if (/^[\x21-\x7e]{1,256}$/.test(key.trim())) localStorage.setItem(KEY_STORAGE, key.trim());
      else localStorage.removeItem(KEY_STORAGE);
    } catch {
      /* storage blocked: the dashboard works without the key */
    }
  }
}

function withKey(headers: Record<string, string>): Record<string, string> {
  let key: string | null = null;
  try {
    key = localStorage.getItem(KEY_STORAGE);
  } catch {
    /* storage blocked */
  }
  return key ? { ...headers, 'x-xrayads-key': key } : headers;
}

async function parseError(res: Response): Promise<string> {
  const text = await res.text().catch(() => '');
  try {
    const j = JSON.parse(text) as { error?: string; issues?: { path: string; message: string }[] };
    if (j.error) return j.issues?.length ? `${j.error}: ${j.issues.map((i) => `${i.path} ${i.message}`).join('; ')}` : j.error;
  } catch {
    /* fall through */
  }
  return text.slice(0, 300) || `Request failed (${res.status})`;
}

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { headers: withKey({ accept: 'application/json' }), signal });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new ApiError('Network error — is the Worker running?', 0);
  }
  if (!res.ok) throw new ApiError(await parseError(res), res.status);
  return (await res.json()) as T;
}

export async function apiPut<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, { method: 'PUT', headers: withKey({ 'content-type': 'application/json', accept: 'application/json' }), body: JSON.stringify(body), signal });
  if (!res.ok) throw new ApiError(await parseError(res), res.status);
  return (await res.json()) as T;
}

export async function apiPost<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: withKey({ 'content-type': 'application/json', accept: 'application/json' }),
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new ApiError('Network error — is the Worker running?', 0);
  }
  if (!res.ok) throw new ApiError(await parseError(res), res.status);
  return (await res.json()) as T;
}

export function getConfig(signal?: AbortSignal): Promise<AppConfig> {
  return apiGet<AppConfig>('/api/config', signal);
}

/**
 * Consume a Server-Sent Events endpoint over fetch (works with GET query params and AbortController).
 * Calls onEvent(eventName, parsedData, eventId) for every frame.
 */
export async function streamSse(url: string, onEvent: (event: string, data: any, id?: string) => void, signal?: AbortSignal): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url, { headers: withKey({ accept: 'text/event-stream' }), signal });
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new ApiError('Network error — is the Worker running?', 0);
  }
  if (!res.ok || !res.body) throw new ApiError(await parseError(res), res.status);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const raw = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      let event = 'message';
      let id: string | undefined;
      const dataLines: string[] = [];
      for (const line of raw.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('id:')) id = line.slice(3).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
      }
      if (!dataLines.length) continue;
      try {
        onEvent(event, JSON.parse(dataLines.join('\n')), id);
      } catch {
        /* ignore malformed frame */
      }
    }
  }
}

/**
 * Follow a durable run (GET /api/runs/:id/events). The stream replays every event from the start, then follows
 * live until the run is terminal. If the connection drops, reconnect with ?after=<lastSeq> and carry on.
 * Resolves when the server closes the stream; throws AbortError if `signal` aborts.
 */
export async function followRun(runId: string, onEvent: (event: string, data: any) => void, signal?: AbortSignal): Promise<void> {
  let after = -1;
  let terminal = false;
  // The server closes each connection after a few minutes; resume from the last event until the run ends
  // (bounded: a run is failed server-side after 30 minutes, which ends the stream with an error event).
  for (let attempt = 0, reconnects = 0; reconnects < 12; ) {
    try {
      const url = `/api/runs/${encodeURIComponent(runId)}/events${after >= 0 ? `?after=${after}` : ''}`;
      await streamSse(
        url,
        (event, data, id) => {
          if (id !== undefined && id !== '') {
            const n = Number(id);
            if (Number.isFinite(n) && n > after) after = n;
          }
          if (event === 'done' || event === 'error') terminal = true;
          onEvent(event, data);
        },
        signal,
      );
      if (terminal || signal?.aborted) return;
      reconnects++;
      attempt = 0;
      continue;
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') throw err;
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (attempt >= 3) throw err;
      attempt++;
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
}
