'use strict';
// Offline progression proof. A white scripted opponent uses public decisions
// only. Seeded retries are reported, so this cannot be used as a win rate.
const R=require('../rules.js'),J=require('../campaign.js');
const {diceSequence}=require('./compare-ai-depth-minimax.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const dir=process.argv[2]||'/tmp/fangcun-nine-gates',progress=J.empty();
fs.mkdirSync(dir,{recursive:true});
const results=[];
for(const stage of J.stages){
 const trials=[];
 for(let seed=1;seed<=12;seed++){
  const state=R.createState({gameId:'journey-'+stage.id+'-'+seed,profile:stage.profile});
  J.setup(state,progress,stage.id);
  const rolls=R.SIDES.map(side=>diceSequence('journey-'+stage.id,seed,side));
  const moves=[];
  while(!state.done){
   const i=state.round-1,intents={},round={};
   if(R.weatherEnabled(state)){
    round.faces={white:rolls[0][i],black:rolls[1][i]};
    assert.ok(R.setRoundWeather(state,round.faces).ok);
   }
   for(const side of state.order){
    const snapshot=R.decisionSnapshot(state);
    const options={difficulty:side==='white'?'hard':stage.difficulty};
    const {move,skill}=R.chooseAiTurn(snapshot,side,R.aiRandom(snapshot,side),options);
    assert.ok(R.applyTurn(state,side,move,{actionId:side+'-'+state.round}).ok);
    round[side]={move,skill};intents[side]=skill;
   }
   assert.ok(R.resolveRound(state,intents).ok);assert.ok(J.validLoadout(state));
   round.morale={...state.morale};moves.push(round);
  }
  const seal=J.award(progress,state);
  trials.push({seed,rounds:state.round,winner:state.result.winner,morale:state.morale,seal});
  fs.writeFileSync(path.join(dir,state.gameId+'.json'),JSON.stringify({stage,loadout:state.campaign,moves}));
  if(seal)break;
 }
 results.push({stage:stage.id,trials});
 fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(results,null,2));
 assert.equal(J.clears(progress),stage.id);
 if(stage.id===1)progress.trained.push('shield');
 if(stage.id===3)progress.art='charge';
 if(stage.id===4)progress.trained.push('spear');
 if(stage.id===6)progress.art='heal';
 console.log('PASS',stage.id,stage.name,'attempts',trials.length,trials.at(-1).morale);
}
