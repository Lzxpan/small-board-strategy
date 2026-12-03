import { validateIceServers } from '../../online.mjs';

const TTL = 3600;
const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export function createWorker(fetcher = fetch) {
  return {
    async fetch(request, env) {
      const headers = { 'Cache-Control': 'no-store', Vary: 'Origin', 'X-Content-Type-Options': 'nosniff' };
      const json = (body, status = 200) => Response.json(body, { status, headers });
      if (new URL(request.url).pathname !== '/turn-credentials') return json({ error: 'not-found' }, 404);
      if (!env.ALLOWED_ORIGIN || request.headers.get('Origin') !== env.ALLOWED_ORIGIN) return json({ error: 'origin-denied' }, 403);
      headers['Access-Control-Allow-Origin'] = env.ALLOWED_ORIGIN;
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: {
          ...headers, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type',
        } });
      }
      if (request.method !== 'POST') return json({ error: 'method-not-allowed' }, 405);
      if (!env.TURN_KEY_ID || !/^[\w-]{1,128}$/.test(env.TURN_KEY_ID) || !env.TURN_KEY_API_TOKEN
        || !env.TURNSTILE_SECRET_KEY || !env.ALLOWED_HOSTNAME || !env.TURN_RATE_LIMITER) return json({ error: 'service-not-configured' }, 503);
      if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json({ error: 'json-required' }, 415);
      if (Number(request.headers.get('Content-Length')) > 4096) return json({ error: 'body-too-large' }, 413);
      try {
        const ip = request.headers.get('CF-Connecting-IP');
        if (!ip) return json({ error: 'client-address-missing' }, 403);
        const limit = await env.TURN_RATE_LIMITER.limit({ key: ip });
        if (!limit.success) return json({ error: 'rate-limited' }, 429);
        // Read at most 4 KiB even for chunked requests without Content-Length.
        const reader = request.body?.getReader();
        if (!reader) return json({ error: 'token-required' }, 400);
        const chunks = [];
        let size = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > 4096) { await reader.cancel(); return json({ error: 'body-too-large' }, 413); }
          chunks.push(value);
        }
        let body;
        try { body = JSON.parse(new TextDecoder().decode(new Uint8Array(await new Blob(chunks).arrayBuffer()))); }
        catch { return json({ error: 'invalid-json' }, 400); }
        if (typeof body?.token !== 'string' || !body.token || body.token.length > 2048) return json({ error: 'token-required' }, 400);
        const verification = await fetcher(VERIFY_URL, {
          method: 'POST', body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: body.token, remoteip: ip }),
          signal: AbortSignal.timeout(10000),
        });
        if (!verification.ok) return json({ error: 'verification-unavailable' }, 502);
        const checked = await verification.json();
        if (!checked.success || checked.hostname !== env.ALLOWED_HOSTNAME || checked.action !== 'fangcun-turn') return json({ error: 'verification-failed' }, 403);
        const upstream = await fetcher(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
          method: 'POST', headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ ttl: TTL }), signal: AbortSignal.timeout(10000),
        });
        if (!upstream.ok) return json({ error: 'turn-unavailable' }, 502);
        const result = await upstream.json();
        return json({ iceServers: validateIceServers(result.iceServers), ttl: TTL });
      } catch {
        // Upstream responses and secrets must never reach public logs or clients.
        return json({ error: 'turn-unavailable' }, 502);
      }
    },
  };
}

export default createWorker();
