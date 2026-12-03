'use strict';

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.FangcunRules = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const CONFIG = freeze({
    gameVersion: 'v0.1.3',
    networkVersion: 'fc-rules-2',
    boardSize: 7,
    roundLimit: 24,
    startingMorale: 50,
    minimumMorale: 1,
    attackMoraleThreshold: 75,
    surroundMoralePerUnit: 5,
    surroundMoraleCap: 10,
    withdrawalCost: 5,
    ai: {
      openingVariationRounds: 3,
      openingNearTieMargin: 1.5,
      openingCandidateCount: 7,
      activeGeneralValue: 8,
      generalNearbyAllyValue: 1.25,
      generalHealPotentialPerHp: 0.45,
    },
    flankBonusByAdjacentAttackers: { 2: 2, 3: 3, 4: 4 },
    units: {
      general: {
        name: '將軍', glyph: '將', levels: [
          { attack: 5, defense: 2, maxHp: 16, heal: 4, defeats: 0 },
          { attack: 5, defense: 2, maxHp: 18, heal: 5, defeats: 2 },
          { attack: 6, defense: 2, maxHp: 18, heal: 6, defeats: 5 },
        ], moraleOnDeath: 14,
      },
      shield: { name: '盾兵', glyph: '盾', attack: 3, defense: 3, maxHp: 14, moraleOnDeath: 5, moraleOnKill: 3 },
      spear: { name: '槍兵', glyph: '槍', attack: 6, defense: 1, maxHp: 10, moraleOnDeath: 6, moraleOnKill: 3 },
    },
    skills: {
      charge: { name: '破陣突刺', cost: 5, unitType: 'spear', attackBonus: 3 },
      guard: { name: '架盾', cost: 4, unitType: 'shield', defenseBonus: 3 },
      heal: { name: '整隊救援', cost: 5, unitType: 'general' },
    },
    generalWithdrawal: true,
  });

  const SIDES = ['white', 'black'];
  const DELTAS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const other = side => side === 'white' ? 'black' : 'white';
  const validSide = side => SIDES.includes(side);
  const inside = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < CONFIG.boardSize && y < CONFIG.boardSize;
  const coord = unit => `${String.fromCharCode(65 + unit.x)}${unit.y + 1}`;
  const unitName = unit => CONFIG.units[unit.type]?.name || '棋子';
  const copyState = state => JSON.parse(JSON.stringify(state));
  function freeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
    return value;
  }

  function normalizeMode(mode) {
    return mode === 'online' ? 'online' : 'vs-ai';
  }

  function createState({ mode = 'vs-ai', round = 1, first = 'white', morale, gameId = null } = {}) {
    const opening = validSide(first) ? first : 'white';
    return {
      rulesVersion: CONFIG.networkVersion,
      gameId,
      actionIds: [],
      matchMode: normalizeMode(mode),
      units: [],
      morale: { white: morale?.white ?? CONFIG.startingMorale, black: morale?.black ?? CONFIG.startingMorale },
      reserve: { white: [], black: [] },
      generalUsed: { white: false, black: false },
      round,
      revision: 0,
      first: opening,
      order: [opening, other(opening)],
      turnIndex: 0,
      phase: 'turn',
      confirmations: { white: null, black: null },
      log: [],
      done: false,
      result: null,
      nextId: 1,
    };
  }

  function levelStats(unit) {
    const stats = CONFIG.units[unit.type];
    if (!stats) return null;
    return unit.type === 'general'
      ? stats.levels[Math.max(0, Math.min(stats.levels.length - 1, unit.level || 0))]
      : stats;
  }

  function maxHp(unit) { return levelStats(unit)?.maxHp ?? 0; }
  function attack(unit) { return levelStats(unit)?.attack ?? 0; }
  function defense(unit) { return levelStats(unit)?.defense ?? 0; }

  function addUnit(state, owner, type, x, y, options = {}) {
    if (!validSide(owner) || !CONFIG.units[type]) throw new Error('Invalid unit owner or type');
    const level = type === 'general' ? Math.max(0, Math.min(2, options.level || 0)) : 0;
    const unit = {
      id: options.id ?? state.nextId++, owner, type, x, y, level,
      hp: options.hp ?? maxHp({ type, level }),
      alive: options.alive ?? true,
      inReserve: options.inReserve ?? false,
      enteredRound: options.enteredRound ?? Math.max(0, state.round - 1),
      experience: type === 'general' ? (options.experience ?? options.killIds?.length ?? 0) : 0,
      killIds: type === 'general' ? [...(options.killIds || [])] : [],
      scoredBy: { white: !!options.scoredBy?.white, black: !!options.scoredBy?.black },
    };
    state.nextId = Math.max(state.nextId, Number(unit.id) + 1);
    state.units.push(unit);
    if (type === 'general') {
      state.generalUsed[owner] = true;
      if (unit.inReserve && !state.reserve[owner].includes(unit.id)) state.reserve[owner].push(unit.id);
    }
    return unit;
  }

  function boardUnitAt(state, x, y) {
    return state.units.find(unit => unit.alive && !unit.inReserve && unit.x === x && unit.y === y) || null;
  }

  function onBoard(unit) { return !!unit && unit.alive && !unit.inReserve && inside(unit.x, unit.y); }

  function neighbors(state, unit) {
    if (!onBoard(unit)) return [];
    return DELTAS.map(([dx, dy]) => boardUnitAt(state, unit.x + dx, unit.y + dy)).filter(Boolean);
  }

  function group(state, unit) {
    if (!onBoard(unit)) return [];
    const pending = [unit], seen = new Set([unit.id]), members = [];
    while (pending.length) {
      const current = pending.pop();
      members.push(current);
      for (const adjacent of neighbors(state, current)) {
        if (adjacent.owner === unit.owner && !seen.has(adjacent.id)) {
          seen.add(adjacent.id);
          pending.push(adjacent);
        }
      }
    }
    return members;
  }

  function liberties(state, members) {
    const points = new Set();
    for (const unit of members) {
      if (!onBoard(unit)) continue;
      for (const [dx, dy] of DELTAS) {
        const x = unit.x + dx, y = unit.y + dy;
        if (inside(x, y) && !boardUnitAt(state, x, y)) points.add(`${x},${y}`);
      }
    }
    return points.size;
  }

  function isLegalPlacement(state, side, x, y) {
    if (!validSide(side) || !inside(x, y) || boardUnitAt(state, x, y)) return false;
    const probe = { id: -1, owner: side, type: 'shield', x, y, hp: 1, alive: true, inReserve: false };
    state.units.push(probe);
    const legal = liberties(state, group(state, probe)) > 0;
    state.units.pop();
    return legal;
  }

  function legalPlacements(state, side) {
    const result = [];
    for (let y = 0; y < CONFIG.boardSize; y++) {
      for (let x = 0; x < CONFIG.boardSize; x++) if (isLegalPlacement(state, side, x, y)) result.push({ x, y });
    }
    return result;
  }

  function generalOf(state, side) {
    return state.units.find(unit => unit.owner === side && unit.type === 'general' && unit.alive) || null;
  }

  function reservedGeneral(state, side) {
    const id = state.reserve[side]?.find(value => {
      const unit = state.units.find(item => item.id === value);
      return unit && unit.type === 'general' && unit.owner === side && unit.alive && unit.inReserve;
    });
    return id == null ? null : state.units.find(unit => unit.id === id) || null;
  }

  function normalizeMove(move) {
    if (!move || typeof move !== 'object') return null;
    if (move.kind === 'skip') return { kind: 'skip' };
    if (move.kind === 'withdraw') return { kind: 'withdraw', unitId: Number(move.unitId) };
    if (move.kind === 'deploy') {
      const result = { kind: 'deploy', unitType: String(move.unitType || ''), x: Number(move.x), y: Number(move.y) };
      if (move.unitId !== undefined && move.unitId !== null) result.unitId = Number(move.unitId);
      return result;
    }
    return null;
  }

  function validateMove(state, side, move) {
    const normalized = normalizeMove(move);
    if (!normalized) return { ok: false, reason: '無效的佈陣動作。' };
    if (state.done || state.phase !== 'turn') return { ok: false, reason: '目前不能佈陣。' };
    if (state.order[state.turnIndex] !== side || state.confirmations[side]) return { ok: false, reason: '尚未輪到此方或本手已確認。' };
    if (normalized.kind === 'skip') return { ok: true, move: normalized };
    if (normalized.kind === 'withdraw') {
      const general = generalOf(state, side);
      if (!CONFIG.generalWithdrawal || !general || general.inReserve || !onBoard(general) || general.id !== normalized.unitId) return { ok: false, reason: '只有己方在場將軍可以撤回。' };
      if (state.morale[side] - CONFIG.withdrawalCost < CONFIG.minimumMorale) return { ok: false, reason: '撤回將軍後士氣至少須保留 1。' };
      return { ok: true, move: normalized };
    }
    if (!isLegalPlacement(state, side, normalized.x, normalized.y)) return { ok: false, reason: '該位置不可部署。' };
    if (normalized.unitId !== undefined) {
      const unit = state.units.find(item => item.id === normalized.unitId);
      if (!unit || unit.owner !== side || unit.type !== 'general' || !unit.alive || !unit.inReserve || !state.reserve[side].includes(unit.id)) return { ok: false, reason: '只有備戰中的原將軍可以重派。' };
      if (normalized.unitType && normalized.unitType !== 'general') return { ok: false, reason: '備戰棋只能以原將軍身分重派。' };
      normalized.unitType = 'general';
      return { ok: true, move: normalized };
    }
    if (normalized.unitType === 'general') {
      if (state.generalUsed[side]) return { ok: false, reason: '將軍已經部署過，不能補招。' };
    } else if (!['shield', 'spear'].includes(normalized.unitType)) {
      return { ok: false, reason: '只能新募盾兵或槍兵。' };
    }
    return { ok: true, move: normalized };
  }

  function listLegalMoves(state, side) {
    if (state.done || state.phase !== 'turn' || state.order[state.turnIndex] !== side || state.confirmations[side]) return [];
    const moves = [{ kind: 'skip' }];
    const placements = legalPlacements(state, side);
    if (!state.generalUsed[side]) {
      for (const point of placements) moves.push({ kind: 'deploy', unitType: 'general', ...point });
    }
    for (const unitType of ['shield', 'spear']) for (const point of placements) moves.push({ kind: 'deploy', unitType, ...point });
    const reserve = reservedGeneral(state, side);
    if (reserve) for (const point of placements) moves.push({ kind: 'deploy', unitId: reserve.id, unitType: 'general', ...point });
    const general = generalOf(state, side);
    if (general && onBoard(general) && state.morale[side] - CONFIG.withdrawalCost >= CONFIG.minimumMorale) moves.push({ kind: 'withdraw', unitId: general.id });
    return moves;
  }

  function appendLog(state, message) {
    state.log.unshift(`第 ${String(state.round).padStart(2, '0')} 輪 · ${message}`);
    state.log = state.log.slice(0, 80);
  }

  function applyTurn(state, side, move, { actionId, commitment = null } = {}) {
    if (!actionId || typeof actionId !== 'string' || actionId.length > 128) return { ok: false, reason: '缺少有效動作 ID。' };
    if (!Array.isArray(state.actionIds)) state.actionIds = [];
    if (state.actionIds.includes(actionId)) return { ok: false, reason: '重複動作 ID。' };
    if (Object.values(state.confirmations).some(item => item?.actionId === actionId)) return { ok: false, reason: '重複動作 ID。' };
    const checked = validateMove(state, side, move);
    if (!checked.ok) return checked;
    const normalized = checked.move;
    const actorName = state.matchMode === 'vs-ai' && side === 'black' ? '電腦' : `${side === 'white' ? '白' : '黑'}方`;
    if (normalized.kind === 'withdraw') {
      const unit = state.units.find(item => item.id === normalized.unitId);
      const from = coord(unit);
      unit.inReserve = true;
      unit.x = -1;
      unit.y = -1;
      if (!state.reserve[side].includes(unit.id)) state.reserve[side].push(unit.id);
      state.morale[side] -= CONFIG.withdrawalCost;
      appendLog(state, `${actorName}從 ${from} 撤回將軍，士氣 -${CONFIG.withdrawalCost}。`);
    } else if (normalized.kind === 'deploy') {
      if (normalized.unitId !== undefined) {
        const unit = state.units.find(item => item.id === normalized.unitId);
        state.reserve[side] = state.reserve[side].filter(id => id !== unit.id);
        unit.inReserve = false;
        unit.x = normalized.x;
        unit.y = normalized.y;
        unit.enteredRound = state.round;
      } else {
        const unit = addUnit(state, side, normalized.unitType, normalized.x, normalized.y, { enteredRound: state.round });
        if (unit.type === 'general') state.generalUsed[side] = true;
      }
      const unit = normalized.unitId !== undefined
        ? state.units.find(item => item.id === normalized.unitId)
        : state.units[state.units.length - 1];
      const deployment = state.matchMode === 'vs-ai' && side === 'black'
        ? `${normalized.unitId === undefined ? '部署' : '重派'}${unitName(unit)}`
        : `${normalized.unitId === undefined ? '新募' : '重派'}${unitName(unit)}`;
      appendLog(state, `${actorName}${deployment}至 ${coord(unit)}。`);
    } else {
      appendLog(state, `${actorName}略過佈陣。`);
    }
    state.actionIds.push(actionId);
    state.confirmations[side] = { actionId, move: normalized, commitment: typeof commitment === 'string' ? commitment : null };
    state.turnIndex++;
    state.revision++;
    if (state.turnIndex >= 2) state.phase = 'reveal';
    return { ok: true, state };
  }

  function projectMove(state, side, move) {
    const projected = copyState(state);
    const result = applyTurn(projected, side, move, { actionId: `preview-${projected.round}-${side}`, commitment: 'preview' });
    return result.ok ? projected : null;
  }

  function unitById(state, id) { return state.units.find(unit => unit.id === Number(id)) || null; }
  function unitByOwnerType(state, owner, type) { return state.units.find(unit => unit.owner === owner && unit.type === type && unit.alive && !unit.inReserve) || null; }

  function normalizeSkill(intent) {
    if (!intent) return null;
    if (!intent || typeof intent !== 'object') return null;
    const result = { skill: String(intent.skill || ''), actorId: Number(intent.actorId) };
    if (intent.targetId !== undefined && intent.targetId !== null) result.targetId = Number(intent.targetId);
    return result;
  }

  function canUseSkill(state, side, rawIntent) {
    const intent = normalizeSkill(rawIntent);
    if (!intent || !validSide(side) || !CONFIG.skills[intent.skill]) return false;
    const skill = CONFIG.skills[intent.skill], actor = unitById(state, intent.actorId);
    if (!actor || actor.owner !== side || !onBoard(actor) || actor.enteredRound >= state.round || actor.type !== skill.unitType) return false;
    if (state.morale[side] - skill.cost < CONFIG.minimumMorale) return false;
    if (intent.skill !== 'heal') return intent.targetId === undefined;
    const target = unitById(state, intent.targetId);
    return !!target && target.id !== actor.id && target.owner === side && onBoard(target) && target.enteredRound < state.round && target.hp < maxHp(target)
      && Math.abs(target.x - actor.x) + Math.abs(target.y - actor.y) === 1;
  }

  function listSkillChoices(state, side) {
    const choices = [null];
    for (const unit of state.units.filter(item => item.owner === side && onBoard(item) && item.enteredRound < state.round)) {
      if (unit.type === 'spear' && canUseSkill(state, side, { skill: 'charge', actorId: unit.id })) choices.push({ skill: 'charge', actorId: unit.id });
      if (unit.type === 'shield' && canUseSkill(state, side, { skill: 'guard', actorId: unit.id })) choices.push({ skill: 'guard', actorId: unit.id });
      if (unit.type === 'general') {
        for (const target of neighbors(state, unit)) {
          const intent = { skill: 'heal', actorId: unit.id, targetId: target.id };
          if (canUseSkill(state, side, intent)) choices.push(intent);
        }
      }
    }
    return choices;
  }

  function hasContact(state, unit) { return neighbors(state, unit).some(adjacent => adjacent.owner !== unit.owner); }

  function validatedSkills(state, intents, appendMessages = true) {
    const valid = { white: null, black: null };
    for (const side of SIDES) {
      const intent = normalizeSkill(intents?.[side]);
      if (!intent) continue;
      if (!canUseSkill(state, side, intent)) {
        if (appendMessages) appendLog(state, `${side === 'white' ? '白' : '黑'}方所選技能不符合條件，未發動且不扣士氣。`);
        continue;
      }
      const actor = unitById(state, intent.actorId);
      if (intent.skill !== 'heal' && !hasContact(state, actor)) {
        if (appendMessages) appendLog(state, `${side === 'white' ? '白' : '黑'}方${CONFIG.skills[intent.skill].name}無接敵，未發動且不扣士氣。`);
        continue;
      }
      valid[side] = intent;
    }
    return valid;
  }

  function combatSnapshot(state, intents = {}) {
    const valid = validatedSkills(state, intents, false), boosts = new Map(), guards = new Map();
    const moraleForAttack = { ...state.morale };
    for (const side of SIDES) {
      const intent = valid[side];
      if (!intent) continue;
      const actor = unitById(state, intent.actorId);
      if (intent.skill === 'charge') boosts.set(actor.id, CONFIG.skills.charge.attackBonus);
      if (intent.skill === 'guard') guards.set(actor.id, CONFIG.skills.guard.defenseBonus);
      moraleForAttack[side] -= CONFIG.skills[intent.skill].cost;
    }
    const incoming = new Map(), adjacentAttackers = new Map(), flankBonus = new Map(), attackShares = new Map(), attackTotals = new Map();
    const active = state.units.filter(onBoard);
    for (const target of active) {
      const attackers = neighbors(state, target).filter(unit => unit.owner !== target.owner);
      adjacentAttackers.set(target.id, attackers.length);
      const count = Math.min(4, attackers.length);
      flankBonus.set(target.id, attackers.length > 1 ? CONFIG.flankBonusByAdjacentAttackers[count] || 0 : 0);
    }
    for (const unit of active) {
      const foes = neighbors(state, unit).filter(adjacent => adjacent.owner !== unit.owner);
      if (!foes.length) continue;
      const allies = neighbors(state, unit).filter(adjacent => adjacent.owner === unit.owner).length;
      const ownGroup = group(state, unit), air = liberties(state, ownGroup);
      const attackValue = Math.max(1, attack(unit) + Math.min(2, allies) + (air === 1 ? -1 : air === 0 ? -2 : 0)
        + (boosts.get(unit.id) || 0) + (moraleForAttack[unit.owner] >= CONFIG.attackMoraleThreshold ? 1 : 0));
      const orderedFoes = [...foes].sort((a, b) => a.hp - b.hp || a.y - b.y || a.x - b.x);
      const each = Math.floor(attackValue / orderedFoes.length), remainder = attackValue % orderedFoes.length;
      orderedFoes.forEach((foe, index) => {
        const share = each + (index < remainder ? 1 : 0);
        let sources = attackShares.get(foe.id);
        if (!sources) attackShares.set(foe.id, sources = new Map());
        sources.set(unit.id, share);
        attackTotals.set(foe.id, (attackTotals.get(foe.id) || 0) + share);
      });
    }
    for (const target of active) {
      const base = attackTotals.get(target.id) || 0;
      const incomingValue = base > 0 ? base + (flankBonus.get(target.id) || 0) : 0;
      incoming.set(target.id, incomingValue);
    }
    const damage = new Map();
    for (const target of active) {
      const total = incoming.get(target.id) || 0;
      if (total <= 0) { damage.set(target.id, 0); continue; }
      damage.set(target.id, Math.max(1, total - defense(target) - (guards.get(target.id) || 0)));
    }
    return { validSkills: valid, boosts, guards, incoming, damage, adjacentAttackers, flankBonus, attackShares, attackTotals };
  }

  function surroundCandidates(state) {
    const seen = new Set(), result = { white: [], black: [] };
    for (const unit of state.units.filter(onBoard)) {
      if (seen.has(unit.id)) continue;
      const members = group(state, unit);
      for (const member of members) seen.add(member.id);
      if (liberties(state, members) !== 0) continue;
      for (const member of members) {
        const scorer = other(member.owner);
        if (!member.scoredBy[scorer] && hasContact(state, member)) result[scorer].push(member.id);
      }
    }
    return result;
  }

  function endGame(state, winner, reason) {
    state.done = true;
    state.phase = 'done';
    state.result = { winner, reason };
    appendLog(state, winner ? `${winner === 'white' ? '白' : '黑'}方勝利：${reason}` : `平手：${reason}`);
  }

  function moraleWinner(state) {
    const white = state.morale.white, black = state.morale.black;
    const whiteZero = white === 0, blackZero = black === 0, whiteHundred = white === 100, blackHundred = black === 100;
    if (whiteZero && blackZero) return { decided: true, winner: null, reason: '雙方士氣同時歸零，判定平手。' };
    if (whiteZero) return { decided: true, winner: 'black', reason: '白方士氣歸零。' };
    if (blackZero) return { decided: true, winner: 'white', reason: '黑方士氣歸零。' };
    if (whiteHundred && blackHundred) return { decided: true, winner: null, reason: '雙方士氣同時達到 100，判定平手。' };
    if (whiteHundred) return { decided: true, winner: 'white', reason: '白方士氣達到 100。' };
    if (blackHundred) return { decided: true, winner: 'black', reason: '黑方士氣達到 100。' };
    return { decided: false, winner: null, reason: '' };
  }

  function totalLivingHp(state, side) {
    return state.units.filter(unit => unit.owner === side && unit.alive).reduce((sum, unit) => sum + unit.hp, 0);
  }

  function finishAtRoundLimit(state) {
    const whiteHp = totalLivingHp(state, 'white'), blackHp = totalLivingHp(state, 'black');
    const white = state.morale.white, black = state.morale.black;
    if (white !== black) {
      const winner = white > black ? 'white' : 'black';
      endGame(state, winner, `第 ${CONFIG.roundLimit} 輪裁決：白方士氣 ${white}、黑方士氣 ${black}，${winner === 'white' ? '白' : '黑'}方士氣較高。`);
    } else if (whiteHp !== blackHp) {
      const winner = whiteHp > blackHp ? 'white' : 'black';
      endGame(state, winner, `第 ${CONFIG.roundLimit} 輪裁決：雙方士氣同為 ${white}，白方活棋總 HP ${whiteHp}、黑方活棋總 HP ${blackHp}，${winner === 'white' ? '白' : '黑'}方總 HP 較高。`);
    } else {
      endGame(state, null, `第 ${CONFIG.roundLimit} 輪裁決：雙方士氣同為 ${white}、活棋總 HP 同為 ${whiteHp}，判定平手。`);
    }
  }

  function resolveRound(state, intents = {}) {
    if (state.done || state.phase !== 'reveal' || !state.confirmations.white || !state.confirmations.black) return { ok: false, reason: '雙方尚未確認本手。' };
    const withdrawalCost = Object.fromEntries(SIDES.map(side => [
      side, state.confirmations[side]?.move?.kind === 'withdraw' ? CONFIG.withdrawalCost : 0,
    ]));
    const skills = validatedSkills(state, intents, true), delta = { white: 0, black: 0 }, combat = combatSnapshot(state, skills);
    const skillCost = { white: 0, black: 0 };
    for (const side of SIDES) {
      const intent = skills[side];
      if (!intent) continue;
      const actor = unitById(state, intent.actorId), config = CONFIG.skills[intent.skill];
      delta[side] -= config.cost;
      skillCost[side] += config.cost;
      if (intent.skill === 'heal') {
        const target = unitById(state, intent.targetId), amount = Math.min(configuredHeal(actor), maxHp(target) - target.hp);
        target.hp += amount;
        appendLog(state, `${side === 'white' ? '白' : '黑'}方將軍 ${coord(actor)} 對${unitName(target)} ${coord(target)}施放整隊救援，恢復 ${amount} HP。`);
      } else {
        appendLog(state, `${side === 'white' ? '白' : '黑'}方${config.name}：${unitName(actor)} ${coord(actor)}。`);
      }
    }
    const candidates = surroundCandidates(state), preHp = new Map(state.units.filter(onBoard).map(unit => [unit.id, unit.hp]));
    for (const unit of state.units.filter(onBoard)) {
      const damage = combat.damage.get(unit.id) || 0;
      if (damage <= 0) continue;
      unit.hp = Math.max(0, unit.hp - damage);
      appendLog(state, `${unit.owner === 'white' ? '黑' : '白'}方對${unitName(unit)} ${coord(unit)}造成 ${damage} 傷害（${preHp.get(unit.id)}→${unit.hp}）。`);
    }
    const killed = state.units.filter(unit => unit.alive && !unit.inReserve && unit.hp <= 0);
    for (const unit of killed) {
      unit.hp = 0;
      unit.alive = false;
      unit.inReserve = false;
      const killer = other(unit.owner), stats = CONFIG.units[unit.type];
      delta[killer] += stats.moraleOnKill || 8;
      delta[unit.owner] -= stats.moraleOnDeath;
      appendLog(state, `${killer === 'white' ? '白' : '黑'}方擊倒${unitName(unit)} ${coord(unit)}：己方士氣 +${stats.moraleOnKill || 8}，對方 -${stats.moraleOnDeath}。`);
    }
    const killedIds = new Set(killed.map(unit => unit.id));
    for (const unit of state.units.filter(item => item.type === 'general' && onBoard(item))) {
      const defeated = new Set();
      for (const target of killed) {
        if (!['shield', 'spear'].includes(target.type) || target.owner === unit.owner) continue;
        if ((combat.attackShares.get(target.id)?.get(unit.id) || 0) > 0) defeated.add(target.id);
      }
      if (!defeated.size) continue;
      let newDefeats = 0;
      for (const id of defeated) if (!unit.killIds.includes(id)) { unit.killIds.push(id); newDefeats++; }
      const oldLevel = unit.level;
      unit.experience = (unit.experience || 0) + newDefeats;
      unit.level = promotionPossible(unit, unit.experience);
      if (unit.level > oldLevel) appendLog(state, `將軍 ${coord(unit)}升至 Lv.${unit.level + 1}，戰功 ${unit.experience}。`);
    }
    for (const side of SIDES) {
      const targets = [...new Set(candidates[side])].filter(id => {
        const unit = unitById(state, id);
        return unit && unit.alive && unit.hp > 0 && !unit.inReserve && !killedIds.has(id);
      });
      let remaining = CONFIG.surroundMoraleCap;
      for (const id of targets) {
        const unit = unitById(state, id);
        unit.scoredBy[side] = true;
        const award = Math.min(CONFIG.surroundMoralePerUnit, remaining);
        remaining -= award;
        delta[side] += award;
        appendLog(state, award
          ? `${side === 'white' ? '白' : '黑'}方包圍${unitName(unit)} ${coord(unit)}，士氣 +${award}。`
          : `${side === 'white' ? '白' : '黑'}方包圍計分封頂：${unitName(unit)} ${coord(unit)}已記錄。`);
      }
    }
    const moraleBreakdown = {};
    for (const side of SIDES) {
      const before = state.morale[side];
      state.morale[side] = Math.max(0, Math.min(100, before + delta[side]));
      moraleBreakdown[side] = {
        start: before + withdrawalCost[side],
        withdrawal: -withdrawalCost[side],
        skill: -skillCost[side],
        battle: delta[side] + skillCost[side],
        final: state.morale[side],
      };
    }
    state.revision++;
    const signed = value => `${value >= 0 ? '+' : '−'}${Math.abs(value)}`;
    const costText = value => value ? `−${Math.abs(value)}` : '0';
    const summary = side => {
      const item = moraleBreakdown[side];
      return `${side === 'white' ? '白' : '黑'}方士氣 ${item.start}→${item.final}（撤回 ${costText(item.withdrawal)}、技能 ${costText(item.skill)}、戰果 ${signed(item.battle)}）`;
    };
    appendLog(state, `本輪結算：${summary('white')}；${summary('black')}。`);
    const terminal = moraleWinner(state);
    if (terminal.decided) {
      endGame(state, terminal.winner, terminal.reason);
      return { ok: true, state, combat, delta, moraleBreakdown, result: state.result };
    }
    if (state.round >= CONFIG.roundLimit) {
      finishAtRoundLimit(state);
      return { ok: true, state, combat, delta, moraleBreakdown, result: state.result };
    }
    state.round++;
    state.first = other(state.first);
    state.order = [state.first, other(state.first)];
    state.turnIndex = 0;
    state.phase = 'turn';
    state.confirmations = { white: null, black: null };
    return { ok: true, state, combat, delta, moraleBreakdown, result: null };
  }

  function configuredHeal(general) { return levelStats(general)?.heal ?? 0; }

  function publicSnapshot(state) {
    const unitFields = ['id', 'owner', 'type', 'x', 'y', 'level', 'hp', 'alive', 'inReserve', 'enteredRound', 'experience', 'killIds', 'scoredBy'];
    return {
      rulesVersion: state.rulesVersion, gameId: state.gameId, matchMode: 'online',
      units: state.units.map(unit => Object.fromEntries(unitFields.map(key => [key, copyState(unit[key])]))),
      morale: { white: state.morale.white, black: state.morale.black },
      reserve: { white: [...state.reserve.white], black: [...state.reserve.black] },
      generalUsed: { white: state.generalUsed.white, black: state.generalUsed.black },
      round: state.round, first: state.first, order: [...state.order], turnIndex: state.turnIndex,
      phase: state.phase, revision: state.revision,
      actionIds: [...(state.actionIds || [])],
      confirmations: Object.fromEntries(SIDES.map(side => {
        const item = state.confirmations[side];
        return [side, item ? { actionId: item.actionId, move: { ...item.move }, commitment: item.commitment } : null];
      })),
      log: [...state.log], done: state.done, result: state.result ? { ...state.result } : null, nextId: state.nextId,
    };
  }

  function promotionPossible(general, newExp) {
    return newExp >= 5 ? 2 : newExp >= 2 ? 1 : 0;
  }

  function scorePosition(state, side) {
    const enemy = other(side);
    const terminal = moraleWinner(state);
    if (terminal.decided) return terminal.winner === side ? 100000 : terminal.winner === enemy ? -100000 : 0;
    let value = (state.morale[side] - state.morale[enemy]) * 5;
    for (const unit of state.units.filter(item => item.alive)) {
      const sign = unit.owner === side ? 1 : -1;
      value += sign * (unit.hp * 0.65 + (unit.type === 'general' ? 5 + unit.level * 3 + (unit.inReserve ? 0 : CONFIG.ai.activeGeneralValue) : 1));
      if (unit.inReserve) continue;
      const foes = neighbors(state, unit).filter(adjacent => adjacent.owner !== unit.owner).length;
      const friends = neighbors(state, unit).filter(adjacent => adjacent.owner === unit.owner).length;
      const air = liberties(state, group(state, unit));
      value += sign * (Math.min(foes, 3) * (unit.type === 'spear' ? 2.5 : 1.2) + Math.min(friends, 2) * 0.5 - (air === 0 ? 1.2 : 0));
      if (unit.type === 'general') {
        const allies = state.units.filter(friend => friend.alive && !friend.inReserve && friend.owner === unit.owner && friend.id !== unit.id);
        const nearby = allies.filter(friend => Math.abs(friend.x - unit.x) + Math.abs(friend.y - unit.y) <= 2).length;
        const healableHp = allies.filter(friend => Math.abs(friend.x - unit.x) + Math.abs(friend.y - unit.y) === 1)
          .reduce((sum, friend) => sum + Math.max(0, maxHp(friend) - friend.hp), 0);
        value += sign * (Math.min(2, nearby) * CONFIG.ai.generalNearbyAllyValue
          + Math.min(configuredHeal(unit), healableHp) * CONFIG.ai.generalHealPotentialPerHp);
      }
    }
    return value;
  }

  function quickMoveScore(state, side, move) {
    const next = projectMove(state, side, move);
    if (!next) return -Infinity;
    return scorePosition(next, side);
  }

  function hasBoardContact(state) {
    return state.units.some(unit => onBoard(unit) && neighbors(state, unit).some(adjacent => adjacent.owner !== unit.owner));
  }

  function isOpeningPosition(state) {
    return state.round <= CONFIG.ai.openingVariationRounds && !hasBoardContact(state);
  }

  function sameMove(left, right) { return JSON.stringify(left) === JSON.stringify(right); }

  function rankedMoves(state, side, limit) {
    const scored = listLegalMoves(state, side).map(move => ({ move, score: quickMoveScore(state, side, move) }))
      .sort((a, b) => b.score - a.score);
    let selected;
    if (scored.length && isOpeningPosition(state)) {
      const threshold = scored[0].score - CONFIG.ai.openingNearTieMargin;
      const closeDeployments = scored.filter(item => item.move.kind === 'deploy' && item.score >= threshold);
      selected = [];
      const add = move => { if (move && !selected.some(item => sameMove(item, move))) selected.push(move); };
      const bestByType = new Map();
      for (const item of closeDeployments) {
        const key = item.move.unitId !== undefined ? `reserve:${item.move.unitId}` : `new:${item.move.unitType}`;
        if (!bestByType.has(key)) bestByType.set(key, item.move);
      }
      for (const move of bestByType.values()) add(move);
      const sectors = new Map();
      for (const item of closeDeployments) {
        const { x, y } = item.move, key = `${Math.floor(x / 3)}:${Math.floor(y / 3)}`;
        if (!sectors.has(key)) sectors.set(key, item.move);
      }
      const sectorOrder = ['1:1', '0:0', '2:0', '0:2', '2:2', '1:0', '0:1', '2:1', '1:2'];
      for (const sector of sectorOrder) {
        if (selected.length >= Math.min(limit, CONFIG.ai.openingCandidateCount)) break;
        add(sectors.get(sector));
      }
      selected = selected.slice(0, Math.min(limit, CONFIG.ai.openingCandidateCount));
    } else {
      selected = scored.slice(0, limit).map(item => item.move);
    }
    for (const kind of ['skip', 'withdraw']) {
      const special = scored.find(item => item.move.kind === kind)?.move;
      if (special && !selected.some(move => move.kind === kind)) selected.push(special);
    }
    const redeploy = scored.find(item => item.move.kind === 'deploy' && item.move.unitId !== undefined)?.move;
    if (redeploy && !selected.some(move => sameMove(move, redeploy))) selected.push(redeploy);
    return selected;
  }

  function skillValue(state, side, intent) {
    if (!intent) return 0;
    const unit = unitById(state, intent.actorId), skill = CONFIG.skills[intent.skill];
    if (!unit || !skill) return -1000;
    let benefit = 0;
    if (intent.skill === 'heal') benefit = Math.min(configuredHeal(unit), maxHp(unit) - unitById(state, intent.targetId).hp) * 1.6;
    else if (intent.skill === 'charge') benefit = hasContact(state, unit) ? 3.5 : 0.2;
    else if (intent.skill === 'guard') benefit = hasContact(state, unit) ? Math.min(3, neighbors(state, unit).filter(adjacent => adjacent.owner !== side).length * 2.5) : 0.2;
    return benefit - skill.cost * 0.45;
  }

  function rankedSkills(state, side, limit) {
    const ranked = listSkillChoices(state, side).map(skill => ({ skill, score: skillValue(state, side, skill) }))
      .sort((a, b) => b.score - a.score).slice(0, limit).map(item => item.skill);
    if (!ranked.includes(null)) ranked[ranked.length - 1] = null;
    return ranked;
  }

  function simulate(state, side, move, intents) {
    const result = copyState(state);
    const applied = applyTurn(result, side, move, { actionId: `ai-${result.round}-${side}-${Math.random().toString(36).slice(2)}`, commitment: 'ai' });
    if (!applied.ok) return null;
    if (result.phase === 'reveal') {
      resolveRound(result, intents);
      return result;
    }
    return result;
  }

  function chooseAiTurn(state, side, random = Math.random) {
    if (state.done || state.phase !== 'turn' || state.order[state.turnIndex] !== side) return null;
    const enemy = other(side), ownMoves = rankedMoves(state, side, 7);
    const choices = [];
    for (const move of ownMoves) {
      const afterOwn = projectMove(state, side, move);
      if (!afterOwn) continue;
      const ownSkills = rankedSkills(afterOwn, side, 4);
      for (const skill of ownSkills) {
        const ownIntent = { [side]: skill, [enemy]: null };
        let worst = Infinity;
        if (afterOwn.phase === 'reveal') {
          for (const enemySkill of rankedSkills(afterOwn, enemy, 3)) {
            const outcome = copyState(afterOwn);
            resolveRound(outcome, { ...ownIntent, [enemy]: enemySkill });
            worst = Math.min(worst, scorePosition(outcome, side));
          }
        } else {
          const responses = rankedMoves(afterOwn, enemy, 4);
          for (const reply of responses) {
            const afterReply = projectMove(afterOwn, enemy, reply);
            if (!afterReply || afterReply.phase !== 'reveal') continue;
            for (const enemySkill of rankedSkills(afterReply, enemy, 3)) {
              const outcome = copyState(afterReply);
              resolveRound(outcome, { ...ownIntent, [enemy]: enemySkill });
              worst = Math.min(worst, scorePosition(outcome, side));
            }
          }
        }
        const choice = { move, skill, value: worst, rationale: '以公開棋面比較候選佈陣、技能與對手合理回應。' };
        choices.push(choice);
      }
    }
    if (!choices.length) return { move: { kind: 'skip' }, skill: null, value: -Infinity, rationale: '沒有其他合法佈陣。' };
    const bestValue = Math.max(...choices.map(choice => choice.value));
    const best = choices.find(choice => choice.value === bestValue);
    if (isOpeningPosition(state)) {
      const bestByMove = new Map();
      for (const choice of choices) {
        if (choice.move.kind !== 'deploy' || choice.value < bestValue - CONFIG.ai.openingNearTieMargin) continue;
        const key = JSON.stringify(choice.move), previous = bestByMove.get(key);
        if (!previous || choice.value > previous.value || (choice.value === previous.value && !choice.skill)) bestByMove.set(key, choice);
      }
      const nearTies = [...bestByMove.values()];
      if (nearTies.length > 1) {
        const roll = Math.max(0, Math.min(0.999999999, Number(random()) || 0));
        return nearTies[Math.floor(roll * nearTies.length)];
      }
    }
    return best;
  }

  return {
    CONFIG, SIDES, other, inside, coord, unitName, normalizeMode,
    createState, copyState, addUnit, unitById, unitByOwnerType, generalOf, reservedGeneral,
    maxHp, attack, defense, configuredHeal, levelStats,
    boardUnitAt, onBoard, neighbors, group, liberties, isLegalPlacement,
    legalPlacements, listLegalMoves, validateMove, applyTurn, projectMove,
    canUseSkill, listSkillChoices, combatSnapshot, resolveRound,
    publicSnapshot, totalLivingHp, moraleWinner, chooseAiTurn,
  };
});
