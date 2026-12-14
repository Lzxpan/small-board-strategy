'use strict';
// Classic script shares the existing native UI's lexical state; protocol logic
// lives in match-flow.mjs and is also tested independently in Node.
let matchFlow = null;
let matchFlowLoad = null;
let orderPreference = 'first';
let chatOpener = null;
let battleOpener = null;

function openBattleDrawer(tab = 'preview') {
  const dialog = $('#battleDrawer');
  if (!dialog.open) {
    const active = document.activeElement;
    battleOpener = active?.id ? `#${active.id}` : active?.classList.contains('cell') ? `.cell[data-x="${active.dataset.x}"][data-y="${active.dataset.y}"]` : '#inspectTurn';
  }
  dialog.querySelectorAll('[data-battle-pane]').forEach(pane => { pane.hidden = pane.dataset.battlePane !== tab; });
  dialog.querySelectorAll('[data-battle-tab]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.battleTab === tab)));
  if (tab === 'preview') dialog.querySelectorAll('#publicRisk details').forEach(details => { details.open = true; });
  if (tab === 'history') {
    $('#roundDetails').open = false;
    $('#battleDetails').open = true;
    BattleReports.showCurrent(G);
  }
  if (!dialog.open) { dialog.showModal(); $('#battleDrawerTitle').focus({preventScroll:true}); }
}

function renderCompactInfo() {
  const row = previewFocus(turnPreview), inspected = Rules.unitById(G, inspectedUnitId);
  $('#compactRisk').textContent = row ? '展開攻擊來源與氣位' : Rules.onBoard(inspected) ? `${Rules.coord(inspected)}棋群與氣位` : G.done?'末盤與戰報':'展開戰鬥明細';
}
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
  renderCompactInfo();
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
    if (!onlineHelpers.validPublicState(message.state, publicStateConfig()) || message.state.gameId !== ctx.gameId || !await verifyWeatherSnapshot(message.state,ctx) || net!==ctx) return;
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

function previewFocus(preview) {
  if(!preview)return null;
  const chosen=inspectedUnitId || draft.skill?.targetId || draft.skill?.actorId || preview.deployedId;
  return preview.units.find(unit=>unit.id===chosen)
    ||preview.units.find(unit=>unit.owner===preview.side&&unit.expectedHp===0)
    ||preview.units.find(unit=>unit.owner===preview.side)
    ||preview.units[0]||null;
}

function renderPublicRisk() {
  const panel = $('#publicRisk');
  if (!panel) return;
  const expanded=panel.querySelector('details')?.open||false;
  panel.replaceChildren();
  const preview=canAct()?turnPreview:null,row=previewFocus(preview);
  if(!row){panel.hidden=true;return;}
  panel.hidden = false;
  const add=(parent,tag,text,className)=>{const node=document.createElement(tag);node.textContent=text;if(className)node.className=className;parent.append(node);return node;};
  const title=add(panel,'h3','本手條件預估');title.id='publicRiskTitle';
  const summary=add(panel,'p',`條件估算：${factionLabel(row.owner)} ${row.coord}${unitTypeName(row.type)} HP ${row.hp}＋治療 ${row.healing}−傷害 ${row.damage}＝${row.expectedHp}${row.expectedHp===0?'（此假設下預估陣亡）':''}。`,'risk-summary');
  summary.dataset.hint='damage';
  summary.setAttribute('role','status');
  if(row.damageBefore!==null&&row.damageBefore!==row.damage)add(panel,'p',`同一己方技能選擇：佈陣前來傷 ${row.damageBefore} → 本手預估 ${row.damage}。`,'risk-change').dataset.hint='damage';
  if(Rules.weatherEnabled(G))add(panel,'p',`本輪天時：${sideName(row.owner)}攻擊 ${row.weather>=0?'+':''}${row.weather}；兵種基攻 ${row.baseAttack}，支援、氣、技能、士氣另計，總攻擊最低1。`,'risk-weather');
  const air=row.liberties,points=air.map(point=>`${point.coord}${point.legal?'（可接氣）':'（目前不可部署）'}`);
  add(panel,'p',`${air.length===1?'只剩最後一氣':`${air.length} 氣`}：${air.length===1?points[0]:air.length?air.slice(0,3).map(point=>point.coord).join('、')+(air.length>3?`等 ${air.length} 氣，詳見展開`:''):'目前沒有接氣空格'}。`,'risk-liberties').dataset.hint='liberty';
  const lost=preview.units.filter(unit=>unit.owner===preview.side&&unit.expectedHp===0);
  if(lost.length)add(panel,'p',`此假設下己方預估陣亡：${lost.map(unit=>unit.coord).join('、')}。`,'risk-danger').dataset.hint='damage';
  const details=add(panel,'details','');details.open=expanded;
  add(details,'summary','查看攻擊來源與包圍條件');
  const list=add(details,'ul','');list.dataset.hint='damage';
  const incoming=row.sources.filter(s=>s.share>0);
  if(!incoming.length)add(list,'li','沒有正值攻擊份額，預估傷害 '+row.damage+'。');
  for(const source of incoming){add(list,'li',`${factionLabel(source.owner)} ${source.coord}${unitTypeName(source.type)}：分配 ${source.share} 攻擊份額（不是目標實扣HP）。`);if(source.attack){const a=source.attack;add(list,'li',`來源總攻：基攻 ${a.base}＋天時 ${a.weather}＋支援 ${a.support}＋氣 ${a.air}＋技能 ${a.skill}＋士氣 ${a.morale}，最低1後 ${a.total}，再分火。`);}}
  add(details,'p',`來襲份額 ${row.sources.reduce((sum,source)=>sum+source.share,0)}＋夾擊合計 ${row.flankBonus}＝${row.incoming}；防禦 ${row.defense}＋架盾 ${row.skillDefense}，只扣一次。正值來襲至少造成 1 傷害，零來襲不扣血。`).dataset.hint='damage';
  const outgoing=[];
  for(const target of preview.units){
    const source=target.sources.find(s=>s.id===row.id&&s.share>0);
    if(source)outgoing.push(`${row.coord} → ${target.coord}${unitTypeName(target.type)}　分配 ${source.share}，目標來襲合計 ${target.incoming}，實扣 ${target.hp+target.healing-target.expectedHp} HP`);
  }
  add(details,'h4',row.coord+' 攻擊去向');
  const paths=add(details,'ul','');paths.dataset.hint='outgoing';
  for(const text of outgoing.length?outgoing:['這枚棋未分配正值攻擊份額。'])add(paths,'li',text);
  const events=(preview.formationEvents||[]).filter(e=>e.side===preview.side);
  if(events.length){
    add(details,'h4','我方棋形預估');
    for(const event of events){
      const reason=event.reason==='predicted-death'?'同輪陣亡，只計擊殺':event.reason==='already-scored'?'已計分':
        event.award<event.value?'達每輪上限':Chronicle.formationCause(event);
      add(details,'p',`${event.coord} ${Rules.formationNames[event.kind]} +${event.award} · ${reason}`);
    }
  }
  if(points.length)add(details,'p',`現有氣位：${points.join('、')}；可部署判定依目前棋面。`).dataset.hint='liberty';
  const rules=Rules.settingsFor(G),surround=row.surround,scorer=other(row.owner);
  let scoreText='';
  if(surround?.reason==='predicted-death')scoreText='本分支預估陣亡：只計擊殺，不計該棋包圍分。';
  else if(surround?.reason==='already-scored'||row.surroundScored)scoreText='這枚棋已計過包圍分，本分支包圍 +0。';
  else if(surround?.reason==='cap')scoreText=`${sideName(surround.side)}本輪預估已達包圍上限 +${surround.cap}，這枚棋本分支 +0。`;
  else if(surround)scoreText=`${sideName(surround.side)}本分支預估包圍 +${surround.award}；${rules.surroundBeforeCombat?'依本局包圍規則記帳':'該棋須戰後仍存活且未計過分'}。`;
  else scoreText=`若最後一氣被封、正交接敵且尚未計分，${rules.surroundBeforeCombat?'依本局包圍規則記帳':'戰後仍存活才可計包圍分'}。`;
  add(surround||air.length<=1?panel:details,'p',scoreText,'risk-surround').dataset.hint='liberty';
  const stats=rules.units[row.type];
  add(details,'p',`包圍每枚累計 +${rules.surroundMoralePerUnit}，已逼氣只補差額。棋形每方每輪最多 +${rules.surroundMoraleCap}。擊殺此棋：${sideName(scorer)} +${stats.moraleOnKill||8}、${sideName(row.owner)} −${stats.moraleOnDeath}。`).dataset.hint='liberty';
  for(const e of preview.formationEvents||[])if(e.award>0)
    add(details,'p',Chronicle.formationText(e,preview.units)+' +'+e.award);
  add(details,'p',`本分支預估包圍收入：白 +${preview.surroundIncome.white}／黑 +${preview.surroundIncome.black}；實得分以正式結算為準。`).dataset.hint='liberty';
  const assumption=add(panel,'small',`${draft.skillStage?'己方技能未選完，暫按不施放。':''}${preview.opponentConfirmed?'已納入對手公開佈陣；':'依目前公開佈陣；'}假設對手不放技能。${preview.opponentConfirmed?'對手暗招仍可能':'對手後續佈陣／暗招可能'}改變死活與得分。`);
  assumption.id='publicRiskAssumption';panel.setAttribute('aria-describedby',assumption.id);
}

function renderTurningPoints() { renderDecisionTurningPoints(); }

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
