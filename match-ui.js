'use strict';
// Classic script shares the existing native UI's lexical state; protocol logic
// lives in match-flow.mjs and is also tested independently in Node.
let matchFlow = null;
let matchFlowLoad = null;
let orderPreference = 'first';
let chatOpener = null;
async function ensureMatchFlow() {
  matchFlowLoad ||= import(new URL(`./match-flow.mjs?v=${GAME_VERSION}`, location.href).href);
  matchFlow = await matchFlowLoad;
  return matchFlow;
}
const matchSeat = ctx => ctx.host ? 'host' : 'guest';
const openingContext = ctx => ({ protocol: RULES_VERSION, profile: NETWORK_PROFILE, gameId: ctx.gameId });
const playingMatch = ctx => ctx?.matchPhase === 'playing';
function openingPending() { return isOnline() && net?.stage === 'match' && !playingMatch(net); }

function renderMatchExtras() {
  const paired = isOnline() && net?.stage === 'match' && !!net.partnerId;
  for (const button of document.querySelectorAll('[data-open-chat]')) {
    button.hidden = !paired;
    button.textContent = `聊天${net?.chat?.unread ? `（${net.chat.unread}）` : ''}`;
  }
  if (openingPending()) {
    $('#phaseLabel').textContent = '開局準備・雙方選先後手';
    $('#turnTitle').textContent = '選先手或後手，確認後才開局';
    $('#actorBadge').textContent = '尚未分配黑白';
    $('#turnSummary').textContent = '雙方核對選序後，先手拿白棋';
    $('#confirmTurn').disabled = true;
    $('#confirmTurn').textContent = '選序尚未完成';
    $('#boardTask').textContent = '開局選序中，棋盤尚未開放。交戰傷害仍同時結算。';
    $('#instructionLine').textContent = connectionMessage;
    if (paired && net.ready && !$('#openingDialog').open && !$('#chatDialog').open) $('#openingDialog').showModal();
    const mine = net.opening?.own;
    const peer = net.opening?.commits[matchFlow.otherSeat(matchSeat(net))];
    $('#openingStatus').textContent = !net.ready ? connectionMessage : mine
      ? peer ? '雙方已鎖定，正在揭露並核對選序結果。' : '你的選擇已鎖定，等待對手確認；尚未公開選擇。'
      : '各選先手或後手；選擇相同時，由雙方隨機值共同抽籤。';
    $('#openingConfirm').disabled = !!mine || !net.ready || !!net.openingBusy;
    for (const button of document.querySelectorAll('[data-order-preference]')) {
      button.disabled = !!mine || !!net.openingBusy;
      button.setAttribute('aria-pressed', String(button.dataset.orderPreference === (mine?.preference || orderPreference)));
    }
  } else if ($('#openingDialog').open) $('#openingDialog').close();
  renderChat();
  renderPublicRisk();
}

function showPlayingStatus(ctx) {
  onlineStatus(`選序已核對：你是${sideName(ctx.color)}，白方第1輪先佈陣；之後逐輪交換先手。`, true);
  if ($('#openingDialog').open) $('#openingDialog').close();
  if ($('#onlineLobby').open) $('#onlineLobby').close();
  render(); persistSession();
}

async function chooseOpening() {
  const ctx = net, generation = onlineGeneration;
  if (!openingPending() || !ctx.ready || ctx.opening.own || ctx.openingBusy) return;
  ctx.openingBusy = true; renderMatchExtras();
  try {
    const own = { preference: orderPreference, nonce: matchFlow.openingNonce() };
    const commitment = await matchFlow.openingCommitment(openingContext(ctx), matchSeat(ctx), own.preference, own.nonce);
    if (net !== ctx || generation !== onlineGeneration) return;
    ctx.opening.own = own;
    matchFlow.acceptOpeningCommit(ctx.opening, matchSeat(ctx), commitment);
    persistSession(); // Keep the nonce before sending, so a reload never rerolls.
    await advanceOpening(ctx);
  } finally { if (net === ctx) { ctx.openingBusy = false; renderMatchExtras(); } }
}

async function mergeOpening(ctx, value) {
  if (!value || !value.commits || !value.reveals) return false;
  const ownSeat = matchSeat(ctx);
  if (value.commits[ownSeat] != null) {
    if (!ctx.opening.own) return false; // Never accept a peer-invented local choice.
    const own = ctx.opening.own;
    if (value.commits[ownSeat] !== await matchFlow.openingCommitment(openingContext(ctx), ownSeat, own.preference, own.nonce) || net !== ctx) return false;
  }
  for (const seat of matchFlow.SEATS) if (value.commits[seat] != null && !matchFlow.acceptOpeningCommit(ctx.opening, seat, value.commits[seat])) return false;
  for (const seat of matchFlow.SEATS) if (value.reveals[seat] != null) {
    if (!await matchFlow.acceptOpeningReveal(openingContext(ctx), ctx.opening, seat, value.reveals[seat])) return false;
    if (net !== ctx) return false;
  }
  return true;
}

async function advanceOpening(ctx) {
  if (net !== ctx || !ctx.ready || ctx.failed || playingMatch(ctx)) return;
  const opening = ctx.opening, seat = matchSeat(ctx), peer = matchFlow.otherSeat(seat);
  if (opening.own && !ctx.commitSent) {
    ctx.commitSent = true;
    ctx.send({ type: 'opening-commit', gameId: ctx.gameId, commitment: opening.commits[seat] }, { target: ctx.partnerId });
  }
  if (opening.own && opening.commits[peer]) {
    if (!await matchFlow.acceptOpeningReveal(openingContext(ctx), opening, seat, opening.own) || net !== ctx) return;
    ctx.matchPhase = 'revealing-order';
    if (!ctx.revealSent) {
      ctx.revealSent = true;
      ctx.send({ type: 'opening-reveal', gameId: ctx.gameId, reveal: opening.own }, { target: ctx.partnerId });
    }
  }
  const result = await matchFlow.openingResult(openingContext(ctx), opening.reveals);
  if (net !== ctx || playingMatch(ctx)) return;
  if (result) {
    opening.result = result;
    ctx.color = result.whiteSeat === seat ? 'white' : 'black';
    if (ctx.host && !ctx.resultSent) {
      ctx.resultSent = true;
      ctx.matchPhase = 'starting';
      ctx.send({ type: 'opening-result', gameId: ctx.gameId, result }, { target: ctx.partnerId });
    }
  }
  persistSession(); renderMatchExtras();
}

async function receiveOpening(message, sender) {
  const ctx = net;
  if (!ctx || sender !== ctx.partnerId || message.gameId !== ctx.gameId) return;
  const seat = matchFlow.otherSeat(matchSeat(ctx));
  if (message.type === 'opening-commit') {
    if (!matchFlow.acceptOpeningCommit(ctx.opening, seat, message.commitment)) return;
    // Repeated packets only prompt another transcript response; they never reroll.
    if (playingMatch(ctx)) return;
    await advanceOpening(ctx); return;
  }
  if (message.type === 'opening-reveal') {
    if (!await matchFlow.acceptOpeningReveal(openingContext(ctx), ctx.opening, seat, message.reveal) || net !== ctx) return;
    if (!playingMatch(ctx)) await advanceOpening(ctx);
    return;
  }
  const result = await matchFlow.openingResult(openingContext(ctx), ctx.opening.reveals);
  if (net !== ctx || !result) return;
  if (message.type === 'opening-result' && !ctx.host) {
    if (JSON.stringify(message.result) !== JSON.stringify(result)) {
      onlineStatus('選序結果核對失敗，未開始；可離開重新配對。', false, 'failed'); return;
    }
    ctx.opening.result = result;
    ctx.color = result.whiteSeat === 'guest' ? 'white' : 'black';
    if (!playingMatch(ctx)) ctx.matchPhase = 'starting';
    ctx.send({ type: 'opening-ack', gameId: ctx.gameId, proof: result.proof }, { target: sender });
  } else if (message.type === 'opening-ack' && ctx.host && message.proof === result.proof) {
    ctx.opening.result = result;
    ctx.color = result.whiteSeat === 'host' ? 'white' : 'black';
    ctx.matchPhase = 'playing';
    ctx.send({ type: 'opening-start', gameId: ctx.gameId, proof: result.proof, state: Rules.publicSnapshot(G) }, { target: sender });
    showPlayingStatus(ctx);
  } else if (message.type === 'opening-start' && !ctx.host && message.proof === result.proof) {
    if (playingMatch(ctx)) return;
    if (!onlineHelpers.validPublicState(message.state, Rules.CONFIG) || message.state.gameId !== ctx.gameId) return;
    ctx.opening.result = result;
    ctx.color = result.whiteSeat === 'guest' ? 'white' : 'black';
    ctx.matchPhase = 'playing';
    if (!acceptPublicState(message.state)) { ctx.matchPhase = 'starting'; return; }
    showPlayingStatus(ctx);
  }
  persistSession(); renderMatchExtras();
}

function renderChat() {
  const ctx = net, list = $('#chatMessages');
  if (!list) return;
  const signature = (ctx?.chat?.messages || []).map(m => m.id).join('|');
  if (list.dataset.signature !== signature) {
    list.replaceChildren(); list.dataset.signature = signature;
    for (const message of ctx?.chat?.messages || []) {
      const item = document.createElement('li'), who = document.createElement('b'), content = document.createElement('p');
      who.textContent = message.seat === matchSeat(ctx) ? '你' : '對手';
      content.textContent = message.text; item.append(who, content); list.append(item);
    }
    list.scrollTop = list.scrollHeight;
  }
  $('#chatSend').disabled = !ctx?.ready || !ctx?.partnerId || ctx?.stage !== 'match';
  $('#chatInput').disabled = $('#chatSend').disabled;
}

async function sendChat() {
  const ctx = net;
  if (!ctx?.ready || !ctx.partnerId || ctx.stage !== 'match') return;
  const text = $('#chatInput').value.trim();
  const message = { type: 'chat', gameId: ctx.gameId, id: randomId(), seat: matchSeat(ctx), text, sentAt: Date.now() };
  if (!matchFlow.acceptChat(ctx.chat, message, { gameId: ctx.gameId, seat: matchSeat(ctx) })) {
    $('#chatStatus').textContent = '請輸入1–300字，每秒最多2則訊息。'; return;
  }
  $('#chatInput').value = ''; $('#chatStatus').textContent = '正在送出…';
  renderChat(); persistSession();
  try {
    await ctx.send(message, { target: ctx.partnerId });
    if (net === ctx) $('#chatStatus').textContent = '已送出（不代表已讀）。';
  } catch { if (net === ctx) $('#chatStatus').textContent = '傳送尚未確認，中繼會重試；請勿重複送出。'; }
}

function receiveChat(message, sender) {
  const ctx = net;
  if (!ctx || sender !== ctx.partnerId) return;
  if (!matchFlow.acceptChat(ctx.chat, message, { gameId: ctx.gameId, seat: matchFlow.otherSeat(matchSeat(ctx)) })) return;
  if (!$('#chatDialog').open) ctx.chat.unread = Math.min(99, ctx.chat.unread + 1);
  renderMatchExtras(); persistSession();
}

function renderPublicRisk() {
  const panel = $('#publicRisk');
  if (!panel) return;
  panel.replaceChildren();
  if (!canAct() || !draft.move || !draft.skill || !draft.skillChosen) { panel.hidden = true; return; }
  const view = projectedState(), side = currentSide(), skill = draft.skill;
  if (!Rules.canUseSkill(view, side, skill)) { panel.hidden = true; return; }
  const snapshot = Rules.combatSnapshot(view, { [side]: skill });
  const target = Rules.unitById(view, skill.targetId || skill.actorId);
  const healing = snapshot.healing.find(x => x.targetId === target.id)?.amount || 0;
  const damage = snapshot.damage.get(target.id) || 0;
  panel.hidden = false;
  panel.textContent = `條件估算：${Rules.coord(target)} HP ${target.hp}＋治療 ${healing}−傷害 ${damage}＝${Math.max(0,target.hp+healing-damage)}。僅依目前公開盤面與你的技能，假設對手不放技能；對手後續佈陣／暗招可能改變結果，不保證死活。`;
}

function renderTurningPoints() {
  const container = $('#resultTurningPoints');
  container.replaceChildren();
  const history = G?.roundHistory || [];
  const score = r => Math.abs((r.morale.white.final-r.morale.black.final)-(r.morale.white.start-r.morale.black.start));
  const selected = [...history].sort((a,b)=>score(b)-score(a)||a.round-b.round).slice(0,2);
  for (const entry of selected) {
    const details = document.createElement('details'), title = document.createElement('summary');
    title.textContent = `轉折第 ${entry.round} 輪：白 ${entry.morale.white.start}→${entry.morale.white.final}／黑 ${entry.morale.black.start}→${entry.morale.black.final}`;
    details.append(title);
    for (const r of history.filter(x=>Math.abs(x.round-entry.round)<=1)) {
      const line = document.createElement('p');
      line.textContent = `第 ${r.round} 輪：` + Rules.SIDES.map(side => `${sideName(side)} ${moveWithCoordinate(r.moves?.[side])}；技能費 ${r.morale[side].skill}、擊殺 +${r.morale[side].kills}、陣亡 ${r.morale[side].losses}、包圍 +${r.morale[side].surround}、撤回 ${r.morale[side].withdrawal}`).join('／');
      details.append(line);
      const changes = document.createElement('p');
      changes.textContent = `陣亡：${r.deaths.map(u=>`${sideName(u.owner)}${u.coord}${unitTypeName(u.type)}`).join('、')||'無'}。` + (r.hp || []).filter(u=>u.before!==u.after || u.before!==u.healed).map(u=>`${sideName(u.owner)}${u.coord} HP ${u.before}→治療後${u.healed}→交戰後${u.after}`).join('；');
      details.append(changes);
    }
    container.append(details);
  }
  const hint = document.createElement('p');
  hint.textContent = selected.length ? '以上依已發生的士氣差變化排序，不代表最佳或最差手。下一局你想改哪次部署、撤回或技能？可展開前後輪比較。' : '本局沒有已結算的回合紀錄。';
  container.append(hint);
}

document.addEventListener('click', event => {
  const button = event.target.closest('button'); if (!button) return;
  if (button.dataset.orderPreference && !net?.opening?.own) { orderPreference = button.dataset.orderPreference; renderMatchExtras(); }
  if (button.id === 'openingConfirm') chooseOpening().catch(()=>onlineStatus('選序未完成，未開始棋局；可重新連線恢復。',false,'failed'));
  if (button.hasAttribute('data-open-chat') && net?.partnerId) {
    chatOpener = button;
    net.chat.unread = 0; $('#chatDialog').showModal(); renderMatchExtras(); $('#chatInput').focus(); persistSession();
  }
  if (button.id === 'closeChat') $('#chatDialog').close();
});
document.addEventListener('DOMContentLoaded', () => {
  $('#chatForm').addEventListener('submit', event => { event.preventDefault(); sendChat(); });
  $('#openingDialog').addEventListener('cancel', event => { event.preventDefault(); openOnlineLobby(); });
  $('#chatDialog').addEventListener('close', () => { renderMatchExtras(); (chatOpener?.isConnected ? chatOpener : openingPending() ? $('#openingChat') : $('#chatButton')).focus({preventScroll:true}); });
});
