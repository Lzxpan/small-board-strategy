'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../rules.js');
let id = 0;
function finish(s, intents = {}) {
  for (const side of s.order) assert.ok(R.applyTurn(s, side, { kind:'skip' }, { actionId:'variant-'+(++id) }).ok);
  return R.resolveRound(s, intents);
}
function corner(profile, morale = 50, hp = 8) {
  const s = R.createState({ profile, round:6, morale:{white:morale,black:50} });
  const enemy = R.addUnit(s,'black','shield',0,0,{hp});
  R.addUnit(s,'white','spear',1,0); R.addUnit(s,'white','shield',0,1);
  return { s, enemy };
}
test('named single-variable experiments preserve A-fix costs and all unrelated parameters', () => {
  assert.equal(R.createState().profile, 'A-fix-D5');
  for (const profile of ['S-stack','D5','No75']) {
    const s=R.createState({profile}), cfg=R.settingsFor(s);
    assert.equal(s.profile,profile);
    assert.deepEqual(Object.values(cfg.skills).map(x=>x.cost),[5,4,5]);
    assert.deepEqual([cfg.boardSize,cfg.roundLimit,cfg.startingMorale,cfg.withdrawalCost],[7,24,50,5]);
    assert.equal(R.createState({mode:'online',profile}).profile,'A-fix-D5','experiments never enter online mode');
  }
  assert.equal(R.PROFILES.D5.units.spear.moraleOnDeath,5);
  assert.equal(R.CONFIG.units.spear.moraleOnDeath,5);
  assert.equal(R.PROFILES.No75.attackMoraleBonus,0);
  assert.equal(R.CONFIG.attackMoraleBonus,1);
});
test('S-stack pays surround then kill, A-fix pays only kill; both keep simultaneous battle', () => {
  const a=corner('A-fix'), b=corner('S-stack');
  const oa=finish(a.s),ob=finish(b.s);
  assert.equal(a.enemy.alive,false);assert.equal(b.enemy.alive,false);
  assert.equal(ob.moraleBreakdown.white.surround,5);assert.equal(oa.moraleBreakdown.white.surround,0);
  assert.equal(ob.moraleBreakdown.white.kills,3);
  assert.equal(b.s.morale.white-a.s.morale.white,5);
});
test('S-stack does not borrow income for skills or current 75 combat bonus', () => {
  const a=corner('S-stack',72,10); const cfg=R.settingsFor(a.s);
  // Replace the spear with a shield, matching the 72-to-77 diagnostic board.
  a.s.units[1].type='shield'; a.s.units[1].hp=14;
  const expected=R.combatSnapshot(a.s);
  const out=finish(a.s);
  assert.equal(out.combat.moraleForAttack.white,72);
  assert.equal(out.combat.damage.get(a.enemy.id),expected.damage.get(a.enemy.id));
  assert.equal(out.moraleBreakdown.white.surround,cfg.surroundMoralePerUnit);
  const b=corner('S-stack',4,14);const shield=b.s.units[2];
  const result=finish(b.s,{white:{skill:'guard',actorId:shield.id}});
  assert.equal(result.moraleBreakdown.white.skill,0);assert.equal(result.combat.validSkills.white,null);
});
test('S-stack cap uses stable unit IDs, marks capped units, and does not pay again', () => {
  const s=R.createState({profile:'S-stack',round:6});
  const enemies=[];
  for(const [x,y,adj] of [[0,0,[[1,0],[0,1]]],[6,0,[[5,0],[6,1]]],[0,6,[[0,5],[1,6]]]]){
    enemies.push(R.addUnit(s,'black','shield',x,y));
    for(const [ax,ay] of adj) R.addUnit(s,'white','shield',ax,ay);
  }
  s.units.reverse();const first=finish(s);
  assert.deepEqual(s.lastSettlement.surrounds.filter(x=>x.side==='white').map(x=>[x.id,x.award]),enemies.map((u,i)=>[u.id,i<2?5:0]));
  assert.equal(first.moraleBreakdown.white.surround,10);
  assert.ok(enemies.every(u=>u.scoredBy.white));
  const again=finish(s);assert.equal(again.moraleBreakdown.white.surround,0);
});
test('No75 compares 74/75/76 and paid crossings without changing the threshold number', () => {
  for(const morale of [74,75,76,79]) for(const profile of ['A-fix','No75']){
    const s=R.createState({profile,round:4,morale:{white:morale,black:50}});
    const w=R.addUnit(s,'white','shield',3,3),b=R.addUnit(s,'black','shield',3,4);
    const none=R.combatSnapshot(s),paid=R.combatSnapshot(s,{white:{skill:'guard',actorId:w.id}});
    assert.equal(none.attackShares.get(b.id).get(w.id),3+(profile==='A-fix'&&morale>=75?1:0));
    assert.equal(paid.attackShares.get(b.id).get(w.id),3+(profile==='A-fix'&&morale-4>=75?1:0));
  }
});
test('D5 changes only spear casualty cost in simultaneous kills', () => {
  const outcomes=[];
  for(const profile of ['A-fix','D5']){
    const s=R.createState({profile,round:3});R.addUnit(s,'white','spear',3,3,{hp:1});R.addUnit(s,'black','spear',3,4,{hp:1});
    finish(s);outcomes.push(s.morale);
  }
  assert.deepEqual(outcomes,[{white:47,black:47},{white:48,black:48}]);
});
test('old rule states cannot be hot-swapped into A-fix', () => {
  const s=R.createState();s.rulesVersion='fc-rules-4';
  assert.equal(R.applyTurn(s,'white',{kind:'skip'},{actionId:'old'}).ok,false);
  assert.equal(R.resolveRound(s).ok,false);
});

test('S-stack records income without early clamping or victory: 98-5+10-5=98', () => {
  const s=R.createState({profile:'S-stack',round:6,morale:{white:98,black:50}});
  R.addUnit(s,'black','shield',0,0);
  const spear=R.addUnit(s,'white','spear',1,0);
  R.addUnit(s,'white','shield',0,1,{hp:3});R.addUnit(s,'black','spear',0,2);
  R.addUnit(s,'black','shield',6,0);R.addUnit(s,'white','shield',5,0);R.addUnit(s,'white','shield',6,1);
  const out=finish(s,{white:{skill:'charge',actorId:spear.id}});
  assert.deepEqual([out.moraleBreakdown.white.skill,out.moraleBreakdown.white.surround,out.moraleBreakdown.white.losses],[-5,10,-5]);
  assert.equal(s.morale.white,98);assert.equal(s.done,false);assert.equal(s.round,7);
  assert.equal(out.combat.moraleForAttack.white,93);
});
