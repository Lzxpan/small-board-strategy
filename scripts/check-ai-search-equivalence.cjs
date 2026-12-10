'use strict';
// Replays fixed recorded intents against an explicit CURRENT engine. The four
// search positions are selected by plan order before any new search is run.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const batch=path.resolve(process.argv[2]||'/workspace/fangcun-rework-qa/ai-levels');
const currentRulesPath=path.resolve(process.argv[3]||path.join(__dirname,'../rules.js'));
const out=path.resolve(process.argv[4]||'/tmp/fangcun-ai-equivalence');fs.mkdirSync(out,{recursive:true});
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
const sourceSha256=sha(fs.readFileSync(currentRulesPath)),R=require(currentRulesPath),plan=JSON.parse(fs.readFileSync(path.join(batch,'plan.json'),'utf8'));
const selectionRule='For each difficulty, first round24/turnIndex1 public position in plan.jobs order, leg0 then leg1, chronological actions; never select by outcome';
const ordered=[];for(const job of plan.jobs)for(const leg of [0,1]){const file=path.join(batch,'games',`${job.id}-leg${leg}.json`);if(fs.existsSync(file))ordered.push(file);}
let actions=0,rounds=0,gamesCompleted=0;const selected=new Map(),errors=[];const started=performance.now();
try{
 for(const file of ordered){const game=JSON.parse(fs.readFileSync(file,'utf8')),state=R.copyState(game.initial),who=color=>game.colorOf.A===color?'A':'B';let intents={white:null,black:null},step=0;
  for(const action of game.actions){
   if(!R.weatherReady(state))assert.equal(R.setRoundWeather(state,{white:game.dice[who('white')][state.round-1],black:game.dice[who('black')][state.round-1]}).ok,true);
   const publicBefore=R.publicSnapshot(state);assert.equal(sha(JSON.stringify(publicBefore)),action.publicStateHash,'public input hash '+game.gameId+' R'+state.round);
   if(state.round===24&&state.turnIndex===1&&!selected.has(action.difficulty))selected.set(action.difficulty,{difficulty:action.difficulty,gameId:game.gameId,round:24,color:action.color,inputHash:action.publicStateHash,publicBefore,recorded:{move:action.move,skill:action.skill,value:action.value,outcomeRank:action.outcomeRank,search:action.search,elapsedMs:action.elapsedMs}});
   assert.equal(state.order[state.turnIndex],action.color);assert.equal(action.identity,who(action.color));assert.equal(action.difficulty,game.levels[action.identity]);
   assert.equal(R.applyTurn(state,action.color,action.move,{actionId:`${state.round}-${action.color}-${++step}`,commitment:'benchmark-sealed-skill'}).ok,true);intents[action.color]=action.skill;actions++;
   if(state.phase!=='reveal')continue;const at=state.round;assert.equal(R.resolveRound(state,intents).ok,true);const expected=game.history.find(h=>h.round===at);assert.deepEqual(state.lastSettlement,expected.settlement,'formal ledger '+game.gameId+' R'+at);assert.deepEqual(state.morale,expected.morale);rounds++;intents={white:null,black:null};
  }
  assert.deepEqual(R.publicSnapshot(state),game.finalState,'final public snapshot '+game.gameId);gamesCompleted++;
 }
 // Freeze the selected cases BEFORE computing any candidate result.
 const selection={selectionRule,selectedAtUtc:new Date().toISOString(),loadedEngine:currentRulesPath,sourceSha256,originalBatchSourceSha256:plan.sourceSha256,cases:[...selected.values()]};fs.writeFileSync(path.join(out,'selected-before-search.json'),JSON.stringify(selection,null,2)+'\n');
 const searchResults=[];for(const entry of selection.cases){const before=JSON.stringify(entry.publicBefore),at=performance.now(),choice=R.chooseAiTurn(entry.publicBefore,entry.color,()=>.5,{difficulty:entry.difficulty}),elapsedMs=performance.now()-at;
  assert.equal(JSON.stringify(entry.publicBefore),before,'new search cannot mutate public input');assert.deepEqual(choice.move,entry.recorded.move,entry.difficulty+' move changed');assert.deepEqual(choice.skill,entry.recorded.skill,entry.difficulty+' skill changed');assert.equal(choice.value,entry.recorded.value,entry.difficulty+' value changed');assert.equal(choice.outcomeRank,entry.recorded.outcomeRank,entry.difficulty+' official-outcome rank changed');
  searchResults.push({difficulty:entry.difficulty,gameId:entry.gameId,round:entry.round,color:entry.color,publicInputHash:entry.inputHash,move:choice.move,skill:choice.skill,value:choice.value,outcomeRank:choice.outcomeRank,oldSearch:entry.recorded.search,newSearch:choice.search,recordedTwoWorkerElapsedMs:entry.recorded.elapsedMs,currentSingleProcessElapsedMs:elapsedMs,passed:true});
 }
 assert.equal(sha(fs.readFileSync(currentRulesPath)),sourceSha256,'Current rules changed during validation; report freshness requires a rerun');
 const report={kind:'Fixed-intent replay plus four predetermined search-equivalence checks; not 120 new AI games, not renewed strength-order validation',loadedEngine:currentRulesPath,sourceSha256,originalBatchSourceSha256:plan.sourceSha256,originalBenchmarkUnchanged:true,games:ordered.length,actions,rounds,replayPassed:true,selectionRule,searchCases:searchResults,missingLevels:['novice','advanced','standard','hard'].filter(k=>!selected.has(k)),elapsedMs:performance.now()-started,timingLimit:'Recorded timings used two simulation workers; current checks use a warmed single process. Do not call the ratio a controlled performance gain or a phone benchmark.',passed:true};
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
}catch(error){errors.push(error.stack||String(error));fs.writeFileSync(path.join(out,'failure.json'),JSON.stringify({loadedEngine:currentRulesPath,sourceSha256,gamesCompletedBeforeFailure:gamesCompleted,actions,rounds,errors},null,2));console.error(error);process.exitCode=1;}
