import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createTurnProvider, validateIceServers, connectionErrorMessage, joinWithTurn, planQuickMatch, validPublicState } from '../online.mjs';
import Rules from '../rules.js';
import { createWorker } from '../services/turn-worker/worker.mjs';

const iceServers = [
  { urls: ['stun:stun.cloudflare.com:3478'] },
  { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'short-user', credential: 'short-password' },
];
const config = { turnCredentialsUrl: 'https://fangcun-turn.example/turn-credentials', turnstileSiteKey: 'public-site-key' };
const origin = 'https://lzxpan.github.io';
const env = () => ({
  ALLOWED_ORIGIN: origin, ALLOWED_HOSTNAME: 'lzxpan.github.io', TURN_KEY_ID: 'key-id',
  TURN_KEY_API_TOKEN: 'private-turn-secret', TURNSTILE_SECRET_KEY: 'private-challenge-secret',
  TURN_RATE_LIMITER: { limit: async () => ({ success: true }) },
});
const request = (overrides = {}) => new Request(config.turnCredentialsUrl, {
  method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1' },
  body: JSON.stringify({ token: 'verified-widget-token' }), ...overrides,
});
const successFetch = async url => {
  if (url.includes('siteverify')) return Response.json({ success: true, hostname: 'lzxpan.github.io', action: 'fangcun-turn' });
  return Response.json({ iceServers });
};

test('published settings use encrypted WebSocket relay and never request TURN or billing credentials', async () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(new URL('../online-config.js', import.meta.url), 'utf8'), context);
  const settings = JSON.parse(JSON.stringify(context.window.FANGCUN_ONLINE_CONFIG));
  assert.equal(settings.turnCredentialsUrl, '');
  assert.equal(settings.turnstileSiteKey, '');
  assert.equal(settings.transport, 'relay');
  assert.ok(settings.relayUrls.every(url => url.startsWith('wss://')));
  assert.deepEqual(settings.publicTestIceServers, []);
  const provider = createTurnProvider(settings, { fetcher: () => { throw new Error('no-paid-credential-request'); } });
  assert.deepEqual(await provider.getOptions(), { relayUrls: settings.relayUrls });
});

test('TURN settings retain TLS/443 and short credentials, reject missing TURN and unsupported URLs', () => {
  assert.deepEqual(validateIceServers(iceServers), iceServers);
  assert.throws(() => validateIceServers([iceServers[0]]), /TURN/);
  assert.throws(() => validateIceServers([{ urls: ['https://example.com'] }]), /無效/);
  assert.throws(() => validateIceServers([{ urls: 'turns:turn.cloudflare.com:443' }]), /憑證/);
  assert.deepEqual(validateIceServers([{ ...iceServers[1], secret: 'never-return' }]), [iceServers[1]]);
});

test('quick queue and private room share credentials, refresh before expiry, and never cache failures', async () => {
  let time = 0, verifications = 0, fetches = 0;
  const provider = createTurnProvider(config, {
    now: () => time, verify: async () => { verifications++; return 'widget-token'; },
    fetcher: async (url, options) => {
      fetches++;
      assert.equal(url, config.turnCredentialsUrl);
      assert.equal(options.credentials, 'omit');
      assert.deepEqual(JSON.parse(options.body), { token: 'widget-token' });
      return Response.json({ iceServers, ttl: 3600 });
    },
  });
  const [queue, privateRoom] = await Promise.all([provider.getOptions(), provider.getOptions()]);
  assert.deepEqual(queue.rtcConfig.iceServers, iceServers);
  assert.deepEqual(privateRoom, queue);
  queue.rtcConfig.iceServers[1].credential = 'changed-by-caller';
  assert.equal((await provider.getOptions()).rtcConfig.iceServers[1].credential, 'short-password');
  assert.equal(fetches, 1);
  time = 3541000;
  await provider.getOptions();
  assert.equal(fetches, 2);
  assert.equal(verifications, 2);
});

test('credential request validates endpoint and handles rejected verification or cancellation', async () => {
  let calls = 0;
  const deps = { verify: async () => '', fetcher: async () => { calls++; } };
  assert.deepEqual(await createTurnProvider({}, deps).getOptions(), {});
  await assert.rejects(createTurnProvider({ ...config, turnCredentialsUrl: 'http://example.com/turn' }, deps).getOptions(), /HTTPS/);
  await assert.rejects(createTurnProvider(config, deps).getOptions(), /取消/);
  assert.equal(calls, 0);
  const provider = createTurnProvider(config, { verify: async () => 'token', fetcher: async () => new Response('', { status: 403 }) });
  await assert.rejects(provider.getOptions(), /驗證失敗/);
  await assert.rejects(provider.getOptions(), /驗證失敗/);
});

test('Worker issues only expiring ICE credentials after checking Turnstile action and hostname', async () => {
  let calls = 0;
  const worker = createWorker(async (url, options) => {
    calls++;
    if (url.includes('siteverify')) {
      assert.equal(options.body.get('secret'), 'private-challenge-secret');
      assert.equal(options.body.get('remoteip'), '192.0.2.1');
    } else {
      assert.equal(url, 'https://rtc.live.cloudflare.com/v1/turn/keys/key-id/credentials/generate-ice-servers');
      assert.equal(options.headers.Authorization, 'Bearer private-turn-secret');
      assert.deepEqual(JSON.parse(options.body), { ttl: 3600 });
    }
    return successFetch(url);
  });
  const response = await worker.fetch(request(), env());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const body = await response.text();
  assert.deepEqual(JSON.parse(body), { iceServers, ttl: 3600 });
  assert.doesNotMatch(body, /private-turn-secret|private-challenge-secret/);
  assert.equal(calls, 2);
});

test('Worker denies unapproved origins, missing config, rate limits and excessive request bodies before minting', async () => {
  let calls = 0;
  const worker = createWorker(async () => { calls++; throw new Error('must-not-run'); });
  const wrongOrigin = request({ headers: { Origin: 'https://elsewhere.example' } });
  assert.equal((await worker.fetch(wrongOrigin, env())).status, 403);
  const missing = env(); delete missing.TURN_KEY_API_TOKEN;
  assert.equal((await worker.fetch(request(), missing)).status, 503);
  const limited = { ...env(), TURN_RATE_LIMITER: { limit: async () => ({ success: false }) } };
  assert.equal((await worker.fetch(request(), limited)).status, 429);
  assert.equal((await worker.fetch(request({ body: 'x'.repeat(4097) }), env())).status, 413);
  assert.equal((await worker.fetch(request({ body: '{invalid' }), env())).status, 400);
  const preflight = new Request(config.turnCredentialsUrl, { method: 'OPTIONS', headers: { Origin: origin } });
  assert.equal((await worker.fetch(preflight, env())).status, 204);
  assert.equal(calls, 0);
});

test('Worker never mints credentials for failed, wrong-site or wrong-action challenges', async () => {
  for (const verification of [
    { success: false },
    { success: true, hostname: 'attacker.example', action: 'fangcun-turn' },
    { success: true, hostname: 'lzxpan.github.io', action: 'other-action' },
  ]) {
    let calls = 0;
    const worker = createWorker(async () => { calls++; return Response.json(verification); });
    assert.equal((await worker.fetch(request(), env())).status, 403);
    assert.equal(calls, 1);
  }
});

test('Worker hides upstream errors and rejects a response that cannot supply relay candidates', async () => {
  const failed = createWorker(async url => url.includes('siteverify') ? successFetch(url)
    : new Response('private-turn-secret provider error', { status: 401 }));
  const response = await failed.fetch(request(), env());
  assert.equal(response.status, 502);
  assert.doesNotMatch(await response.text(), /private-turn-secret/);
  const noTurn = createWorker(async url => url.includes('siteverify') ? successFetch(url) : Response.json({ iceServers: [iceServers[0]] }));
  assert.equal((await noTurn.fetch(request(), env())).status, 502);
});

test('ICE failures distinguish missing TURN from configured but unreachable relays', () => {
  assert.match(connectionErrorMessage({ code: 'peer-connect-failed', turnConfigured: false }), /尚未設定 TURN/);
  assert.match(connectionErrorMessage({ code: 'peer-connect-failed', turnConfigured: true }), /確認 TURN 中繼可用/);
  assert.doesNotMatch(connectionErrorMessage({ message: 'raw-private-error' }), /raw-private-error/);
});

test('public demo mode uses only explicit public ICE settings without requesting paid credentials', async () => {
  const fail = () => { throw new Error('must-not-call'); };
  const provider = createTurnProvider({ ...config, publicTestIceServers: iceServers }, { verify: fail, fetcher: fail });
  assert.deepEqual(await provider.getOptions(), { rtcConfig: { iceServers } });
});

test('both queue and invite room forward the same TURN settings to Trystero', async () => {
  const seen = [];
  const provider = createTurnProvider({ publicTestIceServers: iceServers });
  const joinRoom = (options, name) => {
    seen.push({ options, name });
    return { getSelf: async () => ({ userId: 'self' }), leave() {} };
  };
  await joinWithTurn({ joinRoom, provider, roomName: 'queue', options: { maxUsers: 64 } });
  await joinWithTurn({ joinRoom, provider, roomName: 'invite', options: { maxUsers: 2, password: 'room-code' } });
  assert.deepEqual(seen.map(item => item.options.rtcConfig.iceServers), [iceServers, iceServers]);
  assert.equal(seen[1].options.password, 'room-code');
  assert.ok(seen.every(item => item.options.identity === 'none'));
});

test('cancel while preparing credentials never joins a room; cancel during discovery leaves it', async () => {
  let current = true, release, joined = 0, left = 0;
  const provider = { getOptions: () => new Promise(resolve => { release = resolve; }) };
  const joinRoom = () => { joined++; return { getSelf: async () => ({}), leave: () => { left++; } }; };
  const pending = joinWithTurn({ joinRoom, provider, roomName: 'cancelled', options: {}, isCurrent: () => current });
  current = false;
  release({ rtcConfig: { iceServers } });
  await assert.rejects(pending, /取消/);
  assert.equal(joined, 0);
  current = true;
  const delayedSelf = () => ({ getSelf: () => new Promise(resolve => { release = resolve; }), leave: () => { left++; } });
  const discovery = joinWithTurn({ joinRoom: delayedSelf, provider: { getOptions: async () => ({}) }, roomName: 'cancelled', options: {}, isCurrent: () => current });
  await Promise.resolve();
  current = false;
  release({ userId: 'late-self' });
  await assert.rejects(discovery, /取消/);
  assert.equal(left, 1);
});

const queued = (status = 'waiting', partnerId = null, queuedAt = 100) => ({ status, partnerId, queuedAt, rulesVersion: 'test' });
test('quick matching waits for reciprocal confirmation and accepts the peer already crossing into the private room', () => {
  assert.deepEqual(planQuickMatch({ A: queued(), B: queued() }, 'A', 'test', 1000), { kind: 'propose', partnerId: 'B' });
  assert.deepEqual(planQuickMatch({ A: queued('pairing', 'B'), B: queued() }, 'A', 'test', 1000), { kind: 'wait' });
  assert.deepEqual(planQuickMatch({ A: queued('pairing', 'B'), B: queued() }, 'B', 'test', 1000), { kind: 'propose', partnerId: 'A' });
  const both = { A: queued('pairing', 'B'), B: queued('pairing', 'A') };
  assert.deepEqual(planQuickMatch(both, 'A', 'test', 1000), { kind: 'connect', partnerId: 'B', host: true });
  both.A.status = 'matched';
  assert.deepEqual(planQuickMatch(both, 'B', 'test', 1000), { kind: 'connect', partnerId: 'A', host: false });
  assert.deepEqual(planQuickMatch(both, 'A', 'test', 1000), { kind: 'wait' });
});

test('queue rejects abandoned, incompatible and already reserved partners without stealing other pairs', () => {
  assert.deepEqual(planQuickMatch({ A: queued('pairing', 'B') }, 'A', 'test', 1000), { kind: 'reset' });
  const reserved = { A: queued('pairing', 'B'), B: queued('pairing', 'C'), C: queued('pairing', 'B'), D: queued() };
  assert.deepEqual(planQuickMatch(reserved, 'A', 'test', 1000), { kind: 'reset' });
  assert.deepEqual(planQuickMatch(reserved, 'D', 'test', 1000), { kind: 'wait' });
  // Departed peers are removed by the adapter using local elapsed time, rather
  // than guessing expiry from a timestamp generated on another device.
  const records = { A: queued(), B: { ...queued(), rulesVersion: 'old' } };
  assert.deepEqual(planQuickMatch(records, 'A', 'test', 1000), { kind: 'wait' });
});

test('remote public state accepts normal units but rejects HTML in numeric display fields', () => {
  const valid = state => validPublicState(state, Rules.CONFIG);
  const state = Rules.createState({ mode: 'online', gameId: 'schema-test' });
  Rules.addUnit(state, 'white', 'general', 0, 0);
  const snapshot = Rules.publicSnapshot(state);
  assert.equal(valid(snapshot), true);
  assert.equal(valid({ ...snapshot, profile:'D5' }),false,'same protocol but different candidate cannot join');
  assert.equal(valid({ ...snapshot, rulesVersion:'fc-rules-4' }),false,'old rules cannot be hot-swapped');
  for (const field of ['round', 'revision']) assert.equal(valid({ ...snapshot, [field]: '<img onerror=x>' }), false);
  assert.equal(valid({ ...snapshot, morale: { white: '<img onerror=x>', black: 50 } }), false);
  assert.equal(valid({ ...snapshot, units: [{ ...snapshot.units[0], hp: '<img onerror=x>' }] }), false);
  assert.equal(valid({ ...snapshot, confirmations: { white: { actionId: 'test', commitment: 'hash', move: { kind: 'deploy', x: 1, y: '<img onerror=x>', unitType: 'spear' } }, black: null } }), false);
  assert.equal(Rules.applyTurn(state, 'white', { kind: 'withdraw', unitId: state.units[0].id }, { actionId: 'withdraw', commitment: 'hash' }).ok, true);
  assert.equal(valid(Rules.publicSnapshot(state)), true, 'withdrawn general is valid remote state');
  const terminal = Rules.createState({ mode: 'online', gameId: 'terminal-schema', round: Rules.CONFIG.roundLimit });
  for (const player of terminal.order) assert.equal(Rules.applyTurn(terminal, player, { kind: 'skip' }, { actionId: `last-${player}`, commitment: 'hash' }).ok, true);
  Rules.resolveRound(terminal, {});
  assert.equal(valid(Rules.publicSnapshot(terminal)), true, 'terminal state is valid');
  const forged=structuredClone(Rules.publicSnapshot(terminal));forged.lastSettlement.morale.white.final='<img onerror=x>';
  assert.equal(valid(forged),false,'settlement numeric fields are also validated');
});
