'use strict';

const Rules = window.FangcunRules;
const $ = selector => document.querySelector(selector);
const boardEl = $('#board');
const GAME_VERSION = Rules.CONFIG.gameVersion;
const RULES_VERSION = Rules.CONFIG.networkVersion;
let NETWORK_PROFILE = (() => {
  const requested=new URLSearchParams(location.search).get('profile') || localStorage.getItem('fangcun.rulesProfile');
  return Rules.CONFIG.onlineProfiles.includes(requested) ? requested : Rules.CONFIG.dice.profileId;
})();
const ROOM_PROTOCOL = 2;
let MATCH_VERSION = `${RULES_VERSION}/${NETWORK_PROFILE}/room-${ROOM_PROTOCOL}`;
const ONLINE_APP_ID = 'org.lzxpan.small-board-strategy';
const ROOM_WAIT_MS = 90000, HANDSHAKE_WAIT_MS = 60000;
const other = Rules.other;
let G = null;
let net = null;
let draft = emptyDraft();
let roundSecrets = { white: null, black: null };
let aiTimer = null;
let aiTimerKey = null;
let aiRunKeys = new Set();
let transportLoad = null;
let onlineModuleLoad = null;
let onlineHelpers = null;
let turnProvider = null;
let turnstileLoad = null;
let cancelConnectionCheck = null;
let onlineGeneration = 0;
let onlineStartBusy = false;
let onlineCleanup = Promise.resolve();
let busy = false;
let resolving = false;
let inspectedUnitId = null;
let turnPreview = null;
let skillNotice = '';
let placementFeedback = null;
let roundFlow = [];
let lastSubmitted = null;
let resultDismissed = false;
let choicePanels = { move: false, skill: false };
let boardFocus = { x: 3, y: 3 };
let connectionPhase = 'idle';
let connectionMessage = '選擇配對方式。';
let connectionTrace = [];
let diagnosticId = randomId().slice(0, 8);
let connectionStarted = performance.now();
let connectionStartedAtUtc = new Date().toISOString();
let connectionEvents = [];
const HANDSHAKE_DIAGNOSTIC_TYPES = new Set(['hello','welcome','host-presence','version-mismatch']);

function emptyDraft() {
  return { move: null, selection: 'deploy', unitType: 'shield', unitId: null, skillChosen: true, skill: null, skillStage: null, skillType: null, actorId: null };
}

function draftInterruptionNotice(interrupted, label) {
  if (interrupted) return `${label}已變更，尚未完成的技能選擇已取消，本手回到不施放；可重新選技。`;
  return skillNotice.includes('尚未完成的技能選擇已取消') ? skillNotice : '';
}

function randomId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
}

function randomInviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map(value => alphabet[value % alphabet.length]).join('');
}

function sideName(side) { return side === 'white' ? '白方' : '黑方'; }
function sideGlyph(side) { return side === 'white' ? '白' : '黑'; }
function currentSide(state = G) { return state?.order[state.turnIndex] || 'white'; }
function isOnline() { return G?.matchMode === 'online'; }
// A seat belongs to the viewer even during the opponent's turn.
function viewerSide() { return isOnline() ? net?.color || null : 'white'; }
function factionLabel(owner) {
  const player = viewerSide();
  return (player ? (owner === player ? '我方・' : '敵方・') : '') + sideName(owner);
}

// Identify the deployment from the public turn, including after a reload.
// A replacement on the same square must never inherit the highlight.
function lastOpponentPlacement() {
  const viewer = viewerSide();
  if (!viewer) return null;
  const opponent = other(viewer);
  const current = G.confirmations[opponent];
  const move = current ? current.move : G.lastSettlement?.moves?.[opponent];
  const round = current ? G.round : G.lastSettlement?.round;
  if (move?.kind !== 'deploy') return null;
  const u = Rules.boardUnitAt(G, move.x, move.y);
  return u?.owner === opponent && u.enteredRound === round ? { unitId:u.id, round, coordinate:Rules.coord(u) } : null;
}
function isComputer(side) { return G?.matchMode === 'vs-ai' && side === 'black'; }
function playerName(side) {
  if (isOnline()) return side === net?.color ? `你（${sideName(side)}）` : `對手（${sideName(side)}）`;
  return isComputer(side) ? '電腦（黑方）' : '你（白方）';
}
function canAct(side = currentSide()) {
  if (G?.done || G?.phase !== 'turn' || !Rules.weatherReady(G) || currentSide() !== side || busy) return false;
  if (isComputer(side)) return false;
  if (!isOnline()) return side === 'white';
  return !!net && net.stage === 'match' && net.ready && playingMatch(net) && !!net.partnerId && !net.outbox && side === net.color;
}

function startGame(mode = 'vs-ai', gameId = null, difficulty = null, stage = null, trial = false) {
  const selectedDifficulty=normalizeAiDifficulty(difficulty||G?.aiDifficulty||localStorage.getItem('fangcun.aiDifficulty'));
  cancelAiSearch();
  cancelPresentations();
  if (aiTimer) clearTimeout(aiTimer);
  aiTimer = null;
  aiTimerKey = null;
  aiRunKeys = new Set();
  const matchMode = Rules.normalizeMode(mode);
  $('#matchMode').value = matchMode;
  G = Rules.createState({ mode: matchMode, gameId:gameId || (matchMode==='vs-ai'?randomId():null), profile:NETWORK_PROFILE });
  G.aiDifficulty=selectedDifficulty;
  if(stage)Jianghu.setup(G,book,stage,trial);
  if(matchMode==='online')sessionStorage.removeItem('fangcun.local-game.v1');
  if(!stage&&matchMode==='vs-ai')localStorage.setItem('fangcun.aiDifficulty',selectedDifficulty);
  inspectedUnitId = null;
  skillNotice = '';
  placementFeedback = null;
  roundFlow = [];
  resolving = false;
  lastSubmitted = null;
  resultDismissed = false;
  choicePanels = { move: false, skill: false };
  G.log.unshift(`第 01 輪 · 對局開始，白方先手。`);
  draft = emptyDraft();
  roundSecrets = { white: null, black: null };
  if (!trial) localStorage.setItem('fangcun.matchMode', matchMode);
  if(!stage)localStorage.setItem('fangcun.rulesProfile', NETWORK_PROFILE);
  render();
}

function recordAiChoice(turn) {
  const move = turn.move;
  const action = move.kind === 'skip' ? '略過佈陣'
    : move.kind === 'withdraw' ? '撤回將軍'
      : `${move.unitId ? '重派' : '部署'}${Rules.CONFIG.units[move.unitType].name} ${String.fromCharCode(65 + move.x)}${move.y + 1}`;
  net?.aiHistory?.push({ round: G.round, move: action, skill: turn.skill?.skill || null });
}

function moveWithCoordinate(move) {
  if (!move) return '尚未選擇';
  if (move.kind === 'skip') return '略過佈陣';
  if (move.kind === 'withdraw') return '撤回將軍';
  return `${move.unitId ? '重派' : '部署'}${Rules.CONFIG.units[move.unitType].name} ${String.fromCharCode(65 + move.x)}${move.y + 1}`;
}

function logPublic(message) {
  G.log.unshift(`第 ${String(G.round).padStart(2, '0')} 輪 · ${message}`);
  G.log = G.log.slice(0, 80);
}

function projectedState(side = currentSide()) {
  if (!draft.move) return G;
  return Rules.projectMove(G, side, draft.move) || G;
}

function skillChoices(side = currentSide()) {
  if (!draft.move) return [null];
  return Rules.listSkillChoices(projectedState(side), side).filter(x=>!x?.art);
}

function skillActors(skill) {
  return [...new Set(skillChoices().filter(choice => choice?.skill === skill).map(choice => choice.actorId))];
}

function reconcileDraft() {
  if (!G || !draft.move) return;
  const view = projectedState();
  if (draft.skillChosen && draft.skill && !Rules.canUseSkill(view, currentSide(), draft.skill)) {
    const reason = explainInvalidSkill(draft.skill, view, currentSide());
    skillNotice = `佈陣改變後已取消此技能：${reason}。`;
    draft.skill = null;
    draft.skillStage = null;
    draft.actorId = null;
    draft.skillChosen = true;
  }
  if (draft.skillStage === 'actor' && !skillActors(draft.skillType).length) {
    skillNotice = '目前已沒有合格施放者，技能選擇已取消，本手回到不施放。';
    draft.skillStage = null;
    draft.skillType = null;
    draft.actorId = null;
    draft.skillChosen = true;
  }
  if (draft.skillStage === 'target' && !skillChoices().some(choice => choice?.skill === 'heal' && choice.actorId === draft.actorId)) {
    skillNotice = '目前已沒有合格救援目標，技能選擇已取消，本手回到不施放。';
    draft.skillStage = null;
    draft.skillType = null;
    draft.actorId = null;
    draft.skillChosen = true;
  }
}

function explainInvalidSkill(intent, state, side) {
  const skill = intent?.skill;
  const config = Rules.settingsFor(state).skills[skill];
  const actor = Rules.unitById(state, intent?.actorId);
  if (!actor || actor.owner !== side || !Rules.onBoard(actor)) return '施放者已不在場';
  if (actor.enteredRound >= state.round) return '新棋本輪不能放';
  if (state.morale[side] - config.cost < Rules.settingsFor(state).minimumMorale) return '士氣不足';
  if (skill === 'heal') {
    const target = Rules.unitById(state, intent.targetId);
    if (target?.enteredRound >= state.round) return '新棋本輪不能成為技能目標';
    if (!target || !Rules.onBoard(target) || target.hp >= Rules.maxHp(target)) return '目標已不符合救援條件';
    return '目標已不再與將軍相鄰';
  }
  return '施放者已不符合條件';
}

function chooseMoveSelection(selection) {
  const interruptedSkill = !!draft.skillStage && !draft.skillChosen;
  const retainedSkill = draft.skillChosen && draft.skill ? draft.skill : null;
  draft.selection = selection;
  draft.move = null;
  draft.unitId = null;
  draft.skillStage = null;
  draft.skillType = null;
  draft.actorId = null;
  draft.skillChosen = true;
  draft.skill = retainedSkill;
  skillNotice = draftInterruptionNotice(interruptedSkill, '佈陣');
  if (selection === 'skip') {
    draft.move = { kind: 'skip' };
    draft.selection = 'skip';
    reconcileDraft();
  }
  render();
}

function chooseDeployType(type, unitId = null) {
  const previous=draft.move?.kind==='deploy'?{x:draft.move.x,y:draft.move.y}:null;
  const interruptedSkill = !!draft.skillStage && !draft.skillChosen;
  const retainedSkill = draft.skillChosen && draft.skill ? draft.skill : null;
  draft.selection = 'deploy';
  draft.unitType = type;
  draft.unitId = unitId;
  draft.move = null;
  draft.skillStage = null;
  draft.skillType = null;
  draft.actorId = null;
  draft.skillChosen = true;
  draft.skill = retainedSkill;
  skillNotice = draftInterruptionNotice(interruptedSkill, '兵種');
  if(previous){const move={kind:'deploy',unitType:type,...previous,...(unitId===null?{}:{unitId})};
    const check=Rules.validateMove(G,currentSide(),move);
    if(check.ok){draft.move=move;reconcileDraft();}else skillNotice=`原落點 ${String.fromCharCode(65+previous.x)}${previous.y+1} 已不合法：${check.reason}，請重選。`;
  }
  render();
}

function chooseNoSkill() {
  if (matchMedia('(max-width:900px)').matches) choicePanels.skill = false;
  draft.skillChosen = true;
  draft.skill = null;
  draft.skillStage = null;
  draft.skillType = null;
  draft.actorId = null;
  skillNotice = '';
  render();
  focusSkillChoices();
  fitDraftBoard();
}

function chooseSkillType(skill) {
  if (!draft.move) return;
  const choices = skillChoices().filter(choice => choice?.skill === skill);
  const actors = [...new Set(choices.map(choice => choice.actorId))];
  if (!actors.length) return;
  draft.skillChosen = false;
  draft.skill = null;
  draft.skillType = skill;
  skillNotice = '';
  if (actors.length === 1) {
    draft.actorId = actors[0];
    if (skill !== 'heal') {
      draft.skill = { skill, actorId: actors[0] };
      draft.skillChosen = true;
      draft.skillStage = null;
      draft.skillType = null;
    } else {
      draft.skillStage = 'target';
    }
  } else {
    draft.skillStage = 'actor';
    draft.actorId = null;
  }
  choicePanels.skill = !matchMedia('(max-width:900px)').matches;
  render();
  focusSkillChoices();
  fitDraftBoard();
}

function focusSkillChoices() {
  if (!draft.skillStage) {
    if (!choicePanels.skill) $('[data-choice-panel="skill"] summary')?.focus({preventScroll:true});
    return;
  }
  $('#boardTask').scrollIntoView({ block:'start', behavior:'auto' });
  const selected = boardEl.querySelector(draft.skillStage === 'target' ? '.skill-target' : '.caster-eligible');
  if (selected) {
    boardFocus = { x:Number(selected.dataset.x), y:Number(selected.dataset.y) };
    boardEl.querySelectorAll('.cell').forEach(cell=>cell.tabIndex=-1);selected.tabIndex=0;
    selected.focus({ preventScroll:true });
  }
}

function setDraftMove(move) {
  window.FangcunBattleView?.skip(boardEl);
  const preview = Rules.projectMove(G, currentSide(), move);
  if (!preview) return;
  placementFeedback = null;
  const interruptedSkill = !!draft.skillStage && !draft.skillChosen;
  draft.move = move;
  if (!draft.skill) draft.skillChosen = true;
  draft.skillStage = null;
  draft.skillType = null;
  draft.actorId = null;
  skillNotice = draftInterruptionNotice(interruptedSkill, '落點');
  reconcileDraft();
  if (matchMedia('(max-width: 760px)').matches) choicePanels.move = false;
  render();
  fitDraftBoard();
}

function handleCellClick(x, y) {
  boardFocus = { x, y };
  const side = currentSide(), unit = Rules.boardUnitAt(draft.skillStage ? projectedState() : G, x, y);
  const selectableGeneral = draft.selection === 'withdraw' && unit?.owner === side && unit.type === 'general' && !unit.inReserve;
  if (!draft.skillStage && unit && !selectableGeneral) {
    inspectedUnitId = inspectedUnitId === unit.id ? null : unit.id;
    placementFeedback = null;
    render();
    fitDraftBoard();
    return;
  }
  if (!canAct()) return;
  if (draft.skillStage && unit && unit.owner !== side) {
    skillNotice = `${Rules.coord(unit)} 是${factionLabel(unit.owner)}${unitTypeName(unit.type)}，不能${draft.skillStage === 'actor' ? '替我方施法' : '作為救援目標'}。`;
    render();
    return;
  }
  if (draft.skillStage === 'actor') {
    const choices = skillChoices().filter(choice => choice?.skill === draft.skillType);
    const selected = choices.find(choice => choice.actorId === unit?.id);
    if (!selected) { skillNotice = unit?.enteredRound >= G.round ? '這是本輪新棋，不能施放技能。' : `請選擇高亮的己方舊${unitTypeName(Rules.settingsFor(G).skills[draft.skillType].unitType)}。`; render(); return; }
    skillNotice = '';
    draft.actorId = unit.id;
    if (draft.skillType === 'heal') draft.skillStage = 'target';
    else {
      draft.skill = { skill: draft.skillType, actorId: unit.id };
      draft.skillChosen = true;
      draft.skillStage = null;
      draft.skillType = null;
    }
    render();
    focusSkillChoices();
    return;
  }
  if (draft.skillStage === 'target') {
    const candidate = skillChoices().find(choice => choice?.skill === 'heal' && choice.actorId === draft.actorId && choice.targetId === unit?.id);
    if (!candidate) { skillNotice = unit?.enteredRound >= G.round ? '這是本輪新棋，不能作為技能目標。' : '請點高亮的正交相鄰舊傷兵；不能自療、選滿血、斜角或敵棋。'; render(); return; }
    draft.skill = candidate;
    draft.skillChosen = true;
    draft.skillStage = null;
    draft.skillType = null;
    skillNotice = '';
    render();
    return;
  }
  if (draft.selection === 'withdraw') {
    const general = Rules.generalOf(G, side);
    if (!general || general.id !== unit?.id || general.inReserve) return;
    setDraftMove({ kind: 'withdraw', unitId: general.id });
    return;
  }
  if (draft.selection !== 'deploy' || unit) return;
  if (!Rules.isLegalPlacement(G, side, x, y)) {
    placementFeedback = {x,y,gameId:G.gameId,round:G.round,revision:G.revision,text:`${String.fromCharCode(65+x)}${y+1} 無氣，請選有氣的格。${draft.move ? '原本的佈陣預覽保留，尚未送出。' : ''}`};
    render();
    return;
  }
  const move = { kind: 'deploy', unitType: draft.unitType, x, y };
  if (draft.unitId !== null) move.unitId = draft.unitId;
  setDraftMove(move);
}

function eligibleSkillTargets(side = currentSide()) {
  if (!draft.move || !draft.skillStage) return new Set();
  const choices = skillChoices();
  if (draft.skillStage === 'actor') return new Set(choices.filter(choice => choice?.skill === draft.skillType).map(choice => choice.actorId));
  return new Set(choices.filter(choice => choice?.skill === 'heal' && choice.actorId === draft.actorId).map(choice => choice.targetId));
}

function warriorToken(type, side, extraClass, hp, maxHp) {
  const stone = document.createElement('span');
  stone.className = `stone ${side}${extraClass}`;
  stone.dataset.type = type;
  const rank = document.createElement('b');
  rank.className = 'unit-rank';
  rank.textContent = Rules.CONFIG.units[type].glyph;
  if (side === 'black') {
    const core = document.createElement('i');
    core.className = 'plate-core';
    stone.append(core);
  }
  stone.append(rank);
  if (Number.isFinite(hp) && maxHp > 0) {
    const label = document.createElement('span');
    label.className = 'hp-tag';
    label.textContent = String(hp);
    label.title = `HP ${hp}/${maxHp}`;
    const bar = document.createElement('i');
    bar.className = 'unit-hp-bar';
    bar.setAttribute('aria-hidden','true');
    bar.style.setProperty('--hp-percent', `${Math.max(0,Math.min(100,hp/maxHp*100))}%`);
    stone.append(label, bar);
  }
  return stone;
}

function renderBoard() {
  if (placementFeedback && (placementFeedback.gameId !== G.gameId || placementFeedback.round !== G.round || placementFeedback.revision !== G.revision || !canAct() || draft.selection !== 'deploy' || draft.skillStage)) placementFeedback = null;
  $('#placementFeedback').hidden = !placementFeedback;
  $('#placementFeedback').textContent = placementFeedback?.text || '';
  const previousHighlight = boardEl.dataset.arrival;
  boardEl.replaceChildren();
  const side = currentSide(), canSelect = canAct(side), highlighted = eligibleSkillTargets(side);
  const visibleMove = draft.move;
  const latest = lastOpponentPlacement();
  const arrival = latest ? [G.gameId,latest.round,latest.unitId].join('/') : '';
  boardEl.dataset.arrival = arrival;
  const inspected = Rules.unitById(G, inspectedUnitId);
  const inspectedMembers = Rules.onBoard(inspected) ? Rules.group(G, inspected) : [];
  const inspectedIds = new Set(inspectedMembers.map(unit => unit.id));
  const inspectedAir = inspectedMembers.length ? Rules.libertyPoints(G, inspectedMembers) : new Set();
  const info = $('#inspectionSummary');
  info.hidden = !inspectedMembers.length || !!draft.skillStage || !!placementFeedback;
  info.textContent = info.hidden ? '' :
    `${inspected.owner === 'white' ? '○' : '◆'} ${factionLabel(inspected.owner)}${unitTypeName(inspected.type)}｜${Rules.coord(inspected)}｜HP ${inspected.hp}/${Rules.maxHp(inspected)}｜${inspectedAir.size} 氣`;
  if (!info.hidden) info.dataset.side = inspected.owner;
  const preview = visibleMove ? Rules.analyzeMovePreview(G, side, visibleMove) : null;
  turnPreview = canSelect && visibleMove ? Rules.analyzeTurnPreview(G, side, visibleMove, draft.skillChosen ? draft.skill : null) : null;
  const riskFocus = previewFocus(turnPreview);
  const markedAir = riskFocus
    ? new Set(riskFocus.liberties.map(point=>`${point.x},${point.y}`)) : inspectedAir;
  const previewAffectedIds = new Set(preview?.affectedUnitIds || []);
  const previewAffectedPoints = new Set(preview?.affectedPoints || []);
  const previewZeroIds = new Set(preview?.zeroAirUnitIds || []);
  for (let y = 0; y < Rules.CONFIG.boardSize; y++) {
    for (let x = 0; x < Rules.CONFIG.boardSize; x++) {
      const cell = document.createElement('button');
      cell.className = 'cell';
      cell.setAttribute('role', 'gridcell');
      const coord = `${String.fromCharCode(65 + x)}${y + 1}`;
      cell.setAttribute('aria-label', coord);
      if (placementFeedback?.x === x && placementFeedback?.y === y) {
        cell.classList.add('placement-blocked');
        cell.setAttribute('aria-describedby', 'placementFeedback');
        cell.setAttribute('aria-invalid', 'true');
        const mark = document.createElement('span');
        mark.className = 'blocked-tag'; mark.textContent = '禁'; mark.setAttribute('aria-hidden', 'true');
        cell.append(mark);
      }
      cell.dataset.x = x;
      cell.dataset.y = y;
      cell.tabIndex = x === boardFocus.x && y === boardFocus.y ? 0 : -1;
      const unit = Rules.boardUnitAt(G, x, y);
      const coordinateLabel = document.createElement('span');
      coordinateLabel.className = 'cell-coordinate'; coordinateLabel.textContent = coord;
      coordinateLabel.setAttribute('aria-hidden', 'true'); cell.append(coordinateLabel);
      if (unit) cell.classList.add('has-unit');
      const previewHere = visibleMove?.kind === 'deploy' && visibleMove.x === x && visibleMove.y === y;
      const withdrawHere = visibleMove?.kind === 'withdraw' && unit?.id === visibleMove.unitId;
      if (canSelect && draft.skillStage && highlighted.has(unit?.id)) cell.classList.add(draft.skillStage === 'target' ? 'skill-target' : 'caster-eligible');
      if (previewHere) cell.classList.add('move-preview');
      if (withdrawHere) cell.classList.add('withdraw-preview');
      if (unit && (unit.id === draft.skill?.actorId || unit.id === draft.actorId)) cell.classList.add('caster-selected');
      if (unit && unit.id === draft.skill?.targetId) cell.classList.add('target-selected');
      if (unit && inspectedIds.has(unit.id)) {
        cell.classList.add('chain-inspected');
        if (inspectedAir.size === 1) cell.classList.add('chain-last-air');
      }
      if (unit && previewAffectedIds.has(unit.id)) {
        cell.classList.add('preview-affected');
        if (previewZeroIds.has(unit.id)) cell.classList.add('preview-zero-air');
      }
      if (unit && latest?.unitId === unit.id) {
        cell.classList.add('opponent-last-move');
        if (arrival !== previousHighlight && latest.round === G.round) cell.classList.add('opponent-arrival');
      }
      if (!unit && previewAffectedPoints.has(`${x},${y}`)) cell.classList.add('preview-affected-point');
      if (!unit && !previewHere && markedAir.has(`${x},${y}`)) cell.classList.add('inspected-liberty');
      if (riskFocus && (unit?.id===riskFocus.id || previewHere && turnPreview.deployedId===riskFocus.id)) cell.classList.add('damage-focus');
      if (riskFocus?.sources.some(source=>source.share>0&&source.id===unit?.id)) cell.classList.add('damage-source');
      if (unit) {
        cell.append(warriorToken(unit.type, unit.owner, withdrawHere ? ' withdrawing' : '', unit.hp, Rules.maxHp(unit)));
        const badge = document.createElement('span');
        badge.className = 'unit-state-tag';
        const healTarget = draft.skillStage === 'target' && highlighted.has(unit.id);
        badge.textContent = unit.enteredRound >= G.round ? '新' : healTarget ? '救' : highlighted.has(unit.id) || unit.id === draft.skill?.actorId || unit.id === draft.actorId ? '施' : unit.id === draft.skill?.targetId ? '目標' : '';
        if (badge.textContent) cell.append(badge);
      } else if (previewHere) {
        const entering = turnPreview?.units.find(u => u.id === turnPreview.deployedId);
        cell.append(warriorToken(visibleMove.unitType, side, ' ghost', entering?.hp, entering?.maxHp));
        const badge = document.createElement('span'); badge.className = 'unit-state-tag'; badge.textContent = '新'; cell.append(badge);
      } else if (canSelect && draft.selection === 'deploy' && !draft.skillStage && draft.unitType && Rules.isLegalPlacement(G, side, x, y)) {
        const legal = document.createElement('span');
        legal.className = 'legal-dot';
        cell.append(legal);
      }
      if (unit) cell.setAttribute('aria-label', `${coord}，${sideName(unit.owner)}${unitTypeName(unit.type)}，HP ${unit.hp}/${Rules.maxHp(unit)}，${unit.enteredRound >= G.round ? '本輪新棋' : '舊棋'}${highlighted.has(unit.id) ? draft.skillStage === 'target' ? `，可救援，實補 ${Rules.actualHealAmount(Rules.unitById(projectedState(), draft.actorId), unit)}` : '，可施放' : ''}`);
      if (previewHere) cell.setAttribute('aria-label', `${coord}，預覽${unitTypeName(visibleMove.unitType)}，${sideName(side)}本輪新棋，尚未確認`);
      cell.setAttribute('aria-selected', String(!!previewHere || !!unit && (unit.id === draft.skill?.actorId || unit.id === draft.skill?.targetId || inspectedIds.has(unit.id))));
      if (!unit && !previewHere && markedAir.has(`${x},${y}`)) {
        const airTag = document.createElement('span');
        airTag.className = 'liberty-tag';
        airTag.textContent = markedAir.size===1 ? '氣' : String([...markedAir].indexOf(`${x},${y}`)+1);
        if(markedAir.size===1)cell.classList.add('last-liberty');
        cell.setAttribute('aria-label',cell.getAttribute('aria-label')+`，${turnPreview?'預覽':'目前'}${markedAir.size===1?'唯一氣位':'共用氣位'}`);
        cell.append(airTag);
      }
      if(cell.classList.contains('damage-focus'))cell.setAttribute('aria-label',cell.getAttribute('aria-label')+`，本手預估來傷 ${riskFocus.damage}，HP ${riskFocus.expectedHp}，不含對手暗招`);
      const source=riskFocus?.sources.find(item=>item.id===unit?.id&&item.share>0);
      if(source)cell.setAttribute('aria-label',cell.getAttribute('aria-label')+`，預估攻擊來源，分配 ${source.share}`);
      if (unit && latest?.unitId === unit.id) cell.setAttribute('aria-label', cell.getAttribute('aria-label') + `，${isOnline() ? '對手' : '電腦'}第 ${latest.round} 輪新落子`);
      else if (unit && previewAffectedIds.has(unit.id)) cell.setAttribute('aria-label', cell.getAttribute('aria-label') + '，佈陣預覽受影響棋子');
      cell.disabled = false;
      cell.addEventListener('click', () => handleCellClick(x, y));
      boardEl.append(cell);
    }
  }
  renderBoardInsights(side, inspected, inspectedMembers, inspectedAir, preview);
}

function renderBoardInsights(side, inspected, members, liberties, preview) {
  const panel = $('#boardInsights');
  const sections = [];
  if (Rules.onBoard(inspected) && members.length) {
    const airNames = [...liberties].map(value => {
      const [x, y] = value.split(',').map(Number);
      return `${String.fromCharCode(65 + x)}${y + 1}`;
    });
    const ownerLabel = factionLabel(inspected.owner);
    sections.push(`<section class="insight-block"><div><b>棋群檢視${preview?'（佈陣前）':''}</b><button id="clearInspection" class="inline-button">關閉</button></div><p>${ownerLabel}${Rules.unitName(inspected)} ${Rules.coord(inspected)}：HP ${inspected.hp}/${Rules.maxHp(inspected)}，基礎攻 ${Rules.attack(inspected)}／防 ${Rules.defense(inspected)}；${inspected.enteredRound >= G.round ? '本輪新棋' : '舊棋'}。</p><p>${members.length} 枚正交相連棋，共用 ${liberties.size} 氣${liberties.size === 1 ? '（只剩 1 氣）' : ''}。</p><small>共用氣位置：${airNames.length ? airNames.join('、') : '無；棋群已無氣'}。對角不相連，棋盤外不計氣。</small></section>`);
  } else if (inspectedUnitId !== null && (!inspected || !Rules.onBoard(inspected))) {
    inspectedUnitId = null;
  }
  if (preview) {
    const changes = preview.changedChains.map(chain => {
      const owner = chain.owner === side ? '己方' : '敵方';
      const afterAir = chain.afterAir.length > 1 ? `${chain.afterAir.join('／')}（分成 ${chain.afterAir.length} 群）` : String(chain.afterAir[0] ?? 0);
      const afterLiberties = (chain.afterLiberties || []).map(points => points.length ? points.join('、') : '無').join('／');
      const relatedIds = (chain.afterMemberIds || [chain.memberIds]).flat();
      const zeroGroup = preview.zeroAirGroups.find(group => group.memberIds.some(id => relatedIds.includes(id)));
      const detail = zeroGroup
        ? `；${zeroGroup.alreadyScored ? `已有 ${zeroGroup.alreadyScored} 枚計過分，` : ''}${zeroGroup.unscored} 枚尚未計分`
        : '';
      return `<li>${owner} ${chain.anchor} 棋群：${chain.beforeAir}→${afterAir} 氣${afterLiberties ? `；預覽共用氣：${afterLiberties}` : ''}${chain.closesLastAir ? '；這步封掉最後一氣' : ''}${detail}。</li>`;
    }).join('');
    const forecast = preview.surround;
    const certainty = preview.opponentConfirmed
      ? '已納入對手已公開的佈陣；這仍是預估，實際得分待戰鬥結算。預覽不含任何未揭露技能。'
      : '依目前棋面預估；對手落子後可能改變。這不是實際得分，也不讀取未揭露技能。';
    const scoreLine = forecast.unscored
      ? `${Rules.settingsFor(G).surroundBeforeCombat ? '雙方佈陣後若仍符合資格，先記帳且擊殺另計' : '若結算後仍存活且未計過分'}，每枚累計最多 +${forecast.perUnit}（逼氣後只補差額）；目前最多 ${forecast.unscored} 枚合格敵棋，本輪最多可能 +${forecast.maximumMorale}（規則上限 +${forecast.cap}）。`
      : `目前沒有可新計分的零氣敵棋；已計過分或未符合資格的棋不會重複得分（本輪上限 +${forecast.cap}）。`;
    sections.push(`<section class="insight-block preview-insight"><div><b>佈陣預覽（未結算）</b><button id="cancelMovePreview" class="inline-button">取消這步</button></div>${changes ? `<ul>${changes}</ul>` : '<p>這步不改變既有棋群的氣數。</p>'}<p>${scoreLine}</p><small>${certainty}</small></section>`);
  }
  panel.innerHTML = sections.length ? sections.join('') : '<p class="insight-empty">點一枚棋查看整串棋與共用氣；選擇空格可預覽這步會否封掉最後一氣。</p>';
}

function moveOptionButton(kind, label, detail, disabled = false) {
  return `<button class="action-btn ${draft.selection === kind ? 'active' : ''}" aria-pressed="${draft.selection === kind}" data-move-selection="${kind}" ${disabled ? 'disabled' : ''}><b>${label}</b><small>${detail}</small></button>`;
}

function unitPickerButton(type, label, detail, id = null, disabled = false) {
  if(!id&&G.campaign?.trained.includes(type))detail='修習 · HP '+Rules.maxHp({type,level:0,trained:true});
  if(Rules.weatherEnabled(G)&&Rules.weatherReady(G)){const unit=id?Rules.unitById(G,id):{type,level:0};const n=Rules.weatherModifier(G,currentSide());detail+=` · 基攻${Rules.attack(unit)}${n<0?'−':'+'}${Math.abs(n)}`;}
  const selected = draft.unitType === type && draft.unitId === id;
  return `<button class="unit-pick ${selected ? 'active' : ''}" aria-pressed="${selected}" data-unit-type="${type}" ${id === null ? '' : `data-unit-id="${id}"`} ${disabled ? 'disabled' : ''}><span class="mini-token">${Rules.CONFIG.units[type].glyph}</span><span>${label}<small>${detail}</small></span></button>`;
}

function selectedMoveSummary() {
  const move = draft.move;
  if (!move) return '尚未選擇佈陣';
  if (move.kind === 'skip') return '略過佈陣';
  if (move.kind === 'withdraw') return `撤回將軍（己方士氣 −${Rules.settingsFor(G).withdrawalCost}）`;
  return moveWithCoordinate(move);
}

function unavailableSkillReason(skill, state, side, moveValid) {
  if (!moveValid) return '請先選擇佈陣';
  if (skill === 'heal') {
    const general = Rules.generalOf(state, side);
    if (!general || !Rules.onBoard(general)) return '需要在場的舊將軍';
    if (general.enteredRound >= state.round) return '新棋本輪不能放';
    if (state.morale[side] - Rules.settingsFor(state).skills.heal.cost < Rules.settingsFor(state).minimumMorale) return '士氣不足';
    return '沒有相鄰的舊傷兵';
  }
  const type = skill === 'charge' ? 'spear' : 'shield';
  const units = state.units.filter(unit => unit.owner === side && unit.type === type && Rules.onBoard(unit));
  if (!units.length) return `沒有在場的${Rules.CONFIG.units[type].name}`;
  if (units.every(unit => unit.enteredRound >= state.round)) return '新棋本輪不能放';
  const config = Rules.settingsFor(state);
  if (state.morale[side] - config.skills[skill].cost < config.minimumMorale) return '士氣不足';
  return `沒有符合條件的${Rules.CONFIG.units[type].name}`;
}

function actionContent(side) {
  if (G.done) return '<p class="action-help">對局已結束，戰場與戰報已更新。</p>';
  if (!Rules.weatherReady(G)) return '<p class="weather-wait-copy">正在鎖定雙方本輪天時。結果核對後會自動開放佈陣；重整不會重擲。</p>';
  if (resolving) return '<p class="action-help">本輪結算中：先治療、再同時交戰，接著公布死活與士氣帳。</p>';
  if (busy) return '<p class="action-help">正在送出；本手已鎖定，摘要保留在確認列。</p>';
  if (G.phase === 'reveal') {
    if (isOnline() && net?.host) return '<p class="action-help">雙方已確認，正在核對技能；稍後一併公開並結算。</p>';
    return '<p class="action-help">雙方已確認，正在核對技能；完成後共同結算。</p>';
  }
  if (isOnline() && net?.outbox) return '<p class="action-help">本手已送出，等待對局確認；技能仍未公開且不可更改。</p>';
  if (isOnline() && (!net?.ready || currentSide() !== net.color)) {
    const confirmed = G.confirmations[other(net?.color || 'white')];
    return `<p class="action-help">${confirmed ? '對手已確認佈陣；技能仍未公開。' : '等待對手完成本手。'}</p><p class="action-help">雙方確認後，才會一起公開技能。</p>`;
  }
  if (isComputer(side)) return '<p class="action-help">電腦正依公開棋面比較佈陣、可能回應與技能。</p>';

  const gameRules = Rules.settingsFor(G);
  const general = Rules.generalOf(G, side), reserve = Rules.reservedGeneral(G, side);
  const canWithdraw = general && !general.inReserve && G.morale[side] - gameRules.withdrawalCost >= gameRules.minimumMorale;
  const canNewGeneral = !G.generalUsed[side];
  const moveValid = !!draft.move && !!Rules.projectMove(G, side, draft.move);
  const view = moveValid ? projectedState(side) : G;
  const choices = moveValid ? Rules.listSkillChoices(view, side) : [null];
  const school=G.campaign&&Jianghu.arts[G.campaign.art];
  const artButton=school&&G.campaign.art===draft.skill?.skill&&!G.campaign.used
    ? `<button id="useArt" class="art-toggle" aria-pressed="${!!draft.skill.art}">${draft.skill.art?'已選':'加用'}${school.name} · 每局一次<small>${school.text}</small></button>`:'';
  const skillText = draft.skillChosen
    ? (draft.skill
      ? `${draft.skill.art?school.name:gameRules.skills[draft.skill.skill].name}｜施放者 ${coordForId(view, draft.skill.actorId)}${draft.skill.targetId ? `｜目標 ${coordForId(view, draft.skill.targetId)}` : ''}｜預計費用 ${gameRules.skills[draft.skill.skill].cost}`
      : '本手不施放')
    : '尚未選擇技能';
  const contactSkill = ['charge', 'guard'].includes(draft.skill?.skill) ? draft.skill.skill : draft.skillType;
  const contactReminder = ['charge', 'guard'].includes(contactSkill)
    ? (() => {
      const actorIds = draft.skill?.actorId ? [draft.skill.actorId] : choices.filter(choice => choice?.skill === contactSkill).map(choice => choice.actorId);
      const hasContact = actorIds.some(id => {
        const actor = Rules.unitById(view, id);
        return actor && Rules.neighbors(view, actor).some(adjacent => adjacent.owner !== side);
      });
      return `<p class="skill-condition" role="status">${hasContact ? '已接敵：結算時會重新檢查施放者是否仍與敵棋正交相鄰。' : `目前未接敵：${draft.skill ? `${coordForId(view, draft.skill.actorId)} ` : ''}結算仍未接敵就不發動、不扣 ${gameRules.skills[contactSkill].cost} 士氣。`}</p>`;
    })()
    : '';
  const skillButton = (skill, title, sub) => {
    const available = choices.some(choice => choice?.skill === skill);
    const reason = available ? '' : unavailableSkillReason(skill, view, side, moveValid);
    return `<div class="skill-option"><button class="skill-btn ${draft.skillType === skill || draft.skill?.skill === skill ? 'active' : ''}" aria-pressed="${draft.skillType === skill || draft.skill?.skill === skill}" data-skill-choice="${skill}" ${!available ? 'disabled' : ''}><b>${title}</b><small>${sub}${available?`；${[...new Set(choices.filter(c=>c?.skill===skill).map(c=>coordForId(view,c.actorId)))].join('／')} 施放`:''}</small></button>${reason ? `<small class="skill-reason">${reason}</small>` : ''}</div>`;
  };
  const typeOptions = draft.selection === 'deploy'
    ? `<div class="unit-select">
        ${canNewGeneral ? unitPickerButton('general', '新募將軍', 'Lv.1 · HP 16') : ''}
        ${unitPickerButton('shield', '新募盾兵', 'HP 14')}
        ${unitPickerButton('spear', '新募槍兵', 'HP 10')}
        ${reserve ? unitPickerButton('general', '備戰將軍', `Lv.${reserve.level + 1} · ${reserve.hp}/${Rules.maxHp(reserve)} HP`, reserve.id) : ''}
      </div><p class="action-help">${reserve ? '重派將軍保留原棋、HP、等級與戰功。' : general?.alive ? '將軍尚在戰場；只有將軍能撤回。' : G.generalUsed[side] ? '將軍已陣亡，不能補招。' : '每方只有一名將軍。'} 新下或重派的棋本輪不能使用技能。</p>`
    : draft.selection === 'withdraw'
      ? `<p class="action-help">點選己方將軍只預覽撤回；確認後才扣 ${gameRules.withdrawalCost} 士氣。撤回須至少保留 1 士氣。</p>`
      : `<p class="action-help">略過佈陣會占用本手；技能可維持預設「本手不施放」。</p>`;
  const skillStageHelp = draft.skillStage === 'actor'
    ? `請點棋盤上可施放「${gameRules.skills[draft.skillType].name}」的己方舊棋。`
    : draft.skillStage === 'target' ? '請點選正交相鄰、受傷且本輪前已在場的己方棋子。'
      : draft.skillChosen ? `已選：${skillText}。確認前仍可修改。` : '選技能後直接選施放者；只有一枚合格舊棋時會自動選中。';
  const awaitingSkill = !moveValid ? '<p class="action-help">先選擇一項佈陣，技能選項會依預覽盤面更新。</p>' : '';
  return `<div class="turn-choice">
    <div class="deployment-controls"><div class="unit-options">${typeOptions}</div>
    <details class="turn-block more-move" data-choice-panel="move" ${choicePanels.move ? 'open' : ''}><summary class="turn-block-head"><b>其他佈陣</b><span class="sr-only">${selectedMoveSummary()}</span></summary>
      <div class="action-grid move-options">
        ${moveOptionButton('deploy', '部署棋子', '新募或重派一枚')}
        ${moveOptionButton('withdraw', '撤回將軍', canWithdraw ? `己方士氣 −${gameRules.withdrawalCost}` : `需要在場且士氣 ≥${gameRules.withdrawalCost + gameRules.minimumMorale}`, !canWithdraw)}
        ${moveOptionButton('skip', '略過佈陣', '技能預設不施放')}
      </div>
    </details></div>
    <details class="turn-block" data-choice-panel="skill" ${choicePanels.skill ? 'open' : ''}><summary class="turn-block-head"><b>2. 暗選技能</b><span>${skillText}</span></summary>${awaitingSkill}
      <div class="skill-picks">
        ${skillButton('charge', `破陣突刺 · ${gameRules.skills.charge.cost}`, '槍兵攻擊 +3；未接敵可預選')}
        ${skillButton('guard', `架盾 · ${gameRules.skills.guard.cost}`, '盾兵防禦 +3；未接敵可預選')}
        ${skillButton('heal', `整隊救援 · ${gameRules.skills.heal.cost}`, `將軍治療相鄰舊友軍，最多 ${general ? Rules.configuredHeal(general) : Rules.CONFIG.units.general.levels[0].heal} HP；目標須點選`)}
        <button id="noSkill" aria-pressed="${draft.skillChosen && !draft.skill}" class="secondary-button ${draft.skillChosen && !draft.skill ? 'active' : ''}">不放技能（預設）</button>
      </div>${contactReminder}<p class="action-help">${skillStageHelp}</p>
      ${skillNotice ? `<p class="skill-notice" role="status">${skillNotice}</p>` : ''}
    </details>
    ${artButton}${draft.skillStage ? '<button id="cancelSkillPick" class="inline-button">取消選擇</button>' : ''}
  </div>`;
}

function coordForId(state, id) {
  const unit = Rules.unitById(state, id);
  return unit && Rules.onBoard(unit) ? Rules.coord(unit) : '棋子';
}

function turnSummary(move, skill, state = G, side = isOnline() ? net?.color : 'white') {
  if (!move) return '尚未完成佈陣';
  const action = moveWithCoordinate(move);
  if (!skill) return `${action}；本手不施放；技能費 0，費後士氣 ${state.morale[side || currentSide()]}`;
  const config = Rules.settingsFor(state).skills[skill.skill];
  if (!config) return action;
  return `${action}；${coordForId(state, skill.actorId)} ${skill.art?Jianghu.arts[skill.skill].name:config.name}${skill.targetId ? ` → ${coordForId(state, skill.targetId)}` : ''}；預計 −${config.cost}${skill.skill === 'heal' ? '' : '，結算無接敵則不收費'}；費後士氣 ${state.morale[Rules.unitById(state,skill.actorId)?.owner || currentSide(state)]-config.cost}${skill.skill==='heal' ? `；實補 ${Rules.actualHealAmount(Rules.unitById(state,skill.actorId),Rules.unitById(state,skill.targetId),skill.art)} HP` : '（若發動）'}`;
}

function matchWaitingPresentation() {
  if (!isOnline() || !net || G.done) return null;
  if (net.peerDeparture === 'room-left') return { stage:'left', label:'對手已離開', text:'對手已離開房間；已確認棋步保留，不會自動判負。可等待恢復或離開本局／回大廳。' };
  if (net.restoring && !net.ready) return { stage:'recovering', label:'正在恢復連線', text:'正在恢復連線，核對原局與已確認棋步；草稿及技能承諾保留，暫不需重新送出。可離開本局／回大廳。' };
  if (['retrying','disconnected'].includes(connectionPhase)) return { stage:'recovering', label:'正在恢復連線', text:connectionPhase === 'disconnected'
    ? `正在恢復連線：暫時收不到對手，${net.recoveryWindowElapsed ? '已等待 30 秒，本局仍保留' : '保留已確認棋步，等待 30 秒恢復'}；不會自動判負，可離開本局／回大廳。`
    : '正在恢復連線；已確認棋步保留，訊息繼續重試，暫不需操作。可離開本局／回大廳。' };
  if (net.outbox) return { stage:'acknowledging', label:'等待確認', text:'本手已送出，等待確認；不可更改，技能仍未公開。' };
  if (!net.ready || openingPending()) return { stage:'connecting', label:'核對連線中', text:connectionMessage };
  if (!Rules.weatherReady(G)) return {stage:'weather',label:'核對天時中',text:net.weatherError || '正在核對雙方本輪天時；尚未開始佈陣，暫不需操作。'};
  if (G.phase === 'reveal') return { stage:'revealing', label:'核對技能中', text:'雙方已確認／核對技能；本手不可更改。' };
  if (G.confirmations[net.color]) return { stage:'confirmed', label:'等待對手', text:'本手已確認，等待對手。' };
  return null;
}

function renderTurnDock() {
  const frame=playingFrame();
  if(frame){
    renderFieldStatus(null,frame);
    const label=`第 ${frame.round} 輪結算中`;
    $('#boardTask').textContent=$('#turnSummary').textContent=label;
    $('#confirmReason').textContent=label;
    $('#confirmTurn').textContent='結算中';
    $('#confirmTurn').disabled=true;
    $('#turnDock').dataset.waitingStage='settling';
    return;
  }
  const own = viewerSide();
  const active = canAct();
  const moveValid = !!draft.move && !!Rules.projectMove(G, currentSide(), draft.move);
  const view = moveValid ? projectedState() : G;
  let summary = '', reason = '', label = '確認本手', enabled = false;
  if (G.done) { summary = `第 ${G.round} 輪對局結束；白 ${G.morale.white}／黑 ${G.morale.black}`; reason = '可檢視末盤與戰報。'; label = '本局已結束'; }
  else if (resolving) { summary = lastSubmitted?.text || `第 ${G.round} 輪雙方已確認`; reason = '本輪結算中：先治療、再同時交戰，接著公布死活與士氣帳。'; label = '結算中'; }
  else if (busy) { summary = lastSubmitted?.text || '保留本手選擇'; reason = '正在送出；本手已鎖定，請勿重複確認。'; label = '正在送出…'; }
  else if (!active) {
    const confirmed = G.confirmations[own];
    const secret = net?.secretTurn;
    summary = lastSubmitted?.round === G.round ? lastSubmitted.text
      : confirmed ? turnSummary(confirmed.move, secret?.round === G.round ? secret.skill : null) : `第 ${G.round} 輪，${sideName(currentSide())}先行`;
    reason = G.phase === 'reveal' ? '雙方已確認／核對技能；本手不可更改。'
      : net?.outbox ? '本手已送出，等待確認；不可更改。'
        : isOnline() && !net?.ready ? connectionMessage
          : confirmed ? '本手已確認，等待對手完成本手。' : `等待${isComputer(currentSide()) ? '電腦' : '對手'}完成本手。`;
    label = G.phase === 'reveal' ? '核對技能中' : '等待對手';
  } else {
    summary = moveValid ? turnSummary(draft.move, draft.skillChosen ? draft.skill : null, view) : `已選${unitTypeName(draft.unitType)}，請點空位`;
    reason = !moveValid ? '還差佈陣：選空位、撤回將軍或略過。'
      : draft.skillStage === 'actor' ? '還差施放者：點棋盤上標「施」的舊棋。'
        : draft.skillStage === 'target' ? '還差救援目標：點標「救」的舊傷兵。'
          : !draft.skillChosen ? '請完成技能選擇，或選「不放技能」。' : '選擇完成；確認前可修改。';
    enabled = moveValid && draft.skillChosen && (!draft.skill || Rules.canUseSkill(view, currentSide(), draft.skill));
  }
  const waiting = matchWaitingPresentation();
  if (waiting && !resolving) {
    reason = waiting.text;
    if (!active || busy) label = waiting.label;
    // A recovery notice does not change readiness, confirmed actions, or drafts.
    // Disable only through the existing canAct/outbox rules above.
  }
  if (!waiting && !G.done && !Rules.weatherReady(G)) {reason=skillNotice || '正在擲本輪天時；結果確定後自動開放佈陣。';label='擲骰中';enabled=false;}
  $('#turnDock').dataset.waitingStage = waiting?.stage || (G.done ? 'done' : busy ? 'sending' : resolving ? 'resolving' : 'choosing');
  renderFieldStatus(waiting);
  $('#turnSummary').textContent = summary;
  $('#confirmReason').textContent = reason;
  $('#confirmTurn').disabled = !enabled;
  $('#confirmTurn').textContent = label;
  let task = reason;
  if (active && draft.skillStage === 'actor') task = `選施放者：點棋盤所有標「施」的合格舊${unitTypeName(Rules.settingsFor(G).skills[draft.skillType].unitType)}其中一枚。`;
  if (active && draft.skillStage === 'target') {
    const actor = Rules.unitById(view, draft.actorId);
    task = `已選將軍 ${coordForId(view, draft.actorId)}，請明選救援目標：` + skillChoices().filter(x => x?.skill === 'heal' && x.actorId === draft.actorId).map(x => {
      const target = Rules.unitById(view, x.targetId);
      return `${Rules.coord(target)} ${target.hp}/${Rules.maxHp(target)}，可補 ${Rules.actualHealAmount(actor, target)}`;
    }).join('；');
  }
  $('#boardTask').textContent = waiting ? reason : skillNotice || task;
  $('#boardTask').hidden = !$('#inspectionSummary').hidden && active && !skillNotice && !waiting;
  const rules = Rules.settingsFor(G), warning = $('#moraleWarning');
  const withdrawal = moveValid && draft.move.kind === 'withdraw' ? rules.withdrawalCost : 0;
  const fee = moveValid && draft.skill ? rules.skills[draft.skill.skill].cost : 0;
  const before = G.morale[currentSide()], after = before - withdrawal - fee;
  warning.hidden = !active || !rules.attackMoraleBonus || (!withdrawal && !fee);
  if (!warning.hidden) warning.textContent = `${before}→${after} 士氣${fee && draft.skill?.skill !== 'heal' ? '（若技能發動）' : ''}；${before >= rules.attackMoraleThreshold && after < rules.attackMoraleThreshold ? '本輪全軍攻擊 +1 將失效' : after >= rules.attackMoraleThreshold ? '本輪全軍攻擊 +1 仍有效' : '未達全軍攻擊加成門檻'}。未結算收入不可付費。`;
  $('#leaveMatch').hidden = !isOnline() || !net;
  $('#restartSolo').hidden=isOnline();
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[ch]);
}

function rememberRoundFlow(result, settledRound) {
  const breakdown = result?.moraleBreakdown;
  if (!breakdown) return;
  roundFlow = [...roundFlow, {
    settledRound,
    white: breakdown.white,
    black: breakdown.black,
    nextRound: G.done ? null : G.round,
    nextSide: G.done ? null : currentSide(),
    aiMove: null,
  }].slice(-3);
}

function renderRoundFlow() {
  const panel = $('#roundUpdate');
  const settlement = G.lastSettlement;
  if (!roundFlow.length && !settlement) {
    $('#roundDetails').hidden = true;
    panel.replaceChildren();
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  $('#roundDetails').hidden = false;
  panel.innerHTML = roundFlow.slice(-2).map(event => {
    const nextLabel = event.nextSide === null ? '對局結束' : isComputer(event.nextSide) ? '電腦先手' : isOnline() ? `${sideName(event.nextSide)}先手` : '你先手';
    const next = event.nextRound === null ? '' : `<strong>第 ${event.nextRound} 輪・${nextLabel}</strong>`;
    const aiMove = event.aiMove ? `<small>電腦本輪行動：${event.aiMove}</small>` : '';
    return `<div class="round-event"><b>第 ${event.settledRound} 輪已結算</b><span>白方士氣 ${event.white.start}→${event.white.final}；黑方士氣 ${event.black.start}→${event.black.final}</span>${next}${aiMove}</div>`;
  }).join('');
  if (settlement) {
    const sign = n => n > 0 ? `+${n}` : String(n);
    const rows = [['撤回','withdrawal'],['技能','skill'],...Object.entries(Rules.formationNames).map(([key,label])=>[label,key]),['擊殺','kills'],['己方陣亡','losses'],['總淨額','net']];
    const deaths = settlement.deaths.map(u => `${sideName(u.owner)}${u.coord}${unitTypeName(u.type)}`).join('、') || '無';
    panel.innerHTML += `<p>第 ${settlement.round} 輪陣亡：${escapeHtml(deaths)}。其餘棋子 HP 已更新。</p><table class="morale-ledger"><caption>本輪士氣帳</caption><thead><tr><th>項目</th><th>白方</th><th>黑方</th></tr></thead><tbody>${rows.map(([label,key])=>`<tr><th>${label}</th><td>${sign(settlement.morale.white[key])}</td><td>${sign(settlement.morale.black[key])}</td></tr>`).join('')}<tr><th>限制 0–100 後</th><td>${settlement.morale.white.start}→${settlement.morale.white.final}</td><td>${settlement.morale.black.start}→${settlement.morale.black.final}</td></tr></tbody></table><ul>${settlement.skills.map(s=>`<li>${sideName(s.side)} ${escapeHtml(s.actor || '')} ${escapeHtml(Chronicle.skillName(s,Rules.settingsFor(G)))}：${s.status === 'activated' ? `已發動，實扣 ${s.cost}${s.target ? `；${s.target} ${s.before}→${s.after} HP，實補 ${s.amount}` : ''}` : escapeHtml(s.reason)}</li>`).join('')}${settlement.promotions.map(p=>`<li>${sideName(p.owner)}將軍 ${p.coord} Lv.${p.level}：${p.hp}/${p.oldMax}→${p.hp}/${p.maxHp}，當前 HP 不變；救援 ${p.oldHeal}→${p.heal}。</li>`).join('')}${settlement.surrounds.map(s=>`<li>${escapeHtml(Chronicle.formationText(s, settlement.hp))}，${escapeHtml(s.award && s.award===s.value?Chronicle.formationCause(s):s.reason)}，實收 ${sign(s.award)}。</li>`).join('')}</ul>`;
    $('#roundDetails').querySelector('summary').textContent = `第 ${settlement.round} 輪已結算：白 ${settlement.morale.white.start}→${settlement.morale.white.final}／黑 ${settlement.morale.black.start}→${settlement.morale.black.final}`;
  }
}

function renderRoundHeader() {
  const frame=playingFrame(),side=currentSide(),gameRules=Rules.settingsFor(G);
  const round=frame?.round??G.round;
  const c=G.campaign;
  if(c)$('#stageInfo').textContent=`${c.stage} · ${Jianghu.stages[c.stage-1].name} · ${round}/${c.limit}${c.trial?' · 對照試玩':''}`;
  if(frame){
    const text=`第 ${round} 輪結算中`;
    $('#phaseLabel').textContent=text;
    $('#turnTitle').textContent=text;
    $('#roundNum').textContent=String(round).padStart(2,'0');
    $('#actionTitle').textContent=text;
    $('#actorBadge').textContent='交戰';
    for(const side of Rules.SIDES){
      $(`#${side}Morale`).innerHTML=`${frame.morale[side]} <small>士氣</small>`;
      $(`#${side}Meter`).style.width=frame.morale[side]+'%';
      $(`#${side}Status`).textContent='結算中';
    }
    return;
  }
  const weatherPending=Rules.weatherEnabled(G)&&!Rules.weatherReady(G);
  const turnStatus = weatherPending?'天時核對中':G.phase === 'reveal' ? '雙方確認・技能揭露' : G.phase === 'done' ? '對局結束'
    : isComputer(side) ? `${playerName(side)}・${side === G.first ? '先手' : '後手'}` : `${playerName(side)}行動`;
  $('#phaseLabel').textContent = `第 ${G.round} 輪・${turnStatus}`;
  $('#turnTitle').textContent = weatherPending?'正在核對本輪天時':G.done ? '對局結束' : G.phase === 'reveal' ? '雙方已確認，準備結算' : isComputer(side) ? `${playerName(side)}${side === G.first ? '先手' : '行動'}` : `${playerName(side)}行動`;
  $('#roundNum').textContent = String(G.round).padStart(2, '0');
  $('#firstPlayer').textContent = sideName(G.first);
  for (const player of Rules.SIDES) {
    $(`#${player}Morale`).innerHTML = `${G.morale[player]} <small>士氣</small>`;
    $(`#${player}Meter`).style.width = `${G.morale[player]}%`;
    const general = Rules.generalOf(G, player);
    const next = general?.level < 2 ? Rules.CONFIG.units.general.levels[general.level + 1] : null;
    const status = general ? `${general.inReserve ? '備戰 ' : ''}Lv.${general.level + 1} · HP ${general.hp}/${Rules.maxHp(general)} · 戰功 ${general.experience}${next ? `/${next.defeats}；下一級救援 ${next.heal}` : '（滿級）'}`
      : G.generalUsed[player] ? '將軍陣亡' : '將軍未部署';
    $(`#${player}Note`).textContent = status;
    $(`#${player}Status`).textContent = `${isOnline() ? player === net?.color ? '你' : '對手' : player === 'white' ? '你' : '電腦'} · ${player === G.first ? '先手' : '後手'}${gameRules.attackMoraleBonus && G.morale[player] >= gameRules.attackMoraleThreshold ? ' · 攻擊+1' : ''}`;
  }
  $('#actorBadge').textContent = playerName(side);
  $('#actionTitle').textContent = G.phase === 'reveal' ? '等待技能揭露' : G.done ? '戰局結算' : '佈陣與暗選技能';
}

// 僅限 GitHub Pages 網頁對局，統計失敗不影響遊戲。
function startPresence() {
  const key = "workshop.small-board-strategy.v1";
  let stopped = false;
  function browserId() {
    let id = localStorage.getItem(key);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(key, id);
    }
    return localStorage.getItem(key) === id ? id : null;
  }
  async function report() {
    if (document.hidden || !navigator.onLine) return;
    try {
      const id = navigator.locks ? await navigator.locks.request(key, browserId) : browserId();
      if (!id || stopped || document.hidden) return;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      try {
        await fetch("https://tools-creative-workshop.lzxpan.chatgpt.site/api/games/small-board-strategy", {
          method: "POST", body: id, credentials: "omit", referrerPolicy: "no-referrer",
          redirect: "error", signal: controller.signal
        });
      } finally { clearTimeout(timeout); }
    } catch { /* 無法使用本機儲存或網路時略過。 */ }
  }
  report();
  const timer = setInterval(report, 25000);
  document.addEventListener("visibilitychange", report);
  window.addEventListener("online", report);
  return () => {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", report);
    window.removeEventListener("online", report);
  };
}

let stopPresence;
function syncPresence() {
  if (location.origin !== "https://lzxpan.github.io") return;
  const live = !G.done && $('#homeScreen').hidden && (!isOnline() || (net?.ready && playingMatch(net)));
  if (live && !stopPresence) stopPresence = startPresence();
  if (!live && stopPresence) {
    stopPresence();
    stopPresence = null;
  }
}

function render() {
  if (!G) return;
  syncPresence();
  const focused = document.activeElement;
  const focusCell = focused?.classList.contains('cell') ? { x: focused.dataset.x, y: focused.dataset.y } : null;
  const focusSelector = focused?.id ? `#${focused.id}` : focused?.dataset?.unitType ? `[data-unit-type="${focused.dataset.unitType}"]${focused.dataset.unitId ? `[data-unit-id="${focused.dataset.unitId}"]` : ':not([data-unit-id])'}` : focused?.dataset?.skillChoice ? `[data-skill-choice="${focused.dataset.skillChoice}"]` : focused?.dataset?.moveSelection ? `[data-move-selection="${focused.dataset.moveSelection}"]` : null;
  reconcileDraft();
  renderBoard();
  const side = currentSide();
  const gameRules = Rules.settingsFor(G);
  $('#rulesSkillText').textContent = `槍兵破陣突刺（耗 ${gameRules.skills.charge.cost}，攻擊 +3）、盾兵架盾（耗 ${gameRules.skills.guard.cost}，防禦 +3）、將軍整隊救援（耗 ${gameRules.skills.heal.cost}，治療相鄰受傷友軍）。技能費用結算後至少保留 1 士氣；無接敵的突刺／架盾不發動也不扣費。`;
  const formation=gameRules.shape;
  $('#rulesSurroundText').textContent = `己方新落點連接舊友軍，至少一枚接敵，佈陣後有兩氣以上且兩枚戰後存活，連氣 +${formation.link}。${formation.repeat!=null?'若接回上輪實收連氣分的那枚棋所在的同一串，本輪連氣只得 +'+formation.repeat+'。隔輪、改接別串或上輪未實收連氣，恢復原分。':''}若救起原本一氣的接敵舊棋，改得解圍 +${formation.rescue}，同一入場棋限領一次。把接敵舊敵棋從兩氣壓至一氣，戰後存活得逼氣 +${formation.pressure}。${gameRules.surroundBeforeCombat ? '雙方佈陣後零氣、接敵且未計分的敵棋先記包圍收入，同輪擊殺可另加分' : '交戰前零氣、接觸敵軍且交戰後仍存活的敵棋才給包圍分'}，每枚累計最多 +${gameRules.surroundMoralePerUnit}（已逼氣只補差額）。包圍、解圍、逼氣、連氣依序計入，同類按棋子編號，合計每輪最多 +${gameRules.surroundMoraleCap}，達上限未入帳者也標記，重派不重置。擊倒盾／槍／將軍使攻方 +3／+3／+8、守方 −${gameRules.units.shield.moraleOnDeath}／−${gameRules.units.spear.moraleOnDeath}／−14。全輪收支合併，再限制 0–100。`;
  $('#rulesMoraleText').textContent = gameRules.attackMoraleBonus ? `高士氣：扣除撤回及合法技能成本後、尚未加本輪收入的士氣至少 ${gameRules.attackMoraleThreshold}，本輪全軍攻擊 +${gameRules.attackMoraleBonus}。技能費至少保留 1，不得預支戰果。` : '本變體不提供高士氣攻擊加成；技能仍不得預支戰果，付費後至少剩 1。';
  $('#variantLabel').textContent = Rules.weatherEnabled(G)?rulesProfileName(G.profile):G.profile;
  $('.score-row').classList.toggle('has-attack-bonus', !!gameRules.attackMoraleBonus);
  $('.score-row').style.setProperty('--attack-threshold', `${gameRules.attackMoraleThreshold}%`);
  $('#lobbyVersion').textContent = `${GAME_VERSION} · ${rulesProfileName(NETWORK_PROFILE)}；只與相同規則配對。`;
  renderRoundHeader();
  $('#actionContent').innerHTML = actionContent(side);
  renderTurnDock();
  renderRoundFlow();
  $('#stepMove').classList.toggle('active', G.phase === 'turn' && !draft.move && !draft.skillStage);
  $('#stepSkill').classList.toggle('active', G.phase === 'turn' && !!draft.move && (!!draft.skillStage || draft.skillChosen));
  $('#stepBattle').classList.toggle('active', G.phase === 'reveal' || G.done);
  const pendingOpponent = isOnline() && net && G.confirmations[other(net.color)];
  $('#instructionLine').textContent = G.done
    ? `對局結束：${G.result?.reason || ''}`
    : G.phase === 'reveal' ? '雙方已確認。技能揭露後先結算技能，再同時交戰。'
      : isComputer(side) ? '電腦只讀取公開盤面與候選回應，不會讀取你尚未公開的技能。'
        : isOnline() ? pendingOpponent ? '對手已確認佈陣與技能承諾；技能內容仍不可見。' : '在同一行動區完成佈陣與暗選技能，確認前可修改。'
          : '每輪完成佈陣 A 與技能 B，再按一次「確認本手」。';
  BattleReports.update(G);
  renderMatchExtras();
  renderBattleDecision();
  renderDifficulty();
  campaignBar();
  renderBattlePresentation();
  renderWeather();
  const waiting = matchWaitingPresentation();
  if (waiting) $('#instructionLine').textContent = waiting.text;
  if ($('#result').open && !G.done) $('#result').close();
  if (G.done && !resultDismissed) showResultAfterPresentation();
  if (focusCell && !document.querySelector('dialog[open]')) boardEl.querySelector(`[data-x="${focusCell.x}"][data-y="${focusCell.y}"]`)?.focus({ preventScroll: true });
  else if (focusSelector && !document.querySelector('dialog[open]')) {
    const restored = $(focusSelector); if (restored && !restored.disabled) restored.focus({ preventScroll:true });
  }
  else if ($('#battleDrawer').open && focused && !focused.isConnected) $('#battleDrawerTitle').focus({preventScroll:true});
  persistSession();
  saveLocalGame();
  ensureWeather();
}

function showResult() {
  if (!G.done) return;
  const presentation=Rules.resultPresentation(G);
  $('#resultTitle').textContent = presentation?.title || '結果核對中';
  const resultKey=presentation?JSON.stringify(presentation):'pending';
  if(presentation){
    if(!$('#result').open||$('#result').dataset.resultKey!==resultKey)renderTurningPoints();
  }else $('#resultTurningPoints').replaceChildren();
  $('#result').dataset.resultKey=resultKey;
  $('#resultText').textContent = presentation
    ? (presentation.reason.startsWith('第 ') ? presentation.reason : `${presentation.reason} 第 ${presentation.round} 輪，白方 ${presentation.morale.white}／黑方 ${presentation.morale.black} 士氣。`)
    : '終局資料尚未一致，暫不宣布勝方。請保留本頁並重新連線核對；目前棋盤與戰報仍可檢視。';
  $('#resultRestart').textContent = isOnline() ? '重新快速配對' : '再與電腦對戰';
  $('#resultRestart').disabled=!presentation;
  campaignResult(presentation);
  if(presentation&&lastResultSound!==G.gameId){
    lastResultSound=G.gameId;
    WarSound.effect(presentation.winner?(presentation.winner===(isOnline()?net?.color:'white')?'victory':'defeat'):'morale');
  }
  if(!$('#result').open)$('#result').showModal();
}

function resetDraft() { draft = emptyDraft(); skillNotice = ''; }

async function confirmTurn() {
  const side = currentSide();
  if (!canAct(side) || busy || !draft.move || !draft.skillChosen) return;
  const view = Rules.projectMove(G, side, draft.move);
  if (!view || draft.skill && !Rules.canUseSkill(view, side, draft.skill)) return;
  const move = structuredClone(draft.move), skill = draft.skill ? { ...draft.skill } : null;
  const actionId = randomId();
  const context = net, generation = onlineGeneration, gameId = G.gameId, round = G.round;
  lastSubmitted = { round, text: turnSummary(move, skill, view) };
  busy = true;
  render();
  if (isOnline()) {
    try {
      const salt = randomId() + randomId();
      const commitment = await skillCommitment({ gameId: G.gameId, round: G.round, actor: side, actionId, skill, salt });
      if (net !== context || generation !== onlineGeneration || G.gameId !== gameId || G.round !== round) return;
      const payload = { type: 'turn', rulesVersion: RULES_VERSION, gameId: G.gameId, round: G.round, actor: side, actionId, move, commitment };
      net.secretTurn = { round: G.round, actor: side, actionId, skill, salt };
      net.outbox = payload;
      net.rejectedDraft = structuredClone(draft);
      net.reveals = net.reveals || {};
      resetDraft();
      persistSession();
      if (net.host) await acceptTurn(payload, net.userId, true);
      else net.send(payload, { target: net.partnerId });
      if (net !== context || generation !== onlineGeneration) return;
      busy = false;
      render();
    } catch (error) {
      if (generation !== onlineGeneration || net !== context) return;
      busy = false;
      $('#instructionLine').textContent = `本手未送出：${error.message}`;
      render();
    }
    return;
  }
  const result = Rules.applyTurn(G, side, move, { actionId });
  busy = false;
  if (!result.ok) { $('#instructionLine').textContent = result.reason; render(); return; }
  roundSecrets[side] = { actionId, skill };
  resetDraft();
  render();
  if (isComputer(currentSide())) scheduleAiTurn();
  else resolveLocalIfReady();
}

function aiTurnKey() {
  return G ? `${G.gameId || 'local'}:${G.round}:${currentSide()}:${G.revision}` : '';
}

function scheduleAiTurn() {
  if (!G || G.done || !Rules.weatherReady(G) || !isComputer(currentSide())) return;
  const key = aiTurnKey();
  if (aiTimerKey === key || aiRunKeys.has(key)) return;
  if (aiTimer) clearTimeout(aiTimer);
  aiTimerKey = key;
  aiTimer = setTimeout(() => runAiTurn(key), 120);
  render();
}

async function runAiTurn(expectedKey = aiTurnKey()) {
  if (aiTimerKey === expectedKey) { aiTimer = null; aiTimerKey = null; }
  if (!G || G.done || !Rules.weatherReady(G) || !isComputer(currentSide()) || expectedKey !== aiTurnKey() || aiRunKeys.has(expectedKey)) return;
  aiRunKeys.add(expectedKey);
  const side = currentSide();
  const game=G;let turn;
  try{turn=await requestAiTurn(G,side,G.aiDifficulty||'standard');}catch{if(G===game&&expectedKey===aiTurnKey())turn=Rules.chooseAiTurn(G,side,Rules.aiRandom(G,side),{difficulty:G.aiDifficulty||'standard'});}
  if(G!==game||expectedKey!==aiTurnKey()||G.done)return;
  await currentTurnPresentation();
  if(G!==game||expectedKey!==aiTurnKey()||G.done)return;
  turn ||= { move: { kind:'skip' }, skill:null };
  let selectedTurn = turn;
  let actionId = `ai-${randomId()}`;
  const applied = Rules.applyTurn(G, side, selectedTurn.move, { actionId });
  if (!applied.ok) {
    selectedTurn = { move: { kind: 'skip' }, skill: null };
    actionId = `ai-fallback-${randomId()}`;
    const fallback = Rules.applyTurn(G, side, selectedTurn.move, { actionId });
    if (!fallback.ok) { logPublic('電腦行動驗證失敗，等待重新開始。'); render(); return; }
  }
  recordAiChoice(selectedTurn);
  if (selectedTurn.move.kind === 'deploy') {
    const unit = Rules.boardUnitAt(G, selectedTurn.move.x, selectedTurn.move.y);
    if (unit?.owner === side) {
      const cue = [...roundFlow].reverse().find(event => event.nextRound === G.round && event.nextSide === side);
      if (cue) cue.aiMove = `落子 ${Rules.coord(unit)}`;
    }
  }
  roundSecrets[side] = { actionId, skill: selectedTurn.skill || null };
  render();
  if (G.phase === 'reveal') resolveLocalIfReady();
}

function resolveLocalIfReady() {
  if (!G || resolving || G.phase !== 'reveal' || !roundSecrets.white || !roundSecrets.black) return;
  const settledRound = G.round;
  resolving = true; render();
  let result;
  try { result = Rules.resolveRound(G, { white: roundSecrets.white.skill, black: roundSecrets.black.skill }); }
  finally { resolving = false; }
  if (!result.ok) { logPublic(result.reason); render(); return; }
  rememberRoundFlow(result, settledRound);
  roundSecrets = { white: null, black: null };
  resetDraft();
  render();
  if (!G.done && isComputer(currentSide())) scheduleAiTurn();
}

function unitTypeName(type) { return Rules.CONFIG.units[type]?.name || ''; }

async function loadOnlineTransport() {
  const path = window.FANGCUN_ONLINE_CONFIG?.transport === 'webrtc' ? './vendor/trystero-nostr.js' : './relay-room.mjs';
  if (!transportLoad) transportLoad = import(new URL(`${path}?v=${GAME_VERSION}`, location.href).href);
  return transportLoad;
}

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!turnstileLoad) {
    turnstileLoad = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      const timer = setTimeout(() => { script.remove(); reject(new Error('連線驗證服務逾時。')); }, 15000);
      script.onload = () => {
        clearTimeout(timer);
        if (window.turnstile) resolve(window.turnstile);
        else reject(new Error('連線驗證服務載入失敗。'));
      };
      script.onerror = () => { clearTimeout(timer); script.remove(); reject(new Error('無法連接驗證服務。')); };
      document.head.append(script);
    }).catch(error => { turnstileLoad = null; throw error; });
  }
  return turnstileLoad;
}

function verifyConnection(sitekey) {
  return new Promise((resolve, reject) => {
    const dialog = $('#connectionCheck');
    const container = $('#connectionWidget');
    let finished = false, widgetId = null;
    const finish = (error, token) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (widgetId != null) window.turnstile?.remove(widgetId);
      container.replaceChildren();
      dialog.close();
      cancelConnectionCheck = null;
      if (error) reject(error); else resolve(token);
    };
    const timer = setTimeout(() => finish(new Error('連線驗證逾時，請重試。')), 120000);
    cancelConnectionCheck = () => finish(new Error('已取消連線驗證。'));
    dialog.showModal();
    loadTurnstile().then(api => {
      if (finished) return;
      widgetId = api.render(container, {
        sitekey, action: 'fangcun-turn', theme: 'dark',
        callback: token => finish(null, token),
        'error-callback': () => { finish(new Error('連線驗證失敗，請重試。')); return true; },
        'expired-callback': () => finish(new Error('連線驗證已過期，請重試。')),
      });
    }).catch(error => finish(error));
  });
}

function setOnlineStartBusy(value) {
  onlineStartBusy = value;
  const occupied = net?.stage === 'queue' || net?.stage === 'match' && !net.failed;
  for (const id of ['quickMatch', 'createInvite', 'joinInvite']) $(`#${id}`).disabled = value || !!occupied;
}

async function createOnlineRoom(roomName, options) {
  const generation = onlineGeneration;
  await onlineCleanup;
  onlineModuleLoad ||= import(new URL(`./online.mjs?v=${GAME_VERSION}`, location.href).href);
  const [transport, helpers] = await Promise.all([loadOnlineTransport(), onlineModuleLoad, ensureMatchFlow()]);
  onlineHelpers = helpers;
  turnProvider ||= helpers.createTurnProvider({ transport: 'relay', ...(window.FANGCUN_ONLINE_CONFIG || {}) }, { verify: verifyConnection });
  return helpers.joinWithTurn({ joinRoom: transport.joinRoom, provider: turnProvider, roomName,
    options: { appId: ONLINE_APP_ID, ...options }, isCurrent: () => generation === onlineGeneration });
}

function closeOnlineRoom(room) {
  if (!room) return;
  const cleanup = Promise.resolve().then(() => room.leave()).catch(() => {});
  onlineCleanup = Promise.all([onlineCleanup, cleanup]).then(() => {});
}

function releaseMatchQueue(ctx) {
  const queue = ctx?.lobby || (ctx?.stage === 'queue' ? ctx : null);
  if (!queue || queue.closed) return;
  queue.closed = true;
  clearInterval(queue.interval);
  clearTimeout(queue.timeout);
  queue.unsubscribe?.();
  closeOnlineRoom(queue.room);
}

function clearMatchTimers(ctx) {
  clearTimeout(ctx?.connectTimer);
  clearInterval(ctx?.handshakeTimer);
}

function matchConnected(ctx) {
  clearMatchTimers(ctx);
  releaseMatchQueue(ctx);
}

function failMatchConnection(ctx, message) {
  if (net !== ctx || ctx.ready || ctx.failed) return;
  ctx.failed = true;
  clearMatchTimers(ctx);
  releaseMatchQueue(ctx);
  closeOnlineRoom(ctx.room);
  onlineStatus(message, false, 'failed');
  setOnlineStartBusy(false);
  render();
}

function shortPairId(a, b) {
  const value = [a, b].sort().join('|');
  let hashA = 0x811c9dc5, hashB = 0x9e3779b9;
  for (let index = 0; index < value.length; index++) {
    const char = value.charCodeAt(index);
    hashA = Math.imul(hashA ^ char, 0x01000193);
    hashB = Math.imul(hashB ^ char, 0x85ebca6b);
  }
  return `quick-${(hashA >>> 0).toString(16)}${(hashB >>> 0).toString(16)}`;
}

function sessionStorageKey() { return 'fangcun.online-session.v2'; }

function persistSession() {
  if (!net || net.stage !== 'match') return;
  const value = {
    rulesVersion: RULES_VERSION, profile: NETWORK_PROFILE, roomName: net.roomName, password: net.password, host: net.host,
    matchPhase: net.matchPhase, opening: net.opening, chat: net.chat,
    color: net.color, expectedPartner: null, peerToken: net.peerToken, gameId: G?.gameId || net.gameId,
    state: G ? Rules.publicSnapshot(G) : null, secretTurn: net.secretTurn || null,
    outbox: net.outbox || null, rejectedDraft: net.rejectedDraft || null, reveals: net.host ? net.reveals : null,
    draft: net.outbox ? net.rejectedDraft || null : draft,
    weatherExchange:net.weatherExchange || null,
  };
  try { sessionStorage.setItem(sessionStorageKey(), JSON.stringify(value)); } catch { /* storage may be disabled */ }
}

function clearSavedSession() {
  try { sessionStorage.removeItem(sessionStorageKey()); } catch { /* storage may be disabled */ }
}

function acceptPublicState(state) {
  if (!onlineHelpers?.validPublicState(state, publicStateConfig())) { onlineStatus('收到格式不符的對局資料，未更新棋盤。'); return false; }
  if (!state || state.rulesVersion !== RULES_VERSION || state.profile !== NETWORK_PROFILE || state.matchMode !== 'online') return false;
  if (net?.gameId && state.gameId !== net.gameId) return false;
  if (G?.gameId === state.gameId && Number(state.revision) < Number(G.revision)) return false;
  if(state.done&&!Rules.resultPresentation(state)){
    onlineStatus('收到不一致的終局資料，未更新棋盤或宣布勝方；請保留本頁重新連線核對。',false,'verifying');return false;
  }
  if(G?.gameId===state.gameId&&Rules.resultPresentation(G)
    &&JSON.stringify(Rules.publicSnapshot(G))!==JSON.stringify(Rules.publicSnapshot(state))){
    onlineStatus('已確認的終局已保留，忽略衝突或晚到的對局資料。',false,'verifying');return false;
  }
  const previousDraft = draft;
  const previousRound = G?.round;
  const previousMorale = G?.morale ? { ...G.morale } : null;
  G = Rules.publicSnapshot(state);
  if (previousRound && (G.round > previousRound || G.done) && previousMorale && !roundFlow.some(event => event.settledRound === G.lastSettlement?.round)) {
    roundFlow = [...roundFlow, {
      settledRound: G.lastSettlement?.round || previousRound,
      white: G.lastSettlement?.morale.white || { start: previousMorale.white, final: G.morale.white },
      black: G.lastSettlement?.morale.black || { start: previousMorale.black, final: G.morale.black },
      nextRound: G.done ? null : G.round,
      nextSide: G.done ? null : currentSide(),
      aiMove: null,
    }].slice(-3);
  }
  net.gameId = G.gameId;
  if (net.outbox) {
    const confirmed = G.confirmations[net.color];
    if (confirmed?.actionId === net.outbox.actionId) { net.outbox = null; net.rejectedDraft = null; }
  }
  resetDraft();
  if (!net.outbox && !G.confirmations[net.color] && currentSide() === net.color && previousDraft?.move
    && Rules.projectMove(G, net.color, previousDraft.move)) draft = previousDraft;
  if (net.outbox) attemptOutbox();
  render();
  persistSession();
  return true;
}

async function skillCommitment({ gameId, round, actor, actionId, skill, salt }) {
  if (!crypto.subtle) throw new Error('此瀏覽器不支援技能承諾；請使用 HTTPS 或 localhost。');
  const canonical = skill ? { skill: skill.skill, actorId: skill.actorId, ...(skill.targetId == null ? {} : { targetId: skill.targetId }) } : null;
  const payload = JSON.stringify([RULES_VERSION, NETWORK_PROFILE, gameId, round, actor, actionId, canonical, salt]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}

function sendState(target = net?.partnerId) {
  if (!net?.host || !net.ready || !target || !G) return;
  net.send({ type: 'state', rulesVersion: RULES_VERSION, gameId: G.gameId, state: Rules.publicSnapshot(G) }, { target });
}

function handleHandshake(message, sender) {
  if (!net || !net.host) return;
  const reject = reason => recordHandshake(net,'receive','hello','rejected',reason,sender);
  if (message.rulesVersion !== RULES_VERSION) { reject('rules-version-mismatch'); return; }
  if (typeof message.peerToken !== 'string' || !message.peerToken || message.peerToken.length > 128) { reject('invalid-peer-token'); return; }
  if (net.expectedPartner && sender !== net.expectedPartner && !net.disconnectedAt) { reject('unexpected-peer'); return; }
  if (message.gameId && message.gameId !== net.gameId) { reject('game-id-mismatch'); return; }
  if (net.peerToken && message.peerToken !== net.peerToken) { reject('peer-token-mismatch'); return; }
  if (!net.peerToken) net.peerToken = message.peerToken;
  net.partnerId = sender;
  net.ready = true;
  net.waitingFor = null;
  recordHandshake(net,'receive','hello','accepted','identity-and-game-verified',sender);
  net.failed = false;
  net.disconnectedAt = null;
    net.peerDeparture = null;
    net.recoveryWindowElapsed = false;
  if (net.disconnectTimer) clearTimeout(net.disconnectTimer);
  net.expectedPartner = null;
  matchConnected(net);
  if ($('#onlineLobby').open) $('#onlineLobby').close();
  onlineStatus(playingMatch(net) ? '對手已恢復；棋局與私密承諾保留。' : '雙方已連線，請選先手或後手；核對完成才開局。', playingMatch(net), playingMatch(net)?'ready':'verifying');
  net.send({ type: 'welcome', rulesVersion: RULES_VERSION, gameId: G.gameId,
    color: playingMatch(net) ? other(net.color) : null, matchPhase: net.matchPhase,
    opening: matchFlow.publicOpening(net.opening), state: Rules.publicSnapshot(G) }, { target: sender });
  if (!playingMatch(net)) advanceOpening(net);
  if (G.phase === 'reveal') requestOnlineReveal();
  persistSession();
  render();
}

async function acceptTurn(message, sender, local = false) {
  if (!net?.host || !net.ready || !playingMatch(net) || (!local && sender !== net.partnerId)) return false;
  if (message.rulesVersion !== RULES_VERSION || message.gameId !== G.gameId || message.round !== G.round) return false;
  const expectedActor = local ? net.color : other(net.color);
  if (message.actor !== expectedActor || !/^[a-f0-9]{64}$/i.test(message.commitment || '')) return false;
  const previous = G.confirmations[message.actor];
  if (previous) {
    if (previous.actionId === message.actionId) sendState(sender);
    return previous.actionId === message.actionId;
  }
  if (message.actor !== currentSide()) return false;
  const result = Rules.applyTurn(G, message.actor, message.move, { actionId: message.actionId, commitment: message.commitment });
  if (!result.ok) {
    if (!local) net.send({ type: 'turn-rejected', gameId: G.gameId, round: G.round, actionId: message.actionId, reason: result.reason }, { target: sender });
    return false;
  }
  if (local) { net.outbox = null; net.rejectedDraft = null; }
  persistSession();
  sendState();
  render();
  if (G.phase === 'reveal') requestOnlineReveal();
  return true;
}

async function requestOnlineReveal() {
  if (!net?.host || G.phase !== 'reveal' || !G.confirmations.white || !G.confirmations.black) return;
  if (net.revealRequestedRound !== G.round) {
    net.revealRequestedRound = G.round;
    net.send({ type: 'reveal-request', rulesVersion: RULES_VERSION, gameId: G.gameId, round: G.round,
      actions: { white: G.confirmations.white.actionId, black: G.confirmations.black.actionId } }, { target: net.partnerId });
  }
  const localSecret = net.secretTurn;
  if (localSecret && localSecret.round === G.round && G.confirmations[net.color]?.actionId === localSecret.actionId) {
    net.reveals[net.color] = { actionId: localSecret.actionId, skill: localSecret.skill, salt: localSecret.salt };
  }
  persistSession();
  await finishOnlineResolutionIfReady();
}

async function finishOnlineResolutionIfReady() {
  if (!net?.host || resolving || G.phase !== 'reveal' || !net.reveals.white || !net.reveals.black) return;
  const settledRound = G.round;
  const intents = { white: net.reveals.white.skill, black: net.reveals.black.skill };
  resolving = true; render();
  let result;
  try { result = Rules.resolveRound(G, intents); }
  finally { resolving = false; }
  if (!result.ok) { onlineStatus(result.reason); sendState(); return; }
  rememberRoundFlow(result, settledRound);
  net.secretTurn = null;
  net.outbox = null;
  net.reveals = {};
  net.revealRequestedRound = null;
  resetDraft();
  sendState();
  render();
  persistSession();
}

async function sendPrivateReveal(message) {
  if (net?.host || message.gameId !== G?.gameId || message.round !== G?.round || G?.phase !== 'reveal') return;
  const secret = net?.secretTurn;
  const ownConfirmation = G.confirmations[net.color];
  if (!secret || !ownConfirmation || secret.round !== G.round || secret.actionId !== ownConfirmation.actionId
    || message.actions?.[net.color] !== secret.actionId) {
    onlineStatus('本機找不到已確認本手的私密技能資料；不會替你假造揭露。請嘗試重連或恢復本分頁。');
    return;
  }
  net.send({ type: 'skill-reveal', rulesVersion: RULES_VERSION, gameId: G.gameId, round: G.round,
    actor: net.color, actionId: secret.actionId, skill: secret.skill, salt: secret.salt }, { target: net.partnerId });
}

async function receiveReveal(message, sender) {
  if (!net?.host || sender !== net.partnerId || message.rulesVersion !== RULES_VERSION || message.gameId !== G.gameId
    || message.round !== G.round || G.phase !== 'reveal') return;
  const actor = other(net.color), confirmation = G.confirmations[actor];
  if (message.actor !== actor || !confirmation || message.actionId !== confirmation.actionId || typeof message.salt !== 'string') return;
  const skill = message.skill == null ? null : { skill: message.skill.skill, actorId: Number(message.skill.actorId), ...(message.skill.targetId == null ? {} : { targetId: Number(message.skill.targetId) }) };
  const expected = await skillCommitment({ gameId: G.gameId, round: G.round, actor, actionId: message.actionId, skill, salt: message.salt });
  if (!net?.host || message.gameId !== G?.gameId || message.round !== G.round || G.phase !== 'reveal' || sender !== net.partnerId) return;
  if (expected !== confirmation.commitment) return;
  const previous = net.reveals[actor];
  if (previous) {
    if (previous.actionId === message.actionId && previous.salt === message.salt) await finishOnlineResolutionIfReady();
    return;
  }
  net.reveals[actor] = { actionId: message.actionId, skill, salt: message.salt };
  persistSession();
  await finishOnlineResolutionIfReady();
}

function attemptOutbox() {
  if (!net || !net.outbox || !net.ready || net.host || !G || G.gameId !== net.gameId) return;
  const payload = net.outbox;
  const accepted = G.confirmations[payload.actor]?.actionId === payload.actionId;
  if (accepted) { net.outbox = null; persistSession(); return; }
  if (payload.round === G.round && currentSide() === net.color && !G.confirmations[net.color]) {
    net.send(payload, { target: net.partnerId });
  }
}

function updateConnectionDiagnostics() {
  if ($('#connectionDiagnostics')) $('#connectionDiagnostics').textContent = JSON.stringify({ diagnosticId,
    rulesVersion: RULES_VERSION, profile: NETWORK_PROFILE, roomProtocol:ROOM_PROTOCOL, gameId: net?.gameId || null, color: net?.color || null,
    self:net?.room?.getPeerDiagnosticId?.(net.userId||net.selfId)||null,
    transport:window.FANGCUN_ONLINE_CONFIG?.transport==='webrtc'?'webrtc':'relay',
    startedAtUtc:connectionStartedAtUtc, waitingFor:net?.waitingFor||null, peerAccepted:!!net?.partnerId,
    matchPhase: net?.matchPhase || null, phase: connectionPhase, stages: connectionTrace, events:connectionEvents }, null, 2);
}

function recordConnectionEvent(ctx, event) {
  if (ctx && net !== ctx) return;
  connectionEvents.push({ ...event,scope:ctx?.stage||'connection', elapsedMs:Math.round(performance.now()-connectionStarted) });
  if (connectionEvents.length>192) connectionEvents.splice(24,1);
  updateConnectionDiagnostics();
}

function recordHandshake(ctx,direction,type,decision,reason,sender) {
  recordConnectionEvent(ctx,{layer:'game',direction,type,decision,reason,
    ...(sender?{peer:ctx?.room?.getPeerDiagnosticId?.(sender)||'peer'}:{})});
}

function onlineStatus(message, connected = false, phase = null) {
  connectionMessage = message;
  const next = connected ? 'ready' : phase || connectionPhase;
  if (next !== connectionPhase) {
    connectionPhase = next;
    connectionTrace.push({ phase: next, elapsedMs: Math.round(performance.now() - connectionStarted) });
    connectionTrace = connectionTrace.slice(-24);
  }
  if ($('#onlineStatus')) {
    $('#onlineStatus').textContent = message;
    $('#onlineStatus').classList.toggle('connected', connected);
  }
  if (G && G.matchMode === 'online' && !$('#onlineLobby').open) $('#instructionLine').textContent = message;
  const phases = ['searching','found','connecting','verifying','ready'];
  const at = phases.indexOf(connectionPhase);
  $('#connectionStages')?.querySelectorAll('li').forEach((item, index) => {
    item.classList.toggle('current', index === at);
    if (index === at) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
  });
  updateConnectionDiagnostics();
  // No board packet is needed to update a recovery notice in the battlefield.
  if (G && isOnline()) renderTurnDock();
}

function resumeSession(session) {
  const generation = onlineGeneration;
  net = null;
  $('#matchMode').value = 'online';
  G = session.state ? Rules.publicSnapshot(session.state) : Rules.createState({ mode: 'online', gameId: session.gameId,profile:NETWORK_PROFILE });
  draft = session.draft || emptyDraft();
  roundSecrets = { white: null, black: null };
  render();
  connectMatchRoom(session.roomName, { ...session, resume: true }).catch(error => { if (generation === onlineGeneration) onlineStatus(`重連失敗：${error.message}`, false, 'failed'); });
}

async function connectMatchRoom(roomName, options) {
  const generation = onlineGeneration;
  const { room, self, describeError } = await createOnlineRoom(roomName, { maxUsers: 2, password: options.password || undefined });
  if (generation !== onlineGeneration) { closeOnlineRoom(room); return; }
  const { send, onMessage } = room.makeAction('game-msg');
  const ctx = {
    stage: 'match', room, roomName, password: options.password || '', userId: self.userId,
    partnerId: null, host: !!options.host, color: options.resume ? options.color : null, send,
    matchPhase: options.resume ? options.matchPhase : 'choosing-order',
    opening: options.opening || matchFlow.createOpeningState(), chat: options.chat || matchFlow.createChatState(),
    gameId: options.gameId || G?.gameId || null, peerToken: options.peerToken || (options.host ? null : randomId()),
    expectedPartner: options.expectedPartner || null, ready: false, secretTurn: options.secretTurn || null,
    outbox: options.outbox || null, reveals: options.reveals || {}, revealRequestedRound: null,
    disconnectedAt: null, disconnectTimer: null, restoring:!!options.resume, aiHistory: [], waitingFor:'presence',
    weatherExchange:options.weatherExchange || null,weatherSent:null,weatherError:null,
    lobby: options.lobby || null, failed: false, connectTimer: null, handshakeTimer: null, generation,
  };
  net = ctx;
  const sendHello = (force = false) => {
    if (net !== ctx || (!force && ctx.ready) || ctx.failed || ctx.host || !ctx.partnerId || ctx.helloInFlight) return;
    ctx.helloInFlight=true;
    ctx.send({ type: 'hello', rulesVersion: RULES_VERSION, gameId: ctx.gameId, peerToken: ctx.peerToken }, { target: ctx.partnerId }).catch(()=>{}).finally(()=>{ctx.helloInFlight=false;});
  };
  ctx.sendHello = sendHello;
  ctx.send = (message, target) => {
    const pending = Promise.resolve().then(() => {
      if (net !== ctx || generation !== onlineGeneration || ctx.failed) return;
      if (HANDSHAKE_DIAGNOSTIC_TYPES.has(message.type)) recordHandshake(ctx,'send',message.type,'sent','common-version-envelope',target?.target);
      return send({ rulesVersion: RULES_VERSION, profile: NETWORK_PROFILE, ...message }, target);
    });
    pending.catch(() => { if (net === ctx && !ctx.failed) onlineStatus('訊息尚未確認，正在重試，暫不需操作；尚未收到的動作不會算作已確認。', false, 'retrying'); });
    return pending;
  };
  room.onDiagnostic?.(event=>recordConnectionEvent(ctx,{...event,transportElapsedMs:event.elapsedMs}),{replay:true});
  ctx.connectTimer = setTimeout(() => {
    recordHandshake(ctx,'local','timeout','expired','no-room-peer-accepted');
    if(net===ctx&&!ctx.ready&&!ctx.failed)onlineStatus('等待對戰連線逾時提醒：尚未接受房內對手，房間仍保持開放並繼續接收。可繼續等候，或離開重新建立；請保留雙端連線診斷。',false,'waiting');
  }, ROOM_WAIT_MS);
  onMessage((message, metadata) => {
    if (net !== ctx || ctx.failed) return;
    ctx.receiveChain = (ctx.receiveChain || Promise.resolve()).then(() => { if (net === ctx) return receiveOnlineMessage(message, metadata?.userId); }).catch(() => { if (net === ctx) onlineStatus('對局訊息處理失敗，請保留本分頁並重新連線。'); });
    return ctx.receiveChain;
  });
  room.onUserJoin(({ userId }) => {
    if (net !== ctx || ctx.failed) return;
    if (userId === ctx.userId) return;
    if (ctx.expectedPartner && userId !== ctx.expectedPartner && !ctx.disconnectedAt) {
      recordHandshake(ctx,'receive','room-peer','rejected','unexpected-peer',userId);
      onlineStatus('快速配對收到非指定連線，已忽略。');
      return;
    }
    if (ctx.partnerId && ctx.partnerId !== userId && !ctx.disconnectedAt) { recordHandshake(ctx,'receive','room-peer','rejected','seat-already-filled',userId); return; }
    ctx.partnerId = userId;
    ctx.waitingFor = ctx.host?'hello':'welcome';
    recordHandshake(ctx,'receive','room-peer','accepted','presence-accepted',userId);
    clearTimeout(ctx.connectTimer);
    ctx.connectTimer = setTimeout(() => {
      recordHandshake(ctx,'local','timeout','expired',ctx.host?'waiting-for-hello':'waiting-for-welcome');
      if(net===ctx&&!ctx.ready&&!ctx.failed)onlineStatus('對局握手逾時提醒：已等待60秒，仍在重試hello／welcome，房間沒有關閉。可繼續等候或離開；請保留雙端連線診斷。',false,'waiting');
    }, HANDSHAKE_WAIT_MS);
    if (ctx.host) {
      ctx.send({type:'host-presence',gameId:ctx.gameId},{target:userId});
      onlineStatus(ctx.peerToken ? '等待已驗證的對手重連…' : '對手已連線，正在驗證規則版本與本局資料…', false, 'verifying');
    } else {
      onlineStatus('已找到房間對手，正在驗證規則與本局資料…', false, 'verifying');
      sendHello();
      clearInterval(ctx.handshakeTimer);
      ctx.handshakeTimer = setInterval(sendHello, 1000);
      persistSession();
    }
  }, { replay: true });
  room.onUserLeave(({ userId, reason }) => {
    if (net !== ctx || ctx.failed) return;
    if (userId !== ctx.partnerId) return;
    const alreadyDisconnected = !!ctx.disconnectedAt;
    if (!alreadyDisconnected) ctx.disconnectedAt = Date.now();
    ctx.peerDeparture = reason === 'room-left' ? 'room-left' : 'unavailable';
    if (!alreadyDisconnected) ctx.recoveryWindowElapsed = false;
    ctx.ready = false;
    recordConnectionEvent(ctx, {layer:'game',direction:'receive',type:'peer-departure',decision:'accepted',reason:ctx.peerDeparture});
    onlineStatus(ctx.peerDeparture === 'room-left' ? '對手已離開房間；本局保留，不會自動判負。' : '暫時收不到對手，正在恢復連線；保留已確認棋步。', false, 'disconnected');
    if (!alreadyDisconnected) ctx.disconnectTimer = setTimeout(() => {
      if (net === ctx && ctx.disconnectedAt) { ctx.recoveryWindowElapsed = true; onlineStatus('已等待 30 秒，本局仍保留且不判負。可等待恢復，或選「離開本局／回大廳」。', false, 'disconnected'); }
    }, 30000);
    persistSession();
    render();
  });
  room.onError(error => {
    if (net !== ctx || ctx.failed) return;
    if (!ctx.ready && error.code === 'peer-connect-failed') failMatchConnection(ctx, describeError(error));
    else if(!ctx.ready&&error.code==='delivery-timeout')onlineStatus('握手訊息尚未獲對手確認，房間保留並繼續重試；可等候或離開重新建立。',false,'retrying');
    else onlineStatus(describeError(error), false, 'retrying');
  });
  room.onStatus?.(status => {
    if (net !== ctx || ctx.failed || status.state !== 'available') return;
    onlineStatus(ctx.ready ? (playingMatch(ctx) ? '連線已恢復，可繼續對局。' : '連線已恢復，繼續核對選序。') : ctx.partnerId ? '中繼已恢復，正在驗證對局。' : '中繼已恢復，等待對手加入。', ctx.ready && playingMatch(ctx), ctx.ready && playingMatch(ctx) ? 'ready' : ctx.partnerId ? 'verifying' : 'connecting');
    if (!ctx.host) sendHello();
    attemptOutbox();
  });
  if (ctx.host) {
    if (!G || G.matchMode !== 'online' || !G.gameId) startGame('online', options.gameId || randomId());
    ctx.gameId = G.gameId;
  } else if (!G || G.matchMode !== 'online') {
    startGame('online', options.gameId || null);
  }
  persistSession();
  if (!ctx.ready && !ctx.partnerId) onlineStatus(options.resume ? '正在恢復此局；未收到的動作仍會保持未確認。' : '正在尋找房間內的對手並建立資料連線；90秒後提醒，房間會繼續保持開放…', false, 'connecting');
  render();
}

async function receiveOnlineMessage(message, sender) {
  if (!net || !message || typeof message !== 'object') return;
  if (HANDSHAKE_DIAGNOSTIC_TYPES.has(message.type)) recordHandshake(net,'receive',message.type,'observed','application-received',sender);
  if (message.type === 'hello' && net.host) {
    if (message.rulesVersion !== RULES_VERSION || message.profile !== NETWORK_PROFILE) {
      recordHandshake(net,'receive','hello','rejected',message.rulesVersion!==RULES_VERSION?'rules-version-mismatch':'profile-mismatch',sender);
      const ctx = net;
      await ctx.send({ type: 'version-mismatch', expected: RULES_VERSION, expectedProfile:NETWORK_PROFILE }, { target: sender }).catch(() => {});
      failMatchConnection(ctx, '對手使用不同連線／規則版本，請雙方重新載入最新頁面後再建房。');
      return;
    }
    handleHandshake(message, sender); return;
  }
  if (sender !== net.partnerId) { if(HANDSHAKE_DIAGNOSTIC_TYPES.has(message.type))recordHandshake(net,'receive',message.type,'rejected','unexpected-peer',sender); return; }
  if (message.type === 'version-mismatch') { failMatchConnection(net, message.expected===RULES_VERSION&&Rules.CONFIG.onlineProfiles.includes(message.expectedProfile)&&message.expectedProfile!==NETWORK_PROFILE
    ? `房間規則不相容：房主使用${rulesProfileName(message.expectedProfile)}，本頁使用${rulesProfileName(NETWORK_PROFILE)}。請使用包含規則的邀請連結，或切換規則後重新加入。`
    : `連線／規則版本不相容；此局需要 ${message.expected || RULES_VERSION}，請雙方更新頁面。`); return; }
  if (message.profile !== NETWORK_PROFILE || message.rulesVersion !== RULES_VERSION) {
    if(HANDSHAKE_DIAGNOSTIC_TYPES.has(message.type))recordHandshake(net,'receive',message.type,'rejected',message.rulesVersion!==RULES_VERSION?'rules-version-mismatch':'profile-mismatch',sender);return;
  }
  if (message.type === 'host-presence' && !net.host && (!net.gameId || message.gameId === net.gameId)) { net.ready=false; net.sendHello(true); return; }
  if (message.type === 'welcome' && !net.host) {
    const ctx = net;
    if (!message.state || !onlineHelpers.validPublicState(message.state, publicStateConfig())) { recordHandshake(ctx,'receive','welcome','rejected','public-state-invalid',sender); return; }
    if (message.gameId !== message.state.gameId || ctx.gameId && ctx.gameId !== message.gameId) { recordHandshake(ctx,'receive','welcome','rejected','game-id-mismatch',sender); return; }
    ctx.gameId = message.gameId;
    if (!await mergeOpening(ctx, message.opening) || net !== ctx) { if(net===ctx)recordHandshake(ctx,'receive','welcome','rejected','opening-transcript-invalid',sender); return; }
    const result = await matchFlow.openingResult(openingContext(ctx), ctx.opening.reveals);
    if (net !== ctx) return;
    if (message.matchPhase === 'playing') {
      if (!result || message.color !== (result.whiteSeat === 'guest' ? 'white' : 'black')) return;
      ctx.opening.result = result; ctx.color = message.color; ctx.matchPhase = 'playing';
    }
    ctx.ready = true; ctx.failed = false; ctx.disconnectedAt = null; ctx.peerDeparture = null; ctx.recoveryWindowElapsed = false;
    ctx.waitingFor = null;
    clearTimeout(ctx.disconnectTimer); matchConnected(ctx);
    if (!await verifyWeatherSnapshot(message.state,ctx) || net!==ctx || !acceptPublicState(message.state)) { recordHandshake(ctx,'receive','welcome','rejected','public-state-rejected',sender); return; }
    recordHandshake(ctx,'receive','welcome','accepted','initial-state-verified',sender);
    if ($('#onlineLobby').open) $('#onlineLobby').close();
    if (playingMatch(ctx)) { showPlayingStatus(ctx); attemptOutbox(); }
    else { onlineStatus('雙方已連線，請選先手或後手；核對完成才開局。',false,'verifying'); await advanceOpening(ctx); render(); }
    return;
  }
  if (message.gameId !== net.gameId) return;
  if (message.type === 'chat') { receiveChat(message, sender); return; }
  if (typeof message.type === 'string' && message.type.startsWith('opening-')) { await receiveOpening(message, sender); return; }
  if (!playingMatch(net)) return;
  if (message.type === 'weather-commit' || message.type === 'weather-reveal') { await receiveWeatherMessage(message,sender); return; }
  if (message.type === 'state' && !net.host) {
    if (message.rulesVersion !== RULES_VERSION || message.gameId !== net.gameId) return;
    const ctx=net,wasReady=net.ready;
    const valid=onlineHelpers.validPublicState(message.state,publicStateConfig()) && await verifyWeatherSnapshot(message.state,ctx);
    if(net!==ctx)return;
    if(valid)ctx.ready=true;
    if (!valid || !acceptPublicState(message.state)) {
      net.ready = wasReady;
      skillNotice='收到不一致的對局資料，已忽略並保留原棋盤與已確認動作。';
      onlineStatus(skillNotice,false,wasReady?connectionPhase:'verifying');
      render();
      return;
    }
    net.ready=true;
    net.disconnectedAt = null;
    net.peerDeparture = null;
    net.recoveryWindowElapsed = false;
    clearTimeout(net.disconnectTimer);
    onlineStatus('連線正常，對局狀態已同步。', true);
    if (G.phase === 'reveal' && net.secretTurn) onlineStatus('雙方已確認；等待主機請求技能揭露。', true);
    return;
  }
  if (message.type === 'turn' && net.host) {
    await acceptTurn(message, sender, false);
    return;
  }
  if (message.type === 'turn-rejected' && !net.host) {
    if (message.gameId !== G.gameId || message.round !== G.round) return;
    if (net.outbox?.actionId === message.actionId) {
      net.outbox = null;
      net.secretTurn = null;
      skillNotice = `本手被主機拒絕：${message.reason || '規則不符'}。請重新選擇。`;
      onlineStatus(skillNotice);
      draft = net.rejectedDraft || emptyDraft();
      net.rejectedDraft = null;
      render();
    }
    return;
  }
  if (message.type === 'reveal-request' && !net.host) { await sendPrivateReveal(message); return; }
  if (message.type === 'skill-reveal' && net.host) { await receiveReveal(message, sender); return; }
}

function cleanupOnline(closeDialog = false) {
  cancelPresentations();
  onlineGeneration++;
  cancelConnectionCheck?.();
  const context = net;
  net = null;
  busy = false;
  resolving = false;
  clearInterval(context?.interval); clearTimeout(context?.timeout);
  clearTimeout(context?.disconnectTimer);
  clearMatchTimers(context);
  releaseMatchQueue(context);
  if (context?.stage !== 'queue') closeOnlineRoom(context?.room);
  clearSavedSession();
  lastSubmitted = null;
  draft = emptyDraft(); roundSecrets = { white: null, black: null };
  if (context) {
    context.outbox = null; context.secretTurn = null; context.rejectedDraft = null;
    context.reveals = {}; context.closed = true;
  }
  setOnlineStartBusy(false);
  if (closeDialog && $('#onlineLobby').open) $('#onlineLobby').close();
  for (const id of ['openingDialog','chatDialog']) if ($('#'+id).open) $('#'+id).close();
  $('#inviteShare').hidden = true;
  const url = new URL(location.href);
  url.searchParams.delete('room'); url.searchParams.delete('mode');
  history.replaceState(null, '', url.href);
}

function beginOnlineStart() {
  cleanupOnline();
  diagnosticId = randomId().slice(0,8); connectionTrace = []; connectionEvents = []; connectionStarted = performance.now(); connectionStartedAtUtc=new Date().toISOString();
  setOnlineStartBusy(true);
  return onlineGeneration;
}

async function quickMatch() {
  if (onlineStartBusy || net?.stage === 'queue' || net?.stage === 'match' && !net.failed && !G.done) return;
  const generation = beginOnlineStart();
  try {
    startGame('online', randomId());
    if (!$('#onlineLobby').open) $('#onlineLobby').showModal();
    onlineStatus('正在連接配對大廳…', false, 'searching');
    const { room: queueRoom, self, describeError } = await createOnlineRoom('public-quick-match-' + MATCH_VERSION, { maxUsers: 64 });
    if (generation !== onlineGeneration) { closeOnlineRoom(queueRoom); return; }
    const helpers = onlineHelpers;
    const ticket = randomId();
    const queue = queueRoom.makeUserState('queue-v5', { status:'waiting', ticket, partnerId:null, rulesVersion:MATCH_VERSION });
    const ctx = { stage:'queue', room:queueRoom, queue, selfId:self.userId, ticket, generation,
      launching:false, closed:false, interval:null, timeout:null, unsubscribe:null };
    net = ctx;
    queueRoom.onDiagnostic?.(event=>recordConnectionEvent(ctx,{...event,transportElapsedMs:event.elapsedMs}),{replay:true});
    const publish = (status, partnerId = null) => Promise.resolve(queue.set({ status, ticket, partnerId, rulesVersion:MATCH_VERSION })).catch(() => {});
    queueRoom.onError(error => { if (net === ctx) onlineStatus(describeError(error), false, 'retrying'); });
    queueRoom.onStatus?.(status => { if (net === ctx && status.state === 'available') onlineStatus('中繼已恢復，繼續搜尋相同規則對手。',false,'searching'); });
    publish('waiting');
    onlineStatus('搜尋相同規則版本的對手中…', false, 'searching');
    const tick = () => {
      if (net !== ctx || ctx.launching || ctx.closed || generation !== onlineGeneration) return;
      const records = queue.getAll();
      const plan = helpers.planQuickMatch(records, self.userId, MATCH_VERSION);
      if (plan.kind === 'reset') { publish('waiting'); onlineStatus('對手已離開，重新搜尋中…',false,'searching'); return; }
      if (plan.kind === 'propose') { publish('pairing',plan.partnerId); onlineStatus('找到對手，等待對方確認配對…',false,'found'); return; }
      if (plan.kind !== 'connect') return;
      const peerTicket = records[plan.partnerId]?.ticket;
      if (typeof peerTicket !== 'string') return;
      ctx.launching = true;
      clearInterval(ctx.interval); clearTimeout(ctx.timeout);
      publish('matched',plan.partnerId);
      // Per-attempt tickets prevent reusing the same match/game ID on a rematch.
      const roomId = shortPairId(self.userId + ':' + ticket, plan.partnerId + ':' + peerTicket);
      startGame('online', roomId);
      onlineStatus('雙方已確認配對，正在建立對局…',false,'connecting');
      connectMatchRoom(roomId, { host:plan.host, color:plan.host?'white':'black', expectedPartner:plan.partnerId,
        password:roomId, gameId:roomId, lobby:ctx }).catch(error => {
          releaseMatchQueue(ctx);
          if (generation === onlineGeneration) {
            if (net?.lobby === ctx) failMatchConnection(net,'配對尚未入局：'+error.message);
            else { if (net === ctx) net=null; onlineStatus('配對尚未入局：'+error.message,false,'failed'); setOnlineStartBusy(false); }
          }
        });
    };
    ctx.interval = setInterval(tick,650);
    ctx.timeout = setTimeout(() => {
      if (net === ctx) { releaseMatchQueue(ctx); net = null; onlineStatus('搜尋逾時，尚未進入棋局。可重新配對或建立邀請房。',false,'failed'); setOnlineStartBusy(false); }
    },120000);
    ctx.unsubscribe = queue.onChange(tick);
    tick();
  } catch(error) {
    if (generation === onlineGeneration) onlineStatus('無法連接配對服務：'+error.message,false,'failed');
  } finally { if (generation === onlineGeneration) setOnlineStartBusy(false); }
}

async function createInvite() {
  if (onlineStartBusy || net?.stage === 'queue' || net?.stage === 'match' && !net.failed) return;
  const generation = beginOnlineStart();
  try {
    const code = randomInviteCode(), url = new URL(location.href);
    url.searchParams.set('room',code); url.searchParams.set('profile',NETWORK_PROFILE); history.replaceState(null,'',url.href);
    $('#inviteCode').value = code; $('#inviteUrl').textContent = url.href; $('#inviteShare').hidden = false;
    startGame('online',randomId());
    onlineStatus('正在建立邀請房…',false,'connecting');
    await connectMatchRoom('invite-'+code,{host:true,color:'white',password:code});
    if (generation === onlineGeneration && !net?.ready) onlineStatus('邀請房已建立，等待對手加入。邀請碼：'+code,false,'connecting');
  } catch(error) {
    if (generation === onlineGeneration) onlineStatus('建立邀請房失敗：'+error.message,false,'failed');
  } finally { if (generation === onlineGeneration) setOnlineStartBusy(false); }
}

async function joinInvite() {
  if (onlineStartBusy || net?.stage === 'queue' || net?.stage === 'match' && !net.failed) return;
  const code = $('#inviteCode').value.trim().toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g,'');
  if (code.length !== 8) { onlineStatus('邀請碼須為8碼英數字。'); return; }
  const generation = beginOnlineStart();
  try {
    const url = new URL(location.href); url.searchParams.set('room',code); url.searchParams.set('profile',NETWORK_PROFILE); history.replaceState(null,'',url.href);
    startGame('online',null); onlineStatus('正在連接邀請房…',false,'connecting');
    await connectMatchRoom('invite-'+code,{host:false,color:'black',password:code});
  } catch(error) {
    if (generation === onlineGeneration) onlineStatus('加入邀請房失敗：'+error.message,false,'failed');
  } finally { if (generation === onlineGeneration) setOnlineStartBusy(false); }
}

function leaveOnline(closeDialog = true) {
  cleanupOnline(closeDialog);
  startGame('online',randomId());
  onlineStatus('已取消配對／離開房間，仍在網路模式。',false,'idle');
}

function openOnlineLobby(ask = true) {
  const unfinished = net?.stage === 'match' && !G.done && (net.opening?.own || G.round > 1 || G.units.length || G.confirmations.white || G.confirmations.black || net.outbox);
  if (ask && unfinished && !window.confirm('離開會放棄本頁的未完成對局、已確認行動與私密草稿，無法從本頁恢復；不會新增超時判負。確定回大廳？')) return;
  if ($('#result').open) $('#result').close();
  cleanupOnline();
  startGame('online',randomId());
  onlineStatus('網路大廳：選擇配對方式。',false,'idle');
  if (!$('#onlineLobby').open) $('#onlineLobby').showModal();
}

function initialMode() {
  const params = new URLSearchParams(location.search);
  const stored = localStorage.getItem('fangcun.matchMode') || localStorage.getItem('matchMode') || localStorage.getItem('mode');
  return Rules.normalizeMode(params.get('mode') || stored || $('#matchMode').value);
}

function handleModeChange() {
  const requested = Rules.normalizeMode($('#matchMode').value);
  if (requested === G?.matchMode) return;
  const active = G && (G.round > 1 || G.units.some(unit => unit.alive) || G.confirmations.white || G.confirmations.black);
  if (active && !window.confirm('切換模式會開始新對局。要繼續嗎？')) {
    $('#matchMode').value = G.matchMode;
    return;
  }
  if (net) leaveOnline(false);
  startGame(requested, requested === 'online' ? randomId() : null);
  if (requested === 'online') $('#onlineLobby').showModal();
}

function handleActionClick(event) {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.id === 'cancelConnectionCheck') { cancelConnectionCheck?.(); return; }
  if (button.id === 'clearInspection') { inspectedUnitId = null; render(); return; }
  if (button.id === 'cancelMovePreview') {
    if (!canAct()) return;
    draft.move = null;
    draft.skillStage = null;
    draft.skillType = null;
    draft.actorId = null;
    draft.skill = null;
    draft.skillChosen = true;
    skillNotice = '已撤銷佈陣，相關技能選擇一併取消；請重新選佈陣。';
    render();
    return;
  }
  if (button.dataset.close === 'rules') { $('#rules').close(); return; }
  if (button.dataset.battleTab) { openBattleDrawer(button.dataset.battleTab); return; }
  if (button.id === 'closeBattleDrawer') { $('#battleDrawer').close(); return; }
  if (button.id === 'drawerRules') { $('#rules').showModal(); return; }
  if (button.dataset.close === 'onlineLobby') { leaveOnline(); return; }
  if (button.id === 'leaveOpening') { openOnlineLobby(); return; }
  if (button.id === 'leaveMatch') { openOnlineLobby(); return; }
  if (button.id === 'resultLobby') { openOnlineLobby(false); return; }
  if (button.id === 'resultInspect') { resultDismissed = true; $('#result').close(); openBattleDrawer('history'); return; }
  if (button.id === 'rulesBtn') { $('#rules').showModal(); return; }
  if (button.id === 'newGame' || button.id==='restartSolo') {
    if (isOnline()) { openOnlineLobby(); return; }
    if(hasGameProgress()&&!window.confirm('重新開始會放棄本局棋步與骰果，不能返回。要重新開始嗎？'))return;
    if(G.campaign)launchStage(G.campaign.stage,!!G.campaign.trial);else startGame('vs-ai');
    return;
  }
  if (button.id === 'resultRestart') {
    $('#result').close();
    if (isOnline()) { quickMatch(); return; }
    if(G.campaign)launchStage(G.campaign.stage,!!G.campaign.trial);else startGame('vs-ai',null,$('#nextAiDifficulty').value);
    return;
  }
  if ((button.dataset.moveSelection || button.dataset.unitType || button.dataset.skillChoice || ['noSkill','cancelSkillPick','cancelMovePreview'].includes(button.id)) && !canAct()) return;
  if (button.dataset.moveSelection) { chooseMoveSelection(button.dataset.moveSelection); return; }
  if (button.dataset.unitType) {
    chooseDeployType(button.dataset.unitType, button.dataset.unitId == null ? null : Number(button.dataset.unitId));
    return;
  }
  if(button.id==='useArt'&&canAct()&&G.campaign&&draft.skill?.skill===G.campaign.art){
    if(draft.skill.art)delete draft.skill.art;else draft.skill.art=true;
    render();return;
  }
  if (button.dataset.skillChoice) { chooseSkillType(button.dataset.skillChoice); return; }
  if (button.id === 'noSkill') { chooseNoSkill(); return; }
  if (button.id === 'cancelSkillPick') {
    draft.skillStage = null; draft.skillType = null; draft.actorId = null; draft.skill = null; draft.skillChosen = true; skillNotice = ''; render(); return;
  }
  if (button.id === 'confirmTurn') { confirmTurn(); return; }
  if (button.id === 'quickMatch') { quickMatch(); return; }
  if (button.id === 'createInvite') { createInvite(); return; }
  if (button.id === 'joinInvite') { joinInvite(); return; }
  if (button.id === 'cancelOnline') { openOnlineLobby(); return; }
  if (button.id === 'copyDiagnostics') { navigator.clipboard?.writeText($('#connectionDiagnostics').textContent).catch(()=>onlineStatus('請選取診斷文字自行複製。')); return; }
  if (button.id === 'copyInvite') {
    const text = $('#inviteUrl').textContent;
    if (text) navigator.clipboard?.writeText(text).then(() => onlineStatus('邀請連結已複製。', true)).catch(() => onlineStatus('請長按邀請連結自行複製。'));
  }
}

async function copySkillCommitmentForTests() { return skillCommitment; }

document.addEventListener('click', handleActionClick);
// Move the existing status nodes, rather than cloning or creating another source
// of game state. They continue to receive the normal render() updates.
$('#currentForces').append($('#whiteNote'), $('#blackNote'));
$('#battleDrawer').addEventListener('close', () => {
  const opener = battleOpener ? $(battleOpener) : null;
  (opener && !opener.disabled ? opener : $('#inspectTurn')).focus({preventScroll:true});
});
document.addEventListener('toggle', event => {
  if (event.target.isConnected && event.target.dataset?.choicePanel) choicePanels[event.target.dataset.choicePanel] = event.target.open;
}, true);
boardEl.addEventListener('keydown', event => {
  const cell = event.target.closest('.cell');
  if (!cell || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  event.preventDefault();
  let x=Number(cell.dataset.x),y=Number(cell.dataset.y);
  if (event.key==='ArrowUp') y--; if (event.key==='ArrowDown') y++;
  if (event.key==='ArrowLeft') x--; if (event.key==='ArrowRight') x++;
  if (event.key==='Home') x=0; if (event.key==='End') x=Rules.CONFIG.boardSize-1;
  x=Math.max(0,Math.min(Rules.CONFIG.boardSize-1,x));y=Math.max(0,Math.min(Rules.CONFIG.boardSize-1,y));
  boardFocus={x,y}; boardEl.querySelectorAll('.cell').forEach(item=>item.tabIndex=-1);
  const next=boardEl.querySelector(`[data-x="${x}"][data-y="${y}"]`);next.tabIndex=0;next.focus();
});
$('#matchMode').addEventListener('change', handleModeChange);
$('#ruleVariant').addEventListener('change',handleRuleVariantChange);
$('#onlineLobby').addEventListener('cancel', () => leaveOnline(false));
$('#connectionCheck').addEventListener('cancel', event => { event.preventDefault(); cancelConnectionCheck?.(); });
$('#result').addEventListener('cancel', () => { resultDismissed = true; });
for (const dialog of document.querySelectorAll('dialog')) dialog.addEventListener('close', () => {
  const opener = dialog.id === 'rules' ? $('#battleDrawer').open ? $('#drawerRules') : $('#rulesBtn') : dialog.id === 'onlineLobby' ? $('#leaveMatch').hidden ? $('#matchMode') : $('#leaveMatch') : null;
  opener?.focus({ preventScroll:true });
});

$('#appVersion').textContent = GAME_VERSION;
const savedSessionText = (() => { try { return sessionStorage.getItem(sessionStorageKey()); } catch { return null; } })();
let savedSession = null;
try { savedSession = savedSessionText ? JSON.parse(savedSessionText) : null; } catch { savedSession = null; }
async function bootstrapGame(){
if (savedSession?.rulesVersion === RULES_VERSION && savedSession.profile === NETWORK_PROFILE && savedSession.roomName) {
  resumeSession(savedSession);
} else {
  if (savedSessionText) clearSavedSession();
  const mode = initialMode(),sharedCode=new URLSearchParams(location.search).get('room');
  if (!sharedCode && new URLSearchParams(location.search).get('trial')==='gate3-24') {
    if (!await restoreLocalGame(true)) launchStage(3,true);
    return;
  }
  if(mode==='vs-ai'&&!sharedCode&&await restoreLocalGame())return;
  if(G)return;
  const url=new URLSearchParams(location.search);
  if(!sharedCode&&!savedSessionText&&!url.has('mode')&&!url.has('play')&&!url.has('profile')){showHome();return;}
  startGame(sharedCode?'online':mode);
  if (sharedCode) {
    $('#matchMode').value = 'online';
    G = Rules.createState({ mode: 'online',profile:NETWORK_PROFILE });
    draft = emptyDraft();
    $('#inviteCode').value = sharedCode.toUpperCase();
    $('#onlineLobby').showModal();
    render();
  } else if (mode === 'online') {
    $('#onlineLobby').showModal();
  }
  if (savedSessionText) onlineStatus('舊版或不同變體的對局無法套用本版規則；請重新建立對局。', false, 'idle');
}
}
bootstrapGame();
