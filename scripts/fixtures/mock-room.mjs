// Only injected by the development browser runner. Never imported by the game.
let ephemeralUser = null;
export function joinRoom(options, roomName) {
  const relayUrl = globalThis.__fangcunTestRelay;
  if (!relayUrl) throw new Error('test relay missing');
  let userId;
  if (options.identity === 'none') userId = ephemeralUser ||= crypto.randomUUID();
  else {
    userId = localStorage.getItem('test-persistent-user') || crypto.randomUUID();
    localStorage.setItem('test-persistent-user', userId);
  }
  const socket = new WebSocket(relayUrl);
  const listeners = { join: [], leave: [], message: [] }, states = new Map(), users = new Set();
  let readyResolve, closed = false;
  const ready = new Promise(resolve => { readyResolve = resolve; });
  const send = payload => { if (!closed && socket.readyState === 1) socket.send(JSON.stringify(payload)); };
  socket.onopen = () => send({ type: 'test-join', room: roomName, password: options.password || '', userId, blockHello: !!globalThis.__fangcunBlockHello });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.type === 'test-users') {
      const next = new Set(message.users.filter(id => id !== userId));
      for (const id of next) if (!users.has(id)) { users.add(id); listeners.join.forEach(fn => fn({ userId: id })); }
      for (const id of users) if (!next.has(id)) { users.delete(id); listeners.leave.forEach(fn => fn({ userId: id })); }
      for (const [name, records] of Object.entries(message.states)) {
        const state = states.get(name);
        if (state) { state.records = records; state.listeners.forEach(fn => fn()); }
      }
      readyResolve();
    } else if (message.type === 'test-state') {
      const state = states.get(message.name);
      if (state) { state.records = message.records; state.listeners.forEach(fn => fn()); }
    } else if (message.type === 'test-message') listeners.message.forEach(fn => fn(message.data, { userId: message.sender }));
  };
  return {
    getSelf: async () => { await ready; return { userId }; },
    onUserJoin(fn, settings) { listeners.join.push(fn); if (settings?.replay) users.forEach(id => fn({ userId: id })); },
    onUserLeave(fn) { listeners.leave.push(fn); },
    onError() {},
    makeAction() {
      return {
        send: async (data, { target } = {}) => send({ type: 'test-message', data, target }),
        onMessage: fn => listeners.message.push(fn),
      };
    },
    makeUserState(name, initial) {
      const state = { records: { [userId]: initial }, listeners: [] };
      states.set(name, state);
      return {
        get: () => state.records[userId],
        getAll: () => structuredClone(state.records),
        set(value) { state.records[userId] = value; state.listeners.slice().forEach(fn => fn()); send({ type: 'test-state', name, value }); },
        onChange(fn) { state.listeners.push(fn); return () => { state.listeners = state.listeners.filter(item => item !== fn); }; },
      };
    },
    leave() { closed = true; socket.close(); return Promise.resolve(); },
  };
}
