'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require(process.env.FANGCUN_RULES_MODULE || '../rules.js');
let nonce = 0;
function make(options = {}) { return R.createState({ round: 6, profile: 'A-fix', ...options }); }
function unit(s, owner, type, x, y, hp, level = 0) { return R.addUnit(s, owner, type, x, y, { hp, level, enteredRound: s.round - 1 }); }
function ready(s) { for (const side of s.order) assert.ok(R.applyTurn(s, side, { kind: 'skip' }, { actionId: 'afix-' + (++nonce) }).ok); }
function settle(s, intents = {}) { ready(s); const out = R.resolveRound(s, intents); assert.ok(out.ok, out.reason); return out; }

test('A-fix: heal before attack remainder; both lethal attacks remain simultaneous', () => {
  const s = make();
  const g = unit(s, 'white', 'general', 1, 3, 16);
  const a = unit(s, 'white', 'spear', 2, 3, 1);
  const b = unit(s, 'white', 'spear', 4, 3, 3);
  const enemy = unit(s, 'black', 'spear', 3, 3, 10);
  unit(s, 'black', 'shield', 3, 2, 14);
  const intents = { white: { skill: 'heal', actorId: g.id, targetId: a.id } };
  const original = JSON.stringify(s);
  const preview = R.combatSnapshot(s, intents);
  assert.equal(JSON.stringify(s), original, 'preview must not mutate real HP, morale or flags');
  const out = settle(s, intents);
  for (const snapshot of [preview, out.combat]) {
    assert.equal(snapshot.attackShares.get(a.id).get(enemy.id), 3);
    assert.equal(snapshot.attackShares.get(b.id).get(enemy.id), 4);
  }
  assert.deepEqual([a.hp, b.hp, enemy.hp], [3, 0, 0]);
  assert.deepEqual(s.morale, { white: 42, black: 47 });
  assert.equal(out.moraleBreakdown.white.skill, -5);
});

test('A-fix: healed-to-full target remains a paid frozen skill and costs cross 75 once', () => {
  const s = make({ morale: { white: 75, black: 75 } });
  const wg = unit(s, 'white', 'general', 0, 0, 16);
  const wt = unit(s, 'white', 'spear', 1, 0, 9);
  const bg = unit(s, 'black', 'general', 6, 6, 16);
  const bt = unit(s, 'black', 'shield', 5, 6, 13);
  const ws = unit(s, 'white', 'spear', 3, 3, 10);
  const bs = unit(s, 'black', 'shield', 3, 4, 14);
  const out = settle(s, { white: { skill: 'heal', actorId: wg.id, targetId: wt.id }, black: { skill: 'heal', actorId: bg.id, targetId: bt.id } });
  assert.deepEqual([wt.hp, bt.hp], [10, 14]);
  assert.deepEqual(s.morale, { white: 70, black: 70 });
  assert.deepEqual([out.moraleBreakdown.white.skill, out.moraleBreakdown.black.skill], [-5, -5]);
  assert.deepEqual([ws.hp, bs.hp], [8, 11], 'healing cannot cancel fee or restore the 75 bonus');
});

test('A-fix: equal-HP attack remainders sort by y then x independent of insertion', () => {
  const s = make();
  const right = unit(s, 'white', 'shield', 4, 3, 7);
  const left = unit(s, 'white', 'shield', 2, 3, 7);
  const top = unit(s, 'white', 'shield', 3, 2, 7);
  const enemy = unit(s, 'black', 'spear', 3, 3, 10);
  const c = R.combatSnapshot(s);
  assert.deepEqual([top, left, right].map(u => c.attackShares.get(u.id).get(enemy.id)), [2, 2, 1]);
});

test('A-fix: shared actual-heal estimate follows target max HP and actor level', () => {
  for (const level of [0, 1, 2]) for (const type of ['spear', 'shield']) for (const missing of [1, 8]) {
    const s = make();
    const g = unit(s, 'white', 'general', 0, 0, R.maxHp({ type: 'general', level }), level);
    const target = unit(s, 'white', type, 1, 0, R.maxHp({ type }) - missing);
    assert.equal(R.actualHealAmount(g, target), Math.min(4 + level, missing));
    const intent = { skill: 'heal', actorId: g.id, targetId: target.id };
    assert.equal(R.skillValue(s, 'white', intent), Math.min(4 + level, missing) * 1.6 - 5 * 0.45);
    if (level === 0 && type === 'spear' && missing === 1) assert.ok(R.skillValue(s, 'white', intent) < R.skillValue(s, 'white', null));
  }
  assert.equal(R.actualHealAmount(null, null), 0);
});

test('AI near-full spear heal scores -0.65 against the no-skill value 0', () => {
  const s=make(),g=unit(s,'white','general',0,0,16),target=unit(s,'white','spear',1,0,9);
  assert.equal(Number(R.skillValue(s,'white',{skill:'heal',actorId:g.id,targetId:target.id}).toFixed(2)),-0.65);
  assert.equal(R.skillValue(s,'white',null),0);
});

test('A-fix: heal estimate and skill legality are separate; invalid actors/targets cannot cast', () => {
  const s = make(); const g = unit(s, 'white', 'general', 0, 0, 12);
  const target = unit(s, 'black', 'spear', 1, 0, 9);
  assert.equal(R.canUseSkill(s, 'white', { skill: 'heal', actorId: g.id, targetId: target.id }), false);
  assert.equal(R.canUseSkill(s, 'white', { skill: 'heal', actorId: g.id, targetId: g.id }), false);
  assert.equal(R.actualHealAmount(g, { type: 'spear', hp: 15 }), 0);
  assert.ok(R.skillValue(s, 'white', { skill: 'heal', actorId: g.id, targetId: target.id }) < 0);
});
