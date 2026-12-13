'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../rules'),J=require('../campaign');
const skip={kind:'skip'}, place=(x,y,unitType)=>({kind:'deploy',x,y,unitType});
const c5=place(2,4,'spear'), d6=place(3,5,'shield');
function gate(n,trial=false) {
  const s=R.createState({gameId:'fixture-'+n}),book=J.empty();
  if(!trial)book.seals.fill(1,0,n-1);
  J.setup(s,book,n,trial);
  return {s,book};
}
function waitRound(s) {
  for(const side of s.order)assert.ok(R.applyTurn(s,side,skip,{actionId:s.round+'-'+side}).ok);
  assert.ok(R.resolveRound(s,{}).ok);
}
test('gate 2 C5 and D6: UI estimates and legal counterfactuals differ',()=>{
  const {s}=gate(2);
  for(const [move,deployHp,foeHp] of [[c5,7,0],[d6,13,3]]){
    const p=R.analyzeTurnPreview(s,'white',move);
    assert.equal(p.units.find(u=>u.id===p.deployedId).expectedHp,deployHp);
    assert.equal(p.units.find(u=>u.coord==='D5').expectedHp,foeHp);
    for(const useSkill of [true,false]){
      const end=R.projectMove(R.projectMove(s,'white',move),'black',place(1,4,'general'));
      assert.ok(R.resolveRound(end,{black:useSkill?{skill:'charge',actorId:3}:null}).ok);
      assert.equal(R.unitById(end,p.deployedId).hp,move===c5?0:useSkill?12:13);
      assert.equal(R.unitById(end,3).hp,3);
    }
  }
});
test('solo warning returns only friendly IDs, has no side effects or AI randomness',()=>{
  const {s}=gate(2), before=JSON.stringify(s);
  const p=R.analyzeTurnPreview(s,'white',c5);
  assert.deepEqual(R.lethalReplies(s,'white',c5,null),{ids:[p.deployedId],together:1});
  assert.deepEqual(R.lethalReplies(s,'white',d6,null),{ids:[],together:0});
  assert.equal(before,JSON.stringify(s));
  assert.equal(R.lethalReplies({...s,matchMode:'online'},'white',c5),null);
});
test('one reply can kill both, or only one of two potential casualties',()=>{
  for(const gap of [2,4]){
    const s=R.createState({round:4});
    for(const x of [1,1+gap])R.addUnit(s,'white','spear',x,3,{hp:1});
    assert.deepEqual(R.lethalReplies(s,'white',skip),{ids:[1,2],together:gap===2?2:1});
  }
});
test('when second only legal skills matter. Guard, costs, death in base and withdrawal apply',()=>{
  const state=R.createState({first:'black',round:4});
  R.addUnit(state,'white','shield',3,4,{hp:5});
  R.addUnit(state,'black','spear',3,3);
  R.addUnit(state,'white','general',0,0,{hp:1});
  const s=R.projectMove(state,'black',skip);
  assert.deepEqual(R.lethalReplies(s,'white',skip).ids,[1]);
  assert.deepEqual(R.lethalReplies(s,'white',skip,{skill:'guard',actorId:1}).ids,[]);
  assert.deepEqual(R.lethalReplies(s,'white',{kind:'withdraw',unitId:3}).ids,[1]);
  s.morale.black=5;
  assert.deepEqual(R.lethalReplies(s,'white',skip).ids,[]);
  s.morale.black=50;s.units[0].hp=1;
  assert.deepEqual(R.lethalReplies(s,'white',skip).ids,[]);
});
test('redeployed general remains a new piece and is at risk',()=>{
  const s=R.createState({round:4});
  R.addUnit(s,'white','general',-1,-1,{hp:1,inReserve:true});
  const move={...place(3,3,'general'),unitId:1};
  assert.equal(R.analyzeTurnPreview(s,'white',move).deployedId,1);
  assert.deepEqual(R.lethalReplies(s,'white',move),{ids:[1],together:1});
});
test('only fresh gate 3 shortens. It awards once, including after refresh',()=>{
  assert.deepEqual(J.stages.map(s=>s.limit),[6,8,16,6,8,24,6,8,24]);
  const {s,book}=gate(3);s.morale.white++;
  for(let i=0;i<16;i++)waitRound(s);
  assert.equal(R.resultPresentation(s).winner,'white');assert.equal(s.roundHistory.length,16);
  assert.equal(J.award(book,s),1);assert.equal(J.award(book,R.copyState(s)),1);
  assert.equal(J.clears(book),3);assert.equal(J.arts.charge.at,3);
  assert.equal(R.settingsFor(R.createState()).roundLimit,24);
  assert.equal(R.settingsFor({...s,matchMode:'online'}).roundLimit,24);
});
test('legacy 24-round gate 3 and explicit trial have different award policies',()=>{
  for(const trial of [false,true]){
    const {s,book}=gate(3,trial),before=JSON.stringify(book);
    if(!trial)s.campaign.limit=24; // v0.1.20 saved record, no trial flag
    assert.equal(s.campaign.limit,24);s.morale.white++;
    for(let i=1;i<=24;i++){
      waitRound(s);assert.equal(s.done,i===24);
      assert.ok(J.validLoadout(s));
    }
    assert.equal(R.resultPresentation(s).winner,'white');
    assert.equal(J.award(book,s),trial?0:1);
    if(trial)assert.equal(JSON.stringify(book),before);
  }
  const {s}=gate(2);s.campaign.limit=16;
  assert.equal(J.validLoadout(s),false);
  assert.throws(()=>J.setup(R.createState(),J.empty(),2,true));
});
test('exhaustive warning matches full simultaneous settlement with weather and an allied skill',()=>{
  const s=R.createState({round:7,profile:'TianShi-D5',gameId:'forecast-crosscheck'});
  assert.ok(R.setRoundWeather(s,{white:[2,3],black:[4,6]}).ok);
  R.addUnit(s,'white','general',2,2,{hp:5,enteredRound:1});
  R.addUnit(s,'white','shield',2,3,{hp:6,enteredRound:1});
  R.addUnit(s,'black','spear',2,4,{enteredRound:1});
  R.addUnit(s,'black','shield',3,3,{hp:5,enteredRound:1});
  const move=place(1,3,'spear'),own={skill:'heal',actorId:1,targetId:2};
  const exposed=R.analyzeTurnPreview(s,'white',move,own).units.filter(u=>u.owner==='white'&&u.expectedHp>0);
  const flags=new Set(),after=R.projectMove(s,'white',move);
  let together=0;
  for(const reply of R.listLegalMoves(after,'black')){
    const v=R.projectMove(after,'black',reply);
    for(const black of R.listSkillChoices(v,'black')){
      const end=R.copyState(v);
      assert.ok(R.resolveRound(end,{white:own,black}).ok);
      const dead=exposed.filter(u=>!R.unitById(end,u.id).alive);
      for(const u of dead)flags.add(u.id);
      together=Math.max(together,dead.length);
    }
  }
  assert.ok(together>0);
  assert.deepEqual(R.lethalReplies(s,'white',move,own),{ids:exposed.map(u=>u.id).filter(id=>flags.has(id)),together});
});
