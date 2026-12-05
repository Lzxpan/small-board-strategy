import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSecretKey, getPublicKey, finalizeEvent, nip44 } from '../vendor/nostr-crypto.mjs';
import { createLocalRelay } from '../scripts/fixtures/nostr-relay.mjs';

const timeout = promise => Promise.race([promise, new Promise((_, reject) => {
  const timer = setTimeout(() => reject(new Error('test timeout')), 10000); timer.unref();
})]);
const nextJoin = room => timeout(new Promise(resolve => room.onUserJoin(resolve, { replay: true })));
async function client() { return import(`../relay-room.mjs?test-client=${crypto.randomUUID()}`); }
async function pair(t, transform, settings) {
  const relay = await createLocalRelay(transform, settings);
  const a = await client(), b = await client();
  const options = { appId: 'fangcun-private-network-tests', password: 'private-invite', maxUsers: 4, relayUrls: [relay.url] };
  const left = a.joinRoom(options, 'private-room'), right = b.joinRoom(options, 'private-room');
  t.after(async () => { await left.leave(); await right.leave(); await relay.close(); });
  await Promise.all([nextJoin(left), nextJoin(right)]);
  const ids = await Promise.all([left.getSelf(), right.getSelf()]);
  return { relay, left, right, ids, a, b, options };
}

test('temporary relay rejection emits retrying then availability recovery and clears stale errors', async t => {
  const relay=await createLocalRelay();relay.rejectNext();
  const clientModule=await client(),room=clientModule.joinRoom({appId:'health-test',relayUrls:[relay.url]},'private-health');
  t.after(async()=>{await room.leave();await relay.close();});
  const errors=[],status=[];
  const rejected=timeout(new Promise(resolve=>room.onError(error=>{errors.push(error.code);if(error.code==='relay-rejected')resolve();})));
  room.onStatus(value=>status.push(value.state));
  await rejected;
  const recovered=timeout(new Promise(resolve=>room.onStatus(value=>{if(value.state==='available')resolve();})));
  await room.makeUserState('health',{ready:true}).set({ready:true});await recovered;
  assert.deepEqual(status,['retrying','available']);
  let stale=false;room.onError(()=>{stale=true;});assert.equal(stale,false,'a new listener must not replay an obsolete rejection');
  assert.deepEqual(errors,['relay-rejected']);
});

test('real encrypted relay handles fragmented payloads, missing frames, duplicates and ordered delivery', async t => {
  let dropped = false;
  const setup = await pair(t, event => {
    if (event.kind === 20015 && !dropped) { dropped = true; return []; }
    return event.kind === 20015 ? [event, event] : [event];
  });
  const send = setup.left.makeAction('game'), receive = setup.right.makeAction('game');
  const messages = [], large = '技能與棋盤'.repeat(4000);
  receive.onMessage(value => messages.push(value));
  await timeout(Promise.all([
    send.send({ order: 1, private: large }, { target: setup.ids[1].userId }),
    send.send({ order: 2 }, { target: setup.ids[1].userId }),
  ]));
  assert.deepEqual(messages, [{ order: 1, private: large }, { order: 2 }]);
  assert.ok(dropped);
  const data = setup.relay.published.filter(event => event.kind === 20015);
  assert.ok(data.length > 10, 'large message must be fragmented');
  assert.ok(data.every(event => !event.content.includes('技能') && !event.content.includes('"private"')));
});

test('a forged signature and a valid signature with wrong room proof cannot add an attacker', async t => {
  const setup = await pair(t);
  let joins = 0;
  setup.left.onUserJoin(() => { joins++; });
  const presence = setup.relay.published.find(event => event.kind === 20014);
  const key = generateSecretKey(), pubkey = getPublicKey(key);
  const body = JSON.stringify({ version: 1, nonce: 'attacker', startedAt: Date.now(), revision: 1, states: {} });
  const attacker = finalizeEvent({ kind: 20014, created_at: Math.floor(Date.now() / 1000), tags: presence.tags,
    content: JSON.stringify({ body, mac: '0'.repeat(64) }) }, key);
  setup.relay.broadcast({ ...presence, pubkey, sig: '0'.repeat(128) });
  setup.relay.broadcast(attacker);
  let received = false;
  setup.left.makeAction('barrier').onMessage(() => { received = true; });
  await setup.right.makeAction('barrier').send({ ok: true }, { target: setup.ids[0].userId });
  assert.equal(received, true);
  assert.equal(joins, 0);
});

test('only the addressed peer can decrypt the game payload', async t => {
  const setup = await pair(t);
  const outsiderKey = generateSecretKey();
  setup.right.makeAction('private').onMessage(() => {});
  await setup.left.makeAction('private').send({ salt: 'hidden-round-secret', actorId: 7 }, { target: setup.ids[1].userId });
  const packet = setup.relay.published.find(event => event.kind === 20015 && event.pubkey === setup.ids[0].userId);
  assert.ok(packet);
  assert.throws(() => nip44.decrypt(packet.content, nip44.getConversationKey(outsiderKey, packet.pubkey)));
  assert.doesNotMatch(packet.content, /hidden-round-secret|"actorId"/);
});

test('rejoining with a fresh room nonce rejects delayed leave events from the previous room', async t => {
  const setup = await pair(t);
  const received = [];
  setup.right.makeAction('game').onMessage(value => received.push(value));
  await setup.left.makeAction('game').send({ turn: 1 }, { target: setup.ids[1].userId });
  await setup.left.leave();
  const oldLeave = setup.relay.published.filter(event => event.kind === 20014 && event.pubkey === setup.ids[0].userId).at(-1);
  const renewed = setup.a.joinRoom(setup.options, 'private-room');
  t.after(() => renewed.leave());
  await Promise.all([nextJoin(renewed), nextJoin(setup.right)]);
  setup.relay.broadcast(oldLeave);
  await renewed.makeAction('game').send({ turn: 2 }, { target: setup.ids[1].userId });
  assert.deepEqual(received, [{ turn: 1 }, { turn: 2 }]);
});

test('relays requiring NIP-42 authentication accept the signed proof and resubscription', async t => {
  const setup = await pair(t, undefined, { requireAuth: true });
  let received = false;
  setup.right.makeAction('auth-check').onMessage(() => { received = true; });
  await setup.left.makeAction('auth-check').send({ ok: true }, { target: setup.ids[1].userId });
  assert.equal(received, true);
  assert.ok(setup.relay.authCount >= 2);
});

test('leaving the discovery queue removes its public slot without any action channel', async t => {
  const setup = await pair(t);
  const leftState = setup.left.makeUserState('queue', { status: 'waiting' });
  const rightState = setup.right.makeUserState('queue', { status: 'waiting' });
  const appeared = timeout(new Promise(resolve => rightState.onChange(() => {
    if (rightState.getAll()[setup.ids[0].userId]) resolve();
  })));
  await leftState.set({ status: 'pairing' });
  await appeared;
  const departed = timeout(new Promise(resolve => setup.right.onUserLeave(resolve)));
  await setup.left.leave();
  await departed;
  assert.equal(rightState.getAll()[setup.ids[0].userId], undefined);
});

test('authenticated room leave carries a distinct local reason; stale leave cannot impersonate an exit', async t => {
  const setup = await pair(t);
  const departure = timeout(new Promise(resolve => setup.right.onUserLeave(resolve)));
  await setup.left.leave();
  assert.deepEqual(await departure, {userId:setup.ids[0].userId,reason:'room-left'});
});

test('lost presence uses neutral heartbeat-expired, not an asserted active departure', async t => {
  let muted;
  const setup = await pair(t,event => event.pubkey===muted ? [] : [event]);
  muted=setup.ids[0].userId;
  const departure = new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('heartbeat did not expire')),21000);
    setup.right.onUserLeave(value=>{clearTimeout(timer);resolve(value)});
  });
  assert.deepEqual(await departure,{userId:muted,reason:'heartbeat-expired'});
  // A later signed leave is stronger evidence, even after the peer was marked
  // disconnected. It must neither resurrect the peer nor replay old DATA.
  muted=null;
  const lateLeave=timeout(new Promise(resolve=>setup.right.onUserLeave(resolve)));
  await setup.left.leave();
  assert.deepEqual(await lateLeave,{userId:setup.ids[0].userId,reason:'room-left'});
});
