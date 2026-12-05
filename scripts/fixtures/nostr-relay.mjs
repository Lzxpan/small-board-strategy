import { WebSocketServer } from 'ws';
import { verifyEvent } from '../../vendor/nostr-crypto.mjs';

const matches = (event, filter) => Object.entries(filter).every(([key, value]) => {
  if (key === 'since') return event.created_at >= value;
  if (key === 'kinds') return value.includes(event.kind);
  if (key.startsWith('#')) return event.tags.some(tag => tag[0] === key.slice(1) && value.includes(tag[1]));
  return true;
});

export async function createLocalRelay(transform = event => [event], { requireAuth = false } = {}) {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' });
  await new Promise(resolve => server.once('listening', resolve));
  const clients = new Map(), published = [], acceptedIds = new Set();
  let duplicateCount = 0;
  let mutedPresencePub = null;
  let authCount = 0, rejectRemaining = 0, closeRemaining = 0, closedSubscriptions = 0, dropDataRemaining=0, droppedDataCount=0, closeReason = 'rate-limited: retry subscription';
  const url = `ws://127.0.0.1:${server.address().port}`;
  const broadcast = event => {
    for (const [socket, subscriptions] of clients) for (const [id, filters] of subscriptions) {
      if (socket.readyState === 1 && filters.some(filter => matches(event, filter))) socket.send(JSON.stringify(['EVENT', id, event]));
    }
  };
  server.on('connection', socket => {
    const subscriptions = new Map(); clients.set(socket, subscriptions);
    const challenge = crypto.randomUUID();
    let authorized = !requireAuth;
    if (requireAuth) socket.send(JSON.stringify(['AUTH', challenge]));
    socket.on('close', () => clients.delete(socket));
    socket.on('message', raw => {
      const [type, id, ...filters] = JSON.parse(raw.toString());
      if (type === 'AUTH') {
        authorized = id.kind === 22242 && id.tags.some(tag => tag[0] === 'relay' && tag[1] === url)
          && id.tags.some(tag => tag[0] === 'challenge' && tag[1] === challenge) && verifyEvent(id);
        if (authorized) authCount++;
        socket.send(JSON.stringify(['OK', id.id, authorized, '']));
        return;
      }
      if (!authorized) {
        if (type === 'REQ') socket.send(JSON.stringify(['CLOSED', id, 'auth-required']));
        if (type === 'EVENT') socket.send(JSON.stringify(['OK', id.id, false, 'auth-required']));
        return;
      }
      if (type === 'REQ') {
        if (closeRemaining > 0) { closeRemaining--; closedSubscriptions++; socket.send(JSON.stringify(['CLOSED', id, closeReason])); return; }
        subscriptions.set(id, filters); socket.send(JSON.stringify(['EOSE', id]));
      }
      if (type === 'CLOSE') subscriptions.delete(id);
      if (type === 'EVENT') {
        if (rejectRemaining > 0) { rejectRemaining--; socket.send(JSON.stringify(['OK', id.id, false, 'rate-limited: test busy'])); return; }
        if (acceptedIds.has(id.id)) { duplicateCount++; socket.send(JSON.stringify(['OK', id.id, true, 'duplicate: already have this event'])); return; }
        acceptedIds.add(id.id);
        published.push(id);
        socket.send(JSON.stringify(['OK', id.id, true, '']));
        if(id.kind===20015&&dropDataRemaining>0){dropDataRemaining--;droppedDataCount++;return;}
        // Isolated heartbeat-loss test: still deliver the later signed leave.
        if(id.kind===20014&&id.pubkey===mutedPresencePub&&!JSON.parse(JSON.parse(id.content).body).leaving)return;
        transform(id).forEach(broadcast);
      }
    });
  });
  return { url, published, broadcast, disconnectClients(){ for (const socket of clients.keys()) socket.terminate(); }, get authCount() { return authCount; },get duplicateCount(){return duplicateCount;},
    mutePresenceFrom(pub){mutedPresencePub=pub;},
    dropNextData(count=1){dropDataRemaining=count;},get droppedDataCount(){return droppedDataCount;},
    get closedSubscriptions() { return closedSubscriptions; },
    closeNextSubscription(count = 1, reason = 'rate-limited: retry subscription') { closeRemaining = count; closeReason = reason; },
    rejectNext(count = 1) { rejectRemaining = count; },
    async close() { for (const socket of clients.keys()) socket.terminate(); await new Promise(resolve => server.close(resolve)); } };
}
