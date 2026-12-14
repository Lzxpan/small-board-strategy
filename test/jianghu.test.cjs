'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),R=require('../rules.js');
const deploy=(x,y,unitType='shield')=>({kind:'deploy',unitType,x,y}),skip={kind:'skip'};
const board=()=>R.createState({round:6,gameId:'formation-test'});
const add=(s,o,x,y,hp=14,t='shield')=>R.addUnit(s,o,t,x,y,{hp});
function play(s,white=skip,black=skip,intents={}) {
  for(const side of s.order) assert.ok(R.applyTurn(s,side,{white,black}[side],{actionId:s.round+'-'+side}).ok);
  const result=R.resolveRound(s,intents);assert.ok(result.ok);return result.moraleBreakdown;
}
test('a cut earns 3, then only the remaining 3 on full enclosure of the same survivor',()=>{
 const s=board(),u=add(s,'black',0,0),before=JSON.stringify(s);
 const p=R.analyzeTurnPreview(s,'white',deploy(1,0));
 assert.equal(p.formation.white.pressure,3);assert.equal(JSON.stringify(s),before);
 assert.equal(play(s,deploy(1,0)).white.pressure,3);
 assert.equal(play(s,deploy(0,1)).white.surround,3);
 assert.equal(u.scoredBy.white,true);assert.equal(play(s).white.surround,0);
});
test('new scoring counts real frontline links, no safe salary, one rescue replaces a link',()=>{
 const s=board();add(s,'white',0,0);add(s,'black',1,0);
 const t=play(s,deploy(0,1));assert.equal(t.white.rescue,5);assert.equal(t.white.link,0);
 assert.equal(play(s).white.rescue,0);
 const f=board();add(f,'white',3,3);add(f,'black',3,4);
 assert.equal(play(f,deploy(2,3)).white.link,2);
 const b=board();add(b,'white',3,3);assert.equal(play(b,deploy(2,3)).white.link,0);
});
test('both moves decide the air, no credit for an escape that was cut off',()=>{
 const s=board();add(s,'white',0,0);add(s,'black',1,0);
 assert.equal(play(s,deploy(0,1),deploy(1,1)).white.rescue,0);
 const b=board();add(b,'black',0,0,1);assert.equal(play(b,deploy(1,0)).white.pressure,0);
});
test('zero-air cap ordered by ID and no income until after skill checks',()=>{
 const s=board();s.morale.white=4;
 for(const [x,y]of [[0,0],[6,0],[0,6]]){add(s,'black',x,y);add(s,'white',x?5:1,y);add(s,'white',x,y?5:1);}
 s.units.reverse();const m=play(s,skip,skip,{white:{skill:'guard',actorId:2}});
 assert.equal(m.white.skill,0);assert.equal(m.white.surround,10);
 assert.deepEqual(s.lastSettlement.surrounds.map(a=>a.award),[6,4,0]);assert.equal(play(s).white.surround,0);
});

const J=require('../campaign.js');
function campaign(art='guard') {
 const s=R.createState({gameId:'solo'}),p=J.empty();
 p.seals.fill(1);p.art=art;J.setup(s,p,3);return s;
}
test('nine gates are sequential, optional seals and clear rewards cannot be farmed',()=>{
 const p=J.empty(),s=R.createState({gameId:'first'});
 assert.throws(()=>J.setup(s,p,2));
 J.setup(s,p,1);
 assert.equal(s.units.length,2);
 play(s,deploy(0,1));assert.ok(J.goalMet(s));
 while(!s.done)play(s);
 assert.equal(s.round,6);assert.equal(s.result.winner,'white');
 assert.equal(J.award(p,s),3);J.award(p,s);assert.equal(J.points(p),1);
 assert.deepEqual(J.parse(JSON.stringify(p)),p);
 for(const patch of [{version:2},{trained:['spear','spear']},{trained:['spear','general']},{seals:[1,0,1,0,0,0,0,0,0]},{art:'heal'},{skin:1},{title:1}]){
   assert.throws(()=>J.parse(JSON.stringify({...p,...patch})));
 }
 for(const stage of J.stages){
   const match=R.createState({profile:stage.profile});
   J.setup(match,p,stage.id);assert.equal(R.settingsFor(match).roundLimit,stage.limit);
   assert.equal(match.aiDifficulty,stage.difficulty);assert.ok(J.validLoadout(match));
   p.seals[stage.id-1]=1;
 }
 assert.equal(J.points(p),2);
});
test('training is scoped to white in solo campaign only and survives a decision snapshot',async()=>{
 const s=R.createState({gameId:'skills'}),p=J.empty();p.seals[0]=1;p.trained=['shield'];
 J.setup(s,p,2);assert.equal(s.units[0].hp,15);assert.equal(s.units[3].hp,14);
 assert.equal(R.maxHp(R.decisionSnapshot(s).units[0]),15);
 assert.equal(R.maxHp(add(board(),'white',0,0)),14);
 const o=R.createState({mode:'online',gameId:'net'});
 assert.throws(()=>J.setup(o,p,2));
 R.addUnit(o,'white','shield',0,0);
 const {validPublicState}=await import('../online.mjs');
 const snap=R.publicSnapshot(o),config=R.settingsFor(o);
 assert.ok(validPublicState(snap,config));
 assert.equal(validPublicState({...snap,campaign:s.campaign},config),false);
 snap.units[0].trained=true;assert.equal(validPublicState(snap,config),false);
 assert.equal(R.canUseSkill(o,'white',{skill:'guard',actorId:1,art:true}),false);
});
test('guard art protects adjacent old allies once and never extends to a fresh piece',()=>{
 function guard(art){
  const s=campaign();add(s,'white',3,3);add(s,'white',2,3);
  for(const x of [2,3,4])add(s,'black',x,4,10,'spear');
  const cost=play(s,deploy(4,3),skip,{white:{skill:'guard',actorId:1,art}}).white.skill;
  assert.equal(Math.abs(cost),4);
  return s;
 }
 const base=guard(false),boost=guard(true);
 assert.equal(boost.units[1].hp,base.units[1].hp+1);
 assert.equal(boost.units.at(-1).hp,base.units.at(-1).hp);
 assert.equal(boost.campaign.used,true);
 assert.equal(R.canUseSkill(boost,'white',{skill:'guard',actorId:1,art:true}),false);
});
test('charge art is free and unspent on multiple targets, active on one. Heal respects cap',()=>{
 for(const multiple of [true,false]){
  const s=campaign('charge');
  add(s,'white',3,3,10,'spear');add(s,'black',3,4);if(multiple)add(s,'black',3,2);
  const item=play(s,skip,skip,{white:{skill:'charge',actorId:1,art:true}}).white;
  assert.equal(Math.abs(item.skill),multiple?0:5);assert.equal(s.campaign.used,!multiple);
  if(!multiple)assert.equal(s.units[1].hp,6);
 }
 for(const hp of [4,12]){
  const s=campaign('heal');add(s,'white',3,3,16,'general');const t=add(s,'white',3,4,hp);
  play(s,skip,skip,{white:{skill:'heal',actorId:1,targetId:2,art:true}});
  assert.equal(t.hp,Math.min(14,hp+6));assert.equal(s.campaign.used,true);
 }
});
test('replay from empty board reaches 100:8 with positive opposing morale',()=>{
 const f=require('./fixtures/formation-100-v0.1.20.json'),s=R.createState(f);
 s.rulesVersion=f.version;delete s.linkAnchor;
 assert.equal(f.version,R.settingsFor(s).networkVersion);assert.equal(f.profile,s.profile);
 for(const {dice,moves,morale} of f.rounds){
   assert.ok(R.setRoundWeather(s,dice).ok);
   play(s,moves.white.move,moves.black.move,{white:moves.white.skill,black:moves.black.skill});
   assert.deepEqual([s.morale.white,s.morale.black],morale);
 }
 assert.equal(s.result.winner,'white');assert.equal(s.round,16);assert.deepEqual(s.morale,{white:100,black:8});
});
