'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),R=require('../rules.js');
function boxed(hp,blackMorale,whiteMorale,majority='white'){
 const s=R.createState({round:24,first:'white',morale:{white:whiteMorale,black:blackMorale},gameId:'terminal-fixture'});
 for(let y=0;y<7;y++)for(let x=0;x<7;x++)R.addUnit(s,x===3&&y===3?'black':majority,'shield',x,y,{hp:x===3&&y===3?hp:14,scoredBy:{white:true,black:true},enteredRound:x===3&&y===3?0:24});
 assert.equal(R.applyTurn(s,'white',{kind:'skip'},{actionId:'white-fixed'}).ok,true);return s;
}
function candidates(s){const result=[];for(const move of R.listLegalMoves(s,'black')){const p=R.projectMove(s,'black',move);for(const skill of R.listSkillChoices(p,'black')){const q=R.copyState(p);assert.equal(R.resolveRound(q,{black:skill,white:null}).ok,true);result.push({move,skill,winner:q.result.winner,rank:q.result.winner==='black'?1:q.result.winner==='white'?-1:0,state:q});}}return result;}
function verifyChosen(s){const all=candidates(s),best=Math.max(...all.map(x=>x.rank)),choice=R.chooseAiTurn(s,'black',()=>0.5,{moveLimit:1,skillLimit:1});const found=all.find(x=>JSON.stringify(x.move)===JSON.stringify(choice.move)&&JSON.stringify(x.skill)===JSON.stringify(choice.skill));assert.ok(found);assert.equal(found.rank,best,'actual chooser must retain a winning move/skill before pruning');return{all,choice,found};}
test('round 24 official victory outranks material: guard cost turns a win into a loss',()=>{const s=boxed(14,41,40),{all,choice}=verifyChosen(s);assert.equal(all.find(x=>!x.skill).winner,'black');assert.equal(all.find(x=>x.skill?.skill==='guard').winner,'white');assert.equal(choice.skill,null);assert.ok(choice.value>0,'official winner must not retain a negative material score');});
test('round 24 exhaustive own actions retain guard that saves a piece and turns loss into victory',()=>{const s=boxed(11,41,36),{all,choice}=verifyChosen(s);assert.equal(all.find(x=>!x.skill).winner,'white');assert.equal(all.find(x=>x.skill?.skill==='guard').winner,'black');assert.equal(choice.skill?.skill,'guard');assert.ok(choice.value>0);});
test('large surviving army cannot make an official round 24 loss score positive',()=>{const s=boxed(14,40,41,'black'),choice=R.chooseAiTurn(s,'black',()=>0.5);const p=R.projectMove(s,'black',choice.move);R.resolveRound(p,{black:choice.skill,white:null});assert.equal(p.result.winner,'white');assert.ok(choice.value<0);});
test('official HP adjudication includes living reserve general, and exact HP tie is a draw',()=>{for(const [hp,winner]of [[7,'black'],[6,null],[5,'white']]){const s=R.createState({round:24,gameId:'hp-tie'});R.addUnit(s,'white','shield',0,0,{hp:6});const g=R.addUnit(s,'black','general',6,6,{hp});g.inReserve=true;g.x=-1;g.y=-1;s.reserve.black=[g.id];for(const side of s.order)R.applyTurn(s,side,{kind:'skip'},{actionId:side});R.resolveRound(s);assert.equal(s.result.winner,winner);if(R.scorePosition)assert.equal(Math.sign(R.scorePosition(s,'black')),winner===null?0:winner==='black'?1:-1);}});
test('small exhaustive final board retains the winning C3 placement instead of losing C4',()=>{
 const s=R.createState({round:24,first:'white',morale:{white:40,black:41},gameId:'two-empty-final'});
 for(let y=0;y<7;y++)for(let x=0;x<7;x++){if(x===2&&(y===2||y===3))continue;R.addUnit(s,x===3&&y===3?'black':'white','shield',x,y,{hp:x===3&&y===3?11:14,enteredRound:x===3&&y===3?1:24,scoredBy:{white:true,black:true}});}
 R.applyTurn(s,'white',{kind:'skip'},{actionId:'fixed-white'});const {all,choice}=verifyChosen(s);
 assert.equal(all.filter(x=>x.move.kind==='deploy'&&x.move.y===2&&!x.skill&&x.move.unitType!=='spear').every(x=>x.winner==='black'),true);
 assert.equal(all.filter(x=>x.move.kind==='deploy'&&x.move.y===3&&!x.skill).every(x=>x.winner==='white'),true);
 assert.deepEqual([choice.move.x,choice.move.y],[2,2]);assert.equal(choice.coverage,'all-own-actions-and-enemy-skills');
 assert.equal(R.listSkillChoices(s,'white').length,1,'all opponent pieces are current-round entrants, so null is the entire legal response set');
});
