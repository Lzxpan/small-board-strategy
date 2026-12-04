'use strict';
// Recompute each historical round independently, not a fresh human/AI replay.
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const R=require('../rules.js'),Legacy=require('../test/fixtures/v0.1.8/rules.cjs');
const frames=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname,'../test/fixtures/v0.1.8/recorded-rounds.json.gz'))));
const board=s=>s.units.filter(R.onBoard).map(u=>({id:u.id,owner:u.owner,type:u.type,cell:R.coord(u),hp:u.hp,level:u.level}));
const summary=s=>({morale:s.morale,board:board(s),result:s.result});
function adapt(original,profile='A-fix'){
 const s=R.copyState(original);s.rulesVersion=R.CONFIG.networkVersion;s.profile=profile;
 if(profile!=='A-fix')s.matchMode='vs-ai';return s;
}
const historical=[],fixedDifferences=[],candidateDifferences=[];
for(const [kind,all] of Object.entries(frames))for(const [key,f] of Object.entries(all)){
 const old=Legacy.copyState(f.post);assert.ok(Legacy.resolveRound(old,f.intents).ok);assert.deepEqual(summary(old),summary(f.after));
 const base=adapt(f.post);R.resolveRound(base,f.intents);
 historical.push({kind,key,original:summary(f.after),afix:summary(base)});
 if(JSON.stringify(summary(base))!==JSON.stringify(summary(f.after)))fixedDifferences.push({kind,key,original:summary(f.after),afix:summary(base)});
 for(const profile of ['S-stack','D5','No75']){
  const s=adapt(f.post,profile);R.resolveRound(s,f.intents);
  if(JSON.stringify(summary(s))!==JSON.stringify(summary(base)))candidateDifferences.push({kind,key,profile,afix:summary(base),candidate:summary(s)});
 }
}
const causal=[];
for(const [name,kind,key,side] of [['guard-saves','online','1:6','white'],['guard-wasted','online','3:7','white'],['ai-final-guard','pc','AI-1:18','black']]){
 const f=frames[kind][key],withSkill=adapt(f.post),without=adapt(f.post);
 R.resolveRound(withSkill,f.intents);R.resolveRound(without,{...f.intents,[side]:null});
 causal.push({name,kind,key,start:adapt(f.post),withIntents:f.intents,withoutIntents:{...f.intents,[side]:null},withSkill:summary(withSkill),without:summary(without)});
}
// Same starting board, different choices: S-stack removes this old kill-versus-
// surround distinction. This is a counterexample to claiming deeper strategy.
const tactical=require('../test/fixtures/tactical-paths-v0.1.4.json');
const branches=[];let nonce=0;
for(const profile of ['A-fix','S-stack'])for(const branch of tactical.branches){
 const s=R.createState({profile,round:tactical.round,first:tactical.first,morale:tactical.morale});
 for(const unit of tactical.units)R.addUnit(s,unit.owner,unit.type,unit.x,unit.y,unit);
 for(const side of s.order)assert.ok(R.applyTurn(s,side,branch.moves[side],{actionId:'witness-'+(++nonce)}).ok);
 R.resolveRound(s);branches.push({profile,name:branch.name,moves:branch.moves,final:summary(s)});
}
const output=process.argv[2]||'/tmp/fangcun-afix-qa/history-comparison.json';fs.mkdirSync(path.dirname(output),{recursive:true});
fs.writeFileSync(output,JSON.stringify({kind:'isolated fixed-intent engine replay; not a rerun of 13 matches or original private packets',
 sourceCommit:'4beaa11d80973615eff4148e221917e96e60fbbf',rulesVersion:R.CONFIG.networkVersion,
 counts:{online:102,pc:55},historical,fixedDifferences,candidateDifferences,causal,branches,
 warning:'The defensive C1/A2 branch is a different pair of moves, not a legal reply onto an occupied sealing A2.'},null,2)+'\n');
console.log(JSON.stringify({output,rounds:historical.length,fixedDifferences:fixedDifferences.map(x=>x.kind+':'+x.key),
 candidateDifferences:Object.fromEntries(['S-stack','D5','No75'].map(p=>[p,candidateDifferences.filter(x=>x.profile===p).length])),
 branches:branches.map(b=>({profile:b.profile,name:b.name,morale:b.final.morale,winner:b.final.result?.winner}))},null,2));
