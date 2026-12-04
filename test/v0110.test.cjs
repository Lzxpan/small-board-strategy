'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../rules.js'),V019=require('./fixtures/v0.1.9/rules.cjs');
let id=0;
function settle(api,s,intents={}){for(const side of s.order)assert.ok(api.applyTurn(s,side,{kind:'skip'},{actionId:'v0110-'+(++id)}).ok);const out=api.resolveRound(s,intents);assert.ok(out.ok,out.reason);return out;}
test('formal shield and spear both cost 5 morale on death, with +3 kill reward',()=>{
 for(const type of ['shield','spear']){
  assert.equal(R.CONFIG.units[type].moraleOnDeath,5);
  assert.equal(R.CONFIG.units[type].moraleOnKill,3);
  const s=R.createState({round:6});R.addUnit(s,'white',type,3,3,{hp:1});R.addUnit(s,'black',type,3,4,{hp:1});
  const out=settle(R,s);assert.deepEqual(s.morale,{white:48,black:48});
  for(const side of s.order){assert.equal(out.moraleBreakdown[side].kills,3);assert.equal(out.moraleBreakdown[side].losses,-5);}
 }
});
test('immutable v0.1.9 rescue expectation 42:47 remains; new D5 baseline is 43:48',()=>{
 for(const [api,expected]of [[V019,{white:42,black:47}],[R,{white:43,black:48}]]){
  const s=api.createState({round:6}),g=api.addUnit(s,'white','general',1,3),a=api.addUnit(s,'white','spear',2,3,{hp:1});
  api.addUnit(s,'white','spear',4,3,{hp:3});api.addUnit(s,'black','spear',3,3);api.addUnit(s,'black','shield',3,2);
  const out=settle(api,s,{white:{skill:'heal',actorId:g.id,targetId:a.id}});
  assert.deepEqual(s.morale,expected);assert.equal(out.moraleBreakdown.white.skill,-5);
 }
});
test('round history retains all 24 settled rounds with disclosed moves and heal/combat HP, never pending secrets',()=>{
 const s=R.createState({mode:'online',gameId:'history'});
 s.privateDraft={skill:'DO-NOT-EXPORT',salt:'DO-NOT-EXPORT'};
 for(let n=1;n<=24;n++){
  settle(R,s);assert.equal(s.roundHistory.length,n);
  assert.equal(s.roundHistory.at(-1).round,n);
  assert.deepEqual(s.roundHistory.at(-1).moves,{white:{kind:'skip'},black:{kind:'skip'}});
 }
 assert.equal(s.done,true);assert.equal(s.round,24);
 const publicState=R.publicSnapshot(s);
 assert.equal(publicState.roundHistory.length,24);
 assert.doesNotMatch(JSON.stringify(publicState),/DO-NOT-EXPORT|privateDraft|salt/);
 assert.deepEqual(publicState.lastSettlement,publicState.roundHistory.at(-1));
});
test('history records actual healing before simultaneous damage without mutating its past entries',()=>{
 const s=R.createState({round:6}),g=R.addUnit(s,'white','general',1,3),a=R.addUnit(s,'white','spear',2,3,{hp:1});
 R.addUnit(s,'black','spear',3,3);settle(R,s,{white:{skill:'heal',actorId:g.id,targetId:a.id}});
 const entry=s.roundHistory[0].hp.find(u=>u.id===a.id);
 assert.equal(entry.before,1);assert.equal(entry.healed,5);
 const previous=JSON.stringify(s.roundHistory[0]);settle(R,s);assert.equal(JSON.stringify(s.roundHistory[0]),previous);
});
