'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),R=require('../rules.js');
test('four search levels have distinct budgets and cannot change rules or mutate the public position',()=>{
 assert.deepEqual(Object.keys(R.AI_LEVELS),['novice','advanced','standard','hard']);
 assert.deepEqual(['moveLimit','replyLimit','skillLimit','replySkillLimit'].map(k=>R.AI_LEVELS.standard[k]),[7,4,4,3]);
 const s=R.createState({round:6,first:'black'});R.addUnit(s,'white','spear',3,3,{hp:8});R.addUnit(s,'black','shield',3,4,{hp:8});R.addUnit(s,'black','general',4,4,{hp:8});
 const before=JSON.stringify(s),rules=JSON.stringify(R.settingsFor(s)),counts=[];
 for(const difficulty of Object.keys(R.AI_LEVELS)){const turn=R.chooseAiTurn(s,'black',()=>0.37,{difficulty});assert.ok(R.validateMove(s,'black',turn.move).ok);assert.equal(turn.difficulty,difficulty);assert.equal(JSON.stringify(s),before);assert.equal(JSON.stringify(R.settingsFor(s)),rules);counts.push(turn.search.simulations);}
 assert.ok(new Set(counts).size>=3,'levels must actually expand different search trees');
});
test('all levels wait for the same public dice and cannot silently grant an 18-HP new general',()=>{
 const s=R.createState({profile:'TianShi-D5',gameId:'same-rules'});for(const difficulty of Object.keys(R.AI_LEVELS))assert.equal(R.chooseAiTurn(s,'white',()=>.5,{difficulty}),null);
 R.setRoundWeather(s,{white:[1,1],black:[6,6]});const g=R.addUnit(s,'white','general',3,3);assert.equal(g.level,0);assert.equal(g.hp,16);assert.equal(R.maxHp(g),16);
});
