'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const R=require('../rules'),C=require('../chronicle');
const {gate,games,comeback}=require('./fixtures/chronicle.cjs');

for(const [key,f] of Object.entries(games))test('Full round log '+key+' survives the transport cap',()=>{
  const s=gate(key), snapshot=structuredClone(s), report=C.build(s);
  assert.ok(s.done && report.result);
  if(key==='3-24') {
    assert.equal(s.log.length,80);
    assert.match(s.log.at(-1),/^第 19 輪/);
    assert.equal(report.trial,true);
  }
  assert.deepEqual(report.rounds.map(r=>r.round),f.steps.map((_,i)=>i+1));
  assert.deepEqual(report.rounds.map(r=>r.ledger.at(-1).slice(1)),f.steps.map(r=>r.score));
  assert.equal(C.plain(report).split('\n').filter(t=>/^第 \d+ 輪　/.test(t)).length,f.steps.length);
  assert.equal(C.plain(report),C.plain(C.build({...s,log:[]})));
  assert.deepEqual(s,snapshot);
});
test('Public reversal R24 retains damage before clamp, shifts lead by 8',()=>{
  const s=comeback(),report=C.build(s),r=report.rounds[0];
  assert.equal(r.lead.delta,8);
  assert.equal(r.lead.flip,true);
  assert.deepEqual(r.ledger,[['起始',34,39],['連氣','+2','+2'],['擊殺','+3','0'],['陣亡','0','−5'],['最終',39,36]]);
  assert.equal(report.result.title,'白方獲勝');
  assert.deepEqual(Object.fromEntries(s.lastSettlement.hp.filter(u=>u.before!==u.after).map(u=>[u.coord,[u.before,u.after]])),
    {C3:[14,9],A1:[14,13],B3:[5,1],B1:[13,8],B2:[3,0],F1:[6,5],C2:[4,3],G1:[8,7]});
  assert.match(C.plain(report),/B2 盾兵.*傷害 6，實扣 3/);
  assert.match(r.actions[0],/黑方天時 6＋2＝8/);
  delete s.roundHistory[0].hp.find(u=>u.coord==='B2').damage;
  assert.doesNotMatch(C.plain(C.build(s)),/傷害 6/);
});
test('Reports never dump a room, commitments, pending skills, chat, proof or private logs',()=>{
  const s=R.createState({mode:'online',gameId:'SECRET_GAME',profile:'TianShi-D5'});
  R.setRoundWeather(s,{white:[4,3],black:[5,1]});
  assert.ok(R.applyTurn(s,'white',{kind:'deploy',unitType:'spear',x:3,y:3},{actionId:'SECRET_ACTION',commitment:'SECRET_COMMIT'}).ok);
  s.chat='SECRET_CHAT';s.log.push('SECRET_LOG');s.skill='SECRET_SKILL';
  s.weather.proof={secret:'SECRET_PROOF'};
  const report=C.build(s);
  assert.equal(report.result,null);
  assert.match(C.plain(report),/D4/);
  assert.doesNotMatch(JSON.stringify(report),/SECRET|不放技能|突刺/);
});
test('Settled heal and untriggered skills have explicit costs',()=>{
  const s=R.createState({round:2});
  const g=R.addUnit(s,'white','general',3,2,{enteredRound:1});
  const target=R.addUnit(s,'white','spear',3,3,{hp:9,enteredRound:1});
  const b=R.addUnit(s,'black','shield',0,0,{enteredRound:1});
  for(const side of s.order)assert.ok(R.applyTurn(s,side,{kind:'skip'},{actionId:side}).ok);
  assert.ok(R.resolveRound(s,{white:{skill:'heal',actorId:g.id,targetId:target.id},black:{skill:'guard',actorId:b.id}}).ok);
  const log=C.plain(C.build(s));
  assert.match(log,/實補 1 HP，實扣 5/);
  assert.match(log,/架盾未發動，費 0/);
  assert.match(log,/技能　整隊救援 −5／0/);
});
test('A withdrawn general keeps the last public location even on a compact snapshot',()=>{
  const s=R.createState({gameId:'withdrawal'});
  for(const side of s.order)assert.ok(R.applyTurn(s,side,side==='white'?{kind:'deploy',unitType:'general',x:2,y:1}:{kind:'skip'},{actionId:side}).ok);
  assert.ok(R.resolveRound(s).ok);
  for(const side of s.order)assert.ok(R.applyTurn(s,side,side==='white'?{kind:'withdraw',unitId:1}:{kind:'skip'},{actionId:side+'2'}).ok);
  assert.ok(R.resolveRound(s).ok);
  const report=C.build(s);
  assert.match(C.plain(report),/撤回將軍 C2/);
  delete s.roundHistory[1].visual;
  assert.equal(C.plain(C.build(s)),C.plain(report));
  assert.equal(C.build(s).rounds[1].boards.reserveKnown,false);
});
