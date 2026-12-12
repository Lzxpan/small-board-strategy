'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../rules.js');
// Preserve the original one-round defensive contract. Deeper rollouts may
// deliberately exchange a minion, so they get a separate survival test.
const budget={moveLimit:3,skillLimit:2,replyLimit:2,replySkillLimit:2,roundDepth:1};
function finish(s,moves){for(const side of s.order)assert.ok(R.applyTurn(s,side,moves[side],{actionId:s.round+'-'+side}).ok);assert.ok(R.resolveRound(s).ok);}
test('one-round AI chooses the durable A2 shield counter rather than overvaluing a surrounded spear',()=>{
 const s=R.createState({profile:'A'});finish(s,{white:{kind:'deploy',unitType:'general',x:0,y:0},black:{kind:'deploy',unitType:'general',x:1,y:0}});
 const choice=R.chooseAiTurn(s,'black',()=>0.5,budget);
 assert.deepEqual(choice.move,{kind:'deploy',unitType:'shield',x:0,y:1});
});
test('one-round AI keeps the defensive shield alternative instead of paying to withdraw an 11HP general',()=>{
 const s=R.createState();
 finish(s,{white:{kind:'deploy',unitType:'spear',x:3,y:3},black:{kind:'deploy',unitType:'spear',x:4,y:3}});
 finish(s,{black:{kind:'deploy',unitType:'general',x:3,y:2},white:{kind:'deploy',unitType:'general',x:4,y:2}});
 const choice=R.chooseAiTurn(s,'white',()=>0.5,budget);
 assert.equal(choice.move.kind,'deploy');assert.equal(choice.move.unitType,'shield');
 assert.equal(Math.abs(choice.move.x-3)+Math.abs(choice.move.y-2),1,'force the enemy general to split attacks, rather than just stand beside our own general');
 const after=R.projectMove(s,'white',choice.move);
 for(const response of R.listLegalMoves(after,'black')){
  const next=R.projectMove(after,'black',response);
  for(const skill of R.listSkillChoices(next,'black')){
   const outcome=R.copyState(next);assert.ok(R.resolveRound(outcome,{white:choice.skill,black:skill}).ok);
   assert.ok(R.generalOf(outcome,'white').alive,'the defensive general survives every legal current-round response in this fixture');
   assert.equal(outcome.morale.white,48,'no withdrawal fee or morale compensation was needed');
  }
 }
});

test('fc-rules-8 changes the A1/B1 generals reply to the B2 link, same position and search budget',()=>{
 const s=R.createState();
 finish(s,{white:{kind:'deploy',unitType:'general',x:0,y:0},black:{kind:'deploy',unitType:'general',x:1,y:0}});
 const choice=R.chooseAiTurn(s,'black',()=>0.5,budget);
 assert.deepEqual(choice.move,{kind:'deploy',unitType:'shield',x:1,y:1});
 const preview=R.analyzeTurnPreview(s,'black',choice.move,choice.skill);
 assert.equal(preview.formation.black.link,2);
 finish(s,{black:choice.move,white:{kind:'skip'}});
 assert.equal(s.lastSettlement.morale.black.link,2);
 assert.equal(R.generalOf(s,'black').hp,12);
});
