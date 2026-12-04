// Encrypted Nostr room adapter. The game retains its authoritative rules and commit/reveal protocol.
import { generateSecretKey, getPublicKey, finalizeEvent, verifyEvent, nip44 } from './vendor/nostr-crypto.mjs';
import {createNetworkClock} from './network-clock.mjs?v=0.1.12';

const PRESENCE = 20014, DATA = 20015;
const encoder = new TextEncoder(), decoder = new TextDecoder();
const DEFAULT_RELAYS = ['wss://relay.primal.net', 'wss://relay.ditto.pub', 'wss://nos.lol', 'wss://relay.damus.io'];
let identity;
let lastStarted = 0;
const getIdentity = () => identity ||= (() => {
  let key;
  // A refresh restores this tab's key; a newly navigated tab gets its own seat,
  // even when a browser copied the opener's sessionStorage.
  try {
    const type = globalThis.performance?.getEntriesByType('navigation')[0]?.type;
    const saved = sessionStorage.getItem('fangcun.relay-tab-key.v1');
    if (['reload', 'back_forward'].includes(type) && /^[a-f0-9]{64}$/.test(saved || '')) key = fromHex(saved);
  } catch { /* Ephemeral identity also works without browser storage. */ }
  key ||= generateSecretKey();
  let pub;
  try { pub = getPublicKey(key); } catch { key = generateSecretKey(); pub = getPublicKey(key); }
  try { sessionStorage.setItem('fangcun.relay-tab-key.v1', hex(key)); } catch {}
  return { key, pub };
})();
const hex = bytes => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');
const fromHex = value => new Uint8Array(value.match(/../g).map(part => parseInt(part, 16)));
const b64 = bytes => btoa(String.fromCharCode(...bytes));
const unb64 = value => Uint8Array.from(atob(value), char => char.charCodeAt(0));
const MAX_BYTES = 131072, CHUNK = 8192;
const EVENT_WINDOW_SECONDS = 30;
const HANDSHAKE_TYPES = new Set(['hello','welcome','host-presence','version-mismatch']);
const relayReason=text=>typeof text==='string'?/^\s*(duplicate|pow|blocked|rate-limited|invalid|restricted|mute|error|auth-required|unsupported)\b/.exec(text)?.[1]||'other':'other';
const uuid = () => crypto.randomUUID();

export function joinRoom(options, roomName) {
  const self = getIdentity(), peers = new Map(), channels = new Map(), states = new Map();
  const sockets = new Map(), pending = new Map(), conversationKeys = new Map();
  const joinListeners = new Set(), leaveListeners = new Set(), errorListeners = new Set(), statusListeners = new Set();
  const diagnosticListeners = new Set(), diagnosticEvents = [], diagnosticStarted = performance.now();
  const nonce = uuid();let startedAt,networkClock;
  let stopped = false, revision = 0, heartbeat, expiryTimer, retryTimer, lastError = null, processing = 0;
  let topic, authKey, subscription;
  const urls = options.relayConfig?.urls || options.relayUrls || DEFAULT_RELAYS;
  if (!Array.isArray(urls) || urls.length < 1 || urls.length > 8 || urls.some(value => {
    try { const url = new URL(value); return !['wss:', 'ws:'].includes(url.protocol) || (url.protocol === 'ws:' && !['127.0.0.1', 'localhost'].includes(url.hostname)); }
    catch { return true; }
  })) throw new Error('中繼位址無效，公開連線須使用加密 WebSocket。');
  const peerId = pub => {
    if (!/^[a-f0-9]{64}$/.test(pub || '')) return 'unknown';
    let hash = 0x811c9dc5;
    for (const char of pub) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
    return `peer-${(hash >>> 0).toString(16).padStart(8,'0')}`;
  };
  function trace(direction, type, decision, reason, fields = {}) {
    if (stopped) return;
    const item = { layer:'relay', elapsedMs:Math.round(performance.now()-diagnosticStarted), direction, type, decision, reason, ...fields };
    diagnosticEvents.push(item);
    if (diagnosticEvents.length > 192) diagnosticEvents.splice(24,1);
    diagnosticListeners.forEach(fn => fn({ ...item }));
  }
  function emitError(code, message) {
    if (stopped) return;
    lastError = { code, message };
    errorListeners.forEach(fn => fn(lastError));
    if (['relay-rejected','relay-unavailable','relay-subscription-closed'].includes(code)) statusListeners.forEach(fn => fn({ state:'retrying', code }));
  }
  function subscribe(listeners, fn, settings, replay) {
    listeners.add(fn);
    if (settings?.replay) replay?.();
    return () => listeners.delete(fn);
  }
  const conversation = pub => {
    if (!conversationKeys.has(pub)) conversationKeys.set(pub, nip44.getConversationKey(self.key, pub));
    return conversationKeys.get(pub);
  };
  function publish(event) {
    if (stopped) return 0;
    const wire = JSON.stringify(['EVENT', event]);
    let sent = 0;
    for (const record of sockets.values()) if (record.ws.readyState === 1) { record.ws.send(wire); sent++; }
    return sent;
  }
  function event(kind, content, target) {
    return finalizeEvent({ kind, content, created_at: Math.floor(networkClock.now() / 1000),
      tags: [['x', topic], ...(target ? [['p', target]] : [])] }, self.key);
  }
  async function presence(leaving = false) {
    if (!topic || (stopped && !leaving)) return;
    const body = JSON.stringify({ version: 1, nonce, startedAt, revision: ++revision, leaving,
      states: Object.fromEntries([...states].map(([name, value]) => [name, value.own])) });
    const mac = hex(await crypto.subtle.sign('HMAC', authKey, encoder.encode(`${self.pub}\n${body}`)));
    const relayCount = publish(event(PRESENCE, JSON.stringify({ body, mac })));
    if (revision === 1 || leaving || !relayCount) trace('send','presence',relayCount?'sent':'not-sent',relayCount?(leaving?'leaving':'initial-presence'):'no-open-relay',{relayCount});
  }
  function fireState(name) {
    const state = states.get(name);
    if (!state) return;
    state.listeners.forEach(fn => fn());
  }
  function removePeer(pub) {
    const peer = peers.get(pub);
    if (!peer?.connected) return;
    // Retain sequence counters and the last signed presence revision. Delayed
    // relay events must not resurrect a departed peer or replay old messages.
    peer.connected = false;
    states.forEach((state, name) => { if (state.records[pub]) { delete state.records[pub]; fireState(name); } });
    leaveListeners.forEach(fn => fn({ userId: pub }));
  }
  async function receivePresence(value) {
    if (value.pubkey === self.pub || value.content.length > 16384) return;
    const wrapped = JSON.parse(value.content);
    if (typeof wrapped.body !== 'string' || !/^[a-f0-9]{64}$/.test(wrapped.mac || '')) return;
    if (!await crypto.subtle.verify('HMAC', authKey, fromHex(wrapped.mac), encoder.encode(`${value.pubkey}\n${wrapped.body}`))) {
      trace('receive','presence','rejected','room-proof-invalid',{peer:peerId(value.pubkey)}); return;
    }
    if (stopped) return;
    const body = JSON.parse(wrapped.body), old = peers.get(value.pubkey);
    if (body.version !== 1 || typeof body.nonce !== 'string' || body.nonce.length > 64
      || !Number.isSafeInteger(body.startedAt) || !Number.isSafeInteger(body.revision) || !body.states || typeof body.states !== 'object') return;
    if (old && (body.startedAt < old.startedAt || (body.startedAt === old.startedAt && body.revision <= old.revision))) return;
    if (body.leaving) { if (old?.nonce === body.nonce) { old.revision = body.revision; removePeer(value.pubkey); } return; }
    const freshEpoch = !old || old.nonce !== body.nonce;
    const joined = freshEpoch || !old.connected;
    if (!old?.connected && [...peers.values()].filter(peer => peer.connected).length >= (options.maxUsers || 64) - 1) {
      trace('receive','presence','rejected','room-full',{peer:peerId(value.pubkey)}); return;
    }
    const peer = freshEpoch ? { nonce: body.nonce, startedAt: body.startedAt, nextSend: 1, nextReceive: 1, inbox: new Map(), delivered: new Map(), acknowledgements: new Map() } : old;
    if (old && freshEpoch) for (const [id, message] of pending) if (message.pub === value.pubkey) {
      pending.delete(id); message.reject(new Error('對手已重建連線。'));
    }
    peer.lastSeen = performance.now(); peer.revision = body.revision; peer.states = body.states; peer.connected = true;
    peers.set(value.pubkey, peer);
    if (peers.size > 256) {
      const oldest = [...peers].filter(([, item]) => !item.connected).sort((a, b) => a[1].lastSeen - b[1].lastSeen)[0];
      if (oldest) { peers.delete(oldest[0]); conversationKeys.delete(oldest[0]); }
    }
    for (const [name, state] of states) {
      if (Object.hasOwn(body.states, name)) state.records[value.pubkey] = body.states[name];
      else delete state.records[value.pubkey];
      fireState(name);
    }
    if (joined) {
      trace('receive','presence','accepted','peer-joined',{peer:peerId(value.pubkey)});
      joinListeners.forEach(fn => fn({ userId: value.pubkey })); presence().catch(() => {});
    }
  }
  function encrypted(pub, body) {
    return event(DATA, nip44.encrypt(JSON.stringify({ ...body, from: nonce, to: peers.get(pub)?.nonce }), conversation(pub)), pub);
  }
  function acknowledge(pub, id, seq) {
    const times = peers.get(pub).acknowledgements, at = times.get(id);
    if (at != null && performance.now() - at < 300) return;
    times.set(id, performance.now());
    if (times.size > 128) times.delete(times.keys().next().value);
    publish(encrypted(pub, { type: 'ack', id, seq }));
  }
  async function receiveData(value) {
    if (!value.tags.some(tag => tag[0] === 'p' && tag[1] === self.pub)) return;
    const peer = peers.get(value.pubkey);
    if (!peer?.connected || channels.size === 0) { trace('receive','data','rejected','peer-not-accepted',{peer:peerId(value.pubkey)}); return; }
    const body = JSON.parse(nip44.decrypt(value.content, conversation(value.pubkey)));
    if (body.from !== peer.nonce || body.to !== nonce || typeof body.id !== 'string' || body.id.length > 64 || !Number.isSafeInteger(body.seq)) {
      trace('receive','data','rejected','room-epoch-or-format',{peer:peerId(value.pubkey)}); return;
    }
    if (body.type === 'ack') {
      const message = pending.get(body.id);
      if (message?.pub === value.pubkey && message.seq === body.seq && message.peerNonce === peer.nonce) {
        pending.delete(body.id); message.resolve();
        if(lastError?.code==='delivery-timeout'&&![...pending.values()].some(item=>item.waitNotified)){
          lastError=null;statusListeners.forEach(fn=>fn({state:'available'}));
        }
      }
      return;
    }
    if (body.type !== 'data' || typeof body.channel !== 'string' || body.channel.length > 64
      || !Number.isInteger(body.total) || body.total < 1 || body.total > MAX_BYTES / CHUNK
      || !Number.isInteger(body.index) || body.index < 0 || body.index >= body.total
      || typeof body.chunk !== 'string' || body.chunk.length > CHUNK * 2) return;
    if (body.seq < peer.nextReceive) {
      if (peer.delivered.get(body.seq) === body.id) acknowledge(value.pubkey, body.id, body.seq);
      return;
    }
    if (body.seq > peer.nextReceive + 16) return;
    let message = peer.inbox.get(body.seq);
    if (!message) { message = { id: body.id, channel: body.channel, total: body.total, chunks: new Map(), size: 0 }; peer.inbox.set(body.seq, message); }
    if (message.id !== body.id || message.channel !== body.channel || message.total !== body.total) return;
    if (!message.chunks.has(body.index)) {
      const bytes = unb64(body.chunk);
      if (bytes.length > CHUNK || message.size + bytes.length > MAX_BYTES) return;
      message.chunks.set(body.index, bytes); message.size += bytes.length;
    }
    if (message.chunks.size === message.total && !message.complete) {
      const bytes = new Uint8Array(message.size);
      let offset = 0;
      for (let i = 0; i < message.total; i++) { bytes.set(message.chunks.get(i), offset); offset += message.chunks.get(i).length; }
      message.payload = JSON.parse(decoder.decode(bytes)); message.complete = true;
    }
    while (peer.inbox.get(peer.nextReceive)?.complete) {
      const next = peer.inbox.get(peer.nextReceive), channel = channels.get(next.channel);
      if (!channel?.listeners.size) break;
      if (HANDSHAKE_TYPES.has(next.payload?.type)) trace('receive',next.payload.type,'delivered','authenticated-data',{peer:peerId(value.pubkey)});
      for (const fn of channel.listeners) {
        try { Promise.resolve(fn(next.payload, { userId: value.pubkey })).catch(() => emitError('handler-failed', '對局訊息處理失敗。')); }
        catch { emitError('handler-failed', '對局訊息處理失敗。'); }
      }
      peer.delivered.set(peer.nextReceive, next.id);
      if (peer.delivered.size > 128) peer.delivered.delete(peer.delivered.keys().next().value);
      peer.inbox.delete(peer.nextReceive);
      acknowledge(value.pubkey, next.id, peer.nextReceive);
      peer.nextReceive++;
    }
  }
  // Serialize delivery: duplicate relay events must not concurrently dispatch the same turn.
  let receiving = Promise.resolve();
  function receive(value, relay) {
    if (stopped || processing >= 128 || !value || typeof value.content !== 'string' || value.content.length > 32768
      || ![PRESENCE, DATA].includes(value.kind) || typeof value.pubkey !== 'string' || !/^[a-f0-9]{64}$/.test(value.pubkey)
      || !Array.isArray(value.tags) || !value.tags.some(tag => tag[0] === 'x' && tag[1] === topic)
      || !Number.isInteger(value.created_at)) return;
    const ageSeconds = Math.floor(networkClock.now() / 1000) - value.created_at;
    if (Math.abs(ageSeconds) > EVENT_WINDOW_SECONDS) {
      trace('receive',value.kind===PRESENCE?'presence':'data','rejected','timestamp-window',{relay,peer:peerId(value.pubkey),ageSeconds:Math.max(-86400,Math.min(86400,ageSeconds))}); return;
    }
    if (!verifyEvent(value)) { trace('receive','event','rejected','signature-invalid',{relay}); return; }
    processing++;
    receiving = receiving.then(() => value.kind === PRESENCE ? receivePresence(value) : receiveData(value))
      .catch(() => trace('receive','event','rejected','invalid-payload',{relay})).finally(() => { processing--; });
  }
  function connect(url, attempt = 0) {
    if (stopped) return;
    const relay = `r${urls.indexOf(url)+1}`;
    const ws = new WebSocket(url), record = { ws, reconnect: null, subscriptionRetry:null, subscriptionAttempts:0, subscribed:false, publicationReported:false, authAttempts: 0, authEventId: null, acceptedAt: null };
    sockets.set(url, record);
    const subscribeRoom = () => {
      if (stopped || ws.readyState !== 1 || sockets.get(url)!==record) return;
      clearTimeout(record.subscriptionRetry);
      trace('send','subscription','sent','room-filter',{relay,lookbackSeconds:EVENT_WINDOW_SECONDS});
      ws.send(JSON.stringify(['REQ', subscription, { kinds: [PRESENCE, DATA], '#x': [topic], since: Math.floor(networkClock.now() / 1000) - EVENT_WINDOW_SECONDS }]));
      presence().catch(() => emitError('relay-unavailable', '無法發布房間狀態。'));
    };
    ws.onopen = () => {
      if (stopped) { ws.close(); return; }
      trace('local','socket','opened','connected',{relay});
      subscribeRoom();
    };
    ws.onmessage = ({ data }) => {
      try {
        const message = JSON.parse(data);
        if (message[0] === 'EVENT' && message[1] === subscription) receive(message[2],relay);
        if (message[0] === 'EOSE' && message[1] === subscription) {
          record.subscribed = true; record.subscriptionAttempts = 0; clearTimeout(record.subscriptionRetry);
          trace('receive','subscription','accepted','end-of-stored-events',{relay});
          if (['relay-rejected','relay-unavailable','relay-subscription-closed'].includes(lastError?.code)) {
            lastError=null;statusListeners.forEach(fn=>fn({state:'available'}));
          }
        }
        if (message[0] === 'CLOSED' && message[1] === subscription) {
          record.subscribed=false;
          const reason = relayReason(message[2]);
          const retryInMs=Math.min(15000,1000*2**Math.min(record.subscriptionAttempts++,4));
          trace('receive','subscription','rejected',reason,{relay,retryInMs});
          clearTimeout(record.subscriptionRetry);record.subscriptionRetry=setTimeout(subscribeRoom,retryInMs);
          if (![...sockets.values()].some(item=>item.subscribed&&item.ws.readyState===1)) emitError('relay-subscription-closed','中繼關閉了房間接收訂閱，正在重新訂閱。');
        }
        if (message[0] === 'AUTH' && typeof message[1] === 'string' && message[1].length < 1024 && record.authAttempts++ < 3) {
          const proof = finalizeEvent({ kind: 22242, created_at: Math.floor(networkClock.now() / 1000), content: '', tags: [['relay', url], ['challenge', message[1]]] }, self.key);
          record.authEventId = proof.id;
          ws.send(JSON.stringify(['AUTH', proof]));
        }
        if (message[0] === 'OK' && message[2] === true) {
          if (message[1]!==record.authEventId && !record.publicationReported) {
            record.publicationReported=true;trace('receive','publication','accepted','relay-acknowledged',{relay});
          }
          record.acceptedAt = performance.now();
          if (record.subscribed && ['relay-rejected','relay-unavailable','relay-subscription-closed'].includes(lastError?.code)) {
            lastError = null;
            statusListeners.forEach(fn => fn({ state:'available' }));
          }
          if (message[1] === record.authEventId) { record.authEventId = null; subscribeRoom(); }
        }
        if (message[0] === 'OK' && message[2] === false) {
          trace('receive','publication','rejected',relayReason(message[3]),{relay});
          if (![...sockets.values()].some(item => item.acceptedAt!==null && performance.now() - item.acceptedAt < 30000)) emitError('relay-rejected', '中繼暫不接受訊息，正在嘗試其他連線。');
        }
      }
      catch { /* Invalid external relay frames are ignored. */ }
    };
    ws.onerror = () => {};
    ws.onclose = () => {
      clearTimeout(record.subscriptionRetry);record.subscribed=false;
      if (stopped) return;
      trace('local','socket','closed','reconnecting',{relay});
      record.reconnect = setTimeout(() => connect(url, attempt + 1), Math.min(15000, 1000 * 2 ** Math.min(attempt, 4)));
      if (![...sockets.values()].some(item => item.ws.readyState === 1)) emitError('relay-unavailable', '尚未連上任何資料中繼，正在重試。');
    };
  }
  const ready = (async () => {
    networkClock=await createNetworkClock({url:options.timeUrl});
    startedAt=lastStarted=Math.max(Math.floor(networkClock.now()),lastStarted+1);
    trace('local','clock',networkClock.source==='same-origin-http-date'?'synchronized':'fallback',networkClock.reason,{clockOffsetMs:networkClock.offsetMs,roundTripMs:networkClock.roundTripMs});
    const scope = JSON.stringify([options.appId, roomName, options.password || '']);
    topic = hex(await crypto.subtle.digest('SHA-256', encoder.encode(`fangcun-topic-v1:${scope}`)));
    authKey = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', encoder.encode(`fangcun-auth-v1:${scope}`)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    subscription = topic.slice(0, 20);
    if (stopped) return;
    urls.forEach(url => connect(url));
    heartbeat = setInterval(() => presence().catch(() => {}), 4000);
    expiryTimer = setInterval(() => {
      for (const [pub, peer] of peers) if (performance.now() - peer.lastSeen > 16000) removePeer(pub);
    }, 2000);
    retryTimer = setInterval(() => {
      for (const message of pending.values()) {
        if (!message.waitNotified && performance.now() - message.created > 30000) {
          // Discarding an unacknowledged sequence leaves an unrecoverable gap
          // in the receiver's ordered inbox. Warn, but retain it until ACK,
          // an authenticated new peer epoch, or an explicit room exit.
          message.waitNotified=true;
          emitError('delivery-timeout', '訊息尚未獲對手確認；仍保留並重送，可等候或離開本局。');
        }
        if (performance.now() - message.sent > 1500) {
          // A public relay may acknowledge a duplicate event ID without forwarding
          // it again. Re-encrypt/sign each retry, retaining the logical id/seq so
          // the recipient still delivers the action exactly once.
          message.frames.forEach(frame=>publish(encrypted(message.pub,frame)));message.sent=performance.now();
        }
      }
    }, 500);
  })();
  async function send(channel, payload, target) {
    await ready;
    if (stopped) throw new Error('房間已離開。');
    const active = [...peers].filter(([, item]) => item.connected);
    const pub = target || (active.length === 1 ? active[0][0] : null), peer = peers.get(pub);
    if (!peer?.connected) throw new Error('對手尚未連線。');
    const bytes = encoder.encode(JSON.stringify(payload));
    if (bytes.length > MAX_BYTES || pending.size >= 32) throw new Error('對局訊息過大或等待中的訊息太多。');
    const id = uuid(), seq = peer.nextSend++, total = Math.max(1, Math.ceil(bytes.length / CHUNK)), frames = [];
    for (let index = 0; index < total; index++) frames.push({ type: 'data', id, seq, channel, index, total, chunk: b64(bytes.subarray(index * CHUNK, (index + 1) * CHUNK)) });
    return new Promise((resolve, reject) => {
      pending.set(id, { pub, seq, peerNonce: peer.nonce, frames, resolve, reject, created: performance.now(), sent: performance.now() });
      frames.forEach(frame=>publish(encrypted(pub,frame)));
    });
  }
  return {
    getSelf: async () => { await ready; return { userId: self.pub }; },
    now:()=>networkClock?.now()??Date.now(),
    onUserJoin(fn, settings) { return subscribe(joinListeners, fn, settings, () => peers.forEach((peer, pub) => { if (peer.connected) fn({ userId: pub }); })); },
    onUserLeave(fn) { return subscribe(leaveListeners, fn); },
    onError(fn) { errorListeners.add(fn); if (lastError) fn(lastError); return () => errorListeners.delete(fn); },
    onStatus(fn) { statusListeners.add(fn); return () => statusListeners.delete(fn); },
    onDiagnostic(fn, settings) { return subscribe(diagnosticListeners,fn,settings,()=>diagnosticEvents.forEach(item=>fn({...item}))); },
    getPeerDiagnosticId: peerId,
    makeAction(name) {
      if (!channels.has(name)) channels.set(name, { listeners: new Set() });
      return { send: (payload, { target } = {}) => send(name, payload, target),
        onMessage: fn => { channels.get(name).listeners.add(fn); return () => channels.get(name).listeners.delete(fn); } };
    },
    makeUserState(name, initial) {
      if (!states.has(name)) {
        const records = { [self.pub]: structuredClone(initial) };
        for (const [pub, peer] of peers) if (peer.connected && Object.hasOwn(peer.states, name)) records[pub] = peer.states[name];
        states.set(name, { own: structuredClone(initial), records, listeners: new Set() });
      }
      const state = states.get(name);
      return { get: () => structuredClone(state.own), getAll: () => structuredClone(state.records),
        set(value) {
          if (encoder.encode(JSON.stringify(value)).length > 4096) throw new Error('房間公開狀態過大。');
          state.own = structuredClone(value); state.records[self.pub] = state.own; fireState(name);
          return ready.then(() => presence());
        },
        onChange: fn => subscribe(state.listeners, fn) };
    },
    async leave() {
      if (stopped) return;
      await ready.catch(() => {});
      await presence(true).catch(() => {});
      stopped = true;
      clearInterval(heartbeat); clearInterval(expiryTimer); clearInterval(retryTimer);
      for (const record of sockets.values()) { clearTimeout(record.reconnect); clearTimeout(record.subscriptionRetry); record.ws.close(); }
      for (const message of pending.values()) message.reject(new Error('房間已離開。'));
      pending.clear();
      joinListeners.clear(); leaveListeners.clear(); errorListeners.clear(); statusListeners.clear(); diagnosticListeners.clear();
      channels.clear(); states.clear(); peers.clear(); conversationKeys.clear();
    },
  };
}
