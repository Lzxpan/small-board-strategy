'use strict';
const assert=require('node:assert/strict'),test=require('node:test');
const R=require('../rules'),J=require('../campaign');
test('new free games and previous saves resolve their own policy, never in a public snapshot',()=>{
 const state=R.createState();
 assert.equal(state.aiRevision,27);
 assert.equal(R.decisionSnapshot(state).aiRevision,27);
 assert.equal('aiRevision' in R.publicSnapshot(state),false);
 const previous=R.aiLevelsFor({aiRevision:26});
 assert.deepEqual(Object.values(previous).map(l=>l.mistakeRate),[.60,.35,.15,0]);
 assert.equal(R.aiLevelsFor({aiRevision:25}).standard.roundDepth,3);
 assert.equal(R.AI_LEVELS.hard,previous.hard);
 for(const stage of J.stages){
   const s=R.createState({profile:stage.profile}),book=J.empty();book.seals.fill(1);
   J.setup(s,book,stage.id);
   assert.equal(R.decisionSnapshot(s).aiRevision,26);
   assert.equal(R.aiLevelsFor(s),previous);
 }
});
test('nonterminal practice expands alternatives without modifying the published position',()=>{
 const state=R.createState({round:5,first:'black',gameId:'wings'});
 R.addUnit(state,'black','shield',3,4,{enteredRound:4});
 R.addUnit(state,'white','spear',3,3,{enteredRound:3});
 const before=JSON.stringify(state);
 const old=R.chooseAiTurn({...state,aiRevision:26},'black',()=>0,{difficulty:'novice'});
 const next=R.chooseAiTurn(state,'black',()=>0,{difficulty:'novice'});
 assert.ok(next.search.ownMoves>old.search.ownMoves);
 assert.equal(next.search.forecastNodes,0);
 assert.equal(JSON.stringify(state),before);
});

const shield=(x,y)=>({kind:'deploy',unitType:'shield',x,y});
const skip={kind:'skip'};
function play(s,white,black=skip){
  for(const side of s.order)assert.ok(R.applyTurn(s,side,{white,black}[side],{actionId:s.round+side,commitment:'sealed'}).ok);
  assert.ok(R.resolveRound(s,{}).ok);
  return s.lastSettlement.morale;
}
function front(mode='vs-ai'){
  const s=R.createState({gameId:'link',mode});
  play(s,shield(3,3),shield(3,4));
  return s;
}
test('same chain follows the paid ID through merges, both sides preview and settle independently',async()=>{
  const s=front('online');
  const original=play(s,shield(2,3),shield(2,4));
  assert.deepEqual([original.white.link,original.black.link],[2,2]);
  const {validPublicState}=await import('../online.mjs');
  const snap=R.publicSnapshot(s),before=JSON.stringify(snap);
  assert.equal(validPublicState(snap,R.CONFIG),true);
  assert.equal(validPublicState({...snap,linkAnchor:{white:null,black:null}},R.CONFIG),false);
  assert.equal(validPublicState({...snap,rulesVersion:'fc-rules-8'},R.CONFIG),false);
  const p=R.analyzeTurnPreview(snap,'white',shield(4,3));
  assert.equal(p.formation.white.link,1);
  assert.equal(p.formationEvents.find(e=>e.kind==='link').repeat,true);
  assert.equal(JSON.stringify(snap),before);
  const ledger=play(snap,shield(4,3),shield(4,4));
  assert.deepEqual([ledger.white.link,ledger.black.link],[1,1]);
  assert.equal(validPublicState(R.publicSnapshot(snap),R.CONFIG),true);
  assert.notEqual(snap.linkAnchor.white,s.linkAnchor.white);
});
test('a break, different chain, rescue or capped award cannot create a repeat',()=>{
  const s=front();
  play(s,shield(2,3));
  play(s,skip);
  assert.equal(s.linkAnchor.white,null);
  assert.equal(play(s,shield(4,3)).white.link,2);
  const other=front();
  R.addUnit(other,'white','shield',0,0);
  R.addUnit(other,'black','shield',1,0);
  R.addUnit(other,'white','shield',5,1);
  R.addUnit(other,'black','shield',5,0);
  play(other,shield(2,3));
  const branch=R.copyState(other);
  assert.equal(play(other,shield(6,1)).white.link,2);
  const rescue=play(branch,shield(0,1)).white;
  assert.equal(rescue.rescue,5);assert.equal(rescue.link,0);
  assert.equal(branch.linkAnchor.white,null);
  const capped=front();
  for(const x of [0,6]){
    R.addUnit(capped,'black','shield',x,0);
    R.addUnit(capped,'white','shield',x,1);
    R.addUnit(capped,'white','shield',x?5:1,0);
  }
  const m=play(capped,shield(2,3));
  assert.equal(m.white.surround,10);assert.equal(m.white.link,0);
  assert.equal(capped.linkAnchor.white,null);
});
test('a v26 solo save keeps +2 per link, old rooms cannot take a turn',()=>{
  const s=front();s.rulesVersion='fc-rules-8';s.aiRevision=26;delete s.linkAnchor;
  assert.equal(play(s,shield(2,3)).white.link,2);
  assert.equal(play(s,shield(4,3)).white.link,2);
  assert.equal('linkAnchor' in R.publicSnapshot(s),false);
  assert.equal(R.applyTurn(R.publicSnapshot(s),s.order[0],skip,{actionId:'late'}).ok,false);
});
test('eligible random draws cannot select an immediate defeat when survival is available',()=>{
  const s=R.createState({round:6,first:'white',morale:{white:50,black:8}});
  R.addUnit(s,'white','shield',3,3);
  R.addUnit(s,'black','spear',3,4,{hp:5});
  R.addUnit(s,'black','general',6,6);
  R.applyTurn(s,'white',skip,{actionId:'white'});
  for(const difficulty of Object.keys(R.AI_LEVELS))for(const roll of [0,.99]){
    const work=R.copyState(s),t=R.chooseAiTurn(work,'black',()=>roll,{difficulty});
    assert.ok(R.applyTurn(work,'black',t.move,{actionId:'black'}).ok);
    assert.ok(R.resolveRound(work,{black:t.skill}).ok);
    assert.ok(work.morale.black>0);
  }
});
