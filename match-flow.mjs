// Pure, shared opening election and text-chat validation. No game state or AI.
export const SEATS = Object.freeze(['host', 'guest']);
export const otherSeat = seat => seat === 'host' ? 'guest' : 'host';
export const CHAT_LIMITS = Object.freeze({ characters: 300, retained: 100, perSecond: 2 });
const isSeat = seat => SEATS.includes(seat);
const isPreference = value => ['first', 'second'].includes(value);
const nonceOk = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const idOk = value => typeof value === 'string' && value.length > 0 && value.length <= 128;
const contextOk = c => c && idOk(c.gameId) && idOk(c.protocol) && idOk(c.profile);
async function hash(value) {
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, '0')).join('');
}
export function openingNonce() {
  return [...globalThis.crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, '0')).join('');
}
export function createOpeningState() {
  return { commits: { host: null, guest: null }, reveals: { host: null, guest: null }, own: null, result: null };
}
export async function openingCommitment(context, seat, preference, nonce) {
  if (!contextOk(context) || !isSeat(seat) || !isPreference(preference) || !nonceOk(nonce)) throw new Error('無效的選序資料。');
  return hash(['fangcun-opening-v1', context.protocol, context.profile, context.gameId, seat, preference, nonce]);
}
export function acceptOpeningCommit(state, seat, commitment) {
  if (!isSeat(seat) || !nonceOk(commitment)) return false;
  if (state.commits[seat]) return state.commits[seat] === commitment;
  state.commits[seat] = commitment;
  return true;
}
export async function acceptOpeningReveal(context, state, seat, reveal) {
  if (!isSeat(seat) || !state.commits.host || !state.commits.guest || !reveal || !isPreference(reveal.preference) || !nonceOk(reveal.nonce)) return false;
  const commitment = await openingCommitment(context, seat, reveal.preference, reveal.nonce);
  if (commitment !== state.commits[seat]) return false;
  const old = state.reveals[seat];
  if (old) return old.preference === reveal.preference && old.nonce === reveal.nonce;
  state.reveals[seat] = { preference: reveal.preference, nonce: reveal.nonce };
  return true;
}
export async function openingResult(context, reveals) {
  if (!contextOk(context) || SEATS.some(seat => !isPreference(reveals?.[seat]?.preference) || !nonceOk(reveals?.[seat]?.nonce))) return null;
  const proof = await hash(['fangcun-opening-draw-v1', context.protocol, context.profile, context.gameId,
    ...SEATS.map(seat => [seat, reveals[seat].preference, reveals[seat].nonce])]);
  const agreement = reveals.host.preference !== reveals.guest.preference;
  const whiteSeat = agreement ? (reveals.host.preference === 'first' ? 'host' : 'guest')
    : (parseInt(proof.slice(0, 2), 16) & 1 ? 'guest' : 'host');
  return { whiteSeat, blackSeat: otherSeat(whiteSeat), method: agreement ? 'agreement' : 'draw', proof };
}
export function publicOpening(state) {
  return { commits: { ...state.commits }, reveals: state.commits.host && state.commits.guest
    ? structuredClone(state.reveals) : { host: null, guest: null } };
}
export function createChatState() { return { messages: [], seen: [], received: { host: [], guest: [] }, unread: 0 }; }
export function acceptChat(state, message, { gameId, seat, now = Date.now() }) {
  if (!message || message.gameId !== gameId || !isSeat(seat) || message.seat !== seat || !idOk(message.id)
    || typeof message.text !== 'string' || !message.text.trim() || [...message.text].length > CHAT_LIMITS.characters
    || !Number.isSafeInteger(message.sentAt) || message.sentAt < 0) return false;
  if (state.seen.includes(message.id)) return false;
  const recent = (state.received[seat] || []).filter(at => now - at < 1000);
  if (recent.length >= CHAT_LIMITS.perSecond) return false;
  state.received[seat] = [...recent, now];
  state.seen = [...state.seen, message.id].slice(-500);
  state.messages = [...state.messages, { id: message.id, seat, text: message.text.trim(), sentAt: message.sentAt }].slice(-CHAT_LIMITS.retained);
  return true;
}
