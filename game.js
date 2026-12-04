'use strict';

const Rules = window.FangcunRules;
const $ = selector => document.querySelector(selector);
const boardEl = $('#board');
const GAME_VERSION = Rules.CONFIG.gameVersion;
const RULES_VERSION = Rules.CONFIG.networkVersion;
const ONLINE_APP_ID = 'org.lzxpan.small-board-strategy';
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
let inspectedUnitId = null;
let skillNotice = '';
let roundFlow = [];
let recentAiPlacement = null;

function emptyDraft() {
  return { move: null, selection: 'deploy', unitType: 'shield', unitId: null, skillChosen: true, skill: null, skillStage: null, skillType: null, actorId: null };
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
function isComputer(side) { return G?.matchMode === 'vs-ai' && side === 'black'; }
function playerName(side) {
  if (isOnline()) return side === net?.color ? `你（${sideName(side)}）` : `對手（${sideName(side)}）`;
  return isComputer(side) ? '電腦（黑方）' : '你（白方）';
}
function canAct(side = currentSide()) {
  if (G?.done || G?.phase !== 'turn' || currentSide() !== side || busy) return false;
  if (isComputer(side)) return false;
  if (!isOnline()) return side === 'white';
  return !!net && net.stage === 'match' && net.ready && !!net.partnerId && !net.outbox && side === net.color;
}

function startGame(mode = 'vs-ai', gameId = null) {
  if (aiTimer) clearTimeout(aiTimer);
  aiTimer = null;
  aiTimerKey = null;
  aiRunKeys = new Set();
  const matchMode = Rules.normalizeMode(mode);
  $('#matchMode').value = matchMode;
  G = Rules.createState({ mode: matchMode, gameId });
  inspectedUnitId = null;
  skillNotice = '';
  roundFlow = [];
  recentAiPlacement = null;
  G.log.unshift(`第 01 輪 · 對局開始，白方先手。`);
  draft = emptyDraft();
  roundSecrets = { white: null, black: null };
  localStorage.setItem('fangcun.matchMode', matchMode);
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
  return Rules.listSkillChoices(projectedState(side), side);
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
    draft.skillStage = null;
    draft.skillType = null;
    draft.actorId = null;
    draft.skillChosen = true;
  }
  if (draft.skillStage === 'target' && !skillChoices().some(choice => choice?.skill === 'heal' && choice.actorId === draft.actorId)) {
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
  const retainedSkill = draft.skillChosen && draft.skill ? draft.skill : null;
  draft.selection = selection;
  draft.move = null;
  draft.unitId = null;
  draft.skillStage = null;
  draft.skillType = null;
  draft.actorId = null;
  draft.skillChosen = true;
  draft.skill = retainedSkill;
  skillNotice = '';
  if (selection === 'skip') {
    draft.move = { kind: 'skip' };
    draft.selection = 'skip';
    reconcileDraft();
  }
  render();
}

function chooseDeployType(type, unitId = null) {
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
  skillNotice = '';
  render();
}

function chooseNoSkill() {
  draft.skillChosen = true;
  draft.skill = null;
  draft.skillStage = null;
  draft.skillType = null;
  draft.actorId = null;
  skillNotice = '';
  render();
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
      const targets = choices.filter(choice => choice.actorId === actors[0]);
      if (targets.length === 1) {
        draft.skill = targets[0];
        draft.skillChosen = true;
        draft.skillStage = null;
        draft.skillType = null;
      } else {
        draft.skillStage = 'target';
      }
    }
  } else {
    draft.skillStage = 'actor';
    draft.actorId = null;
  }
  render();
}

function setDraftMove(move) {
  const preview = Rules.projectMove(G, currentSide(), move);
  if (!preview) return;
  draft.move = move;
  if (!draft.skill) draft.skillChosen = true;
  draft.skillStage = null;
  draft.skillType = null;
  draft.actorId = null;
  skillNotice = '';
  reconcileDraft();
  render();
}

function handleCellClick(x, y) {
  const side = currentSide(), unit = Rules.boardUnitAt(G, x, y);
  const selectableGeneral = draft.selection === 'withdraw' && unit?.owner === side && unit.type === 'general' && !unit.inReserve;
  if (!draft.skillStage && unit && !selectableGeneral) {
    inspectedUnitId = inspectedUnitId === unit.id ? null : unit.id;
    render();
    return;
  }
  if (!canAct()) return;
  if (draft.skillStage === 'actor') {
    const choices = skillChoices().filter(choice => choice?.skill === draft.skillType);
    const selected = choices.find(choice => choice.actorId === unit?.id);
    if (!selected) return;
    draft.actorId = unit.id;
    if (draft.skillType === 'heal') draft.skillStage = 'target';
    else {
      draft.skill = { skill: draft.skillType, actorId: unit.id };
      draft.skillChosen = true;
      draft.skillStage = null;
      draft.skillType = null;
    }
    if (draft.skillStage === 'target') {
      const targets = choices.filter(choice => choice.actorId === draft.actorId);
      if (targets.length === 1) {
        draft.skill = targets[0];
        draft.skillChosen = true;
        draft.skillStage = null;
        draft.skillType = null;
      }
    }
    render();
    return;
  }
  if (draft.skillStage === 'target') {
    const candidate = skillChoices().find(choice => choice?.skill === 'heal' && choice.actorId === draft.actorId && choice.targetId === unit?.id);
    if (!candidate) return;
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
  if (draft.selection !== 'deploy' || unit || !Rules.isLegalPlacement(G, side, x, y)) return;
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

function renderBoard() {
  boardEl.replaceChildren();
  const side = currentSide(), canSelect = canAct(side), highlighted = eligibleSkillTargets(side);
  const visibleMove = draft.move;
  const inspected = Rules.unitById(G, inspectedUnitId);
  const inspectedMembers = Rules.onBoard(inspected) ? Rules.group(G, inspected) : [];
  const inspectedIds = new Set(inspectedMembers.map(unit => unit.id));
  const inspectedAir = inspectedMembers.length ? Rules.libertyPoints(G, inspectedMembers) : new Set();
  const inspectedAirTags = new Map([...inspectedAir].map(point => [point, [...inspectedAir].indexOf(point) + 1]));
  const preview = visibleMove ? Rules.analyzeMovePreview(G, side, visibleMove) : null;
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
      const unit = Rules.boardUnitAt(G, x, y);
      const previewHere = visibleMove?.kind === 'deploy' && visibleMove.x === x && visibleMove.y === y;
      const withdrawHere = visibleMove?.kind === 'withdraw' && unit?.id === visibleMove.unitId;
      if (canSelect && draft.skillStage && highlighted.has(unit?.id)) cell.classList.add(draft.skillStage === 'target' ? 'skill-target' : 'caster-eligible');
      if (previewHere) cell.classList.add('move-preview');
      if (withdrawHere) cell.classList.add('withdraw-preview');
      if (unit && inspectedIds.has(unit.id)) {
        cell.classList.add('chain-inspected');
        if (inspectedAir.size === 1) cell.classList.add('chain-last-air');
      }
      if (unit && previewAffectedIds.has(unit.id)) {
        cell.classList.add('preview-affected');
        if (previewZeroIds.has(unit.id)) cell.classList.add('preview-zero-air');
      }
      if (unit && recentAiPlacement?.unitId === unit.id) cell.classList.add('ai-last-move');
      if (!unit && previewAffectedPoints.has(`${x},${y}`)) cell.classList.add('preview-affected-point');
      if (!unit && inspectedAir.has(`${x},${y}`)) cell.classList.add('inspected-liberty');
      if (unit) {
        const stone = document.createElement('span');
        stone.className = `stone ${unit.owner}${withdrawHere ? ' withdrawing' : ''}`;
        stone.textContent = Rules.CONFIG.units[unit.type].glyph;
        const hp = document.createElement('span');
        hp.className = 'hp-tag';
        hp.textContent = `${unit.hp}/${Rules.maxHp(unit)}`;
        stone.append(hp);
        cell.append(stone);
        if (recentAiPlacement?.unitId === unit.id) {
          const aiTag = document.createElement('span');
          aiTag.className = 'ai-move-tag';
          aiTag.textContent = `電腦 R${recentAiPlacement.round}`;
          cell.append(aiTag);
        }
      } else if (previewHere) {
        const stone = document.createElement('span');
        stone.className = `stone ${side} ghost`;
        stone.textContent = Rules.CONFIG.units[visibleMove.unitType].glyph;
        cell.append(stone);
      } else if (canSelect && draft.selection === 'deploy' && !draft.skillStage && draft.unitType && Rules.isLegalPlacement(G, side, x, y)) {
        const legal = document.createElement('span');
        legal.className = 'legal-dot';
        cell.append(legal);
      }
      if (!unit && inspectedAir.has(`${x},${y}`)) {
        const airTag = document.createElement('span');
        airTag.className = 'liberty-tag';
        airTag.textContent = String(inspectedAirTags.get(`${x},${y}`));
        cell.append(airTag);
      }
      if (unit && recentAiPlacement?.unitId === unit.id) cell.setAttribute('aria-label', `${coord}，電腦第 ${recentAiPlacement.round} 輪新落子`);
      else if (unit && previewAffectedIds.has(unit.id)) cell.setAttribute('aria-label', `${coord}，佈陣預覽受影響棋子`);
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
    const ownerLabel = sideName(inspected.owner);
    sections.push(`<section class="insight-block"><div><b>棋群檢視</b><button id="clearInspection" class="inline-button">關閉</button></div><p>${ownerLabel}${Rules.unitName(inspected)} ${Rules.coord(inspected)}：${members.length} 枚正交相連棋，共用 ${liberties.size} 氣${liberties.size === 1 ? '（只剩 1 氣）' : ''}。</p><small>共用氣位置：${airNames.length ? airNames.join('、') : '無；棋群已無氣'}。對角不相連，棋盤外不計氣。</small></section>`);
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
      ? `若結算後仍存活且未計過分，每枚可能 +${forecast.perUnit}；目前最多 ${forecast.unscored} 枚合格敵棋，本輪最多可能 +${forecast.maximumMorale}（規則上限 +${forecast.cap}）。`
      : `目前沒有可新計分的零氣敵棋；已計過分或未符合資格的棋不會重複得分（本輪上限 +${forecast.cap}）。`;
    sections.push(`<section class="insight-block preview-insight"><div><b>佈陣預覽（未結算）</b><button id="cancelMovePreview" class="inline-button">取消這步</button></div>${changes ? `<ul>${changes}</ul>` : '<p>這步不改變既有棋群的氣數。</p>'}<p>${scoreLine}</p><small>${certainty}</small></section>`);
  }
  panel.innerHTML = sections.length ? sections.join('') : '<p class="insight-empty">點一枚棋查看整串棋與共用氣；選擇空格可預覽這步會否封掉最後一氣。</p>';
}

function moveOptionButton(kind, label, detail, disabled = false) {
  return `<button class="action-btn ${draft.selection === kind ? 'active' : ''}" data-move-selection="${kind}" ${disabled ? 'disabled' : ''}><b>${label}</b><small>${detail}</small></button>`;
}

function unitPickerButton(type, label, detail, id = null, disabled = false) {
  const selected = draft.unitType === type && draft.unitId === id;
  return `<button class="unit-pick ${selected ? 'active' : ''}" data-unit-type="${type}" ${id === null ? '' : `data-unit-id="${id}"`} ${disabled ? 'disabled' : ''}><span class="mini-token">${Rules.CONFIG.units[type].glyph}</span><span>${label}<small>${detail}</small></span></button>`;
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
  if (G.phase === 'reveal') {
    if (isOnline() && net?.host) return '<p class="action-help">雙方已確認。本輪技能承諾正在核對，稍後會一併公開並結算。</p>';
    return '<p class="action-help">雙方已確認，技能仍保持暗選；等待主機完成揭露與結算。</p>';
  }
  if (isOnline() && net?.outbox) return '<p class="action-help">本手已送出，正在等主機驗證公開佈陣；技能仍未公開且不可更改。</p>';
  if (isOnline() && (!net?.ready || currentSide() !== net.color)) {
    const confirmed = G.confirmations[other(net?.color || 'white')];
    return `<p class="action-help">${confirmed ? '對手已確認佈陣；技能仍未公開。' : '等待對手完成本手。'}</p><p class="action-help">技能內容以隨機承諾封存，雙方確認後才揭露。</p>`;
  }
  if (isComputer(side)) return '<p class="action-help">電腦正依公開棋面比較佈陣、可能回應與技能。</p>';

  const gameRules = Rules.settingsFor(G);
  const general = Rules.generalOf(G, side), reserve = Rules.reservedGeneral(G, side);
  const canWithdraw = general && !general.inReserve && G.morale[side] - gameRules.withdrawalCost >= gameRules.minimumMorale;
  const canNewGeneral = !G.generalUsed[side];
  const moveValid = !!draft.move && !!Rules.projectMove(G, side, draft.move);
  const view = moveValid ? projectedState(side) : G;
  const choices = moveValid ? Rules.listSkillChoices(view, side) : [null];
  const canConfirm = canAct(side) && moveValid && draft.skillChosen && (!draft.skill || Rules.canUseSkill(view, side, draft.skill));
  const skillText = draft.skillChosen
    ? (draft.skill
      ? `${gameRules.skills[draft.skill.skill].name}｜施放者 ${coordForId(view, draft.skill.actorId)}${draft.skill.targetId ? `｜目標 ${coordForId(view, draft.skill.targetId)}` : ''}｜預計費用 ${gameRules.skills[draft.skill.skill].cost}`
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
    return `<div class="skill-option"><button class="skill-btn ${draft.skillType === skill || draft.skill?.skill === skill ? 'active' : ''}" data-skill-choice="${skill}" ${!available ? 'disabled' : ''}><b>${title}</b><small>${sub}</small></button>${reason ? `<small class="skill-reason">${reason}</small>` : ''}</div>`;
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
    <section class="turn-block"><div class="turn-block-head"><b>A. 佈陣</b><span>${selectedMoveSummary()}</span></div>
      <div class="action-grid move-options">
        ${moveOptionButton('deploy', '部署棋子', '新募或重派一枚')}
        ${moveOptionButton('withdraw', '撤回將軍', canWithdraw ? `己方士氣 −${gameRules.withdrawalCost}` : `需要在場且士氣 ≥${gameRules.withdrawalCost + gameRules.minimumMorale}`, !canWithdraw)}
        ${moveOptionButton('skip', '略過佈陣', '技能預設不施放')}
      </div>${typeOptions}
    </section>
    <section class="turn-block"><div class="turn-block-head"><b>B. 暗選技能</b><span>${skillText}</span></div>${awaitingSkill}
      <div class="skill-picks">
        ${skillButton('charge', `破陣突刺 · ${gameRules.skills.charge.cost}`, '槍兵攻擊 +3；未接敵可預選')}
        ${skillButton('guard', `架盾 · ${gameRules.skills.guard.cost}`, '盾兵防禦 +3；未接敵可預選')}
        ${skillButton('heal', `整隊救援 · ${gameRules.skills.heal.cost}`, `將軍治療相鄰友軍 ${general ? Rules.configuredHeal(general) : 4} HP`)}
        <button id="noSkill" class="secondary-button ${draft.skillChosen && !draft.skill ? 'active' : ''}">不放技能（預設）</button>
      </div>${contactReminder}${draft.skillStage ? `<p class="action-help">${skillStageHelp} <button id="cancelSkillPick" class="inline-button">取消選擇</button></p>` : `<p class="action-help">${skillStageHelp}</p>`}
      ${skillNotice ? `<p class="skill-notice" role="status">${skillNotice}</p>` : ''}
    </section>
    <div class="confirm-row"><div><b>本手預覽</b><small>A：${selectedMoveSummary()}　·　B：${skillText}</small></div><button id="confirmTurn" class="primary-button" ${canConfirm ? '' : 'disabled'}>${busy ? '正在送出…' : '確認本手'}</button></div>
  </div>`;
}

function coordForId(state, id) {
  const unit = Rules.unitById(state, id);
  return unit && Rules.onBoard(unit) ? Rules.coord(unit) : '棋子';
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
  if (!roundFlow.length) {
    panel.replaceChildren();
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  panel.innerHTML = roundFlow.slice(-2).map(event => {
    const nextLabel = event.nextSide === null ? '對局結束' : isComputer(event.nextSide) ? '電腦先手' : isOnline() ? `${sideName(event.nextSide)}先手` : '你先手';
    const next = event.nextRound === null ? '' : `<strong>第 ${event.nextRound} 輪・${nextLabel}</strong>`;
    const aiMove = event.aiMove ? `<small>電腦本輪行動：${event.aiMove}</small>` : '';
    return `<div class="round-event"><b>第 ${event.settledRound} 輪已結算</b><span>白方士氣 ${event.white.start}→${event.white.final}；黑方士氣 ${event.black.start}→${event.black.final}</span>${next}${aiMove}</div>`;
  }).join('');
}

function renderBattleLog() {
  const list = $('#log');
  list.replaceChildren();
  let previousRound = null;
  for (const line of G.log) {
    const match = line.match(/^第\s*(\d+)\s*輪\s*·\s*/);
    const round = match?.[1] || null;
    if (round && round !== previousRound) {
      const heading = document.createElement('li');
      heading.className = 'log-round-label';
      heading.textContent = `第 ${round} 輪`;
      list.append(heading);
      previousRound = round;
    }
    const item = document.createElement('li');
    item.textContent = match ? line.slice(match[0].length) : line;
    list.append(item);
  }
}

function render() {
  if (!G) return;
  reconcileDraft();
  renderBoard();
  const side = currentSide();
  const gameRules = Rules.settingsFor(G);
  $('#rulesSkillText').textContent = `槍兵破陣突刺（耗 ${gameRules.skills.charge.cost}，攻擊 +3）、盾兵架盾（耗 ${gameRules.skills.guard.cost}，防禦 +3）、將軍整隊救援（耗 ${gameRules.skills.heal.cost}，治療相鄰受傷友軍）。技能費用結算後至少保留 1 士氣；無接敵的突刺／架盾不發動也不扣費。`;
  $('#rulesSurroundText').textContent = `交戰前零氣、接觸敵軍且交戰後仍存活的敵棋，每枚使包圍方士氣 +${gameRules.surroundMoralePerUnit}，每輪最多 +${gameRules.surroundMoraleCap}；同一棋整局只計一次。擊倒盾／槍／將軍分別使攻方 +3／+3／+8、守方 −5／−6／−14。技能費與本輪戰果先合併，再將士氣限制於 0–100。`;
  const turnStatus = G.phase === 'reveal' ? '雙方確認・技能揭露' : G.phase === 'done' ? '對局結束'
    : isComputer(side) ? `${playerName(side)}・${side === G.first ? '先手' : '後手'}` : `${playerName(side)}行動`;
  $('#phaseLabel').textContent = `第 ${G.round} 輪・${turnStatus}`;
  $('#turnTitle').textContent = G.done ? '對局結束' : G.phase === 'reveal' ? '雙方已確認，準備結算' : isComputer(side) ? `${playerName(side)}${side === G.first ? '先手' : '行動'}` : `${playerName(side)}行動`;
  $('#roundNum').textContent = String(G.round).padStart(2, '0');
  $('#firstPlayer').textContent = sideName(G.first);
  for (const player of Rules.SIDES) {
    $(`#${player}Morale`).innerHTML = `${G.morale[player]} <small>士氣</small>`;
    $(`#${player}Meter`).style.width = `${G.morale[player]}%`;
    const general = Rules.generalOf(G, player);
    const status = general ? general.inReserve ? '備戰中' : `Lv.${general.level + 1} · HP ${general.hp}/${Rules.maxHp(general)} · 戰功 ${general.experience}/5`
      : G.generalUsed[player] ? '將軍陣亡' : '將軍未部署';
    $(`#${player}Note`).textContent = status;
    $(`#${player}Status`).textContent = player === G.first ? '本輪先手' : '本輪後手';
  }
  $('#actorBadge').textContent = playerName(side);
  $('#actionTitle').textContent = G.phase === 'reveal' ? '等待技能揭露' : G.done ? '戰局結算' : '佈陣與暗選技能';
  $('#actionContent').innerHTML = actionContent(side);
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
  renderBattleLog();
  if ($('#result').open && !G.done) $('#result').close();
  if (G.done) showResult();
  persistSession();
}

function showResult() {
  if (!G.done || $('#result').open) return;
  $('#resultTitle').textContent = G.result.winner ? `${sideName(G.result.winner)}獲勝` : '平手';
  $('#resultText').textContent = G.result.reason;
  $('#result').showModal();
}

function resetDraft() { draft = emptyDraft(); }

async function confirmTurn() {
  const side = currentSide();
  if (!canAct(side) || busy || !draft.move || !draft.skillChosen) return;
  const view = Rules.projectMove(G, side, draft.move);
  if (!view || draft.skill && !Rules.canUseSkill(view, side, draft.skill)) return;
  const move = structuredClone(draft.move), skill = draft.skill ? { ...draft.skill } : null;
  const actionId = randomId();
  busy = true;
  render();
  if (isOnline()) {
    try {
      const salt = randomId() + randomId();
      const commitment = await skillCommitment({ gameId: G.gameId, round: G.round, actor: side, actionId, skill, salt });
      const payload = { type: 'turn', rulesVersion: RULES_VERSION, gameId: G.gameId, round: G.round, actor: side, actionId, move, commitment };
      net.secretTurn = { round: G.round, actor: side, actionId, skill, salt };
      net.outbox = payload;
      net.rejectedDraft = structuredClone(draft);
      net.reveals = net.reveals || {};
      resetDraft();
      persistSession();
      if (net.host) await acceptTurn(payload, net.userId, true);
      else net.send(payload, { target: net.partnerId });
      busy = false;
      render();
    } catch (error) {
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
  if (!G || G.done || !isComputer(currentSide())) return;
  const key = aiTurnKey();
  if (aiTimerKey === key || aiRunKeys.has(key)) return;
  if (aiTimer) clearTimeout(aiTimer);
  aiTimerKey = key;
  aiTimer = setTimeout(() => runAiTurn(key), 120);
  render();
}

function runAiTurn(expectedKey = aiTurnKey()) {
  if (aiTimerKey === expectedKey) { aiTimer = null; aiTimerKey = null; }
  if (!G || G.done || !isComputer(currentSide()) || expectedKey !== aiTurnKey() || aiRunKeys.has(expectedKey)) return;
  aiRunKeys.add(expectedKey);
  const side = currentSide();
  const turn = Rules.chooseAiTurn(G, side) || { move: { kind: 'skip' }, skill: null };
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
      recentAiPlacement = { unitId: unit.id, round: G.round, coordinate: Rules.coord(unit) };
      const cue = [...roundFlow].reverse().find(event => event.nextRound === G.round && event.nextSide === side);
      if (cue) cue.aiMove = `落子 ${recentAiPlacement.coordinate}`;
    }
  }
  roundSecrets[side] = { actionId, skill: selectedTurn.skill || null };
  render();
  if (G.phase === 'reveal') resolveLocalIfReady();
}

function resolveLocalIfReady() {
  if (!G || G.phase !== 'reveal' || !roundSecrets.white || !roundSecrets.black) return;
  const settledRound = G.round;
  const result = Rules.resolveRound(G, { white: roundSecrets.white.skill, black: roundSecrets.black.skill });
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
  for (const id of ['quickMatch', 'createInvite', 'joinInvite']) $(`#${id}`).disabled = value;
}

async function createOnlineRoom(roomName, options) {
  const generation = onlineGeneration;
  await onlineCleanup;
  onlineModuleLoad ||= import(new URL(`./online.mjs?v=${GAME_VERSION}`, location.href).href);
  const [transport, helpers] = await Promise.all([loadOnlineTransport(), onlineModuleLoad]);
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
  onlineStatus(message);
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
    rulesVersion: RULES_VERSION, roomName: net.roomName, password: net.password, host: net.host,
    color: net.color, expectedPartner: null, peerToken: net.peerToken, gameId: G?.gameId || net.gameId,
    state: G ? Rules.publicSnapshot(G) : null, secretTurn: net.secretTurn || null,
    outbox: net.outbox || null, rejectedDraft: net.rejectedDraft || null, reveals: net.host ? net.reveals : null,
    draft: net.outbox ? net.rejectedDraft || null : draft,
  };
  try { sessionStorage.setItem(sessionStorageKey(), JSON.stringify(value)); } catch { /* storage may be disabled */ }
}

function clearSavedSession() {
  try { sessionStorage.removeItem(sessionStorageKey()); } catch { /* storage may be disabled */ }
}

function acceptPublicState(state) {
  if (!onlineHelpers?.validPublicState(state, Rules.CONFIG)) { onlineStatus('收到格式不符的對局資料，未更新棋盤。'); return false; }
  if (!state || state.rulesVersion !== RULES_VERSION || state.matchMode !== 'online') return false;
  if (net?.gameId && state.gameId !== net.gameId) return false;
  if (G?.gameId === state.gameId && Number(state.revision) < Number(G.revision)) return false;
  const previousDraft = draft;
  const previousRound = G?.round;
  const previousMorale = G?.morale ? { ...G.morale } : null;
  G = Rules.publicSnapshot(state);
  if (previousRound && G.round > previousRound && previousMorale) {
    roundFlow = [...roundFlow, {
      settledRound: previousRound,
      white: { start: previousMorale.white, final: G.morale.white },
      black: { start: previousMorale.black, final: G.morale.black },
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
  const payload = JSON.stringify([RULES_VERSION, gameId, round, actor, actionId, canonical, salt]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('');
}

function sendState(target = net?.partnerId) {
  if (!net?.host || !net.ready || !target || !G) return;
  net.send({ type: 'state', rulesVersion: RULES_VERSION, gameId: G.gameId, state: Rules.publicSnapshot(G) }, { target });
}

function handleHandshake(message, sender) {
  if (!net || !net.host || message.rulesVersion !== RULES_VERSION || !message.peerToken) return;
  if (net.expectedPartner && sender !== net.expectedPartner && !net.disconnectedAt) return;
  if (message.gameId && message.gameId !== net.gameId) return;
  if (net.peerToken && message.peerToken !== net.peerToken) return;
  if (!net.peerToken) net.peerToken = message.peerToken;
  net.partnerId = sender;
  net.ready = true;
  net.failed = false;
  net.disconnectedAt = null;
  if (net.disconnectTimer) clearTimeout(net.disconnectTimer);
  net.expectedPartner = null;
  matchConnected(net);
  $('#onlineLobby').close();
  onlineStatus('對手已連線；公開棋步與暗選承諾已同步。', true);
  net.send({ type: 'welcome', rulesVersion: RULES_VERSION, gameId: G.gameId, color: other(net.color), state: Rules.publicSnapshot(G) }, { target: sender });
  if (G.phase === 'reveal') requestOnlineReveal();
  persistSession();
  render();
}

async function acceptTurn(message, sender, local = false) {
  if (!net?.host || !net.ready || (!local && sender !== net.partnerId)) return false;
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
  if (!net?.host || G.phase !== 'reveal' || !net.reveals.white || !net.reveals.black) return;
  const settledRound = G.round;
  const intents = { white: net.reveals.white.skill, black: net.reveals.black.skill };
  const result = Rules.resolveRound(G, intents);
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

function onlineStatus(message, connected = false) {
  if ($('#onlineStatus')) {
    $('#onlineStatus').textContent = message;
    $('#onlineStatus').classList.toggle('connected', connected);
  }
  if (G && G.matchMode === 'online' && !$('#onlineLobby').open) $('#instructionLine').textContent = message;
}

function resumeSession(session) {
  net = null;
  $('#matchMode').value = 'online';
  G = session.state ? Rules.publicSnapshot(session.state) : Rules.createState({ mode: 'online', gameId: session.gameId });
  draft = session.draft || emptyDraft();
  roundSecrets = { white: null, black: null };
  render();
  connectMatchRoom(session.roomName, { ...session, resume: true }).catch(error => onlineStatus(`重連失敗：${error.message}`));
}

async function connectMatchRoom(roomName, options) {
  const { room, self, describeError } = await createOnlineRoom(roomName, { maxUsers: 2, password: options.password || undefined });
  const { send, onMessage } = room.makeAction('game-msg');
  const ctx = {
    stage: 'match', room, roomName, password: options.password || '', userId: self.userId,
    partnerId: null, host: !!options.host, color: options.color || 'black', send,
    gameId: G?.gameId || options.gameId || null, peerToken: options.peerToken || (options.host ? null : randomId()),
    expectedPartner: options.expectedPartner || null, ready: false, secretTurn: options.secretTurn || null,
    outbox: options.outbox || null, reveals: options.reveals || {}, revealRequestedRound: null,
    disconnectedAt: null, disconnectTimer: null, aiHistory: [],
    lobby: options.lobby || null, failed: false, connectTimer: null, handshakeTimer: null,
  };
  net = ctx;
  const sendHello = () => {
    if (net !== ctx || ctx.ready || ctx.failed || ctx.host || !ctx.partnerId) return;
    ctx.send({ type: 'hello', rulesVersion: RULES_VERSION, gameId: ctx.gameId, peerToken: ctx.peerToken }, { target: ctx.partnerId });
  };
  ctx.send = (message, target) => {
    const pending = Promise.resolve().then(() => send(message, target));
    pending.catch(() => { if (net === ctx && !ctx.failed) onlineStatus('對局訊息傳送失敗，請重新連線；尚未收到的動作不會算作已確認。'); });
    return pending;
  };
  ctx.connectTimer = setTimeout(() => failMatchConnection(ctx, '等待對戰連線逾時。尚未進入棋局，請確認對手在同一房間且版本相同；也可能是資料中繼無法連通。可重新配對或建立新邀請房。'), 45000);
  onMessage((message, metadata) => {
    if (net !== ctx || ctx.failed) return;
    receiveOnlineMessage(message, metadata?.userId).catch(() => onlineStatus('對局訊息處理失敗，請保留本分頁並重新連線。'));
  });
  room.onUserJoin(({ userId }) => {
    if (net !== ctx || ctx.failed) return;
    if (userId === ctx.userId) return;
    if (ctx.expectedPartner && userId !== ctx.expectedPartner && !ctx.disconnectedAt) {
      onlineStatus('快速配對收到非指定連線，已忽略。');
      return;
    }
    if (ctx.partnerId && ctx.partnerId !== userId && !ctx.disconnectedAt) return;
    ctx.partnerId = userId;
    clearTimeout(ctx.connectTimer);
    ctx.connectTimer = setTimeout(() => failMatchConnection(ctx, '對手的資料通道已連線，但對局握手逾時。請雙方更新到相同版本，再重新建房。'), 15000);
    if (ctx.host) {
      onlineStatus(ctx.peerToken ? '等待已驗證的對手重連…' : '對手已連線，正在驗證規則版本與本局資料…');
    } else {
      sendHello();
      clearInterval(ctx.handshakeTimer);
      ctx.handshakeTimer = setInterval(sendHello, 1000);
      persistSession();
    }
  }, { replay: true });
  room.onUserLeave(({ userId }) => {
    if (net !== ctx || ctx.failed) return;
    if (userId !== ctx.partnerId) return;
    ctx.disconnectedAt = Date.now();
    ctx.ready = false;
    onlineStatus('對手斷線，保留本局公開棋步與私密草稿，等待 30 秒重連…');
    ctx.disconnectTimer = setTimeout(() => {
      if (net === ctx && ctx.disconnectedAt) onlineStatus('等待逾時。這局仍保留在本分頁，可重新連線。');
    }, 30000);
    persistSession();
    render();
  });
  room.onError(error => {
    if (net !== ctx || ctx.failed) return;
    if (!ctx.ready && error.code === 'peer-connect-failed') failMatchConnection(ctx, describeError(error));
    else onlineStatus(describeError(error));
  });
  if (ctx.host) {
    if (!G || G.matchMode !== 'online' || !G.gameId) startGame('online', options.gameId || randomId());
    ctx.gameId = G.gameId;
  } else if (!G || G.matchMode !== 'online') {
    startGame('online', options.gameId || null);
  }
  persistSession();
  if (!ctx.ready && !ctx.partnerId) onlineStatus(options.resume ? '正在恢復此局；未收到的動作仍會保持未確認。' : '正在尋找房間內的對手並建立資料連線（最多 45 秒）…');
  render();
}

async function receiveOnlineMessage(message, sender) {
  if (!net || !message || typeof message !== 'object') return;
  if (message.type === 'hello' && net.host) {
    if (message.rulesVersion !== RULES_VERSION) {
      const ctx = net;
      await ctx.send({ type: 'version-mismatch', expected: RULES_VERSION }, { target: sender }).catch(() => {});
      failMatchConnection(ctx, '對手使用不同連線／規則版本，請雙方重新載入最新頁面後再建房。');
      return;
    }
    handleHandshake(message, sender); return;
  }
  if (sender !== net.partnerId) return;
  if (message.type === 'version-mismatch') { failMatchConnection(net, `連線／規則版本不相容；此局需要 ${message.expected || RULES_VERSION}，請雙方更新頁面。`); return; }
  if (message.type === 'welcome' && !net.host) {
    if (message.rulesVersion !== RULES_VERSION || message.color !== net.color || !message.state || message.gameId !== message.state.gameId) {
      onlineStatus('對手使用不同規則版本，無法配對。');
      return;
    }
    if (!acceptPublicState(message.state)) {
      failMatchConnection(net, '收到的對局資料與本局不符，未開始棋局。請重新建立邀請房。');
      return;
    }
    net.ready = true;
    net.failed = false;
    matchConnected(net);
    $('#onlineLobby').close();
    onlineStatus('已連線。每手佈陣公開、技能承諾封存；雙方確認後才揭露。', true);
    attemptOutbox();
    return;
  }
  if (message.type === 'state' && !net.host) {
    if (message.rulesVersion !== RULES_VERSION || message.gameId !== net.gameId) return;
    net.ready = true;
    if (!acceptPublicState(message.state)) {
      net.ready = false;
      onlineStatus('收到不符合本局格式的狀態，未更新棋盤。請重新連線。');
      render();
      return;
    }
    if (G.phase === 'reveal' && net.secretTurn) onlineStatus('雙方已確認；等待主機請求技能揭露。', true);
    return;
  }
  if (message.type === 'turn' && net.host) {
    await acceptTurn(message, sender, false);
    return;
  }
  if (message.type === 'turn-rejected' && !net.host) {
    if (net.outbox?.actionId === message.actionId) {
      net.outbox = null;
      net.secretTurn = null;
      onlineStatus(`本手被主機拒絕：${message.reason || '規則不符'}。請重新選擇。`);
      draft = net.rejectedDraft || emptyDraft();
      net.rejectedDraft = null;
      render();
    }
    return;
  }
  if (message.type === 'reveal-request' && !net.host) { await sendPrivateReveal(message); return; }
  if (message.type === 'skill-reveal' && net.host) { await receiveReveal(message, sender); return; }
}

async function quickMatch() {
  if (onlineStartBusy) return;
  setOnlineStartBusy(true);
  try {
    if (net) leaveOnline(false);
    startGame('online', randomId());
    onlineStatus('正在連接公開配對大廳…');
    const { room: queueRoom, self, describeError } = await createOnlineRoom(`public-quick-match-${RULES_VERSION}`, { maxUsers: 64 });
    const queue = queueRoom.makeUserState('queue-v3', { status: 'waiting', queuedAt: Date.now(), partnerId: null, rulesVersion: RULES_VERSION });
    const helpers = await onlineModuleLoad;
    const queuedAt = Date.now();
    const ctx = { stage: 'queue', room: queueRoom, queue, selfId: self.userId, launching: false, closed: false, interval: null, timeout: null, unsubscribe: null };
    net = ctx;
    queueRoom.onError(error => { if (net === ctx) onlineStatus(describeError(error)); });
    queue.set({ status: 'waiting', queuedAt, partnerId: null, rulesVersion: RULES_VERSION });
    onlineStatus('搜尋相同規則版本的對手中…');
    const tick = () => {
      if (net !== ctx || ctx.launching || ctx.closed) return;
      const plan = helpers.planQuickMatch(queue.getAll(), self.userId, RULES_VERSION);
      if (plan.kind === 'reset') {
        queue.set({ status: 'waiting', queuedAt, partnerId: null, rulesVersion: RULES_VERSION });
        onlineStatus('對手已離開，重新搜尋中…');
        return;
      }
      if (plan.kind === 'propose') {
        queue.set({ status: 'pairing', queuedAt, partnerId: plan.partnerId, rulesVersion: RULES_VERSION });
        onlineStatus('找到對手，等待對方確認配對…');
        return;
      }
      if (plan.kind !== 'connect') return;
      ctx.launching = true;
      clearInterval(ctx.interval); clearTimeout(ctx.timeout);
      const partner = plan.partnerId;
      queue.set({ status: 'matched', queuedAt, partnerId: partner, rulesVersion: RULES_VERSION });
      // Keep discovery alive until BOTH peers have crossed into the private room.
      // Leaving here can delete the pairing record before the other peer sees it.
      const roomId = shortPairId(self.userId, partner);
      const host = plan.host;
      startGame('online', roomId);
      onlineStatus('雙方已確認配對，正在建立私人資料連線…');
      connectMatchRoom(roomId, { host, color: host ? 'white' : 'black', expectedPartner: partner, password: roomId, gameId: roomId, lobby: ctx })
        .catch(error => { releaseMatchQueue(ctx); onlineStatus(`配對連線失敗：${error.message}`); });
    };
    ctx.interval = setInterval(tick, 650);
    ctx.timeout = setTimeout(() => {
      if (net === ctx) { releaseMatchQueue(ctx); net = null; onlineStatus('等候逾時。請重試或建立邀請房。'); }
    }, 120000);
    ctx.unsubscribe = queue.onChange(tick);
    tick();
  } catch (error) {
    onlineStatus(`無法連接配對服務：${error.message}`);
  } finally {
    setOnlineStartBusy(false);
  }
}

async function createInvite() {
  if (onlineStartBusy) return;
  setOnlineStartBusy(true);
  try {
    if (net) leaveOnline(false);
    const code = randomInviteCode();
    const url = new URL(location.href);
    url.searchParams.set('room', code);
    history.replaceState(null, '', url.href);
    $('#inviteCode').value = code;
    $('#inviteUrl').textContent = url.href;
    $('#inviteShare').hidden = false;
    startGame('online', randomId());
    await connectMatchRoom(`invite-${code}`, { host: true, color: 'white', password: code });
    onlineStatus(`邀請房已建立，等待對手加入。邀請碼：${code}`);
  } catch (error) {
    onlineStatus(`建立邀請房失敗：${error.message}`);
  } finally {
    setOnlineStartBusy(false);
  }
}

async function joinInvite() {
  if (onlineStartBusy) return;
  const code = $('#inviteCode').value.trim().toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '');
  if (code.length !== 8) { onlineStatus('邀請碼須為 8 碼英數字。'); return; }
  setOnlineStartBusy(true);
  try {
    if (net) leaveOnline(false);
    const url = new URL(location.href);
    url.searchParams.set('room', code);
    history.replaceState(null, '', url.href);
    startGame('online', null);
    await connectMatchRoom(`invite-${code}`, { host: false, color: 'black', password: code });
  } catch (error) {
    onlineStatus(`加入邀請房失敗：${error.message}`);
  } finally {
    setOnlineStartBusy(false);
  }
}

function leaveOnline(closeDialog = true) {
  onlineGeneration += 1;
  cancelConnectionCheck?.();
  const context = net;
  if (context?.interval) clearInterval(context.interval);
  if (context?.timeout) clearTimeout(context.timeout);
  if (context?.disconnectTimer) clearTimeout(context.disconnectTimer);
  clearMatchTimers(context);
  releaseMatchQueue(context);
  if (context?.stage !== 'queue') closeOnlineRoom(context?.room);
  net = null;
  clearSavedSession();
  if (closeDialog && $('#onlineLobby').open) $('#onlineLobby').close();
  if (G?.matchMode === 'online') startGame('vs-ai');
  $('#matchMode').value = 'vs-ai';
  const url = new URL(location.href);
  url.searchParams.delete('room');
  url.searchParams.delete('mode');
  history.replaceState(null, '', url.href);
  onlineStatus('已離開網路對局。');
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
    draft.move = null;
    draft.skillStage = null;
    draft.skillType = null;
    draft.actorId = null;
    if (!draft.skill) draft.skillChosen = true;
    skillNotice = '';
    render();
    return;
  }
  if (button.dataset.close === 'rules') { $('#rules').close(); return; }
  if (button.dataset.close === 'onlineLobby') { leaveOnline(); return; }
  if (button.id === 'rulesBtn') { $('#rules').showModal(); return; }
  if (button.id === 'newGame') {
    if (isOnline()) { leaveOnline(); return; }
    startGame('vs-ai');
    return;
  }
  if (button.id === 'resultRestart') {
    $('#result').close();
    if (isOnline()) { leaveOnline(); return; }
    startGame('vs-ai');
    return;
  }
  if (button.dataset.moveSelection) { chooseMoveSelection(button.dataset.moveSelection); return; }
  if (button.dataset.unitType) {
    chooseDeployType(button.dataset.unitType, button.dataset.unitId == null ? null : Number(button.dataset.unitId));
    return;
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
  if (button.id === 'cancelOnline') { leaveOnline(); return; }
  if (button.id === 'copyInvite') {
    const text = $('#inviteUrl').textContent;
    if (text) navigator.clipboard?.writeText(text).then(() => onlineStatus('邀請連結已複製。', true)).catch(() => onlineStatus('請長按邀請連結自行複製。'));
  }
}

async function copySkillCommitmentForTests() { return skillCommitment; }

document.addEventListener('click', handleActionClick);
$('#matchMode').addEventListener('change', handleModeChange);
$('#onlineLobby').addEventListener('cancel', () => leaveOnline(false));
$('#connectionCheck').addEventListener('cancel', event => { event.preventDefault(); cancelConnectionCheck?.(); });

$('#appVersion').textContent = GAME_VERSION;
const savedSessionText = (() => { try { return sessionStorage.getItem(sessionStorageKey()); } catch { return null; } })();
let savedSession = null;
try { savedSession = savedSessionText ? JSON.parse(savedSessionText) : null; } catch { savedSession = null; }
if (savedSession?.rulesVersion === RULES_VERSION && savedSession.roomName) {
  resumeSession(savedSession);
} else {
  if (savedSessionText) clearSavedSession();
  const mode = initialMode();
  startGame(mode);
  const sharedCode = new URLSearchParams(location.search).get('room');
  if (sharedCode) {
    $('#matchMode').value = 'online';
    G = Rules.createState({ mode: 'online' });
    draft = emptyDraft();
    $('#inviteCode').value = sharedCode.toUpperCase();
    $('#onlineLobby').showModal();
    render();
  } else if (mode === 'online') {
    $('#onlineLobby').showModal();
  }
}
