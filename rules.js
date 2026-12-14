'use strict';

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.FangcunRules = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const CONFIG = freeze({
    gameVersion: 'v0.1.27',
    networkVersion: 'fc-rules-9',
    profileId: 'A-fix-D5',
    onlineProfiles: ['A-fix-D5', 'TianShi-D5'],
    weatherEnabled: false,
    dice: {
      profileId: 'TianShi-D5', sides: 6, count: 2,
      modifiers: { 2:-3, 3:-2, 4:-1, 5:0, 6:0, 7:0, 8:0, 9:1, 10:2, 11:3, 12:4 },
    },
    boardSize: 7,
    roundLimit: 24,
    startingMorale: 50,
    maxMorale: 100,
    minimumMorale: 1,
    attackMoraleThreshold: 75,
    attackMoraleBonus: 1,
    surroundBeforeCombat: false,
    surroundMoralePerUnit: 6,
    shape: {pressure:3,link:2,rescue:5,repeat:1},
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
      spear: { name: '槍兵', glyph: '槍', attack: 6, defense: 1, maxHp: 10, moraleOnDeath: 5, moraleOnKill: 3 },
    },
    skills: {
      charge: { name: '破陣突刺', cost: 5, unitType: 'spear', attackBonus: 3 },
      guard: { name: '架盾', cost: 4, unitType: 'shield', defenseBonus: 3 },
      heal: { name: '整隊救援', cost: 5, unitType: 'general' },
    },
    generalWithdrawal: true,
  });

  function makeProfile(overrides = {}, base = CONFIG) {
    const costs = overrides.skillCosts || {};
    const skills = Object.fromEntries(Object.entries(base.skills).map(([key, skill]) => [
      key, { ...skill, cost: costs[key] ?? skill.cost },
    ]));
    const { skillCosts, ...publicOverrides } = overrides;
    return freeze({ ...base, ...publicOverrides, profileId: overrides.profileId || 'A', skills });
  }

  const legacyD5 = makeProfile({profileId:'A',shape:null,surroundMoralePerUnit:5});
  const legacyAfix = makeProfile({ shape:null,surroundMoralePerUnit:5,profileId: 'A-fix', units: { ...CONFIG.units, spear: { ...CONFIG.units.spear, moraleOnDeath: 6 } } });
  const PROFILES = freeze({
    A: legacyD5,
    'legacy-weather': makeProfile({profileId:'legacy-weather',weatherEnabled:true},legacyD5),
    'A-fix-D5': CONFIG,
    'TianShi-D5': makeProfile({ profileId:'TianShi-D5', weatherEnabled:true }),
    'A-fix': legacyAfix,
    'S-stack': makeProfile({ profileId: 'S-stack', surroundBeforeCombat: true }, legacyAfix),
    D5: makeProfile({ profileId: 'D5' },legacyD5),
    No75: makeProfile({ profileId: 'No75', attackMoraleBonus: 0 }, legacyAfix),
    B: makeProfile({ profileId: 'B',shape:null, surroundMoralePerUnit: 7, surroundMoraleCap: 14 }, legacyAfix),
    C: makeProfile({ profileId: 'C',shape:null, surroundMoralePerUnit: 7, surroundMoraleCap: 14,
      skillCosts: { charge: 6, guard: 5, heal: 6 } }, legacyAfix),
  });
  const AI_STYLES = freeze({
    balanced: { pressure: 1, rescue: 1, combat: 1, spear: 0, shield: 0, skills: 0.45 },
    spearRush: { pressure: 1.2, rescue: 0.75, combat: 1.45, spear: 1.8, shield: -0.1, skills: 0.4 },
    shieldDefense: { pressure: 0.8, rescue: 1.45, combat: 0.85, spear: -0.2, shield: 1.35, skills: 0.5 },
    surround: { pressure: 2.1, rescue: 1, combat: 0.85, spear: 0.15, shield: 0.25, skills: 0.45 },
    rescueCounter: { pressure: 0.85, rescue: 1.5, combat: 1.35, spear: 0.25, shield: 0.2, skills: 0.5 },
    conserveSkills: { pressure: 1, rescue: 1.1, combat: 1, spear: 0, shield: 0, skills: 1.1 },
  });
  // Search settings only. Every level uses the same units, costs and dice.
  const AI_REVISION=27, CAMPAIGN_AI_REVISION=26, LEGACY_AI_REVISION=25;
  // Keep the previous policies intact for saves and for the internal forecast
  // nodes of deeper searches. Display names are not search strategies.
  const PREVIOUS_LEVELS=freeze({
    novice:{name:'新手',roundDepth:1,mistakeRate:.35,mistakeMaxLoss:30,planningCandidates:4,responseSamples:1,moveLimit:3,replyLimit:1,skillLimit:2,replySkillLimit:1,style:{},description:'短線預演1輪；有合適次佳手時35%選擇它。'},
    advanced:{name:'進階',roundDepth:2,mistakeRate:.15,mistakeMaxLoss:20,planningCandidates:4,responseSamples:1,moveLimit:5,replyLimit:2,skillLimit:3,replySkillLimit:2,style:{},description:'預演2輪；有合適次佳手時15%選擇它。'},
    standard:{name:'標準',roundDepth:3,mistakeRate:0,mistakeMaxLoss:0,planningCandidates:5,responseSamples:2,moveLimit:7,replyLimit:4,skillLimit:4,replySkillLimit:3,style:{},description:'預演3輪反制，不刻意失誤。'},
    hard:{name:'困難',roundDepth:4,mistakeRate:0,mistakeMaxLoss:0,planningCandidates:6,responseSamples:2,moveLimit:10,replyLimit:6,skillLimit:6,replySkillLimit:4,criticalMoves:4,style:{},description:'預演4輪，保留更多戰術候選，不刻意失誤。'},
  });
  const LEVELS_26=freeze({
    novice:{...PREVIOUS_LEVELS.novice,practice:true,mistakeRate:.60,mistakeMaxLoss:45,
      description:'陪練只看當前1輪的公開佈陣，適合練接氣和守線。有合適次佳手時，60% 會選用。'},
    advanced:{...PREVIOUS_LEVELS.novice,name:'進階',strategy:'novice',
      description:'預演1輪攻防，會找單點破口。有合適次佳手時，35% 會選用。'},
    standard:{...PREVIOUS_LEVELS.advanced,name:'標準',strategy:'advanced',
      description:'預演2輪，會接續反擊。有合適次佳手時，15% 會選用。'},
    hard:PREVIOUS_LEVELS.hard,
  });
  // Free-play admission and sampling policies. Campaigns and resumed games
  // keep their own revision, including inside a background worker.
  function freeLevel(key,mistakeRate,mistakeMaxLoss,extra,formationWeight,wallPenalty){
    const base=LEVELS_26[key];
    const intro=base.practice?'陪練只看當前1輪的公開佈陣':'預演'+base.roundDepth+'輪攻防';
    return {...base,mistakeRate,mistakeMaxLoss,extra,formationWeight,wallPenalty,
      description:intro+'。有合適次佳部署時，'+Math.round(mistakeRate*100)+'% 會選用。'};
  }
  const AI_LEVELS=freeze({
    novice:freeLevel('novice',.75,60,4,.5,6),
    advanced:freeLevel('advanced',.5,40,3,.7,4),
    standard:LEVELS_26.standard,
    hard:LEVELS_26.hard,
  });
  const aiLevelsFor=state=>state?.aiRevision===LEGACY_AI_REVISION ? PREVIOUS_LEVELS
    : state?.aiRevision===CAMPAIGN_AI_REVISION||state?.campaign ? LEVELS_26 : AI_LEVELS;
  const campaignOf = state => state?.matchMode==='vs-ai' ? state.campaign : null;
  const previousSolo = state => state?.rulesVersion==='fc-rules-8' && state.matchMode==='vs-ai';
  const settingsFor = state => {
    let base = PROFILES[state?.profile] || CONFIG;
    if (previousSolo(state)) base={...base,networkVersion:state.rulesVersion,
      shape:base.shape && {...base.shape,repeat:null}};
    const limit = campaignOf(state)?.limit;
    return ([6,8].includes(limit) || (limit===16 && state.campaign.stage===3)) ? {...base,roundLimit:limit} : base;
  };

  const SIDES = ['white', 'black'];
  const DELTAS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const other = side => side === 'white' ? 'black' : 'white';
  const validSide = side => SIDES.includes(side);
  const inside = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < CONFIG.boardSize && y < CONFIG.boardSize;
  const coord = unit => `${String.fromCharCode(65 + unit.x)}${unit.y + 1}`;
  const unitName = unit => CONFIG.units[unit.type]?.name || '棋子';
  // Search nodes discard presentation history. Keep mutable identity, scoring,
  // reserve and skill data private to each branch. Weather is immutable.
  const searching=Symbol('search');
  function copyState(s) {
    if(!s?.[searching])return JSON.parse(JSON.stringify(s));
    return {...s,units:s.units.map(u=>({...u,scoredBy:{...u.scoredBy},killIds:u.killIds.slice()})),
      morale:{...s.morale},reserve:{white:s.reserve.white.slice(),black:s.reserve.black.slice()},
      log:s.log.slice(),actionIds:s.actionIds.slice(),generalUsed:{...s.generalUsed},
      confirmations:{...s.confirmations},campaign:s.campaign&&{...s.campaign}};
  }
  function freeze(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
    return value;
  }

  function normalizeMode(mode) {
    return mode === 'online' ? 'online' : 'vs-ai';
  }

  function createState({ mode = 'vs-ai', round = 1, first = 'white', morale, gameId = null, profile = CONFIG.profileId } = {}) {
    const matchMode = normalizeMode(mode);
    const opening = validSide(first) ? first : 'white';
    return {
      rulesVersion: CONFIG.networkVersion,
      ...(matchMode==='vs-ai'?{aiRevision:AI_REVISION}:{}),
      gameId,
      linkAnchor:{white:null,black:null},
      actionIds: [],
      matchMode,
      profile: matchMode === 'online' ? (CONFIG.onlineProfiles.includes(profile) ? profile : CONFIG.profileId) : (PROFILES[profile]?.profileId || CONFIG.profileId),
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
      roundHistory: [],
      log: [],
      done: false,
      result: null,
      nextId: 1,
      roundStart: null,
      weather: settingsFor({profile}).weatherEnabled ? pendingWeather(round) : null,
    };
  }

  function levelStats(unit) {
    const stats = CONFIG.units[unit.type];
    if (!stats) return null;
    return unit.type === 'general'
      ? stats.levels[Math.max(0, Math.min(stats.levels.length - 1, unit.level || 0))]
      : stats;
  }

  function maxHp(unit) { return (levelStats(unit)?.maxHp ?? 0)+(unit?.trained===true?1:0); }
  function attack(unit) { return levelStats(unit)?.attack ?? 0; }
  function defense(unit) { return levelStats(unit)?.defense ?? 0; }

  function diceModifier(total) {
    return Number.isInteger(total) && Object.hasOwn(CONFIG.dice.modifiers,total) ? CONFIG.dice.modifiers[total] : null;
  }
  const weatherEnabled = state => !!settingsFor(state).weatherEnabled;
  const pendingWeather = round => ({round,status:'pending',rolls:null,proof:null});
  const weatherRollId = (state,side) => `${state.gameId || 'local'}:r${state.round}:${side}`;
  function validWeatherProof(proof) {
    return proof == null || ['commits','reveals'].every(key => proof[key] && SIDES.every(side => /^[a-f0-9]{64}$/.test(proof[key][side] || '')));
  }
  function validateWeather(state, weather = state.weather) {
    if (!weatherEnabled(state)) return weather == null;
    if (!weather || weather.round !== state.round || !['pending','ready'].includes(weather.status)) return false;
    if (weather.status === 'pending') return weather.rolls === null && weather.proof === null;
    return validWeatherProof(weather.proof) && SIDES.every(side => {
      const roll=weather.rolls?.[side];
      return roll && roll.id===weatherRollId(state,side) && Array.isArray(roll.faces) && roll.faces.length===CONFIG.dice.count
        && roll.faces.every(face=>Number.isInteger(face)&&face>=1&&face<=CONFIG.dice.sides)
        && roll.total===roll.faces[0]+roll.faces[1] && roll.modifier===diceModifier(roll.total);
    });
  }
  const weatherReady = state => !weatherEnabled(state) || state.weather?.status==='ready' && validateWeather(state);
  const weatherModifier = (state,side) => weatherEnabled(state) && weatherReady(state) ? state.weather.rolls[side]?.modifier || 0 : 0;
  const attackWithWeather = (state,unit) => attack(unit) + weatherModifier(state,unit.owner);
  function setRoundWeather(state, facesBySide, {proof=null}={}) {
    if (!weatherEnabled(state) || state.done || state.phase!=='turn' || !validWeatherProof(proof)) return {ok:false,reason:'本局不接受新的天時結果。'};
    const rolls={};
    for (const side of SIDES) {
      const faces=facesBySide?.[side];
      if (!Array.isArray(faces)||faces.length!==2||faces.some(face=>!Number.isInteger(face)||face<1||face>6)) return {ok:false,reason:'骰面須為兩個1～6的整數。'};
      const total=faces[0]+faces[1];rolls[side]={faces:[...faces],total,modifier:diceModifier(total),id:weatherRollId(state,side)};
    }
    const candidate={round:state.round,status:'ready',rolls,proof:proof ? copyState(proof) : null};
    if (state.weather?.status==='ready') return JSON.stringify(state.weather)===JSON.stringify(candidate)
      ? {ok:true,duplicate:true} : {ok:false,reason:'本輪天時已鎖定，不能重擲。'};
    if (state.turnIndex!==0 || SIDES.some(side=>state.confirmations[side])) return {ok:false,reason:'已開始佈陣，不能變更天時。'};
    state.weather=candidate;state.revision++;
    const signed=n=>n>0?`+${n}`:String(n);
    appendLog(state,`本輪天時：白方 ${rolls.white.faces.join('＋')}＝${rolls.white.total}，攻擊 ${signed(rolls.white.modifier)}；黑方 ${rolls.black.faces.join('＋')}＝${rolls.black.total}，攻擊 ${signed(rolls.black.modifier)}。`);
    return {ok:true,weather:copyState(candidate)};
  }

  function addUnit(state, owner, type, x, y, options = {}) {
    if (!validSide(owner) || !CONFIG.units[type]) throw new Error('Invalid unit owner or type');
    const level = type === 'general' ? Math.max(0, Math.min(2, options.level || 0)) : 0;
    const trained = owner==='white' && !!campaignOf(state)?.trained.includes(type);
    const unit = {
      ...(trained?{trained:true}:{}),
      ...(settingsFor(state).shape?{pressureScored:!!options.pressureScored,linkScored:!!options.linkScored}:{}),
      id: options.id ?? state.nextId++, owner, type, x, y, level,
      hp: options.hp ?? maxHp({ type, level, trained }),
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
  const boardIndex=state=>new Map(state.units.filter(onBoard).map(u=>[u.y*CONFIG.boardSize+u.x,u]));
  const indexedAt=(state,x,y,index)=>index?(inside(x,y)?index.get(y*CONFIG.boardSize+x)||null:null):boardUnitAt(state,x,y);

  function neighbors(state, unit, index) {
    if (!onBoard(unit)) return [];
    return DELTAS.map(([dx, dy]) => indexedAt(state,unit.x+dx,unit.y+dy,index)).filter(Boolean);
  }

  function group(state, unit, index) {
    if (!onBoard(unit)) return [];
    const pending = [unit], seen = new Set([unit.id]), members = [];
    while (pending.length) {
      const current = pending.pop();
      members.push(current);
      for (const adjacent of neighbors(state, current,index)) {
        if (adjacent.owner === unit.owner && !seen.has(adjacent.id)) {
          seen.add(adjacent.id);
          pending.push(adjacent);
        }
      }
    }
    return members;
  }

  function liberties(state, members, index) {
    return libertyPoints(state, members,index).size;
  }

  function libertyPoints(state, members, index) {
    const points = new Set();
    for (const unit of members) {
      if (!onBoard(unit)) continue;
      for (const [dx, dy] of DELTAS) {
        const x = unit.x + dx, y = unit.y + dy;
        if (inside(x, y) && !indexedAt(state,x,y,index)) points.add(`${x},${y}`);
      }
    }
    return points;
  }

  function chainRecords(state,index=boardIndex(state)) {
    const seen = new Set(), records = [];
    for (const unit of state.units.filter(onBoard)) {
      if (seen.has(unit.id)) continue;
      const members = group(state, unit,index);
      for (const member of members) seen.add(member.id);
      const libertyKeys = libertyPoints(state, members,index);
      const libertyCoords = [...libertyKeys].map(point => point.split(',').map(Number))
        .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
      const orderedMembers = [...members].sort((a, b) => a.y - b.y || a.x - b.x);
      records.push({
        owner: unit.owner,
        members: orderedMembers,
        memberIds: orderedMembers.map(member => member.id),
        libertyKeys,
        libertyCoords,
        libertyCount: libertyKeys.size,
        anchor: orderedMembers[0],
      });
    }
    return records;
  }

  function pointLabel(x, y) { return `${String.fromCharCode(65 + x)}${y + 1}`; }

  function analyzeProjectedMove(state, side, move, projected) {
    const before = chainRecords(state), after = chainRecords(projected);
    const afterByUnit = new Map();
    for (const record of after) for (const id of record.memberIds) afterByUnit.set(id, record);
    const changedChains = [], affectedUnitIds = new Set(), affectedPoints = new Set();
    const moveUnit = move?.kind === 'withdraw' ? unitById(state, move.unitId) : null;
    const moveX = move?.kind === 'deploy' ? Number(move.x) : moveUnit?.x;
    const moveY = move?.kind === 'deploy' ? Number(move.y) : moveUnit?.y;
    for (const record of before) {
      const descendants = new Map();
      for (const id of record.memberIds) {
        const next = afterByUnit.get(id);
        if (next) descendants.set(next.memberIds.join(','), next);
      }
      const nextRecords = [...descendants.values()];
      const oldAir = record.libertyCount;
      const nextAir = nextRecords.map(item => item.libertyCount);
      const touchesMove = Number.isInteger(moveX) && Number.isInteger(moveY)
        && (record.members.some(member => Math.abs(member.x - moveX) + Math.abs(member.y - moveY) === 1)
          || record.libertyKeys.has(`${moveX},${moveY}`)
          || (moveUnit && record.memberIds.includes(moveUnit.id)));
      const changedAir = nextAir.length !== 1 || nextAir[0] !== oldAir;
      if (!touchesMove && !changedAir) continue;
      for (const member of record.members) {
        affectedUnitIds.add(member.id);
        affectedPoints.add(`${member.x},${member.y}`);
      }
      for (const next of nextRecords) for (const member of next.members) {
        affectedUnitIds.add(member.id);
        affectedPoints.add(`${member.x},${member.y}`);
      }
      changedChains.push({
        owner: record.owner,
        anchor: pointLabel(record.anchor.x, record.anchor.y),
        memberIds: record.memberIds,
        afterMemberIds: nextRecords.map(item => item.memberIds),
        beforeAir: oldAir,
        afterAir: nextAir,
        afterLiberties: nextRecords.map(item => item.libertyCoords.map(([x, y]) => pointLabel(x, y))),
        split: nextAir.length > 1,
        closesLastAir: oldAir === 1 && nextAir.includes(0),
      });
    }
    for (const record of after) {
      if (record.owner === side || record.libertyCount !== 0) continue;
      const directTargets = record.members.filter(member => hasContact(projected, member));
      if (!directTargets.length) continue;
      for (const member of record.members) affectedUnitIds.add(member.id);
      for (const member of record.members) affectedPoints.add(`${member.x},${member.y}`);
    }
    const zeroAirGroups = after.filter(record => record.owner !== side && record.libertyCount === 0)
      .map(record => {
        const targets = record.members.filter(member => hasContact(projected, member));
        const alreadyScored = targets.filter(member => member.scoredBy[side]).length;
        const unscored = targets.filter(member => !member.scoredBy[side]).length;
        return {
          anchor: pointLabel(record.anchor.x, record.anchor.y),
          memberIds: record.memberIds,
          memberCount: record.members.length,
          directContactCount: targets.length,
          alreadyScored,
          unscored,
        };
      }).filter(record => record.directContactCount > 0);
    const rules = settingsFor(state);
    const alreadyScored = zeroAirGroups.reduce((sum, record) => sum + record.alreadyScored, 0);
    const unscored = zeroAirGroups.reduce((sum, record) => sum + record.unscored, 0);
    return {
      move: { ...move },
      changedChains,
      affectedUnitIds: [...affectedUnitIds],
      affectedPoints: [...affectedPoints],
      zeroAirUnitIds: after.filter(record => record.owner !== side && record.libertyCount === 0)
        .flatMap(record => record.members.filter(member => hasContact(projected, member)).map(member => member.id)),
      zeroAirGroups,
      surround: {
        perUnit: rules.surroundMoralePerUnit,
        cap: rules.surroundMoraleCap,
        alreadyScored,
        unscored,
        maximumMorale: Math.min(unscored * rules.surroundMoralePerUnit - (rules.shape?.pressure||0) * zeroAirGroups.reduce((n,g)=>n+g.memberIds.filter(id=>{const u=unitById(projected,id);return u.pressureScored&&!u.scoredBy[side]&&hasContact(projected,u);}).length,0), rules.surroundMoraleCap),
      },
      opponentConfirmed: !!state.confirmations[other(side)],
    };
  }

  function analyzeMovePreview(state, side, move) {
    const projected = projectMove(state, side, move);
    return projected ? analyzeProjectedMove(state, side, move, projected) : null;
  }

  function isLegalPlacement(state, side, x, y) {
    if (!validSide(side) || !inside(x, y) || boardUnitAt(state, x, y)) return false;
    const probe = { id: -1, owner: side, type: 'shield', x, y, hp: 1, alive: true, inReserve: false };
    state.units.push(probe);
    const index=boardIndex(state);
    const legal = liberties(state, group(state, probe,index),index) > 0;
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
    const rules = settingsFor(state);
    const normalized = normalizeMove(move);
    if (state.rulesVersion !== CONFIG.networkVersion && !previousSolo(state)) return { ok: false, reason: '舊版對局不可套用本版規則，請另開新局。' };
    if (!PROFILES[state.profile] || state.matchMode === 'online' && !CONFIG.onlineProfiles.includes(state.profile)) return { ok: false, reason: '此規則變體不適用目前對局。' };
    if (!weatherReady(state)) return {ok:false,reason:'本輪天時尚未核對完成，請稍候。'};
    if (!normalized) return { ok: false, reason: '無效的佈陣動作。' };
    if (state.done || state.phase !== 'turn') return { ok: false, reason: '目前不能佈陣。' };
    if (state.order[state.turnIndex] !== side || state.confirmations[side]) return { ok: false, reason: '尚未輪到此方或本手已確認。' };
    if (normalized.kind === 'skip') return { ok: true, move: normalized };
    if (normalized.kind === 'withdraw') {
      const general = generalOf(state, side);
      if (!rules.generalWithdrawal || !general || general.inReserve || !onBoard(general) || general.id !== normalized.unitId) return { ok: false, reason: '只有己方在場將軍可以撤回。' };
      if (state.morale[side] - rules.withdrawalCost < rules.minimumMorale) return { ok: false, reason: '撤回將軍後士氣至少須保留 1。' };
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
    if (!weatherReady(state)) return [];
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
    const rules = settingsFor(state);
    if (general && onBoard(general) && state.morale[side] - rules.withdrawalCost >= rules.minimumMorale) moves.push({ kind: 'withdraw', unitId: general.id });
    return moves;
  }

  function appendLog(state, message) {
    if(state[searching]&&!message.includes('撤回將軍')&&!message.includes('重派將軍'))return;
    state.log.unshift(`第 ${String(state.round).padStart(2, '0')} 輪 · ${message}`);
    state.log = state.log.slice(0, 80);
  }

  function applyTurn(state, side, move, { actionId, commitment = null } = {}) {
    const rules = settingsFor(state);
    if (!actionId || typeof actionId !== 'string' || actionId.length > 128) return { ok: false, reason: '缺少有效動作 ID。' };
    if (!Array.isArray(state.actionIds)) state.actionIds = [];
    if (state.actionIds.includes(actionId)) return { ok: false, reason: '重複動作 ID。' };
    if (Object.values(state.confirmations).some(item => item?.actionId === actionId)) return { ok: false, reason: '重複動作 ID。' };
    const checked = validateMove(state, side, move);
    if (!checked.ok) return checked;
    if(!state[searching]&&state.turnIndex===0)state.roundStart=reviewBoard(state);
    const normalized = checked.move;
    const actorName = state.matchMode === 'vs-ai' && side === 'black' ? '電腦' : `${side === 'white' ? '白' : '黑'}方`;
    if (normalized.kind === 'withdraw') {
      const unit = state.units.find(item => item.id === normalized.unitId);
      const from = coord(unit);
      unit.inReserve = true;
      unit.x = -1;
      unit.y = -1;
      if (!state.reserve[side].includes(unit.id)) state.reserve[side].push(unit.id);
      state.morale[side] -= rules.withdrawalCost;
      appendLog(state, `${actorName}從 ${from} 撤回將軍，士氣 -${rules.withdrawalCost}。`);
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
    if (intent.art === true) result.art = true;
    if (intent.targetId !== undefined && intent.targetId !== null) result.targetId = Number(intent.targetId);
    return result;
  }

  function canUseSkill(state, side, rawIntent) {
    const rules = settingsFor(state);
    const intent = normalizeSkill(rawIntent);
    if (!intent || !validSide(side) || !rules.skills[intent.skill]) return false;
    const campaign=campaignOf(state);
    if (intent.art && (side!=='white' || !campaign || campaign.used || campaign.art!==intent.skill)) return false;
    const skill = rules.skills[intent.skill], actor = unitById(state, intent.actorId);
    if (!actor || actor.owner !== side || !onBoard(actor) || actor.enteredRound >= state.round || actor.type !== skill.unitType) return false;
    if (state.morale[side] - skill.cost < rules.minimumMorale) return false;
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
    const c=campaignOf(state);
    if (side==='white' && c && !c.used) choices.push(...choices.filter(i=>i&&i.skill===c.art).map(i=>({...i,art:true})));
    return choices;
  }

  function hasContact(state, unit) { return neighbors(state, unit).some(adjacent => adjacent.owner !== unit.owner); }

  function validatedSkills(state, intents, appendMessages = true, cancellations = {}) {
    const rules = settingsFor(state);
    const valid = { white: null, black: null };
    for (const side of SIDES) {
      const intent = normalizeSkill(intents?.[side]);
      if (!intent) continue;
      if (!canUseSkill(state, side, intent)) {
        cancellations[side] = '不符合施放條件，不發動、不扣費';
        if (appendMessages) appendLog(state, `${side === 'white' ? '白' : '黑'}方所選技能不符合條件，未發動且不扣士氣。`);
        continue;
      }
      const actor = unitById(state, intent.actorId);
      if (intent.skill !== 'heal' && !hasContact(state, actor)) {
        cancellations[side] = '結算未接敵，不發動、不扣費';
        if (appendMessages) appendLog(state, `${side === 'white' ? '白' : '黑'}方${rules.skills[intent.skill].name}無接敵，未發動且不扣士氣。`);
        continue;
      }
      if (intent.art && intent.skill==='charge' && neighbors(state,actor).filter(u=>u.owner!==side).length!==1) {
        cancellations[side]='孤鋒訣須恰好接敵一枚，未消耗武學';
        if(appendMessages)appendLog(state,cancellations[side]+'，費 0。');
        continue;
      }
      valid[side] = intent;
    }
    return valid;
  }

  // Freeze legality, actual healing, costs and combat morale on the final public
  // board exactly once. A target healed to full must not invalidate its paid cast.
  function prepareSkillEffects(state, intents = {}, appendMessages = false) {
    const rules = settingsFor(state);
    const cancellations = {};
    const valid = validatedSkills(state, intents, appendMessages, cancellations);
    const costs = { white: 0, black: 0 }, healing = [];
    const moraleForAttack = { ...state.morale };
    for (const side of SIDES) {
      const intent = valid[side];
      if (!intent) continue;
      const actor = unitById(state, intent.actorId);
      costs[side] = rules.skills[intent.skill].cost;
      moraleForAttack[side] -= costs[side];
      if (intent.skill === 'heal') healing.push({ side, actorId: actor.id, targetId: intent.targetId,
        amount: actualHealAmount(actor, unitById(state, intent.targetId),intent.art) });
    }
    return freeze({ valid, costs, healing, moraleForAttack, cancellations });
  }

  function applyHealing(state, effects) {
    for (const item of effects.healing) unitById(state, item.targetId).hp += item.amount;
  }

  // Public preview is pure and uses the same heal-first path as real resolution.
  function combatSnapshot(state, intents = {}) {
    const view = copyState(state), effects = prepareSkillEffects(view, intents);
    applyHealing(view, effects);
    return buildCombatSnapshot(view, effects);
  }

  // Exhaust one public round, never consult the real AI or pending secrets.
  // ids is the union across replies. together is the maximum in any ONE reply.
  function lethalReplies(state, side, move, ownSkill = null) {
    if (state.matchMode !== 'vs-ai' || !move || !weatherReady(state)) return null;
    const root = decisionSnapshot(state);
    root[searching] = true;
    root.roundHistory = []; root.lastSettlement = null;
    const after = projectMove(root, side, move);
    if (!after || (ownSkill && !canUseSkill(after,side,ownSkill))) return null;
    const enemy = other(side);
    const base = combatSnapshot(after,{[side]:ownSkill});
    const exposed = after.units.filter(u => onBoard(u) && u.owner === side && previewHp(u,base)>0);
    if (!exposed.length) return {ids:[],together:0};
    const atRisk = new Set();
    let together = 0;
    const replies = after.phase === 'reveal' ? [null] : listLegalMoves(after,enemy);
    for (const reply of replies) {
      const view = reply ? projectMove(after,enemy,reply) : after;
      if (!view || view.phase !== 'reveal') continue;
      for (const skill of listSkillChoices(view,enemy)) {
        const combat = combatSnapshot(view,{[side]:ownSkill,[enemy]:skill});
        let count = 0;
        for (const unit of exposed) {
          if (previewHp(unit,combat)===0) { atRisk.add(unit.id); count++; }
        }
        together = Math.max(together,count);
        if (together === exposed.length) break;
      }
      if (together === exposed.length) break;
    }
    return {ids:exposed.map(u=>u.id).filter(id=>atRisk.has(id)),together};
  }

  function previewHp(unit, combat) {
    const healing = combat.healing.find(h=>h.targetId===unit.id)?.amount || 0;
    return Math.max(0,unit.hp+healing-(combat.damage.get(unit.id)||0));
  }

  // Explain only this public position and the acting player's selected intent.
  // No opponent intent, secret draft or commitment is consulted or returned.
  function analyzeTurnPreview(state, side, move, ownSkill = null) {
    const base = decisionSnapshot(state);
    const view = projectMove(base, side, move);
    if (!view) return null;
    const intents = { [side]: ownSkill }, combat = combatSnapshot(view, intents);
    const before = combatSnapshot(base, intents), chains = chainRecords(view);
    const airById = new Map();
    for (const chain of chains) {
      const points = chain.libertyCoords.map(([x,y]) => ({ x,y,coord:pointLabel(x,y),legal:isLegalPlacement(view,chain.owner,x,y) }));
      for (const id of chain.memberIds) airById.set(id,points);
    }
    const rows = view.units.filter(onBoard).map(unit => {
      const healing = combat.healing.find(item=>item.targetId===unit.id)?.amount || 0;
      const damage = combat.damage.get(unit.id) || 0;
      const incoming = combat.incoming.get(unit.id) || 0;
      const sources = [...(combat.attackShares.get(unit.id) || [])].map(([id,share])=>{
        const source=unitById(view,id);
        return {id,coord:coord(source),owner:source.owner,type:source.type,share,attack:combat.attackComponents.get(id)||null};
      }).sort((a,b)=>{const x=unitById(view,a.id),y=unitById(view,b.id);return x.y-y.y||x.x-y.x;});
      return {id:unit.id,owner:unit.owner,type:unit.type,coord:coord(unit),x:unit.x,y:unit.y,
        hp:unit.hp,maxHp:maxHp(unit),healing,damage,incoming,sources,baseAttack:attack(unit),weather:weatherModifier(view,unit.owner),attack:combat.attackComponents.get(unit.id)||null,
        defense:defense(unit),skillDefense:combat.guards.get(unit.id)||0,
        flankBonus:incoming>0?(combat.flankBonus.get(unit.id)||0):0,
        damageBefore:before.damage.get(unit.id) ?? null,
        expectedHp:previewHp(unit,combat),
        liberties:airById.get(unit.id)||[],surroundScored:!!unit.scoredBy[other(unit.owner)],surround:null};
    });
    const lookup=new Map(rows.map(u=>[u.id,u]));
    const rules=settingsFor(view),surroundIncome={white:0,black:0};
    const candidates=rules.shape ? null : surroundCandidates(view);
    const formation=rules.shape && formationPlan(view,u=>lookup.get(u.id).expectedHp>0,combat.airById);
    if(formation) {
      for(const row of formation.rows) {
        if(row.kind==='surround') lookup.get(row.id).surround={...row,perUnit:rules.surroundMoralePerUnit,cap:rules.surroundMoraleCap};
        if(row.kind==='surround')surroundIncome[row.side]+=row.award;
      }
    } else for(const player of SIDES){
      let remaining=rules.surroundMoraleCap;
      const ordered=rules.surroundBeforeCombat?[...candidates[player]].sort((a,b)=>a.id-b.id):candidates[player];
      for(const candidate of ordered){
        const row=rows.find(item=>item.id===candidate.id);
        if(!row)continue;
        let reason='',award=0;
        if(!rules.surroundBeforeCombat&&row.expectedHp===0)reason='predicted-death';
        else if(candidate.scored)reason='already-scored';
        else {award=Math.min(rules.surroundMoralePerUnit,remaining);remaining-=award;reason=award?'eligible':'cap';}
        row.surround={side:player,award,reason,perUnit:rules.surroundMoralePerUnit,cap:rules.surroundMoraleCap};
        surroundIncome[player]+=award;
      }
    }
    const deployed=move.kind==='deploy'?boardUnitAt(view,Number(move.x),Number(move.y)):null;
    return {side,units:rows,deployedId:deployed?.id||null,weather:weatherEnabled(view)?copyState(view.weather):null,
      opponentConfirmed:!!state.confirmations[other(side)],costs:{...combat.costs},moraleForAttack:{...combat.moraleForAttack},
      formation:formation?.totals, formationEvents:formation?.rows, surroundIncome,surroundBeforeCombat:rules.surroundBeforeCombat};
  }

  // A presentation is available only for a complete, internally consistent end.
  // The existing victory functions supply the canonical winner and reason.
  function resultPresentation(state) {
    if(!state?.done||state.phase!=='done'||!state.result||typeof state.result.reason!=='string')return null;
    if(!SIDES.every(side=>Number.isInteger(state.morale?.[side])&&state.morale[side]>=0&&state.morale[side]<=CONFIG.maxMorale))return null;
    let expected=moraleWinner(state);
    if(!expected.decided){
      if(state.round!==settingsFor(state).roundLimit)return null;
      const copy=copyState(state);finishAtRoundLimit(copy);expected=copy.result;
    }
    if(state.result.winner!==expected.winner||state.result.reason!==expected.reason)return null;
    const settlement=state.lastSettlement;
    if(!settlement||settlement.round!==state.round||!SIDES.every(side=>settlement.morale?.[side]?.final===state.morale[side]))return null;
    return {gameId:state.gameId,revision:state.revision,round:state.round,winner:expected.winner,
      title:expected.winner?(expected.winner==='white'?'白方獲勝':'黑方獲勝'):'平手',reason:expected.reason,
      morale:{...state.morale}};
  }

  function buildCombatSnapshot(state, effects) {
    const rules = settingsFor(state), valid = effects.valid;
    const boosts = new Map(), guards = new Map();
    const moraleForAttack = effects.moraleForAttack;
    for (const side of SIDES) {
      const intent = valid[side];
      if (intent?.skill === 'charge') boosts.set(intent.actorId, rules.skills.charge.attackBonus+(intent.art?2:0));
      if (intent?.skill === 'guard') {
        guards.set(intent.actorId, rules.skills.guard.defenseBonus);
        if (intent.art) for (const ally of neighbors(state,unitById(state,intent.actorId)))
          if (ally.owner===side && ally.enteredRound<state.round) guards.set(ally.id,1);
      }
    }
    const incoming = new Map(), adjacentAttackers = new Map(), flankBonus = new Map(), attackShares = new Map(), attackTotals = new Map(), attackComponents=new Map();
    const active = state.units.filter(onBoard),index=boardIndex(state);
    const airById=new Map();for(const chain of chainRecords(state,index))for(const id of chain.memberIds)airById.set(id,chain.libertyCount);
    for (const target of active) {
      const attackers = neighbors(state, target,index).filter(unit => unit.owner !== target.owner);
      adjacentAttackers.set(target.id, attackers.length);
      const count = Math.min(4, attackers.length);
      flankBonus.set(target.id, attackers.length > 1 ? rules.flankBonusByAdjacentAttackers[count] || 0 : 0);
    }
    for (const unit of active) {
      const foes = neighbors(state, unit,index).filter(adjacent => adjacent.owner !== unit.owner);
      if (!foes.length) continue;
      const allies = neighbors(state, unit,index).filter(adjacent => adjacent.owner === unit.owner).length;
      const air = airById.get(unit.id);
      const components={base:attack(unit),weather:weatherModifier(state,unit.owner),support:Math.min(2,allies),air:air===1?-1:air===0?-2:0,skill:boosts.get(unit.id)||0,morale:moraleForAttack[unit.owner]>=rules.attackMoraleThreshold?rules.attackMoraleBonus:0};
      const attackValue=Math.max(1,Object.values(components).reduce((sum,n)=>sum+n,0));
      attackComponents.set(unit.id,{...components,total:attackValue});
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
    return { airById, validSkills: valid, costs: effects.costs, healing: effects.healing, moraleForAttack,
      boosts, guards, incoming, damage, adjacentAttackers, flankBonus, attackShares, attackTotals, attackComponents };
  }

  // Use the final deployment (before any deaths) and one survival bitmap.
  // Removing only our deployment keeps any enemy withdrawal in both boards.
  const formationNames = {surround:'包圍',rescue:'解圍',pressure:'逼氣',link:'連氣'};
  function formationPlan(state, survives, air) {
    const rules = settingsFor(state), index = boardIndex(state);
    const rows = [], totals = {};
    for (const side of SIDES) {
      const ledger = totals[side] = {surround:0,rescue:0,pressure:0,link:0};
      const move = state.confirmations[side]?.move;
      const placed = move?.kind === 'deploy' ? indexedAt(state, move.x, move.y, index) : null;
      const adjacent = u => neighbors(state, u, index);
      const fighting = u => adjacent(u).some(v => v.owner !== u.owner);
      const candidates = [];
      const add = (kind,u,value,reason) => candidates.push({side,kind,id:u.id,coord:coord(u),value,reason});
      const pressed = new Set();
      if (placed) {
        for (const foe of adjacent(placed)) {
          // The occupied point was one shared liberty, irrespective of how
          // many members touched it. Removing it cannot split an enemy chain.
          if (foe.owner !== side && air.get(foe.id) === 1 && !pressed.has(foe.id))
            for (const member of group(state,foe,index)) pressed.add(member.id);
        }
        if (!placed.linkScored && survives(placed) && air.get(placed.id) >= 2) {
          const prior = {...state,units:state.units.filter(u=>u.id!==placed.id)};
          const allies = adjacent(placed).filter(u => u.owner === side && u.enteredRound < state.round && survives(u));
          const rescue = allies.some(u => fighting(u) && liberties(prior,group(prior,u))===1);
          if (rescue) add('rescue',placed,rules.shape.rescue);
          else if (allies.some(u=>fighting(u)||fighting(placed))) {
            // Only the last paid deployment counts, even if two groups merged.
            const anchor=state.linkAnchor?.[side];
            const repeat=rules.shape.repeat!=null && anchor!=null && group(state,placed,index).some(u=>u.id===anchor);
            add('link',placed,repeat?rules.shape.repeat:rules.shape.link);
            if(repeat)candidates.at(-1).repeat=true;
          }
        }
      }
      for (const u of state.units) {
        if (!onBoard(u) || u.owner===side) continue;
        const sealed = air.get(u.id)===0;
        if ((!sealed && (!pressed.has(u.id)||u.enteredRound>=state.round)) || !fighting(u)) continue;
        const prior = u.scoredBy[side] ? rules.surroundMoralePerUnit : u.pressureScored ? rules.shape.pressure : 0;
        const value = (sealed ? rules.surroundMoralePerUnit : rules.shape.pressure) - prior;
        add(sealed?'surround':'pressure',u,Math.max(0,value),!survives(u)?'predicted-death':value<=0?'already-scored':null);
      }
      let remaining = rules.surroundMoraleCap;
      const priority = Object.keys(formationNames);
      for (const row of candidates.sort((a,b)=>priority.indexOf(a.kind)-priority.indexOf(b.kind)||a.id-b.id)) {
        row.award = row.reason ? 0 : Math.min(remaining,row.value);
        row.reason ||= row.award ? 'eligible' : 'cap';
        ledger[row.kind] += row.award;
        remaining -= row.award;
        rows.push(row);
      }
    }
    return {rows,totals};
  }

  function applyFormation(state, plan, settlement, delta) {
    const track=settingsFor(state).shape.repeat!=null;
    if(track)state.linkAnchor={white:null,black:null};
    for (const row of plan.rows) {
      if(track&&row.kind==='link'&&row.award>0)state.linkAnchor[row.side]=row.id;
      const {side,id,kind,award} = row, u = unitById(state,id);
      const label = formationNames[kind];
      let reason;
      if (row.reason==='predicted-death') reason='本輪陣亡，只計擊殺';
      else if (row.reason==='already-scored') reason='已計過分';
      else {
        if (kind==='surround') u.scoredBy[side]=true;
        else if (kind==='pressure') u.pressureScored=true;
        else u.linkScored=true;
        reason = label+'得分'+(row.repeat?'（接續上輪同串）':'')+(row.award<row.value?'（達每輪上限，已記錄）':'');
      }
      delta[side]+=award;
      settlement.surrounds.push({...row,reason});
      appendLog(state,(side==='white'?'白':'黑')+'方'+label+' '+row.coord+'：'+reason+'，士氣 +'+award+'。');
    }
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
        if (hasContact(state, member)) result[scorer].push({ id: member.id, scored: !!member.scoredBy[scorer] });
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
    const whiteZero = white === 0, blackZero = black === 0, whiteHundred = white === CONFIG.maxMorale, blackHundred = black === CONFIG.maxMorale;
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
      endGame(state, winner, `第 ${settingsFor(state).roundLimit} 輪裁決：白方士氣 ${white}、黑方士氣 ${black}，${winner === 'white' ? '白' : '黑'}方士氣較高。`);
    } else if (whiteHp !== blackHp) {
      const winner = whiteHp > blackHp ? 'white' : 'black';
      endGame(state, winner, `第 ${settingsFor(state).roundLimit} 輪裁決：雙方士氣同為 ${white}，白方活棋總 HP ${whiteHp}、黑方活棋總 HP ${blackHp}，${winner === 'white' ? '白' : '黑'}方總 HP 較高。`);
    } else {
      endGame(state, null, `第 ${settingsFor(state).roundLimit} 輪裁決：雙方士氣同為 ${white}、活棋總 HP 同為 ${whiteHp}，判定平手。`);
    }
  }

  function resolveRound(state, intents = {}) {
    if (state.rulesVersion !== CONFIG.networkVersion && !previousSolo(state)) return { ok: false, reason: '舊版對局不可套用本版規則。' };
    if (!PROFILES[state.profile] || state.matchMode === 'online' && !CONFIG.onlineProfiles.includes(state.profile)) return { ok: false, reason: '此規則變體不適用目前對局。' };
    if (!weatherReady(state)) return {ok:false,reason:'本輪天時尚未核對完成。'};
    if (state.done || state.phase !== 'reveal' || !state.confirmations.white || !state.confirmations.black) return { ok: false, reason: '雙方尚未確認本手。' };
    const rules = settingsFor(state);
    const withdrawalCost = Object.fromEntries(SIDES.map(side => [
      side, state.confirmations[side]?.move?.kind === 'withdraw' ? rules.withdrawalCost : 0,
    ]));
    const hpBefore = new Map(state.units.filter(onBoard).map(unit => [unit.id, unit.hp]));
    const publicMoves = Object.fromEntries(SIDES.map(side => [side, { ...state.confirmations[side].move }]));
    const effects = prepareSkillEffects(state, intents, true), skills = effects.valid;
    const delta = { white: 0, black: 0 }, skillCost = effects.costs;
    const killIncome = { white: 0, black: 0 }, deathLoss = { white: 0, black: 0 }, surroundIncome = { white: 0, black: 0 };
    const candidates = rules.shape ? null : surroundCandidates(state);
    const settlement = { round: state.round, profile: state.profile, skills: [], deaths: [], promotions: [], surrounds: [] };
    if (!state[searching]&&weatherEnabled(state)) settlement.weather=copyState(state.weather);
    if (rules.surroundBeforeCombat) awardSurrounds(state, candidates, delta, surroundIncome, settlement, false);
    for (const side of SIDES) {
      const intent = skills[side];
      if (!intent) {
        const attempted = normalizeSkill(intents[side]);
        if (attempted) settlement.skills.push({ side, skill: rules.skills[attempted.skill] ? attempted.skill : 'unknown', status: 'cancelled', cost: 0,
          reason: effects.cancellations[side] });
        continue;
      }
      const actor = unitById(state, intent.actorId), config = rules.skills[intent.skill];
      delta[side] -= skillCost[side];
      if (intent.art) state.campaign.used=true;
      const entry = { side, ...(intent.art?{art:true}:{}), skill: intent.skill, actor: coord(actor), status: 'activated', cost: skillCost[side] };
      if (intent.skill === 'heal') {
        const target = unitById(state, intent.targetId), amount = effects.healing.find(item => item.side === side).amount;
        Object.assign(entry, { target: coord(target), amount, before: target.hp, after: target.hp + amount });
        appendLog(state, `${side === 'white' ? '白' : '黑'}方將軍 ${coord(actor)} 對${unitName(target)} ${coord(target)}施放整隊救援，恢復 ${amount} HP；技能費 −${config.cost} 士氣。`);
      } else {
        appendLog(state, `${side === 'white' ? '白' : '黑'}方${config.name}：${unitName(actor)} ${coord(actor)}；技能費 −${config.cost} 士氣。`);
      }
      settlement.skills.push(entry);
    }
    applyHealing(state, effects);
    const combat = buildCombatSnapshot(state, effects);
    const formation=rules.shape && formationPlan(state,u=>u.hp>(combat.damage.get(u.id)||0),combat.airById);
    if(!state[searching])settlement.visual={before:state.roundStart||null,attacks:[...combat.attackShares].flatMap(([targetId,sources])=>[...sources].map(([sourceId,share])=>[sourceId,targetId,share,combat.incoming.get(targetId)>0&&combat.flankBonus.get(targetId)>0?1:0]))};
    const preHp = new Map(state.units.filter(onBoard).map(unit => [unit.id, unit.hp]));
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
      const killer = other(unit.owner), stats = rules.units[unit.type];
      delta[killer] += stats.moraleOnKill || 8;
      delta[unit.owner] -= stats.moraleOnDeath;
      killIncome[killer] += stats.moraleOnKill || 8;
      deathLoss[unit.owner] -= stats.moraleOnDeath;
      settlement.deaths.push({ id: unit.id, owner: unit.owner, type: unit.type, coord: coord(unit) });
      appendLog(state, `${killer === 'white' ? '白' : '黑'}方擊倒${unitName(unit)} ${coord(unit)}：己方士氣 +${stats.moraleOnKill || 8}，對方 -${stats.moraleOnDeath}。`);
    }
    for (const unit of state.units.filter(item => item.type === 'general' && onBoard(item))) {
      const defeated = new Set();
      for (const target of killed) {
        if (!['shield', 'spear'].includes(target.type) || target.owner === unit.owner) continue;
        if ((combat.attackShares.get(target.id)?.get(unit.id) || 0) > 0) defeated.add(target.id);
      }
      if (!defeated.size) continue;
      let newDefeats = 0;
      for (const id of defeated) if (!unit.killIds.includes(id)) { unit.killIds.push(id); newDefeats++; }
      const oldLevel = unit.level, oldMax = maxHp(unit), oldHeal = configuredHeal(unit);
      unit.experience = (unit.experience || 0) + newDefeats;
      unit.level = promotionPossible(unit, unit.experience);
      if (unit.level > oldLevel) {
        settlement.promotions.push({ owner: unit.owner, coord: coord(unit), level: unit.level + 1, hp: unit.hp,
          oldMax, maxHp: maxHp(unit), oldHeal, heal: configuredHeal(unit), experience: unit.experience });
        appendLog(state, `將軍 ${coord(unit)}升至 Lv.${unit.level + 1}，戰功 ${unit.experience}；${unit.hp}/${oldMax}→${unit.hp}/${maxHp(unit)}，當前 HP 不變；救援 ${oldHeal}→${configuredHeal(unit)}。`);
      }
    }
    if (formation) applyFormation(state,formation,settlement,delta);
    else if (!rules.surroundBeforeCombat) awardSurrounds(state, candidates, delta, surroundIncome, settlement, true);
    const moraleBreakdown = {};
    for (const side of SIDES) {
      const before = state.morale[side];
      state.morale[side] = Math.max(0, Math.min(CONFIG.maxMorale, before + delta[side]));
      moraleBreakdown[side] = {
        start: before + withdrawalCost[side],
        withdrawal: withdrawalCost[side] ? -withdrawalCost[side] : 0,
        skill: skillCost[side] ? -skillCost[side] : 0,
        battle: delta[side] + skillCost[side],
        ...(formation ? formation.totals[side] : {surround:surroundIncome[side]}), kills: killIncome[side], losses: deathLoss[side],
        net: delta[side] - withdrawalCost[side], unclamped: before + delta[side],
        final: state.morale[side],
      };
    }
    settlement.morale = moraleBreakdown;
    settlement.moves = publicMoves;
    if(!state[searching]){
    settlement.hp = state.units.filter(unit => hpBefore.has(unit.id)).map(unit => ({ id: unit.id, owner: unit.owner, type: unit.type, coord: coord(unit),
      before: hpBefore.get(unit.id), healed: preHp.get(unit.id), after: unit.hp,
      // Preserve the pre-clamp hit when HP alone cannot tell us the full damage.
      ...(combat.damage.get(unit.id) > preHp.get(unit.id) ? {damage:combat.damage.get(unit.id)} : {}) }));
    settlement.visual.reserve=reviewBoard(state).filter(u=>u[7]);
    const record=copyState(settlement);delete record.visual.attacks;
    state.roundHistory = [...(state.roundHistory || []), record].slice(-CONFIG.roundLimit);
    state.lastSettlement = settlement;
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
    if (state.round >= settingsFor(state).roundLimit) {
      finishAtRoundLimit(state);
      return { ok: true, state, combat, delta, moraleBreakdown, result: state.result };
    }
    state.round++;
    state.first = other(state.first);
    state.order = [state.first, other(state.first)];
    state.turnIndex = 0;
    state.phase = 'turn';
    state.confirmations = { white: null, black: null };
    state.weather = weatherEnabled(state) ? pendingWeather(state.round) : null;
    state.roundStart=null;
    return { ok: true, state, combat, delta, moraleBreakdown, result: null };
  }

  function configuredHeal(general) { return levelStats(general)?.heal ?? 0; }

  function reviewBoard(state){return state.units.filter(u=>u.alive).map(u=>[u.id,u.owner==='black'?1:0,['general','shield','spear'].indexOf(u.type),u.x,u.y,u.hp,maxHp(u),u.inReserve?1:0]);}
  function reviewRoundChoices(history){
    const chosen=[],add=r=>{if(r&&!chosen.includes(r.round))chosen.push(r.round);};
    add([...history].reverse().find(r=>Math.sign(r.morale.white.start-r.morale.black.start)!==Math.sign(r.morale.white.final-r.morale.black.final)&&r.morale.white.final!==r.morale.black.final));
    add(history.find(r=>r.deaths.some(u=>u.type==='general')));
    add([...history].sort((a,b)=>Math.abs((b.morale.white.final-b.morale.black.final)-(b.morale.white.start-b.morale.black.start))-Math.abs((a.morale.white.final-a.morale.black.final)-(a.morale.white.start-a.morale.black.start))||a.round-b.round)[0]);
    return chosen.slice(0,3);
  }

  function actualHealAmount(actor, target, art=false) {
    if (!actor || actor.type !== 'general' || !target || !Number.isFinite(target.hp)) return 0;
    return Math.max(0, Math.min(configuredHeal(actor)+(art?2:0), maxHp(target) - target.hp));
  }

  function awardSurrounds(state, candidates, delta, income, settlement, requireSurvival) {
    const rules = settingsFor(state);
    for (const side of SIDES) {
      let remaining = rules.surroundMoraleCap;
      const ordered = requireSurvival ? candidates[side] : [...candidates[side]].sort((a, b) => a.id - b.id);
      for (const candidate of ordered) {
        const unit = unitById(state, candidate.id);
        if (!unit || unit.inReserve) continue;
        let reason = '', award = 0;
        if (requireSurvival && (!unit.alive || unit.hp <= 0)) reason = '本輪陣亡：只計擊殺';
        else if (candidate.scored || unit.scoredBy[side]) reason = '已計過分';
        else {
          unit.scoredBy[side] = true;
          award = Math.min(rules.surroundMoralePerUnit, remaining);
          remaining -= award;
          delta[side] += award;
          income[side] += award;
          reason = award ? '包圍得分' : '達每輪上限，已標記為已計分';
        }
        settlement.surrounds.push({ side, id: unit.id, coord: coord(unit), award, reason });
        if (award) appendLog(state, `${side === 'white' ? '白' : '黑'}方包圍得分：${unitName(unit)} ${coord(unit)}，士氣 +${award}${requireSurvival ? '' : '（本輪帳本；擊殺另計）'}。`);
        else if (reason.startsWith('本輪陣亡')) appendLog(state, `${side === 'white' ? '白' : '黑'}方包圍目標${unitName(unit)} ${coord(unit)}本輪陣亡；本輪只計擊殺，不計包圍分。`);
        else appendLog(state, `${side === 'white' ? '白' : '黑'}方包圍目標${unitName(unit)} ${coord(unit)}${reason}，不重複得分。`);
      }
    }
  }

  // Campaign effects are local-only. Never serialize them in the wire shape.
  function decisionSnapshot(state) {
    const view=publicSnapshot(state);
    view.matchMode=normalizeMode(state.matchMode);
    if(view.matchMode==='vs-ai')view.aiRevision=state.aiRevision??AI_REVISION;
    if (campaignOf(state)) {
      view.campaign=copyState(state.campaign);
      for(const u of view.units) if(u.owner==='white' && view.campaign.trained.includes(u.type)) u.trained=true;
    }
    return view;
  }

  function publicSnapshot(state) {
    const unitFields = ['id', 'owner', 'type', 'x', 'y', 'level', 'hp', 'alive', 'inReserve', 'enteredRound', 'experience', 'killIds', 'scoredBy'];
    return {
      ...(!previousSolo(state)&&state.linkAnchor?{linkAnchor:{...state.linkAnchor}}:{}),
      rulesVersion: state.rulesVersion, profile: state.profile, gameId: state.gameId, matchMode: 'online',
      weather: state.weather ? copyState(state.weather) : null,
      lastSettlement: state.lastSettlement ? copyState(state.lastSettlement) : null,
      roundHistory: (state.roundHistory||[]).map(record=>{const r=copyState(record);if(r.round===state.lastSettlement?.round&&state.lastSettlement.visual)r.visual=copyState(state.lastSettlement.visual);else if(r.visual&&!reviewRoundChoices(state.roundHistory||[]).includes(r.round))delete r.visual;return r;}),
      roundStart:state.roundStart?copyState(state.roundStart):null,
      units: state.units.map(unit => Object.fromEntries(unitFields.map(key => [key, copyState(unit[key])]).concat(settingsFor(state).shape ? [['pressureScored',!!unit.pressureScored],['linkScored',!!unit.linkScored]] : []))),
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
    // The official result includes the round-limit HP adjudication (reserves
    // included). Material must never reverse an already decided result.
    if (state.done && state.result) return state.result.winner === side ? 100000
      : state.result.winner === enemy ? -100000 : 0;
    const terminal = moraleWinner(state);
    if (terminal.decided) return terminal.winner === side ? 100000 : terminal.winner === enemy ? -100000 : 0;
    let value = (state.morale[side] - state.morale[enemy]) * 5;
    const index=boardIndex(state),airById=new Map();for(const chain of chainRecords(state,index))for(const id of chain.memberIds)airById.set(id,chain.libertyCount);
    for (const unit of state.units.filter(item => item.alive)) {
      const sign = unit.owner === side ? 1 : -1;
      value += sign * (unit.hp * 0.65 + (unit.type === 'general' ? 5 + unit.level * 3 + (unit.inReserve ? 0 : CONFIG.ai.activeGeneralValue) : 1));
      if (unit.inReserve) continue;
      const friends = neighbors(state, unit,index).filter(adjacent => adjacent.owner === unit.owner).length;
      const air = airById.get(unit.id);
      // Contact is not income or survival. Actual damage is evaluated by the
      // shared combat simulation; rewarding proximity again favored fragile
      // spears surrounded by enemies over shields that hold the same square.
      value += sign * (Math.min(friends, 2) * 0.5 - (air === 0 ? 1.2 : 0));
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

  function moveTactics(state, side, projected, preview, formationWeight=1) {
    let pressure = 0, rescue = 0;
    for (const chain of preview.changedChains) {
      const after = chain.afterAir;
      if (!after.length) continue;
      if (chain.owner !== side) {
        const lostAir = Math.max(0, chain.beforeAir - Math.min(...after));
        pressure += lostAir * 0.65;
        if (chain.closesLastAir) {
          const target = preview.zeroAirGroups.find(groupInfo => groupInfo.anchor === chain.anchor);
          pressure += 2 + Math.min(2, (target?.unscored || 0) * 0.45);
        }
      } else {
        const bestAir = Math.max(...after);
        if (chain.beforeAir <= 1 && bestAir > chain.beforeAir) rescue += 2.5 + (bestAir - chain.beforeAir) * 0.8;
        else if (bestAir > chain.beforeAir) rescue += Math.min(2, bestAir - chain.beforeAir) * 0.4;
      }
    }
    let combatValue = 0;
    if (hasBoardContact(projected)) {
      const combat = combatSnapshot(projected, {});
      if(settingsFor(state).shape) {
        const plan=formationPlan(projected,u=>u.hp>(combat.damage.get(u.id)||0),combat.airById);
        const income = plan.totals[side];
        pressure += (income.surround + income.pressure)*1.4*formationWeight;
        rescue += (income.link + income.rescue)*1.4*formationWeight;
      }
      for (const unit of projected.units.filter(onBoard)) {
        const damage = combat.damage.get(unit.id) || 0;
        if (!damage) continue;
        const sign = unit.owner === side ? -1 : 1;
        const inflicted = Math.min(unit.hp, damage);
        combatValue += sign * inflicted * 0.55;
        if (damage >= unit.hp) {
          const stats = settingsFor(state).units[unit.type];
          combatValue += sign * ((stats.moraleOnDeath || 0) + (stats.moraleOnKill || 8)) * 0.3;
        }
      }
    }
    return { pressure, rescue, combat: combatValue, total: pressure + rescue + combatValue };
  }

  function hasBoardContact(state) {
    return state.units.some(unit => onBoard(unit) && neighbors(state, unit).some(adjacent => adjacent.owner !== unit.owner));
  }

  function isOpeningPosition(state) {
    return state.round <= CONFIG.ai.openingVariationRounds && !hasBoardContact(state);
  }

  function sameMove(left, right) { return JSON.stringify(left) === JSON.stringify(right); }

  function rankedMoves(state, side, limit, style = AI_STYLES.balanced, level = {}) {
    const scored = listLegalMoves(state, side).map(move => {
      const projected = projectMove(state, side, move);
      if (!projected) return { move, score: -Infinity, tactics: { pressure: 0, rescue: 0, combat: 0 } };
      const preview = analyzeProjectedMove(state, side, move, projected);
      const tactics = moveTactics(state, side, projected, preview, level.formationWeight);
      let wallPenalty=0;
      if(level.wallPenalty && move.kind==='deploy' && move.unitType==='shield'){
        const shield=boardUnitAt(projected,move.x,move.y);
        if(group(projected,shield).some(u=>u.type==='shield'&&u.enteredRound===state.round-1))
          wallPenalty=level.wallPenalty;
      }
      const typeBias = move.kind === 'deploy'
        ? (move.unitType === 'spear' ? style.spear : move.unitType === 'shield' ? style.shield : 0)
        : 0;
      const score = scorePosition(projected, side) + tactics.pressure * style.pressure
        + tactics.rescue * style.rescue + tactics.combat * style.combat + typeBias - wallPenalty;
      return { move, score, tactics };
    }).sort((a, b) => b.score - a.score);
    let selected;
    if (scored.length && isOpeningPosition(state)) {
      const threshold = scored[0].score - CONFIG.ai.openingNearTieMargin;
      const closeDeployments = scored.filter(item => item.move.kind === 'deploy' && item.score >= threshold);
      selected = [];
      const add = move => { if (move && !selected.some(item => sameMove(item, move))) selected.push(move); };
      const bestByType = new Map();
      // Preserve each recruit type before applying the near-tie filter.
      for (const item of scored.filter(item=>item.move.kind==='deploy')) {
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
      selected = selected.slice(0, Math.max(bestByType.size, Math.min(limit, CONFIG.ai.openingCandidateCount)));
    } else {
      const add = move => { if (move && !selected.some(item => sameMove(item, move))) selected.push(move); };
      selected = scored.slice(0, Math.max(0, limit - 3)).map(item => item.move);
      for (const metric of ['pressure', 'rescue', 'combat']) {
        const tactical = scored.filter(item => item.tactics[metric] > 0).sort((a, b) => b.tactics[metric] - a.tactics[metric] || b.score - a.score)[0];
        add(tactical?.move);
      }
      for (const item of scored) {
        if (selected.length >= limit) break;
        add(item.move);
      }
    }
    for (const kind of ['skip', 'withdraw']) {
      const special = scored.find(item => item.move.kind === kind)?.move;
      if (special && !selected.some(move => move.kind === kind)) selected.push(special);
    }
    const redeploy = scored.find(item => item.move.kind === 'deploy' && item.move.unitId !== undefined)?.move;
    if (redeploy && !selected.some(move => sameMove(move, redeploy))) selected.push(redeploy);
    // A position chosen for a spear may be the best defensive shield square.
    // Keep both legal minion choices at up to three candidate positions instead
    // of pruning the durable counter before the opponent-response search.
    for (const move of selected.filter(move => move.kind === 'deploy' && move.unitId === undefined
      && ['shield', 'spear'].includes(move.unitType)).slice(0, 3)) {
      const alternative = scored.find(item => item.move.kind === 'deploy' && item.move.unitId === undefined
        && item.move.x === move.x && item.move.y === move.y && item.move.unitType === (move.unitType === 'shield' ? 'spear' : 'shield'))?.move;
      if (alternative && !selected.some(item => sameMove(item, alternative))) selected.push(alternative);
    }
    // Keep distinct alternatives through the second pruning step, not
    // several skill permutations on the same high-scoring square.
    if(level.extra){
      const top=selected.find(m=>m.kind==='deploy');
      const flank=m=>top && Math.abs(m.x-top.x)+Math.abs(m.y-top.y)>=3;
      const general=generalOf(state,side);
      const protect=m=>onBoard(general)&&Math.abs(m.x-general.x)+Math.abs(m.y-general.y)===1;
      const start=selected.length;
      const pool=scored.map(c=>c.move).filter(m=>m.kind==='deploy'&&!selected.some(x=>sameMove(x,m)));
      for(const test of [protect,flank,m=>m.unitType==='spear',m=>m.unitType==='shield',...Array(level.extra).fill(()=>true)]){
        if(selected.length>=start+level.extra)break;
        const index=pool.findIndex(test);
        if(index>=0)selected.push(pool.splice(index,1)[0]);
      }
    }
    return selected;
  }

  function skillValue(state, side, intent, style = AI_STYLES.balanced) {
    if (!intent) return 0;
    const unit = unitById(state, intent.actorId), skill = settingsFor(state).skills[intent.skill];
    if (!unit || !skill || !canUseSkill(state, side, intent)) return -1000;
    let benefit = 0;
    if (intent.skill === 'heal') benefit = actualHealAmount(unit, unitById(state, intent.targetId)) * 1.6;
    else if (intent.skill === 'charge') benefit = hasContact(state, unit) ? 3.5 : 0.2;
    else if (intent.skill === 'guard') benefit = hasContact(state, unit) ? Math.min(3, neighbors(state, unit).filter(adjacent => adjacent.owner !== side).length * 2.5) : 0.2;
    return benefit - skill.cost * style.skills;
  }

  function rankedSkills(state, side, limit, style = AI_STYLES.balanced) {
    const ranked = listSkillChoices(state, side).map(skill => ({ skill, score: skillValue(state, side, skill, style) }))
      .sort((a, b) => b.score - a.score).slice(0, limit).map(item => item.skill);
    if (!ranked.includes(null)) ranked[ranked.length - 1] = null;
    return ranked;
  }

  // On a final public board, inactive charge/guard is exactly null: no cost,
  // no combat effect and no morale threshold change. This is search-only
  // equivalence, never a change to players' legal preselection or battle logs.
  function finalSkillEffects(state,side){return listSkillChoices(state,side).filter(skill=>!skill||skill.skill==='heal'||hasContact(state,unitById(state,skill.actorId)));}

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

  function generalCyclePenalty(state, side, move) {
    if (move.kind !== 'deploy' || move.unitId === undefined) return 0;
    const general = unitById(state, move.unitId);
    if (!general || general.type !== 'general' || !general.inReserve) return 0;
    const actor = state.matchMode === 'vs-ai' && side === 'black' ? '電腦' : `${side === 'white' ? '白' : '黑'}方`;
    const location = `${String.fromCharCode(65 + move.x)}${move.y + 1}`;
    const priorRedeploy = state.log.some(line => line.includes(`${actor}重派將軍至 ${location}`));
    const recentAtLocationWithdrawal = state.log.some(line => {
      const round = Number(line.match(/^第\s*(\d+)\s*輪/)?.[1]);
      return Number.isFinite(round) && state.round - round <= 2
        && line.includes(`${actor}從 ${location} 撤回將軍`);
    });
    // This only affects AI evaluation: do not repeat an already tried same-square
    // redeploy after that square has just been withdrawn. A new safe square remains eligible.
    if (priorRedeploy && recentAtLocationWithdrawal) return 32;
    const hasRecentWithdrawal = state.log.some(line => {
      const round = Number(line.match(/^第\s*(\d+)\s*輪/)?.[1]);
      return Number.isFinite(round) && state.round - round <= 2
        && line.includes(`${actor}從 `) && line.includes('撤回將軍');
    });
    // When a 1-2 HP general was just pulled out of combat, do not immediately
    // redeploy it into an unknown square merely to recover the active-board bonus.
    // This is a search cost, not a legality rule or a player cooldown.
    if (!hasRecentWithdrawal) return 0;
    const projected = projectMove(state, side, move);
    if (!projected) return 0;
    const deployed = unitById(projected, general.id), current = combatSnapshot(projected);
    const remainingHp = deployed.hp - (current.damage.get(deployed.id) || 0);
    let nextPressure = current.damage.get(deployed.id) || 0;
    // A public-board probe of one plausible adjacent enemy deployment. This is
    // an AI search cost, never a player cooldown or extra combat damage.
    for (const [dx, dy] of DELTAS) {
      const x=deployed.x+dx, y=deployed.y+dy;
      if (!isLegalPlacement(projected, other(side), x, y)) continue;
      const probe=copyState(projected);
      addUnit(probe, other(side), 'spear', x, y, { enteredRound: state.round + 1 });
      nextPressure=Math.max(nextPressure, combatSnapshot(probe).damage.get(deployed.id) || 0);
    }
    const nextSupport = neighbors(projected, deployed).filter(friend=>friend.owner===side
      && friend.enteredRound<state.round && friend.hp>(current.damage.get(friend.id)||0))
      .reduce((best, friend)=>Math.max(best,actualHealAmount(deployed,friend)),0);
    const likelyRepeatCost = nextPressure >= remainingHp
      ? Math.max(0, CONFIG.ai.activeGeneralValue + settingsFor(state).withdrawalCost * 2 - nextSupport * 1.6) : 0;
    return Math.max(general.hp <= 2 ? 18 : 0, likelyRepeatCost);
  }

  // Cheap future candidate ordering; all resulting combat still uses resolveRound.
  // Keep every recruit type instead of re-running the full root preview at
  // every forecast node. These are local priorities, not a damage formula.
  function forecastMoves(state,side){
    const index=boardIndex(state),air=new Map();
    for(const chain of chainRecords(state,index))for(const id of chain.memberIds)air.set(id,chain.libertyCount);
    const scored=listLegalMoves(state,side).map(move=>{
      if(move.kind!=='deploy')return{move,score:move.kind==='skip'?-2:-3};
      const near=DELTAS.map(([dx,dy])=>indexedAt(state,move.x+dx,move.y+dy,index)).filter(Boolean),friends=near.filter(u=>u.owner===side),enemies=near.filter(u=>u.owner!==side);
      const injured=friends.filter(u=>u.hp<maxHp(u)).length,weak=enemies.filter(u=>u.hp<=4).length;
      const contact=move.unitType==='general'?-6*enemies.length+3*injured+friends.length:move.unitType==='spear'?4*enemies.length+2*weak:3*enemies.length+friends.length;
      const crowd=Math.abs(move.x-3)+Math.abs(move.y-3);
      const cut=enemies.some(u=>air.get(u.id)<=2&&!u.scoredBy[side]);
      const save=friends.some(u=>air.get(u.id)===1);
      return{move,score:contact+friends.length*.5-crowd*.15+(cut?3:0)+(save?4:0)};
    }).sort((a,b)=>b.score-a.score);
    const best=new Map();for(const item of scored){const m=item.move,key=m.kind==='deploy'?(m.unitId!=null?'reserve':m.unitType):m.kind;if(!best.has(key))best.set(key,item);}
    const alternative=scored.find(item=>differentPoint(item.move,scored[0].move));
    if(alternative&&![...best.values()].includes(alternative))best.set('alternative',alternative);
    return [...best.values()].sort((a,b)=>b.score-a.score).map(x=>x.move);
  }

  const differentPoint=(a,b)=>a.kind==='deploy'&&(a.x!==b.x||a.y!==b.y);
  function twoLines(sorted){
    if(sorted.length<2)return sorted;
    return [sorted[0],sorted.find(item=>differentPoint(item.move,sorted[0].move))||sorted[1]];
  }

  // Weight *next* contact at a fixed position by the actual two-dice distribution.
  // Incoming damage for each target depends only on the opposite roll, so
  // linearity of expectation lets both marginals share one snapshot per bonus.
  function exposure(state,side){
    if(state.done||!weatherEnabled(state)||!hasBoardContact(state))return 0;
    const effects=prepareSkillEffects(state,{}),weights=new Map();
    for(let t=2;t<=12;t++)if(!weights.has(diceModifier(t)))weights.set(diceModifier(t),{t,n:0});
    for(let t=2;t<=12;t++)weights.get(diceModifier(t)).n+=6-Math.abs(t-7);
    let expected=0;
    for(const {t,n} of weights.values()){
      const faces=[Math.min(6,t-1),Math.max(1,t-6)],probe={...state,weather:pendingWeather(state.round)};
      setRoundWeather(probe,{white:faces,black:faces});
      const combat=buildCombatSnapshot(probe,effects);
      for(const u of state.units.filter(onBoard)){
        const loss=combat.damage.get(u.id)||0,stats=settingsFor(state).units[u.type];
        if(loss>=u.hp)expected+=(side===u.owner?-1:1)*n*(stats.moraleOnDeath+(stats.moraleOnKill||8));
      }
    }
    return expected/36;
  }

  function rankAiRound(state, side, options, level) {
    if (state.done || !weatherReady(state) || state.phase !== 'turn' || state.order[state.turnIndex] !== side) return null;
    // Search copies need the position, not megabytes of presentation history.
    state = { ...state, [searching]:true, roundHistory: [], lastSettlement: null };
    const style = {...(AI_STYLES[options.style || (side==="black" && campaignOf(state)?.style)] || AI_STYLES.balanced),...level.style};
    const moveLimit = Math.max(1, Number(options.moveLimit) || level.moveLimit);
    const skillLimit = Math.max(1, Number(options.skillLimit) || level.skillLimit);
    const replyLimit = Math.max(1, Number(options.replyLimit) || level.replyLimit);
    const replySkillLimit = Math.max(1, Number(options.replySkillLimit) || level.replySkillLimit);
    const exactFinal = state.round === settingsFor(state).roundLimit && (state.turnIndex === 1 || options.exhaustive);
    const practice=level.practice && !exactFinal && !options.exhaustive;
    const enemy = other(side), ownMoves = exactFinal || options.exhaustive ? listLegalMoves(state,side) : options.forecast?forecastMoves(state,side):rankedMoves(state, side, moveLimit, style, level);
    if(level.criticalMoves&&!exactFinal&&!options.exhaustive){
      const probes=listLegalMoves(state,side).map(move=>{const view=projectMove(state,side,move),c=combatSnapshot(view);let priority=0;
        for(const u of view.units.filter(onBoard)){const damage=c.damage.get(u.id)||0;if(u.type==='general')priority+=(u.owner===side?-1:1)*(damage>=u.hp?40:damage*2);}
        const fronts=new Set(view.units.filter(u=>onBoard(u)&&u.owner!==side&&neighbors(view,u).some(v=>v.owner===side)).map(u=>group(view,u).map(v=>v.id).sort((a,b)=>a-b)[0]));
        return{move,priority:priority+Math.min(2,fronts.size)*2};}).sort((a,b)=>b.priority-a.priority);
      for(const p of probes.slice(0,level.criticalMoves))if(!ownMoves.some(m=>sameMove(m,p.move)))ownMoves.push(p.move);
    }
    const evaluate = outcome => ({rank: outcome.done && outcome.result ? outcome.result.winner===side?1:outcome.result.winner===enemy?-1:0 : 0, value:scorePosition(outcome,side)});
    const compare = (a,b) => a.rank-b.rank || a.value-b.value;
    const choices = [];let simulations=0;
    const responseSamples=Math.max(1,Number(options.responseSamples)||level.responseSamples);
    for (const move of ownMoves) {
      const afterOwn = projectMove(state, side, move);
      if (!afterOwn) continue;
      const cyclePenalty = practice ? 0 : generalCyclePenalty(state, side, move);
      const ownSkills = exactFinal || options.exhaustive ? (afterOwn.phase==='reveal'?finalSkillEffects(afterOwn,side):listSkillChoices(afterOwn,side)) : rankedSkills(afterOwn, side, skillLimit, style);
      // In practice mode a hypothetical pass completes the current board
      // only in the search copy. The second player sees the actual placement.
      const replyMoves=afterOwn.phase==='reveal'?[]:practice?[{kind:'skip'}]:options.exhaustive?listLegalMoves(afterOwn,enemy)
        :options.forecast?forecastMoves(afterOwn,enemy):rankedMoves(afterOwn,enemy,replyLimit,style);
      const replies=options.greedyResponse?twoLines(replyMoves.map(move=>({move}))).map(item=>item.move):replyMoves;
      for (const skill of ownSkills) {
        const ownIntent = { [side]: skill, [enemy]: null };
        let worst = null;const responses=[];
        const consider = outcome => {simulations++;const value=evaluate(outcome);if(!worst||compare(value,worst)<0)worst=value;
          responses.push({...value,state:{...outcome,roundHistory:[],lastSettlement:null,roundStart:null}});responses.sort(compare);if(responses.length>responseSamples)responses.pop();};
        if (afterOwn.phase === 'reveal') {
          for (const enemySkill of exactFinal || options.exhaustive ? finalSkillEffects(afterOwn,enemy) : rankedSkills(afterOwn, enemy, replySkillLimit, style)) {
            const outcome = copyState(afterOwn);
            resolveRound(outcome, { ...ownIntent, [enemy]: enemySkill });
            consider(outcome);
          }
        } else {
          for (const reply of replies) {
            const afterReply = projectMove(afterOwn, enemy, reply);
            if (!afterReply || afterReply.phase !== 'reveal') continue;
            for (const enemySkill of options.exhaustive ? finalSkillEffects(afterReply,enemy) : rankedSkills(afterReply, enemy, replySkillLimit, style)) {
              const outcome = copyState(afterReply);
              resolveRound(outcome, { ...ownIntent, [enemy]: enemySkill });
              consider(outcome);
            }
          }
        }
        if(!worst)continue;
        const choice = { move, skill, value: worst.value - cyclePenalty, outcomeRank:worst.rank,immediateRank:worst.rank,
          expense:(skill?settingsFor(state).skills[skill.skill].cost:0)+(move.kind==='withdraw'?settingsFor(state).withdrawalCost:0),
          _responses:responses,_cyclePenalty:cyclePenalty,
          coverage:practice?'current-board':options.exhaustive?'all-legal-responses':exactFinal?'all-own-actions-and-enemy-skills':'bounded-public-responses',
          rationale: practice ? '依當前公開佈陣估算，對手不追加佈陣或技能。' : cyclePenalty ? '評估重派後接敵風險、下輪救援與再次撤回的成本。' : '以公開棋面比較候選佈陣、技能與對手合理回應。' };
        if(practice||level.extra){
          const general=generalOf(afterOwn,side);
          const placed=move.kind==='deploy'&&boardUnitAt(afterOwn,move.x,move.y);
          // Don't use the random draw to feed a piece or abandon our general.
          choice._sacrifice=responses.some(({state:outcome})=>
            (general?.alive&&!unitById(outcome,general.id).alive)||
            (placed&&!unitById(outcome,placed.id).alive));
        }
        choices.push(choice);
      }
    }
    return {choices,ownMoves,simulations,exactFinal};
  }

  // A page's game/round seed is independent of private skills and future dice.
  function aiRandom(state,side){
    const key=[state.gameId||'offline',state.rulesVersion,state.profile,state.round,state.revision,side].join(':');let seed=2166136261;
    for(let i=0;i<key.length;i++){seed^=key.charCodeAt(i);seed=Math.imul(seed,16777619);}
    seed=seed>>>0||0x9e3779b9;return()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296;};
  }
  function compareAiChoices(a,b){return (b.immediateRank??b.outcomeRank??0)-(a.immediateRank??a.outcomeRank??0)
    || (b.outcomeRank??0)-(a.outcomeRank??0) || b.value-a.value || (a.expense||0)-(b.expense||0);}
  function pickAiChoice(choices,random,options={}){
    if(!choices.length)return null;
    const levels=aiLevelsFor(options),level=levels[options.difficulty]||levels.standard;
    const ranked=[...choices].sort(compareAiChoices),best=ranked[0];
    const sameRank=c=>(c.immediateRank??c.outcomeRank??0)===(best.immediateRank??best.outcomeRank??0)&&c.outcomeRank===best.outcomeRank;
    const mistakes=ranked.filter(c=>sameRank(c)&&!c._sacrifice&&c.move.kind==='deploy'&&best.value-c.value>=2&&best.value-c.value<=level.mistakeMaxLoss);
    let chosen=best,mistake=false;const eligible=level.mistakeRate>0&&mistakes.length>0;
    if(eligible&&random()<level.mistakeRate){chosen=mistakes[Math.min(mistakes.length-1,Math.floor(random()*mistakes.length))];mistake=true;}
    else if(options.opening){const near=ranked.filter(c=>sameRank(c)&&!c._sacrifice&&c.move.kind==='deploy'&&best.value-c.value<=CONFIG.ai.openingNearTieMargin);
      const byMove=new Map();for(const c of near)if(!byMove.has(JSON.stringify(c.move)))byMove.set(JSON.stringify(c.move),c);
      const unique=[...byMove.values()];if(unique.length>1)chosen=unique[Math.min(unique.length-1,Math.floor(random()*unique.length))];}
    const {_responses,_cyclePenalty,_sacrifice,...publicChoice}=chosen;
    return {...publicChoice,decision:{mistake,eligible,mistakeRate:level.mistakeRate,scoreGap:best.value-chosen.value,alternativeCount:mistakes.length}};
  }
  function diverseAiChoices(choices,limit,extra=0){
    const ranked=[...choices].sort(compareAiChoices),kept=ranked.slice(0,limit),add=c=>{if(c&&!kept.includes(c))kept.push(c);};
    if(ranked.length)add(ranked.find(c=>differentPoint(c.move,ranked[0].move)));
    for(const kind of ['general','shield','spear','reserve','skip','withdraw'])add(ranked.find(c=>c.move.kind==='deploy'?(c.move.unitId!=null?'reserve':c.move.unitType)===kind:c.move.kind===kind));
    for(const skill of [null,'heal','guard','charge'])add(ranked.find(c=>(c.skill?.skill||null)===skill));
    if(extra){
      const alternatives=choices.filter(c=>c.move.kind==='deploy');
      for(const move of [...new Set(alternatives.map(c=>c.move))].slice(-extra)){
        add(ranked.find(c=>c.move===move&&!c._sacrifice));
      }
    }
    return kept;
  }
  function aiPositionKey(s){return JSON.stringify([s.profile,s.campaign,s.linkAnchor,s.round,s.first,s.turnIndex,s.morale,s.units,s.reserve,s.generalUsed,s.nextId,
    s.weather?.rolls,s.log.filter(line=>line.includes('撤回將軍')||line.includes('重派將軍'))]);}
  function chooseAiTurn(state, side, random = aiRandom(state,side), options = {}) {
    if(state.done||!weatherReady(state)||state.phase!=='turn'||state.order[state.turnIndex]!==side)return null;
    const selected=Object.hasOwn(AI_LEVELS,options.difficulty)?options.difficulty:'standard';
    const level=aiLevelsFor(state)[selected],difficulty=level.strategy||selected;
    const depth=level.practice?1:Math.max(1,Math.min(4,Number(options.roundDepth)||level.roundDepth));
    const root=rankAiRound(state,side,options,level);
    if(!root.choices.length)return {move:{kind:'skip'},skill:null,value:-Infinity,outcomeRank:-1,immediateRank:-1,difficulty:selected};
    const retained=root.exactFinal?root.choices:diverseAiChoices(root.choices,level.planningCandidates,level.extra),cache=new Map();
    let simulations=root.simulations,forecastNodes=0,cacheHits=0,maxDepthReached=1,cutoffs=0;
    const compare=(a,b)=>a.rank-b.rank||a.value-b.value;
    const evaluate=s=>({rank:s.done&&s.result?s.result.winner===side?1:s.result.winner===other(side)?-1:0:0,value:scorePosition(s,side),reached:0,exact:true});
    function forecast(input,remaining,alpha=null,beta=null){
      if(!remaining||input.done)return evaluate(input);
      const future=copyState(input);
      // This is a declared neutral-weather hypothesis, not future dice access.
      if(weatherEnabled(future)&&!weatherReady(future))setRoundWeather(future,{white:[3,4],black:[3,4]});
      const key=remaining+':'+aiPositionKey(future),cached=cache.get(key);if(cached){cacheHits++;return cached;}
      const actor=future.order[future.turnIndex],maximize=actor===side;
      const node=rankAiRound(future,actor,{moveLimit:1,replyLimit:1,skillLimit:2,replySkillLimit:2,responseSamples:1,greedyResponse:true,forecast:true},PREVIOUS_LEVELS.standard);
      simulations+=node.simulations;forecastNodes++;
      // Two future action/skill branches, not a single greedy continuation.
      const branches=twoLines([...node.choices].sort(compareAiChoices));let best=null,exact=true,pruned=false;
      for(const branch of branches){
        let responseValue=null;
        for(const response of branch._responses){const child=forecast(response.state,remaining-1,alpha,beta);exact&&=child.exact;
          if(!responseValue||(maximize?compare(child,responseValue)<0:compare(child,responseValue)>0))responseValue=child;}
        if(!responseValue)continue;
        const value={...responseValue,reached:responseValue.reached+1};
        if(!best||(maximize?compare(value,best)>0:compare(value,best)<0))best=value;
        if(maximize){if(!alpha||compare(best,alpha)>0)alpha=best;}else if(!beta||compare(best,beta)<0)beta=best;
        if(alpha&&beta&&compare(alpha,beta)>=0){cutoffs++;pruned=true;break;}
      }
      const result=best?{...best,exact:exact&&!pruned}:evaluate(future);if(result.exact)cache.set(key,result);return result;
    }
    for(const choice of retained){
      let worst=null,chosenDepth=1;
      for(const response of choice._responses){const future=forecast(response.state,depth-1);maxDepthReached=Math.max(maxDepthReached,1+future.reached);
        if(!worst||compare(future,worst)<0){worst=future;chosenDepth=1+future.reached;}}
      const next=choice._responses[0].state;
      const critical=next.round>=settingsFor(next).roundLimit-2||next.units.some(u=>onBoard(u)&&(u.type==='general'||u.hp<=4));
      const bias=difficulty==='hard'&&critical?exposure(next,side)*1.5:0;
      const immediate=difficulty==='advanced'?.28:.6;
      if(difficulty==='novice'&&!next.done){
        // Prefer protecting our line to converting several wounded enemies at once.
        const victims=state.units.filter(u=>onBoard(u)&&u.owner!==side&&u.hp<=5&&u.type!=='general'&&!unitById(next,u.id)?.alive);
        choice.value-=Math.max(0,victims.length-1)*18;
      }else if(!next.done){
        choice.value=choice.value*immediate+(worst.value-choice._cyclePenalty)*(1-immediate)+bias;
      }
      choice.outcomeRank=worst.rank;choice.forecastDepth=chosenDepth;
    }
    const result=pickAiChoice(retained,random,{difficulty:selected,aiRevision:state.aiRevision,opening:isOpeningPosition(state)});
    result.difficulty=selected;result.search={ownMoves:root.ownMoves.length,choices:root.choices.length,retainedChoices:retained.length,simulations,
      targetRounds:depth,maxDepthReached,chosenDepth:result.forecastDepth,forecastNodes,cacheHits,cutoffs,futureBranchWidth:2,
      rootTypes:[...new Set(root.ownMoves.filter(m=>m.kind==='deploy').map(m=>m.unitType))],
      exposureWeighted:difficulty==='hard'&&weatherEnabled(state),forecast:'known-current-weather; neutral-unknown-future',method:'bounded-round-minimax'};
    if(result.coverage==='current-board'){
      result.search.futureBranchWidth=0;
      result.search.method='current-board';
      result.search.forecast='known-current-weather; no-additional-enemy-action';
    }
    return result;
  }

  return {
    CONFIG, PROFILES, AI_STYLES, AI_LEVELS, previousSolo, AI_REVISION, CAMPAIGN_AI_REVISION, LEGACY_AI_REVISION, aiLevelsFor, SIDES, other, inside, coord, unitName, normalizeMode, settingsFor,
    createState, copyState, addUnit, unitById, unitByOwnerType, generalOf, reservedGeneral,
    diceModifier, weatherEnabled, weatherReady, weatherModifier, attackWithWeather, setRoundWeather, validateWeather,
    maxHp, attack, defense, configuredHeal, actualHealAmount, skillValue, levelStats,
    boardUnitAt, onBoard, neighbors, group, liberties, libertyPoints, isLegalPlacement,
    legalPlacements, listLegalMoves, validateMove, applyTurn, projectMove,
    canUseSkill, listSkillChoices, combatSnapshot, resolveRound, analyzeTurnPreview, lethalReplies, resultPresentation,
    publicSnapshot, decisionSnapshot, formationNames, totalLivingHp, moraleWinner, analyzeMovePreview, chooseAiTurn, aiRandom, pickAiChoice, scorePosition, reviewRoundChoices,
  };
});
