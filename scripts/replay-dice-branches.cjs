'use strict';
const assert=require('node:assert/strict');
const R=require('../rules.js');
const fixture=require('../test/fixtures/dice-decision-branches-v0.1.16.json');
assert.equal(fixture.rulesVersion,R.CONFIG.networkVersion);
for(const entry of fixture.cases){
  for(const branch of entry.branches){
    const state=R.copyState(entry.publicStart),actor=state.order[state.turnIndex];state.matchMode='vs-ai';
    assert.equal(R.applyTurn(state,actor,branch.intent.move,{actionId:'branch-own'}).ok,true);
    if(state.phase!=='reveal')assert.equal(R.applyTurn(state,state.order[state.turnIndex],{kind:'skip'},{actionId:'branch-fixed-reply'}).ok,true);
    assert.equal(R.resolveRound(state,{[actor]:branch.intent.skill||null}).ok,true);
    const outcome={morale:state.morale,result:state.result,units:state.units.map(u=>({id:u.id,owner:u.owner,type:u.type,x:u.x,y:u.y,hp:u.hp,alive:u.alive})),settlement:state.lastSettlement};
    // Historical numeric expectations stay intact; ignore new presentation ledger.
    delete outcome.settlement.visual;
    assert.deepEqual(outcome,branch.outcome);
    console.log(`PASS pair ${entry.pair} R${entry.round} ${branch.name}: ${state.morale.white}:${state.morale.black}`);
  }
}
console.log('PASS 4 fixed-intent dice branches; not actual played alternatives or proof of optimal moves.');
