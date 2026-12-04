'use strict';
// Rule-by-rule witnesses, not new human games or a proof of perfect-play balance.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const Current=require('../rules.js'),Old=require('../test/fixtures/v0.1.9/rules.cjs');
const output=process.argv[2]||'/tmp/fangcun-v0110/opening-counterplay.json';
const budget={moveLimit:3,skillLimit:2,replyLimit:2,replySkillLimit:2};
let action=0;
function deploy(R,s,side,type,x,y){assert.ok(R.applyTurn(s,side,{kind:'deploy',unitType:type,x,y},{actionId:'witness-'+(++action)}).ok);}
function finish(R,s,intents={}){assert.ok(R.resolveRound(s,intents).ok);}
function board(R,s){return s.units.map(u=>({id:u.id,owner:u.owner,type:u.type,cell:u.inReserve?'reserve':R.coord(u),hp:u.hp,alive:u.alive,experience:u.experience}));}
const orderWitness=[];
for(const first of ['white','black']){
 const s=Current.createState({first});for(const side of s.order)deploy(Current,s,side,side==='white'?'spear':'shield',3,side==='white'?3:4);finish(Current,s);
 const result=board(Current,s).sort((a,b)=>a.owner.localeCompare(b.owner));assert.deepEqual(result.map(u=>u.hp),[11,8]);orderWitness.push({first,board:result,morale:s.morale});
}
const reinforcement=[];
for(const [type,x,y]of [['shield',3,4],['spear',2,4]]){
 const s=Current.createState({round:4,first:'black'});Current.addUnit(s,'black','shield',3,3,{hp:10});Current.addUnit(s,'white','spear',2,3,{hp:10});
 deploy(Current,s,'black',type,x,y);deploy(Current,s,'white','spear',4,3);finish(Current,s);
 reinforcement.push({blackMove:{type,x,y},whiteMove:{type:'spear',x:4,y:3},board:board(Current,s),morale:s.morale,settlement:s.lastSettlement});
}
assert.deepEqual(reinforcement.map(x=>x.board[0].hp),[0,2]);
const counterplay=[];
for(const type of ['spear','shield']){
 const R=Old,s=R.createState({profile:'D5'});deploy(R,s,'white','general',0,0);deploy(R,s,'black','general',1,0);finish(R,s);
 deploy(R,s,'black',type,0,1);let intents={},moves={black:{kind:'deploy',unitType:type,x:0,y:1}},history=[];
 while(!s.done){const side=s.order[s.turnIndex],choice=R.chooseAiTurn(s,side,()=>.5,{...budget,style:side==='white'?'spearRush':'balanced'});
  assert.ok(R.applyTurn(s,side,choice.move,{actionId:'continuation-'+(++action)}).ok);moves[side]=choice.move;intents[side]=choice.skill;
  if(s.phase==='reveal'){const round=s.round;finish(R,s,intents);history.push({round,moves,intents,board:board(R,s),morale:{...s.morale},settlement:s.lastSettlement});moves={};intents={};}
 }
 counterplay.push({blackRound2:type,winner:s.result.winner,morale:s.morale,rounds:s.round,history});
}
assert.deepEqual(counterplay.map(x=>[x.winner,x.morale]),[['white',{white:47,black:0}],['black',{white:0,black:39}]]);
const report={kind:'Frozen old AI D5 continuation, controlled one-move intervention; not perfect-play proof or live browser play',budget,orderWitness,reinforcement,counterplay};
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(report,null,2));
console.log(JSON.stringify({output,firstOrderDamage:orderWitness.map(x=>[x.first,x.board.map(u=>u.hp)]),reinforcement:reinforcement.map(x=>({move:x.blackMove,blackShieldHp:x.board[0].hp,morale:x.morale})),counterplay:counterplay.map(({history,...x})=>x)},null,2));
