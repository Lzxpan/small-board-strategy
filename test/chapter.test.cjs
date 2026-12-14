'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../rules'),J=require('../campaign');
const skip={kind:'skip'},drop=(x,y,unitType='shield')=>({kind:'deploy',x,y,unitType});
function start(id=1,trial=false){
 const book=J.empty(),s=R.createState({gameId:'training-'+id});
 book.seals.fill(1,0,id-1);
 J.setup(s,book,id,trial);
 return {s,book};
}
function play(s,white=skip,black=skip){
 for(const side of s.order)assert.ok(R.applyTurn(s,side,{white,black}[side],{actionId:s.round+side}).ok);
 assert.ok(R.resolveRound(s,{}).ok);
}
test('A2 shields survive a B2 general with one shared point, but earn no rescue',()=>{
 const {book,s}=start();
 play(s,drop(0,1),drop(1,1,'general'));
 assert.deepEqual(s.morale,{white:50,black:55});
 const info=J.firstLesson(s);
 assert.equal(info.held,true);
 assert.deepEqual(info.air,['A3']);
 assert.equal(info.blocker,'B2 將');
 assert.equal(info.rescue,0);
 assert.equal(J.award(book,s),0);
 while(!s.done)play(s);
 assert.deepEqual(J.firstLesson(s),info);
 assert.equal(s.result.winner,'black');
 const snapshot=JSON.stringify(s);
 assert.equal(J.award(book,s),1);
 assert.equal(J.award(book,s),1);
 assert.equal(J.points(book),1);
 assert.equal(JSON.stringify(s),snapshot);
 assert.equal(J.clears(book),1);
 const old=R.copyState(s);delete old.campaign.mission;
 assert.ok(J.validLoadout(old));assert.equal(J.award(J.empty(),old),0);
});
test('real rescue on a quiet turn and on another-file reply, no free pass for ignoring A2',()=>{
 for(const black of [skip,drop(5,5)]){
   const {s,book}=start();play(s,drop(0,1),black);
   assert.deepEqual(J.firstLesson(s),{held:true,air:['A3','B2'],rescue:5,blocker:null});
   while(!s.done)play(s);
   assert.equal(J.award(book,s),3);
 }
 const {s,book}=start();while(!s.done)play(s);
 assert.equal(J.firstLesson(s),null);assert.equal(J.award(book,s),0);
});

const fixture=require('./fixtures/gate3-defense-v0.1.25.json');
function gate(){
 const {book}=start(3);
 book.trained=fixture.trained;
 const s=R.createState({gameId:fixture.gameId});
  // Archived score sheet predates the same-chain rule.
  s.rulesVersion='fc-rules-8';delete s.linkAnchor;
 J.setup(s,book,3);
 for(const row of fixture.rows){
   for(const side of s.order)assert.ok(R.applyTurn(s,side,row[side].move,{actionId:s.round+side}).ok);
   assert.ok(R.resolveRound(s,{white:row.white.skill,black:row.black.skill}).ok);
   assert.deepEqual(s.morale,row.morale);
 }
 return {s,book};
}
test('a 16-round defense opens the next gate while the duel, HP and earned medals stay intact',()=>{
 const {s,book}=gate();
 assert.deepEqual(s.morale,{white:23,black:53});assert.equal(J.linkRounds(s),6);
 assert.equal(R.resultPresentation(s).winner,'black');
 const original=JSON.stringify(s);
 const tip=J.retryTip(s);
 assert.equal(tip.round,8);assert.equal(tip.coord,'E2');assert.match(tip.text,/架盾.*4.*1 HP/);
 assert.equal(J.award(book,s),1);
 assert.equal(J.clears(book),3);assert.equal(J.parse(JSON.stringify(book)).seals[2],1);
 assert.equal(JSON.stringify(s),original);
 book.seals[2]=7;J.award(book,s);assert.equal(book.seals[2],7);
 delete s.campaign.mission;
 assert.ok(J.validLoadout(s));assert.equal(J.award(book,s),0);
 assert.equal(J.retryTip(s),null);
});
test('guardrails for the defense objective: count rounds only, thresholds, zero, 100 and save isolation',()=>{
 const {s,book}=gate();
 const sixth=s.roundHistory.filter(r=>r.morale.white.link||r.morale.white.rescue)[5];
 s.morale.white=20;assert.ok(J.missionMet(s));
 s.morale.white=19;assert.ok(!J.missionMet(s));
 s.morale.white=0;assert.ok(!J.missionMet(s));
 s.morale.white=23;s.morale.black=100;assert.ok(!J.missionMet(s));s.morale.black=53;
 sixth.morale.white.link=sixth.morale.white.rescue=0;
 assert.equal(J.linkRounds(s),5);assert.equal(J.award(book,s),0);
 sixth.morale.white.rescue=5;assert.ok(J.missionMet(s));
 sixth.morale.white.link=2;assert.equal(J.linkRounds(s),6);
 s.roundHistory[0].round=2;assert.equal(J.award(book,s),0);
 s.campaign.mission=99;assert.ok(!J.validLoadout(s));
 for(const trial of [false,true]){
   const {s}=start(3,trial);
   s.campaign.limit=24;assert.ok(J.validLoadout(s));assert.ok(!J.hasMission(s));
 }
 for(const id of [2,4,5,6,7,8,9]){
   const book=J.empty();book.seals.fill(1,0,id-1);
   const s=R.createState({profile:J.stages[id-1].profile});J.setup(s,book,id);
   assert.ok(!J.hasMission(s));
 }
 assert.ok(!J.hasMission(R.createState()));assert.ok(!J.hasMission(R.createState({mode:'online'})));
});
