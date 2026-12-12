'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),R=require('../rules.js');
const F=require('./fixtures/decision-preview.cjs')(R);
const preview=f=>R.analyzeTurnPreview(f.state,f.side,f.move,f.skill||null);
const at=(p,coord)=>p.units.find(u=>u.coord===coord);
test('no-skill deployment preview matches ordinary 8/11 combat and is pure',()=>{
 const f=F.basic(),before=JSON.stringify(f.state),p=preview(f);
 assert.equal(at(p,'D4').expectedHp,8);assert.equal(at(p,'D5').expectedHp,11);
 for(let i=0;i<4;i++)assert.deepEqual(preview(f),p);
 assert.equal(JSON.stringify(f.state),before);
});
test('moving one square can split incoming attacks, with explicit source shares',()=>{
 const p=preview(F.split()),row=at(p,'A1');
 assert.equal(row.damageBefore,3);assert.equal(row.damage,1);assert.equal(row.expectedHp,13);
 assert.deepEqual(row.sources.map(x=>[x.coord,x.share]),[['B1',3]]);
});
test('focus fire lists each source, total flank bonus and one defense deduction',()=>{
 const row=at(preview(F.focus()),'D4');
 assert.equal(row.sources.length,2);assert.equal(row.incoming,14);assert.equal(row.flankBonus,2);
 assert.equal(row.defense,3);assert.equal(row.damage,11);assert.equal(row.expectedHp,0);
});
test('last liberty previews surviving surround, death exclusion, prior score and cap',()=>{
 const live=preview(F.corner());assert.equal(at(live,'A1').liberties.length,0);assert.equal(at(live,'A1').surround.award,6);
 const dead=at(preview(F.corner(1)),'A1');assert.equal(dead.expectedHp,0);assert.equal(dead.surround.reason,'predicted-death');assert.equal(dead.surround.award,0);
 assert.equal(at(preview(F.corner(14,true)),'A1').surround.reason,'already-scored');
 const capped=preview(F.cap());assert.equal(capped.surroundIncome.white,10);assert.equal(capped.units.filter(u=>u.surround?.reason==='cap').length,1);
 const untouched=R.analyzeTurnPreview(F.corner().state,'white',{kind:'skip'});assert.deepEqual(at(untouched,'A1').liberties.map(x=>x.coord),['B1']);
});
test('heal-first preview and all attack remainders match actual resolution',()=>{
 const f=F.heal(),p=preview(f);assert.equal(at(p,'C4').healing,4);assert.equal(at(p,'C4').expectedHp,3);assert.equal(at(p,'E4').expectedHp,0);
 const s=R.copyState(f.state);for(const side of s.order)assert.ok(R.applyTurn(s,side,{kind:'skip'},{actionId:'heal-'+side}).ok);
 assert.ok(R.resolveRound(s,{white:f.skill}).ok);
 for(const row of p.units)assert.equal(row.expectedHp,R.unitById(s,row.id).hp);
});
test('own skill fee correctly crosses 75 and honors guard, charge and cancellation',()=>{
 for(const morale of [75,79]){const p=preview(F.guard(morale));assert.equal(p.costs.white,4);assert.equal(p.moraleForAttack.white,morale-4);assert.equal(at(p,'D4').skillDefense,3);}
 const f=F.basic();assert.equal(preview({...f,skill:{skill:'charge',actorId:99}}).costs.white,0);
 const s=R.createState({round:6});const a=R.addUnit(s,'white','spear',3,3,{enteredRound:1});
 const q=R.analyzeTurnPreview(s,'white',{kind:'skip'},{skill:'charge',actorId:a.id});assert.equal(q.costs.white,0);
 R.addUnit(s,'black','shield',3,4,{enteredRound:1});const charged=R.analyzeTurnPreview(s,'white',{kind:'skip'},{skill:'charge',actorId:a.id});assert.equal(charged.costs.white,5);assert.equal(at(charged,'D5').expectedHp,8);
});
test('preview ignores undisclosed material and serializes only its public explanation',()=>{
 const f=F.basic();f.state.privateDraft={skill:'SECRET',salt:'SECRET'};
 const a=preview(f);f.state.privateDraft={skill:'OTHER',salt:'OTHER'};assert.deepEqual(preview(f),a);
 assert.doesNotMatch(JSON.stringify(a),/SECRET|OTHER|privateDraft|salt|commitment/);
});
test('all constructed preview branches match the real simultaneous settlement without changing the source',()=>{
 for(const f of [F.basic(),F.split(),F.focus(),F.heal(),F.guard(75),F.guard(79),F.corner(),F.corner(1),F.corner(14,true),F.cap()]){
  const before=JSON.stringify(f.state),p=preview(f),s=R.copyState(f.state);
  for(const side of s.order)assert.ok(R.applyTurn(s,side,side===f.side?f.move:{kind:'skip'},{actionId:'compare-'+side}).ok);
  const out=R.resolveRound(s,{[f.side]:f.skill||null});assert.ok(out.ok);
  for(const row of p.units){assert.equal(row.expectedHp,R.unitById(s,row.id).hp,row.coord);assert.equal(row.damage,out.combat.damage.get(row.id)||0);}
  for(const side of R.SIDES)assert.equal(p.surroundIncome[side],out.moraleBreakdown[side].surround);
  assert.equal(JSON.stringify(f.state),before);
 }
 const f=F.basic(),newId=preview(f).deployedId;
 assert.equal(preview({...f,skill:{skill:'charge',actorId:newId}}).costs.white,0,'new pieces still cannot cast');
});
test('terminal presentation validates winner, reason, ledger and 24-round HP tiebreak',()=>{
 for(const [white,black,winner]of [[22,0,'white'],[0,22,'black'],[0,0,null],[100,100,null],[100,0,'white']]){
  const s=R.createState({mode:'online',gameId:'terminal',round:17,morale:{white,black}});
  for(const side of s.order)assert.ok(R.applyTurn(s,side,{kind:'skip'},{actionId:side}).ok);R.resolveRound(s);
  assert.equal(R.resultPresentation(s).winner,winner);
  const wrong=R.copyState(s);wrong.result.winner=winner==='white'?'black':'white';assert.equal(R.resultPresentation(wrong),null);
  wrong.result=s.result;wrong.lastSettlement.morale.white.final++;assert.equal(R.resultPresentation(wrong),null);
 }
 const s=R.createState({mode:'online',gameId:'tie',round:24});R.addUnit(s,'white','general',-1,-1,{inReserve:true,hp:7});R.addUnit(s,'black','general',-1,-1,{inReserve:true,hp:6});
 for(const side of s.order)R.applyTurn(s,side,{kind:'skip'},{actionId:side});R.resolveRound(s);
 assert.equal(R.resultPresentation(s).winner,'white');assert.match(R.resultPresentation(s).reason,/活棋總 HP/);
});
