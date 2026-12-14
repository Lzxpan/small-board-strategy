'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Rules = require('../rules.js');

const skip = { kind: 'skip' };
let actionSequence = 0;

function scenario({ round = 1, first = 'white', morale, units = [], gameId = null, profile = 'A' } = {}) {
  const state = Rules.createState({ round, first, morale, gameId, profile });
  for (const unit of units) Rules.addUnit(state, unit.owner, unit.type, unit.x, unit.y, unit);
  return state;
}

function confirm(state, side, move = skip) {
  const result = Rules.applyTurn(state, side, move, {
    actionId: `test-${++actionSequence}`,
    commitment: `commit-${actionSequence}`,
  });
  assert.equal(result.ok, true, result.reason);
}

function resolveAfter(state, moves = {}, skills = {}) {
  for (const side of [...state.order]) confirm(state, side, moves[side] || skip);
  return Rules.resolveRound(state, skills);
}

test('uses one centralized rules configuration and a new rules protocol version', () => {
  assert.equal(Rules.CONFIG.boardSize, 7);
  assert.equal(Rules.CONFIG.roundLimit, 24);
  assert.notEqual(Rules.CONFIG.networkVersion, 'v0.1.1');
  assert.equal(Rules.CONFIG.units.general.levels[1].maxHp, 18);
  assert.deepEqual(Rules.CONFIG.units.general.levels.map(level => [level.attack, level.defense, level.maxHp, level.heal, level.defeats]), [
    [5, 2, 16, 4, 0], [5, 2, 18, 5, 2], [6, 2, 18, 6, 5],
  ]);
});

test('the initial page footer version matches the game rules version', () => {
  const packageInfo = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.equal(packageInfo.version, Rules.CONFIG.gameVersion.replace(/^v/, ''));
  assert.ok(html.includes(`id="appVersion">${Rules.CONFIG.gameVersion}</b>`));
});

test('New formation schedule keeps archived B/C values isolated', () => {
  assert.deepEqual(
    [Rules.settingsFor(Rules.createState()).surroundMoralePerUnit, Rules.settingsFor(Rules.createState()).surroundMoraleCap],
    [6, 10],
  );
  assert.deepEqual(
    [Rules.settingsFor(Rules.createState({ profile: 'B' })).surroundMoralePerUnit, Rules.settingsFor(Rules.createState({ profile: 'B' })).surroundMoraleCap],
    [7, 14],
  );
  const c = Rules.settingsFor(Rules.createState({ profile: 'C' }));
  assert.deepEqual([c.surroundMoralePerUnit, c.surroundMoraleCap], [7, 14]);
  assert.deepEqual(Object.fromEntries(Object.entries(c.skills).map(([key, skill]) => [key, skill.cost])), { charge: 6, guard: 5, heal: 6 });
  assert.deepEqual(Object.fromEntries(Object.entries(Rules.CONFIG.skills).map(([key, skill]) => [key, skill.cost])), { charge: 5, guard: 4, heal: 5 });
  assert.equal(Rules.createState({ mode: 'online', profile: 'C' }).profile, 'A-fix-D5');
});

test('C skill fees keep one morale after withdrawal and do not borrow this round results', () => {
  const make = morale => scenario({ profile: 'C', morale: { white: morale, black: 50 }, units: [
    { owner: 'white', type: 'general', x: 3, y: 3 },
    { owner: 'white', type: 'shield', x: 3, y: 2, hp: 8 },
    { owner: 'white', type: 'spear', x: 2, y: 3 },
    { owner: 'black', type: 'shield', x: 4, y: 3 },
  ] });
  for (const morale of [5]) {
    const state = make(morale);
    assert.equal(Rules.canUseSkill(state, 'white', { skill: 'guard', actorId: 2 }), false);
    assert.equal(Rules.canUseSkill(state, 'white', { skill: 'charge', actorId: 3 }), false);
    assert.equal(Rules.canUseSkill(state, 'white', { skill: 'heal', actorId: 1, targetId: 2 }), false);
  }
  assert.equal(Rules.canUseSkill(make(6), 'white', { skill: 'guard', actorId: 2 }), true);
  assert.equal(Rules.canUseSkill(make(6), 'white', { skill: 'charge', actorId: 3 }), false);
  assert.equal(Rules.canUseSkill(make(7), 'white', { skill: 'charge', actorId: 3 }), true);
  assert.equal(Rules.canUseSkill(make(7), 'white', { skill: 'heal', actorId: 1, targetId: 2 }), true);

  for (const [morale, skill, actorId] of [[11, 'guard', 2], [12, 'charge', 3]]) {
    const state = make(morale);
    confirm(state, 'white', { kind: 'withdraw', unitId: 1 });
    confirm(state, 'black', skip);
    assert.equal(state.morale.white, morale - 5);
    assert.equal(Rules.canUseSkill(state, 'white', { skill, actorId }), true);
  }
});

test('liberty points are shared by orthogonal chains, deduplicated, and exclude diagonals and board edges', () => {
  const state = scenario({ units: [
    { owner: 'white', type: 'shield', x: 0, y: 0 },
    { owner: 'white', type: 'spear', x: 1, y: 0 },
    { owner: 'white', type: 'general', x: 1, y: 1 },
    { owner: 'white', type: 'shield', x: 2, y: 1 },
    { owner: 'black', type: 'shield', x: 0, y: 1 },
  ] });
  const chain = Rules.group(state, Rules.unitByOwnerType(state, 'white', 'shield'));
  assert.deepEqual(new Set(chain.map(unit => unit.id)), new Set([1, 2, 3, 4]));
  const air = Rules.libertyPoints(state, chain);
  assert.equal(air.size, 4);
  assert.ok(air.has('2,0'));
  assert.ok(!air.has('-1,0'));
  assert.equal(Rules.liberties(state, [Rules.unitById(state, 5)]), 1, 'only the on-board A3 point counts; off-board edges do not');
});

test('placement preview identifies a last-liberty closure and scoring ceiling without mutating state or showing hidden skills', () => {
  const state = scenario({ units: [
    { owner: 'black', type: 'shield', x: 1, y: 1, hp: 14 },
    { owner: 'white', type: 'shield', x: 0, y: 1 },
    { owner: 'white', type: 'shield', x: 1, y: 0 },
    { owner: 'white', type: 'shield', x: 1, y: 2 },
  ] });
  const move = { kind: 'deploy', unitType: 'spear', x: 2, y: 1 };
  const before = JSON.stringify(state);
  const preview = Rules.analyzeMovePreview(state, 'white', move);
  assert.ok(preview);
  assert.equal(JSON.stringify(state), before);
  assert.equal(preview.changedChains.find(chain => chain.anchor === 'B2').beforeAir, 1);
  assert.deepEqual(preview.changedChains.find(chain => chain.anchor === 'B2').afterAir, [0]);
  assert.equal(preview.changedChains.find(chain => chain.anchor === 'B2').closesLastAir, true);
  assert.deepEqual(preview.zeroAirGroups, [{ anchor: 'B2', memberIds: [1], memberCount: 1, directContactCount: 1, alreadyScored: 0, unscored: 1 }]);
  assert.deepEqual(preview.surround, { perUnit: 5, cap: 10, alreadyScored: 0, unscored: 1, maximumMorale: 5 });
  assert.equal(preview.opponentConfirmed, false);
  assert.doesNotMatch(JSON.stringify(preview), /skill|actorId|targetId|charge|guard|heal/);

  const previouslyScored = scenario({ units: [
    { owner: 'black', type: 'shield', x: 1, y: 1, scoredBy: { white: true } },
    { owner: 'white', type: 'shield', x: 0, y: 1 },
    { owner: 'white', type: 'shield', x: 1, y: 0 },
    { owner: 'white', type: 'shield', x: 1, y: 2 },
  ] });
  const scoredPreview = Rules.analyzeMovePreview(previouslyScored, 'white', move);
  assert.equal(scoredPreview.zeroAirGroups[0].alreadyScored, 1);
  assert.equal(scoredPreview.zeroAirGroups[0].unscored, 0);
  assert.equal(scoredPreview.surround.maximumMorale, 0);

  const later = scenario({ first: 'black', units: [
    { owner: 'black', type: 'shield', x: 1, y: 1 },
    { owner: 'white', type: 'shield', x: 0, y: 1 },
    { owner: 'white', type: 'shield', x: 1, y: 0 },
    { owner: 'white', type: 'shield', x: 1, y: 2 },
  ] });
  confirm(later, 'black', skip);
  const laterPreview = Rules.analyzeMovePreview(later, 'white', move);
  assert.equal(laterPreview.opponentConfirmed, true);
  assert.equal(laterPreview.changedChains.find(chain => chain.anchor === 'B2').closesLastAir, true);
  assert.doesNotMatch(JSON.stringify(Rules.publicSnapshot(later)), /actorId|targetId|skillIntent/);
});

test('placement preview shows the surviving shared air coordinate of a joined friendly chain', () => {
  const state = scenario({ round: 3, units: [
    { owner: 'white', type: 'shield', x: 0, y: 0 },
    { owner: 'black', type: 'shield', x: 2, y: 0 },
    { owner: 'black', type: 'shield', x: 1, y: 1 },
  ] });
  const before = JSON.stringify(state);
  const preview = Rules.analyzeMovePreview(state, 'white', { kind: 'deploy', unitType: 'shield', x: 1, y: 0 });
  const joined = preview.changedChains.find(chain => chain.owner === 'white' && chain.anchor === 'A1');
  assert.deepEqual(joined.afterAir, [1]);
  assert.deepEqual(joined.afterLiberties, [['A2']]);
  assert.equal(JSON.stringify(state), before);
});

test('same-board replay branches contrast a kill, a scored surround, and a defensive liberty', () => {
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/tactical-paths-v0.1.4.json'), 'utf8'));
  for (const branch of fixture.branches) {
    const state = scenario({ profile: fixture.profile, round: fixture.round, first: fixture.first, morale: fixture.morale, units: fixture.units });
    const result = resolveAfter(state, branch.moves);
    assert.equal(result.ok, true);
    const target = state.units.find(unit => unit.owner === 'black' && unit.type === 'shield');
    const surroundIncome = Number(state.log.find(line => line.includes('白方包圍得分：'))?.match(/士氣 \+(\d+)/)?.[1] || 0);
    assert.equal(state.result?.winner ?? null, branch.expected.winner, branch.name);
    assert.equal(state.morale.white, branch.expected.whiteMorale, branch.name);
    assert.equal(state.morale.black, branch.expected.blackMorale, branch.name);
    assert.equal(target.alive, branch.expected.targetAlive, branch.name);
    if (branch.expected.targetHp !== undefined) assert.equal(target.hp, branch.expected.targetHp, branch.name);
    assert.equal(surroundIncome, branch.expected.surroundIncome, branch.name);
    if (branch.name === '防守接氣') assert.ok(Rules.liberties(state, Rules.group(state, target)) > 0);
  }
});

test('replays the v0.1.4 13-round move list with its corrected terminal morale', () => {
  const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/13-round-black-100-v0.1.4.json'), 'utf8'));
  const state = Rules.createState({ profile: 'A-fix', first: 'white', morale: fixture.startingMorale });
  const moveFor = ([square, unitType]) => {
    const x = square.charCodeAt(0) - 65, y = Number(square.slice(1)) - 1;
    return { kind: 'deploy', unitType, x, y };
  };
  for (const [index, entry] of fixture.rounds.entries()) {
    const expectedOrder = index % 2 ? ['black', 'white'] : ['white', 'black'];
    assert.deepEqual(state.order, expectedOrder, `round ${index + 1} turn order`);
    for (const side of state.order) confirm(state, side, moveFor(entry[side]));
    const result = Rules.resolveRound(state, {});
    assert.equal(result.ok, true, `round ${index + 1}`);
    const expected = index === fixture.rounds.length - 1 ? fixture.expectedFinal : entry.morale;
    assert.deepEqual([state.morale.white, state.morale.black], expected, `round ${index + 1} morale`);
    if (index < fixture.rounds.length - 1) assert.equal(state.done, false, `round ${index + 1} should continue`);
  }
  assert.equal(state.done, true);
  assert.equal(state.result.winner, 'black');
  assert.equal(state.round, 13);
  assert.deepEqual([state.morale.white, state.morale.black], fixture.expectedFinal);
  assert.notDeepEqual(fixture.expectedFinal, fixture.originallyReportedFinal,
    'the originally reported 1:100 terminal score conflicts with the specified moves and rules');
});

test('regression: D4 white spear and D5 black shield settle at 8/10 and 11/14', () => {
  const state = scenario({ units: [
    { owner: 'white', type: 'spear', x: 3, y: 3 },
    { owner: 'black', type: 'shield', x: 3, y: 4 },
  ] });
  resolveAfter(state);
  assert.equal(Rules.unitByOwnerType(state, 'white', 'spear').hp, 8);
  assert.equal(Rules.unitByOwnerType(state, 'black', 'shield').hp, 11);
});

test('a unit recruited or redeployed this round cannot cast or receive a skill, then may act next round', () => {
  const state = scenario({ units: [
    { owner: 'white', type: 'general', x: 3, y: 3 },
    { owner: 'white', type: 'spear', x: 2, y: 3, hp: 2 },
    { owner: 'black', type: 'shield', x: 4, y: 2 },
  ] });
  const projected = Rules.projectMove(state, 'white', { kind: 'deploy', unitType: 'spear', x: 3, y: 2 });
  const newSpear = projected.units.find(u => u.owner === 'white' && u.type === 'spear' && u.enteredRound === state.round);
  assert.equal(Rules.canUseSkill(projected, 'white', { skill: 'charge', actorId: newSpear.id }), false);

  const oldSpear = Rules.unitByOwnerType(projected, 'white', 'spear');
  assert.equal(Rules.canUseSkill(projected, 'white', { skill: 'heal', actorId: 1, targetId: oldSpear.id }), true);
  const reserveState = scenario({ units: [
    { owner: 'white', type: 'general', x: -1, y: -1, hp: 7, inReserve: true },
    { owner: 'white', type: 'spear', x: 2, y: 3, hp: 2 },
  ] });
  const redeployed = Rules.projectMove(reserveState, 'white', { kind: 'deploy', unitId: 1, x: 3, y: 3 });
  assert.equal(Rules.canUseSkill(redeployed, 'white', { skill: 'heal', actorId: 1, targetId: 2 }), false);
  const nextRound = Rules.copyState(projected);
  nextRound.round += 1;
  assert.equal(Rules.canUseSkill(nextRound, 'white', { skill: 'charge', actorId: newSpear.id }), true);
});

test('the entrant skill restriction is symmetric for white and black', () => {
  for (const side of Rules.SIDES) {
    const state = scenario({ first: side, units: [
      { owner: 'white', type: 'general', x: 0, y: 0 },
      { owner: 'white', type: 'shield', x: 1, y: 0, hp: 8 },
      { owner: 'black', type: 'general', x: 6, y: 6 },
      { owner: 'black', type: 'shield', x: 5, y: 6, hp: 8 },
    ] });
    const point = side === 'white' ? { x: 0, y: 1 } : { x: 6, y: 5 };
    const projected = Rules.projectMove(state, side, { kind: 'deploy', unitType: 'spear', ...point });
    const entrant = projected.units.find(unit => unit.owner === side && unit.type === 'spear');
    entrant.hp = 2;
    const general = Rules.generalOf(projected, side);
    assert.equal(Rules.canUseSkill(projected, side, { skill: 'charge', actorId: entrant.id }), false);
    assert.equal(Rules.canUseSkill(projected, side, { skill: 'heal', actorId: general.id, targetId: entrant.id }), false);
    assert.equal(Rules.canUseSkill(projected, side, { skill: 'heal', actorId: general.id, targetId: Rules.unitByOwnerType(projected, side, 'shield').id }), true);
  }
});

test('an existing spear may preselect charge, but no contact cancels it without fee', () => {
  const state = scenario({ units: [
    { owner: 'white', type: 'spear', x: 1, y: 1 },
    { owner: 'black', type: 'shield', x: 5, y: 5 },
  ] });
  const before = state.morale.white;
  resolveAfter(state, {}, { white: { skill: 'charge', actorId: 1 } });
  assert.equal(state.morale.white, before);
  assert.match(state.log.join(' '), /無接敵|未發動/);
});

test('healing amount follows general level and restores only up to the ally maximum', () => {
  for (const [level, expected] of [[0, 6], [1, 7], [2, 8]]) {
    const state = scenario({ units: [
      { owner: 'white', type: 'general', x: 3, y: 3, level },
      { owner: 'white', type: 'spear', x: 2, y: 3, hp: 2 },
    ] });
    resolveAfter(state, {}, { white: { skill: 'heal', actorId: 1, targetId: 2 } });
    assert.equal(Rules.unitById(state, 2).hp, expected);
  }
  const capped = scenario({ units: [
    { owner: 'white', type: 'general', x: 3, y: 3, level: 2 },
    { owner: 'white', type: 'spear', x: 2, y: 3, hp: 9 },
  ] });
  resolveAfter(capped, {}, { white: { skill: 'heal', actorId: 1, targetId: 2 } });
  assert.equal(Rules.unitById(capped, 2).hp, 10);
});

test('new units can attack and take damage in their entry round', () => {
  const state = scenario({ units: [{ owner: 'black', type: 'shield', x: 3, y: 4 }] });
  resolveAfter(state, { white: { kind: 'deploy', unitType: 'spear', x: 3, y: 3 } });
  assert.equal(Rules.unitByOwnerType(state, 'white', 'spear').hp, 8);
  assert.equal(Rules.unitByOwnerType(state, 'black', 'shield').hp, 11);
});

test('cannot withdraw small units or a general at 5 morale; withdrawing costs only its owner 5', () => {
  const state = scenario({ morale: { white: 6, black: 20 }, units: [
    { owner: 'white', type: 'general', x: 3, y: 3 },
    { owner: 'white', type: 'spear', x: 2, y: 3 },
  ] });
  assert.equal(Rules.applyTurn(state, 'white', { kind: 'withdraw', unitId: 2 }, { actionId: 'small' }).ok, false);
  assert.equal(Rules.applyTurn(state, 'white', { kind: 'withdraw', unitId: 1 }, { actionId: 'low' }).ok, true);
  assert.equal(state.morale.white, 1);
  assert.equal(state.morale.black, 20);
});

test('skill affordability is checked after a public withdrawal fee and keeps morale at least 1', () => {
  const state = scenario({ morale: { white: 9, black: 50 }, units: [
    { owner: 'white', type: 'general', x: 3, y: 3 },
    { owner: 'white', type: 'shield', x: 2, y: 3 },
    { owner: 'black', type: 'spear', x: 2, y: 2 },
  ] });
  confirm(state, 'white', { kind: 'withdraw', unitId: 1 });
  assert.equal(state.morale.white, 4);
  assert.equal(Rules.canUseSkill(state, 'white', { skill: 'guard', actorId: 2 }), false);
  confirm(state, 'black', skip);
  Rules.resolveRound(state, { white: { skill: 'guard', actorId: 2 } });
  assert.equal(state.morale.white, 4);
  assert.equal(Rules.unitById(state, 2).hp, 11);
});

test('round morale summary separates withdrawal, skill fees, and battle results', () => {
  const state = scenario({ morale: { white: 20, black: 50 }, units: [
    { owner: 'white', type: 'general', x: 3, y: 3 },
    { owner: 'white', type: 'shield', x: 2, y: 3 },
    { owner: 'black', type: 'spear', x: 2, y: 2 },
  ] });
  confirm(state, 'white', { kind: 'withdraw', unitId: 1 });
  confirm(state, 'black', skip);
  const result = Rules.resolveRound(state, { white: { skill: 'guard', actorId: 2 } });
  assert.deepEqual(result.moraleBreakdown.white, { start: 20, withdrawal: -5, skill: -4, battle: 0, surround: 0, kills: 0, losses: 0, net: -9, unclamped: 11, final: 11 });
  const summary = state.log.find(line => line.includes('本輪結算'));
  assert.match(summary, /白方士氣 20→11（撤回 −5、技能 −4、戰果 \+0）/);
  assert.match(summary, /黑方士氣 50→50（撤回 0、技能 0、戰果 \+0）/);
});

test('general redeployment retains id, hp, level, experience, and surround history, and cannot act this round', () => {
  const state = scenario({ units: [{ owner: 'white', type: 'general', x: 3, y: 3, hp: 7, level: 1, experience: 3, scoredBy: { black: true } }] });
  const general = Rules.unitByOwnerType(state, 'white', 'general');
  const id = general.id;
  confirm(state, 'white', { kind: 'withdraw', unitId: id });
  confirm(state, 'black', skip);
  Rules.resolveRound(state, {});
  const reserve = state.units.find(u => u.id === id);
  assert.equal(reserve.inReserve, true);
  assert.equal(reserve.hp, 7);
  assert.equal(state.morale.white, 45);

  confirm(state, state.order[state.turnIndex], skip);
  const actor = state.order[state.turnIndex];
  const point = Rules.legalPlacements(state, actor)[0];
  confirm(state, actor, { kind: 'deploy', unitId: id, x: point.x, y: point.y });
  Rules.resolveRound(state, {});
  const redeployed = state.units.find(u => u.id === id);
  assert.equal(redeployed.hp, 7);
  assert.equal(redeployed.level, 1);
  assert.equal(redeployed.experience, 3);
  assert.deepEqual(redeployed.scoredBy, { white: false, black: true });
  assert.equal(redeployed.enteredRound, state.round - 1);
});

test('a participating general levels at 2 cumulative minion defeats without healing its current hp', () => {
  const state = scenario({ units: [
    { owner: 'white', type: 'general', x: 3, y: 3, hp: 7 },
    { owner: 'black', type: 'shield', x: 3, y: 2, hp: 1 },
    { owner: 'black', type: 'shield', x: 2, y: 3, hp: 1 },
    { owner: 'white', type: 'shield', x: 2, y: 2, hp: 1 },
    { owner: 'white', type: 'shield', x: 4, y: 2, hp: 1 },
    { owner: 'white', type: 'shield', x: 3, y: 1, hp: 1 },
    { owner: 'white', type: 'shield', x: 1, y: 3, hp: 1 },
    { owner: 'white', type: 'shield', x: 2, y: 4, hp: 1 },
  ] });
  resolveAfter(state);
  const general = Rules.unitByOwnerType(state, 'white', 'general');
  assert.equal(general.experience, 2);
  assert.equal(general.level, 1);
  assert.equal(general.hp, 7);
  assert.equal(Rules.maxHp(general), 18);

});

test('general reaches level 3 at five total qualifying minion defeats', () => {
  const state = scenario({ units: [{ owner: 'white', type: 'general', x: 3, y: 3, hp: 16, level: 1, experience: 2 }] });
  const general = Rules.unitByOwnerType(state, 'white', 'general');
  for (let i = 0; i < 3; i++) {
    Rules.addUnit(state, 'black', 'shield', 3, 2, { hp: 1, enteredRound: state.round - 1 });
    resolveAfter(state);
  }
  assert.equal(general.experience, 5);
  assert.equal(general.level, 2);
  assert.equal(Rules.attack(general), 6);
  assert.equal(general.hp, 13);
  assert.equal(Rules.maxHp(general), 18);
});

test('a general that dies during the round does not level from its simultaneous attack', () => {
  const state = scenario({ units: [
    { owner: 'white', type: 'general', x: 3, y: 3, hp: 5 },
    { owner: 'black', type: 'spear', x: 3, y: 2, hp: 1 },
    { owner: 'black', type: 'spear', x: 2, y: 3, hp: 1 },
    { owner: 'black', type: 'spear', x: 4, y: 3, hp: 1 },
    { owner: 'black', type: 'spear', x: 3, y: 4, hp: 1 },
  ] });
  const generalId = Rules.unitByOwnerType(state, 'white', 'general').id;
  resolveAfter(state);
  const general = Rules.unitById(state, generalId);
  assert.equal(general.alive, false);
  assert.equal(general.experience, 0);
  assert.equal(general.level, 0);
});

test('general does not get battle credit for a target where its attack share is zero', () => {
  const state = scenario({ units: [
    { owner: 'white', type: 'general', x: 3, y: 3 },
    { owner: 'white', type: 'spear', x: 3, y: 5 },
    { owner: 'black', type: 'shield', x: 3, y: 2, hp: 1 },
    { owner: 'black', type: 'shield', x: 2, y: 3, hp: 1 },
    { owner: 'black', type: 'shield', x: 4, y: 3, hp: 1 },
    { owner: 'black', type: 'shield', x: 3, y: 4, hp: 3 },
  ] });
  const general = Rules.unitById(state, 1);
  resolveAfter(state);
  assert.equal(Rules.unitById(state, 6).alive, false);
  assert.equal(general.experience, 3);
  assert.equal(general.killIds.includes(6), false);
});

test('two sides of a corner surround are two attackers, and four sides contribute exactly four flank points', () => {
  const corner = scenario({ units: [
    { owner: 'black', type: 'shield', x: 0, y: 0 },
    { owner: 'white', type: 'shield', x: 1, y: 0 },
    { owner: 'white', type: 'shield', x: 0, y: 1 },
  ] });
  const cornerCombat = Rules.combatSnapshot(corner, {});
  assert.equal(cornerCombat.adjacentAttackers.get(1), 2);
  assert.equal(cornerCombat.flankBonus.get(1), 2);

  const center = scenario({ units: [
    { owner: 'black', type: 'general', x: 3, y: 3, hp: 100 },
    { owner: 'white', type: 'shield', x: 3, y: 2 },
    { owner: 'white', type: 'shield', x: 2, y: 3 },
    { owner: 'white', type: 'shield', x: 4, y: 3 },
    { owner: 'white', type: 'shield', x: 3, y: 4 },
  ] });
  const centerCombat = Rules.combatSnapshot(center, {});
  assert.equal(centerCombat.adjacentAttackers.get(1), 4);
  assert.equal(centerCombat.flankBonus.get(1), 4);
  assert.equal(centerCombat.incoming.get(1), 16);
});

test('surround scores only surviving enemies, caps at +10, and marks capped enemies as scored', () => {
  const units = [
    { owner: 'black', type: 'general', x: 3, y: 3, hp: 100 },
    { owner: 'black', type: 'shield', x: 0, y: 0, hp: 100 },
    { owner: 'black', type: 'shield', x: 6, y: 0, hp: 100 },
    { owner: 'white', type: 'shield', x: 3, y: 2 },
    { owner: 'white', type: 'shield', x: 2, y: 3 },
    { owner: 'white', type: 'shield', x: 4, y: 3 },
    { owner: 'white', type: 'shield', x: 3, y: 4 },
    { owner: 'white', type: 'spear', x: 1, y: 0 },
    { owner: 'white', type: 'spear', x: 5, y: 0 },
    { owner: 'white', type: 'shield', x: 0, y: 1 },
    { owner: 'white', type: 'shield', x: 6, y: 1 },
  ];
  const state = scenario({ units });
  resolveAfter(state);
  assert.equal(state.morale.white, 60);
  assert.equal(state.units.find(u => u.id === 1).scoredBy.white, true);
  assert.equal(state.units.find(u => u.id === 2).scoredBy.white, true);
  assert.equal(state.units.find(u => u.id === 3).scoredBy.white, true);
  assert.match(state.log.join(' '), /包圍得分/);
  assert.match(state.log.join(' '), /每輪上限.*已標記為已計分/);
  resolveAfter(state);
  assert.equal(state.morale.white, 60, 'the same occupied surround cannot score again next round');
  assert.match(state.log.join(' '), /已計過分，不重複得分/);
});

test('a surrounded piece that dies this round gives only kill morale, not surround morale', () => {
  const state = scenario({ units: [
    { owner: 'black', type: 'shield', x: 0, y: 0, hp: 1 },
    { owner: 'white', type: 'spear', x: 1, y: 0 },
    { owner: 'white', type: 'shield', x: 0, y: 1 },
  ] });
  resolveAfter(state);
  assert.equal(state.morale.white, 53);
  assert.equal(state.morale.black, 45);
  assert.match(state.log.join(' '), /本輪陣亡；本輪只計擊殺，不計包圍分/);
});

test('a surviving surround can independently bring a player to 100 while the opponent remains above 0', () => {
  const state = scenario({ morale: { white: 95, black: 50 }, units: [
    { owner: 'black', type: 'shield', x: 0, y: 0, hp: 100 },
    { owner: 'white', type: 'spear', x: 1, y: 0 },
    { owner: 'white', type: 'shield', x: 0, y: 1 },
  ] });
  resolveAfter(state);
  assert.equal(state.morale.white, 100);
  assert.equal(state.morale.black, 50);
  assert.equal(state.result.winner, 'white');
});

test('simultaneous minion kills count for both sides, including kill reward and victim morale loss', () => {
  const state = scenario({ units: [
    { owner: 'white', type: 'spear', x: 3, y: 3, hp: 1 },
    { owner: 'black', type: 'spear', x: 3, y: 4, hp: 1 },
  ] });
  resolveAfter(state);
  assert.equal(state.morale.white, 48);
  assert.equal(state.morale.black, 48);
});

test('morale nets costs, surround, kills and losses before clamping at 100', () => {
  const state = scenario({ morale: { white: 98, black: 50 }, units: [
    { owner: 'black', type: 'general', x: 3, y: 3, hp: 100 },
    { owner: 'white', type: 'spear', x: 3, y: 2, hp: 100 },
    { owner: 'white', type: 'shield', x: 2, y: 3, hp: 100 },
    { owner: 'white', type: 'shield', x: 4, y: 3, hp: 100 },
    { owner: 'white', type: 'shield', x: 3, y: 4, hp: 100 },
    { owner: 'black', type: 'shield', x: 0, y: 0, hp: 100 },
    { owner: 'white', type: 'spear', x: 1, y: 0, hp: 100 },
    { owner: 'white', type: 'shield', x: 0, y: 1, hp: 3 },
    { owner: 'black', type: 'spear', x: 0, y: 2, hp: 100 },
  ] });
  resolveAfter(state, {}, { white: { skill: 'charge', actorId: 2 } });
  assert.equal(state.morale.white, 98);
});

test('100 versus 0 is a win for the 100 side; only 0/0 and 100/100 are draws', () => {
  for (const [morale, expected] of [
    [{ white: 100, black: 0 }, 'white'],
    [{ white: 0, black: 0 }, null],
    [{ white: 100, black: 100 }, null],
  ]) {
    const state = scenario({ morale });
    resolveAfter(state);
    assert.equal(state.result.winner, expected);
    assert.equal(state.round, 1, 'a terminal result does not advance the round');
  }
});

test('round 24 compares morale first, then board and reserve living hp, and keeps the final round state', () => {
  const byMorale = scenario({ round: 24, morale: { white: 60, black: 50 }, units: [
    { owner: 'white', type: 'shield', x: 0, y: 0 },
    { owner: 'black', type: 'spear', x: 6, y: 6 },
  ] });
  resolveAfter(byMorale);
  assert.equal(byMorale.result.winner, 'white');
  assert.equal(byMorale.round, 24);
  assert.match(byMorale.result.reason, /第 24 輪裁決/);
  assert.match(byMorale.log.join(' '), /本輪結算/);

  const byHp = scenario({ round: 24, morale: { white: 50, black: 50 }, units: [
    { owner: 'white', type: 'shield', x: 0, y: 0, hp: 10 },
    { owner: 'black', type: 'spear', x: 6, y: 6, hp: 5 },
  ] });
  resolveAfter(byHp);
  assert.equal(byHp.result.winner, 'white');
  assert.match(byHp.result.reason, /總 HP 較高/);
});

test('a dead general cannot be replaced by a new general', () => {
  const state = scenario({ units: [{ owner: 'white', type: 'general', x: 3, y: 3, alive: false, hp: 0 }] });
  assert.equal(state.generalUsed.white, true);
  assert.equal(Rules.validateMove(state, 'white', { kind: 'deploy', unitType: 'general', x: 3, y: 3 }).ok, false);
});

test('the AI avoids a charge that would spend its last safe morale before its spear dies', () => {
  const state = scenario({ morale: { white: 50, black: 8 }, first: 'white', units: [
    { owner: 'white', type: 'shield', x: 3, y: 3 },
    { owner: 'black', type: 'spear', x: 3, y: 4, hp: 5 },
    { owner: 'black', type: 'general', x: 6, y: 6 },
  ] });
  confirm(state, 'white', skip);
  // Hold the draw constant. Bumping the protocol also changes the default AI seed.
  const turn = Rules.chooseAiTurn(state, 'black', () => .99);
  assert.ok(turn);
  assert.equal(turn.skill, null);
  assert.notEqual(turn.move.kind, 'withdraw');
  confirm(state, 'black', turn.move);
  Rules.resolveRound(state, { black: turn.skill });
  assert.ok(state.morale.black > 0, 'the AI has a no-skill line that avoids morale zero');
});

test('the AI varies near-equal early opening positions without changing their value', () => {
  const state = Rules.createState({ first: 'black' });
  // Characterize equal-value opening variation at one round; deeper planning
  // may legitimately distinguish these positions instead of randomizing them.
  // The new standard also has a separate mistake draw. Exercise the near-tie
  // branch here and the intentional second-choice branch independently.
  const mistake = Rules.chooseAiTurn(state, 'black', () => 0, {roundDepth:1});
  assert.equal(mistake.decision.mistake, true);
  const upperLeft = Rules.chooseAiTurn(state, 'black', () => Rules.AI_LEVELS.standard.mistakeRate, {roundDepth:1});
  assert.equal(upperLeft.decision.mistake, false);
  const lowerRight = Rules.chooseAiTurn(state, 'black', () => 0.999999, {roundDepth:1});
  assert.notDeepEqual(upperLeft.move, lowerRight.move);
  assert.equal(upperLeft.move.kind, 'deploy');
  assert.equal(lowerRight.move.kind, 'deploy');
  assert.ok(Math.abs(upperLeft.value - lowerRight.value) <= Rules.CONFIG.ai.openingNearTieMargin);
  const later = Rules.createState({ first: 'black', round: Rules.CONFIG.ai.openingVariationRounds + 1 });
  assert.deepEqual(Rules.chooseAiTurn(later, 'black', () => Rules.AI_LEVELS.standard.mistakeRate).move,
    Rules.chooseAiTurn(later, 'black', () => 0.999999).move);
});

test('the AI considers safe redeployment of its reserved General beside an injured ally', () => {
  const state = scenario({ round: 5, first: 'black', units: [
    { owner: 'black', type: 'general', x: -1, y: -1, hp: 8, level: 1, experience: 3, inReserve: true, enteredRound: 3 },
    { owner: 'black', type: 'shield', x: 3, y: 3, hp: 6 },
    { owner: 'black', type: 'spear', x: 3, y: 2, hp: 7 },
    { owner: 'white', type: 'shield', x: 1, y: 3, hp: 10 },
    { owner: 'white', type: 'spear', x: 0, y: 3, hp: 3 },
  ] });
  const general = Rules.reservedGeneral(state, 'black');
  const decision = Rules.chooseAiTurn(state, 'black');
  assert.equal(decision.move.unitId, general.id);
  const ally = Rules.unitByOwnerType(state, 'black', 'shield');
  assert.equal(Math.abs(decision.move.x - ally.x) + Math.abs(decision.move.y - ally.y), 1);
});

test('the AI avoids the round-10 low-health General redeploy/withdraw loop', () => {
  const state = scenario({ round: 10, first: 'white', morale: { white: 45, black: 30 }, units: [
    { owner: 'black', type: 'general', x: -1, y: -1, hp: 1, inReserve: true, enteredRound: 8 },
    { owner: 'black', type: 'shield', x: 3, y: 3, hp: 2 },
    { owner: 'black', type: 'shield', x: 3, y: 4, hp: 2 },
    { owner: 'white', type: 'spear', x: 3, y: 2, hp: 10 },
    { owner: 'white', type: 'spear', x: 2, y: 3, hp: 10 },
    { owner: 'black', type: 'spear', x: 4, y: 4, hp: 4 },
  ] });
  const decisions = [];
  let step = 0;
  while (!state.done && state.round < 18) {
    const side = state.order[state.turnIndex];
    if (side === 'white') confirm(state, side, skip);
    else {
      const decision = Rules.chooseAiTurn(state, side, () => 0.5);
      decisions.push(decision.move.kind === 'withdraw' ? 'withdraw'
        : decision.move.kind === 'deploy' && decision.move.unitId !== undefined
          ? `redeploy:${String.fromCharCode(65 + decision.move.x)}${decision.move.y + 1}`
          : decision.move.kind);
      confirm(state, side, decision.move);
    }
    if (state.phase === 'reveal') Rules.resolveRound(state, {});
    step++;
    assert.ok(step < 20, 'the four-round regression must terminate its action loop');
  }
  assert.doesNotMatch(decisions.join(','), /redeploy:([A-G][1-7]),withdraw,redeploy:\1,withdraw/, 'a new death-cost baseline may choose different moves but must not repeat the cycle');
  assert.doesNotMatch(decisions.join(','), /redeploy:E4,withdraw,redeploy:E4,withdraw/);
});

test('a computer deployment creates one coordinate-bearing battle log entry', () => {
  const state = Rules.createState({ mode: 'vs-ai' });
  confirm(state, 'white', skip);
  confirm(state, 'black', { kind: 'deploy', unitType: 'shield', x: 5, y: 2 });
  const computerEntries = state.log.filter(line => /電腦/.test(line));
  assert.equal(computerEntries.length, 1);
  assert.match(computerEntries[0], /電腦部署盾兵至 F3/);
  assert.doesNotMatch(state.log.join(' '), /黑方新募盾兵/);
});

test('the old local-player mode normalizes to versus-computer', () => {
  assert.equal(Rules.normalizeMode('local'), 'vs-ai');
  assert.equal(Rules.normalizeMode('vs-ai'), 'vs-ai');
  assert.equal(Rules.normalizeMode('online'), 'online');
  assert.equal(Rules.normalizeMode('unknown'), 'vs-ai');
});

test('public online snapshots contain commitments and moves, never skill data', () => {
  const state = scenario();
  confirm(state, 'white', { kind: 'deploy', unitType: 'spear', x: 3, y: 3 });
  const snapshot = Rules.publicSnapshot(state);
  const serialized = JSON.stringify(snapshot);
  assert.match(serialized, /commit-/);
  assert.doesNotMatch(serialized, /actorId|targetId|heal|charge|guard|skillIntent/);
  confirm(state, 'black', { kind: 'deploy', unitType: 'shield', x: 3, y: 4 });
  assert.equal(state.phase, 'reveal');
  assert.doesNotMatch(JSON.stringify(Rules.publicSnapshot(state)), /actorId|targetId|skillIntent/);
});

test('action IDs remain idempotent across rounds and travel in public snapshots', () => {
  const state = scenario({ gameId: 'action-id-match' });
  assert.equal(Rules.applyTurn(state, 'white', skip, { actionId: 'white-first' }).ok, true);
  assert.equal(Rules.applyTurn(state, 'black', skip, { actionId: 'black-first' }).ok, true);
  Rules.resolveRound(state, {});
  const revision = state.revision, logCount = state.log.length;
  const reused = Rules.applyTurn(state, 'black', skip, { actionId: 'white-first' });
  assert.equal(reused.ok, false);
  assert.match(reused.reason, /重複動作 ID/);
  assert.equal(state.revision, revision);
  assert.equal(state.log.length, logCount);
  assert.deepEqual(Rules.publicSnapshot(state).actionIds, ['white-first', 'black-first']);
});
