'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const R=require('../rules.js');
const deploy=(type,x,y)=>({kind:'deploy',unitType:type,x,y});
const canonical=s=>s.units.map(u=>({owner:u.owner,type:u.type,x:u.x,y:u.y,hp:u.hp,alive:u.alive,level:u.level,experience:u.experience}))
 .sort((a,b)=>a.owner.localeCompare(b.owner)||a.y-b.y||a.x-b.x);
const finish=(s,moves)=>{for(const side of s.order)assert.ok(R.applyTurn(s,side,moves[side],{actionId:`${s.round}-${side}`}).ok);assert.ok(R.resolveRound(s).ok);};

test('all nine adjacent opening matchups resolve identically when action order alone is exchanged',()=>{
 for(const white of ['general','shield','spear'])for(const black of ['general','shield','spear']){
  const outcomes=['white','black'].map(first=>{const s=R.createState({first});finish(s,{white:deploy(white,3,3),black:deploy(black,3,4)});return {board:canonical(s),morale:s.morale};});
  assert.deepEqual(outcomes[0],outcomes[1],`${white}/${black}: simultaneous damage must not give the first mover an extra strike`);
 }
});

test('colour exchange with the first mover preserves the combat and morale result',()=>{
 const a=R.createState({round:6,first:'white'}),b=R.createState({round:6,first:'black'});
 const units=[['white','general',1,3,16],['white','spear',2,3,1],['white','spear',4,3,3],['black','spear',3,3,10],['black','shield',3,2,14]];
 for(const [side,type,x,y,hp]of units){R.addUnit(a,side,type,x,y,{hp});R.addUnit(b,R.other(side),type,x,y,{hp});}
 for(const s of [a,b])for(const side of s.order)assert.ok(R.applyTurn(s,side,{kind:'skip'},{actionId:`6-${side}`}).ok);
 const cast={skill:'heal',actorId:1,targetId:2};
 assert.ok(R.resolveRound(a,{white:cast}).ok);assert.ok(R.resolveRound(b,{black:cast}).ok);
 const exchanged=R.copyState(b);for(const u of exchanged.units)u.owner=R.other(u.owner);
 assert.deepEqual(canonical(a),canonical(exchanged));
 assert.deepEqual(a.morale,{white:b.morale.black,black:b.morale.white});
});

test('24 rounds give each side twelve first moves and exactly one action per round',()=>{
 const s=R.createState(),firstCounts={white:0,black:0},actions={white:0,black:0};
 while(!s.done){firstCounts[s.first]++;for(const side of s.order){actions[side]++;assert.ok(R.applyTurn(s,side,{kind:'skip'},{actionId:`${s.round}-${side}`}).ok);}assert.ok(R.resolveRound(s).ok);}
 assert.deepEqual(firstCounts,{white:12,black:12});assert.deepEqual(actions,{white:24,black:24});
 assert.equal(s.round,24);assert.equal(s.result.winner,null);
});
