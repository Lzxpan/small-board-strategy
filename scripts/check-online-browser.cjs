'use strict';

// Default: real browser UI + encrypted Nostr transport over a controlled local relay.
// FANGCUN_MOCK_ROOMS=1 selects the legacy room simulation explicitly.
// FANGCUN_REAL_RTC=1: real bundled Trystero + WebRTC, local Nostr signaling.
// Neither mode verifies public TURN or cross-network connectivity.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { createRequire } = require('node:module');
const root = path.resolve(__dirname, '..');
const requireTests = createRequire(path.join(process.env.FANGCUN_TEST_NODE_MODULES || root, 'package.json'));
const { chromium } = requireTests('playwright');
let WebSocketServer;
try { ({ WebSocketServer } = requireTests('ws')); }
catch {
  // The managed test runtime bundles ws with Playwright; no production dependency.
  WebSocketServer = require(path.join(path.dirname(requireTests.resolve('playwright-core/package.json')), 'lib/utilsBundle.js')).wsServer;
}
const timeout = 12000;
const encryptedRelay = process.env.FANGCUN_MOCK_ROOMS !== '1' && process.env.FANGCUN_REAL_RTC !== '1';

function matches(event, filter) {
  return Object.entries(filter).every(([key, values]) => {
    if (key === 'since') return event.created_at >= values;
    if (key === 'until') return event.created_at <= values;
    if (key === 'kinds') return values.includes(event.kind);
    if (key === 'authors') return values.some(value => event.pubkey.startsWith(value));
    if (key === 'ids') return values.some(value => event.id.startsWith(value));
    if (key.startsWith('#')) return event.tags.some(tag => tag[0] === key.slice(1) && values.includes(tag[1]));
    return true;
  });
}

async function main() {
  const clients = new Map(), events = new Map(), errors = [], reports = [], warnings = [], messageCounts = {}, mockRooms = new Map();
  let blockData = false, droppedFirstData = false, injectedInvalid = false, duplicatedData = 0;
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const file = path.resolve(root, `.${url.pathname === '/' ? '/index.html' : url.pathname}`);
    if (!file.startsWith(`${root}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404).end(); return;
    }
    const type = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.html': 'text/html', '.css': 'text/css' }[path.extname(file)] || 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    response.end(fs.readFileSync(file));
  });
  const relay = new WebSocketServer({ server, path: '/relay' });
  relay.on('connection', socket => {
    const subscriptions = new Map();
    clients.set(socket, subscriptions);
    const send = message => { if (socket.readyState === 1) socket.send(JSON.stringify(message)); };
    socket.on('close', () => clients.delete(socket));
    socket.on('message', raw => {
      const parsed = JSON.parse(raw.toString());
      if (!Array.isArray(parsed)) {
        const broadcast = (room, message) => { for (const peer of room.peers.values()) if (peer.readyState === 1) peer.send(JSON.stringify(message)); };
        if (parsed.type === 'test-join') {
          const key = `${parsed.room}:${parsed.password}`;
          if (!mockRooms.has(key)) mockRooms.set(key, { peers: new Map(), states: {} });
          const room = mockRooms.get(key);
          room.blockHello ||= parsed.blockHello;
          socket.testRoom = room; socket.testUser = parsed.userId;
          room.peers.set(parsed.userId, socket);
          broadcast(room, { type: 'test-users', users: [...room.peers.keys()], states: room.states });
          socket.on('close', () => {
            if (room.peers.get(socket.testUser) !== socket) return;
            room.peers.delete(socket.testUser);
            for (const state of Object.values(room.states)) delete state[socket.testUser];
            broadcast(room, { type: 'test-users', users: [...room.peers.keys()], states: room.states });
          });
        } else if (parsed.type === 'test-state') {
          const room = socket.testRoom;
          room.states[parsed.name] ||= {};
          room.states[parsed.name][socket.testUser] = parsed.value;
          broadcast(room, { type: 'test-state', name: parsed.name, records: room.states[parsed.name] });
        } else if (parsed.type === 'test-message') {
          if (socket.testRoom.blockHello && parsed.data?.type === 'hello') return;
          const peer = socket.testRoom.peers.get(parsed.target);
          if (peer?.readyState === 1) peer.send(JSON.stringify({ type: 'test-message', sender: socket.testUser, data: parsed.data }));
        }
        return;
      }
      const [type, id, ...rest] = parsed;
      messageCounts[type] = (messageCounts[type] || 0) + 1;
      if (type === 'REQ') {
        subscriptions.set(id, rest);
        for (const event of events.values()) if (!(event.kind>=20000&&event.kind<30000)&&rest.some(filter => matches(event, filter))) send(['EVENT', id, event]);
        send(['EOSE', id]);
      } else if (type === 'CLOSE') subscriptions.delete(id);
      else if (type === 'EVENT') {
        const event = id;
        if(events.has(event.id)){send(['OK',event.id,true,'duplicate: already have this event']);return;}
        events.set(event.id,event);
        if(events.size>10000)events.delete(events.keys().next().value);
        if (event.kind === 20015 && encryptedRelay) {
          if (blockData || !droppedFirstData) { droppedFirstData = true; send(['OK', event.id, true, '']); return; }
        }
        send(['OK', event.id, true, '']);
        for (const [peer, subs] of clients) for (const [sub, filters] of subs) {
          if (peer.readyState === 1 && filters.some(filter => matches(event, filter))) {
            if (encryptedRelay && !injectedInvalid) { injectedInvalid = true; peer.send(JSON.stringify(['EVENT', sub, { ...event, sig: '0'.repeat(128) }])); }
            peer.send(JSON.stringify(['EVENT', sub, event]));
            if (encryptedRelay && event.kind === 20015) { duplicatedData++; peer.send(JSON.stringify(['EVENT', sub, event])); }
          }
        }
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const relayUrl = base.replace('http:', 'ws:') + '/relay';
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] });
  const deadline = setTimeout(() => { console.error('Browser suite exceeded 180 seconds'); browser.close().catch(() => {}); }, 180000);
  const contexts = [];
  const context = async width => {
    const result = await browser.newContext({ viewport: { width: width || 1365, height: 900 } });
    contexts.push(result);
    await result.addInitScript(()=>{try{localStorage.setItem('fangcun.rulesProfile','A-fix-D5');localStorage.setItem('fangcun.dice.fast-forward.v1','1')}catch{}});
    // Replace only external network settings in the test, retaining the real library.
    const networkConfig = encryptedRelay ? { transport: 'relay', relayUrls: [relayUrl] } : { transport: 'webrtc' };
    await result.route('**/online-config.js*', route => route.fulfill({ contentType: 'text/javascript', body: `window.FANGCUN_ONLINE_CONFIG = ${JSON.stringify(networkConfig)};` }));
    let local;
    if (process.env.FANGCUN_REAL_RTC === '1') {
      const source = fs.readFileSync(path.join(root, 'vendor/trystero-nostr.js'), 'utf8');
      assert.ok(source.includes('export{Of as joinRoom};'), 'vendor export changed; update the test adapter');
      local = source.replace('export{Of as joinRoom};', '') + `\nexport function joinRoom(options,name) { return Of({...options,relayConfig:{urls:[${JSON.stringify(relayUrl)}]},rtcConfig:{iceServers:[]}},name); }`;
    } else if (!encryptedRelay) {
      await result.addInitScript(url => { window.__fangcunTestRelay = url; }, relayUrl);
      local = fs.readFileSync(path.join(root, 'scripts/fixtures/mock-room.mjs'), 'utf8');
    }
    if (local) await result.route('**/vendor/trystero-nostr.js*', route => route.fulfill({ contentType: 'text/javascript', body: local }));
    if (encryptedRelay) await result.addInitScript(() => {
      window.__rtcConstructed = 0;
      const original = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends original { constructor(...args) { super(...args); window.__rtcConstructed++; } };
    });
    return result;
  };
  const page = async ctx => {
    const result = await ctx.newPage();
    result.on('pageerror', error => errors.push(error.message));
    result.on('console', message => { if (['error', 'warning'].includes(message.type())) warnings.push(message.text()); });
    await result.goto(new URL('?play=1',base).href);
    await result.locator('#matchMode').selectOption('online');
    return result;
  };
  const status = p => p.evaluate(() => ({ ready: !!net?.ready, user: net?.userId, host: net?.host, stage: net?.stage, round: G.round, message: document.querySelector('#onlineStatus').textContent }));
  const ready = async p => {
    await p.waitForFunction(() => !!net?.ready && !!net?.partnerId, null, { timeout });
    if(await p.evaluate(()=>net.matchPhase!=='playing'&&!net.opening.own)){
      const preference=await p.evaluate(()=>net.host?'first':'second');
      await p.locator('[data-order-preference="'+preference+'"]').click();await p.locator('#openingConfirm').click();
    }
    await p.waitForFunction(()=>net?.matchPhase==='playing',null,{timeout});
  };
  const sameState = async (a, b) => {
    const values = await Promise.all([a, b].map(p => p.evaluate(() => JSON.stringify(Rules.publicSnapshot(G)))));
    assert.equal(values[0], values[1]);
  };
  const confirmSkip = async p => {
    if(!await p.locator('[data-choice-panel="move"]').evaluate(el=>el.open))await p.locator('[data-choice-panel="move"] > summary').click(); await p.locator('[data-move-selection="skip"]').click();
    await p.locator('#confirmTurn').dblclick();
  };
  try {
    if (process.env.FANGCUN_BROWSER_CASE !== 'handshake-timeout') {
    // Same-profile tabs must be separate seats, not the same persistent user.
    const shared = await context();
    const a = await page(shared), b = await page(shared);
    await a.locator('#createInvite').click();
    const code = await a.locator('#inviteCode').inputValue();
    await b.locator('#inviteCode').fill(code);
    await b.locator('#joinInvite').click();
    try { await Promise.all([ready(a), ready(b)]); }
    catch (error) { reports.push({ scenario: 'same-profile-invite', passed: false, states: await Promise.all([status(a), status(b)]) }); throw error; }
    assert.notEqual((await status(a)).user, (await status(b)).user);
    console.error('PASS: same-profile invite handshake');
    await a.locator('[data-unit-type="spear"]').click();
    await a.locator('button.cell[aria-label^="D4"]').click();
    assert.ok(await a.evaluate(()=>!replyWorker&&!replyJob&&document.querySelector('#lethalNote').hidden));
    assert.match(await a.locator('#battlePreview').innerText(),/對手尚未佈陣/);
    await a.locator('#confirmTurn').dblclick();
    await b.waitForFunction(() => !!G.confirmations.white, null, { timeout });
    await b.locator('[data-unit-type="shield"]').click();
    await b.locator('button.cell[aria-label^="D5"]').click();
    assert.ok(await b.evaluate(()=>!replyWorker&&!replyJob&&document.querySelector('#lethalNote').hidden));
    assert.match(await b.locator('#battlePreview').innerText(),/已納入對手佈陣/);
    await b.locator('#confirmTurn').dblclick();
    await Promise.all([a, b].map(p => p.waitForFunction(() => G.round === 2, null, { timeout })));
    const hp = await a.evaluate(() => G.units.map(unit => [unit.owner, unit.hp]));
    assert.deepEqual(hp, [['white', 8], ['black', 11]]);
    await sameState(a, b);
    console.error('PASS: baseline combat synchronized');
    // Black's committed skill survives a refresh without being revealed to white.
    if(!await b.locator('[data-choice-panel="move"]').evaluate(el=>el.open))await b.locator('[data-choice-panel="move"] > summary').click(); await b.locator('[data-move-selection="skip"]').click();
    if(!await b.locator('[data-choice-panel="skill"]').evaluate(e=>e.open))await b.locator('[data-choice-panel="skill"] > summary').click();
    await b.locator('[data-skill-choice="guard"]').click();
    await b.locator('#confirmTurn').click();
    await a.waitForFunction(() => !!G.confirmations.black, null, { timeout });
    assert.doesNotMatch(await a.evaluate(() => JSON.stringify(G.confirmations.black)), /guard|actorId|targetId/);
    await b.reload();
    await Promise.all([ready(a), ready(b)]);
    assert.equal(await b.evaluate(() => net.secretTurn?.skill?.skill), 'guard');
    if(!await a.locator('[data-choice-panel="move"]').evaluate(el=>el.open))await a.locator('[data-choice-panel="move"] > summary').click(); await a.locator('[data-move-selection="skip"]').click();
    if(!await a.locator('[data-choice-panel="skill"]').evaluate(e=>e.open))await a.locator('[data-choice-panel="skill"] > summary').click();
    await a.locator('[data-skill-choice="charge"]').click();
    await a.locator('#confirmTurn').click();
    await Promise.all([a, b].map(p => p.waitForFunction(() => G.round === 3, null, { timeout })));
    await sameState(a, b);
    reports.push({ scenario: 'hidden-skill-refresh-and-reveal', passed: true });
    console.error('PASS: hidden skill restored after refresh');
    // Complete one game through UI packets on the selected transport.
    let turns = 4;
    while (!await a.evaluate(() => G.done)) {
      const before = await a.evaluate(() => ({ round: G.round, actor: G.order[G.turnIndex], revision: G.revision }));
      const actor = before.actor === 'white' ? a : b;
      await confirmSkip(actor);
      turns++;
      await Promise.all([a, b].map(p => p.waitForFunction(value => G.revision > value && (G.phase === 'turn' || G.done), before.revision, { timeout })));
      await sameState(a, b);
      assert.ok(turns <= 48, 'too many confirmed turns');
    }
    const final = await a.evaluate(() => ({ round: G.round, morale: G.morale, result: G.result, actions: G.actionIds.length }));
    assert.equal(final.actions, turns);
    reports.push({ scenario: 'same-profile-invite-full-game', passed: true, gameId:await a.evaluate(()=>G.gameId), baselineHp: hp, turns, final });
    console.error('PASS: complete invitation game');
    const previousGameId=await a.evaluate(()=>G.gameId);
    await Promise.all([a.locator('#resultRestart').click(),b.locator('#resultRestart').click()]);
    await Promise.all([ready(a),ready(b)]);await sameState(a,b);
    const restart=await a.evaluate(()=>({gameId:G.gameId,round:G.round,morale:G.morale,units:G.units.length,mode:G.matchMode}));
    assert.notEqual(restart.gameId,previousGameId);assert.deepEqual({round:restart.round,morale:restart.morale,units:restart.units,mode:restart.mode},{round:1,morale:{white:50,black:50},units:0,mode:'online'});
    reports.push({scenario:'terminal-rematch-new-game-empty-50-online',passed:true,restart});
    await shared.close();
    if(process.env.FANGCUN_BROWSER_CASE==='invite-only'){
      assert.deepEqual(errors,[]);
      return;
    }

    // Independent contexts use the same queue, then must both reach one private game.
    const ca = await context(), cb = await context(390);
    const qa = await page(ca), qb = await page(cb);
    await Promise.all([qa.locator('#quickMatch').click(), qb.locator('#quickMatch').click()]);
    try { await Promise.all([ready(qa), ready(qb)]); }
    catch (error) { reports.push({ scenario: 'quick-match', passed: false, states: await Promise.all([status(qa), status(qb)]) }); throw error; }
    const pair = await Promise.all([status(qa), status(qb)]);
    assert.notEqual(pair[0].host, pair[1].host);
    await sameState(qa, qb);
    const white = pair[0].host ? qa : qb, black = pair[0].host ? qb : qa;
    await confirmSkip(white);
    await black.waitForFunction(() => !!G.confirmations.white, null, { timeout });
    await confirmSkip(black);
    await Promise.all([qa, qb].map(p => p.waitForFunction(() => G.round === 2, null, { timeout })));
    await sameState(qa, qb);
    reports.push({ scenario: 'quick-match-one-round', passed: true, states: pair });
    console.error('PASS: quick-match synchronized one round');
    if (encryptedRelay) {
      assert.equal(await qa.evaluate(() => window.__rtcConstructed), 0);
      assert.equal(await qb.evaluate(() => window.__rtcConstructed), 0);
      assert.ok(droppedFirstData && duplicatedData > 0 && injectedInvalid);
      assert.ok([...events.values()].filter(event => event.kind === 20015).every(event => !/"actorId"|"salt"|"commitment"|"state"/.test(event.content)));
      reports.push({ scenario: 'encrypted-transport-no-rtc-loss-duplicate-forgery', passed: true, droppedFirstData, duplicatedData, injectedInvalid });
    }
    if (process.env.FANGCUN_REAL_RTC !== '1') {
      blockData = true;
      const lonelyContext=await context(390);
      await lonelyContext.addInitScript(()=>{const timer=window.setTimeout;window.setTimeout=(fn,ms,...args)=>timer(fn,ms===90000?80:ms,...args);});
      const lonely = await page(lonelyContext);
      await lonely.locator('#createInvite').click();
      await lonely.waitForFunction(() => net?.stage === 'match', null, { timeout });
      await lonely.waitForFunction(()=>connectionPhase==='waiting',null,{timeout});
      assert.match(await lonely.locator('#onlineStatus').innerText(), /逾時/);
      assert.equal(await lonely.evaluate(() => net.ready), false);
      assert.equal(await lonely.evaluate(()=>net.failed),false);
      blockData=false;
      const lateGuest=await page(await context());await lateGuest.locator('#inviteCode').fill(await lonely.locator('#inviteCode').inputValue());await lateGuest.locator('#joinInvite').click();
      await Promise.all([ready(lonely),ready(lateGuest)]);await sameState(lonely,lateGuest);
      reports.push({ scenario: 'room-wait-keeps-room-open-and-late-peer-joins', passed: true, simulatedConnectionTimer: true, configuredWaitMs:90000 });
    }
    }
    if (process.env.FANGCUN_REAL_RTC !== '1') {
      blockData=true;
      const ch = await context(), cg = await context(390);
      for(const ctx of [ch,cg])await ctx.addInitScript(()=>{const timer=window.setTimeout;window.setTimeout=(fn,ms,...args)=>timer(fn,ms===60000?80:ms,...args);});
      await cg.addInitScript(() => { window.__fangcunBlockHello = true; });
      const h = await page(ch), g = await page(cg);
      await h.locator('#createInvite').click();
      await g.locator('#inviteCode').fill(await h.locator('#inviteCode').inputValue());
      await g.locator('#joinInvite').click();
      await Promise.all([h, g].map(p => p.waitForFunction(() => !!net?.partnerId, null, { timeout })));
      await Promise.all([h,g].map(p=>p.waitForFunction(()=>connectionPhase==='waiting',null,{timeout})));
      assert.match(await h.locator('#onlineStatus').innerText(), /握手逾時/);
      assert.equal(await h.evaluate(() => net.ready), false);
      assert.equal(await h.evaluate(()=>net.failed),false);
      blockData = false;
      await Promise.all([ready(h),ready(g)]);await sameState(h,g);
      reports.push({ scenario: 'handshake-wait-keeps-room-open-and-recovers', passed: true, droppedHello: true, simulatedConnectionTimer:true, configuredWaitMs:60000 });
      const oldContext = await context(), currentContext = await context();
      await oldContext.route('**/rules.js*', route => route.fulfill({ contentType: 'text/javascript',
        body: fs.readFileSync(path.join(root, 'rules.js'), 'utf8').replace(/networkVersion: 'fc-rules-\d+'/, "networkVersion: 'old-test-protocol'") }));
      const currentPage = await page(currentContext), oldPage = await page(oldContext);
      await currentPage.locator('#createInvite').click();
      await oldPage.locator('#inviteCode').fill(await currentPage.locator('#inviteCode').inputValue());
      await oldPage.locator('#joinInvite').click();
      await oldPage.waitForFunction(() => document.querySelector('#onlineStatus').textContent.includes('版本不相容'), null, { timeout });
      assert.equal(await oldPage.evaluate(() => net.ready), false);
      assert.ok(await currentPage.evaluate(()=>connectionEvents.some(event=>event.type==='hello'&&event.decision==='rejected'&&event.reason==='rules-version-mismatch')),'version rejection must have observed mismatch evidence');
      reports.push({ scenario: 'incompatible-version-fails-explicitly', passed: true });
    }
    assert.deepEqual(errors, []);
  } finally {
    clearTimeout(deadline);
    console.log(JSON.stringify({ testType: encryptedRelay ? 'real browser UI and encrypted Nostr transport over loopback WebSocket; public relays/internet not tested' : process.env.FANGCUN_REAL_RTC === '1' ? 'local WebRTC with controlled Nostr signaling; public TURN and internet not tested' : 'real browser UI with simulated room transport; WebRTC, TURN and internet not tested', reports, pageErrors: errors, warnings, messageCounts, eventCount: events.size }, null, 2));
    await browser.close();
    for (const socket of clients.keys()) socket.terminate();
    await new Promise(resolve => relay.close(resolve));
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
