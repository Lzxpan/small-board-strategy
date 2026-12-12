'use strict';
// Offline only. The old schedule is intentionally unavailable to public rooms.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {scenarios,randomStream,diceSequence,coordinate,initialSeed}=require('./compare-ai-depth-minimax.cjs');
const dir=path.resolve(process.argv[2]||'/tmp/formations');
const reference=process.argv[3];
const source=fs.readFileSync(require.resolve('../rules.js'),'utf8');
fs.mkdirSync(dir);
// An optional previous run makes a second, single-variable comparison. Never
// mutate the playable profiles or load code from the input evidence directory.
if(reference)assert.equal(fs.readFileSync(path.join(reference,'engine.cjs'),'utf8'),source);
fs.writeFileSync(path.join(dir,'engine.cjs'),reference?source.replace('pressure:3,link:2,rescue:5','pressure:3,link:1,rescue:5'):source);
const R=require(path.join(dir,'engine.cjs')),jobs=[];
for(const scene of scenarios.slice(0,4))for(let n=0;n<10;n++)for(let seat=0;seat<2;seat++){
 const seed=370003+n;
 jobs.push({scene,seed,seat,dice:Object.fromEntries(['A','B'].map(id=>[id,diceSequence(scene.id,seed,id)]))});
}
if(reference){
 assert.equal(R.CONFIG.shape.link,1);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(reference,'plan.json'))),jobs);
}
fs.writeFileSync(path.join(dir,'plan.json'),JSON.stringify(jobs));
function play(job,profile,fixed){
 const {scene,seed,seat,dice}=job,gameId=[scene.id,seed,seat].join('-');
 const s=R.createState({profile,gameId}),rng=id=>randomStream(initialSeed([scene.id,seed,id].join('-')));
 const random={A:rng('A'),B:rng('B')},id={white:seat?'B':'A',black:seat?'A':'B'},rounds=[];
 let shape=0,kills=0;
 let divergence=null;
 battle:while(!s.done){
  const idx=s.round-1,intents={},moves={};
  if(fixed&&!fixed[idx]){divergence='old-terminal';break;}
  assert.ok(R.setRoundWeather(s,{white:dice[id.white][idx],black:dice[id.black][idx]}).ok);
  for(const side of s.order){
   const player=id[side],start=scene.opening[player];
   const turn=fixed?fixed[idx].moves[side]:idx===0?{move:{kind:'deploy',unitType:start.unitType,...coordinate(start.coord)},skill:null}
     :R.chooseAiTurn(s,side,random[player],{difficulty:'advanced',roundDepth:1});
   const applied=R.applyTurn(s,side,turn.move,{actionId:idx+'-'+side});
   if(!applied.ok&&fixed){divergence={at:idx+1,side,reason:applied.reason};break battle;}
   assert.ok(applied.ok,applied.reason);
   moves[side]={move:turn.move,skill:turn.skill};intents[side]=turn.skill;
  }
  assert.ok(R.resolveRound(s,intents).ok);
  const ledger=s.lastSettlement.morale;
  for(const m of Object.values(ledger)){shape+=m.surround+(m.pressure||0)+(m.link||0)+(m.rescue||0);kills+=m.kills;}
  rounds.push({moves,ledger});
 }
 const vals=Object.values(s.morale);
 return {gameId,divergence,rounds,shape,kills,winner:s.result?.winner,reason:!s.done?'prefix':vals.includes(0)?'zero':vals.includes(100)?'hundred':'limit',morale:s.morale};
}
const data={old:[],new:[],fixed:[]};
for(const job of jobs){
 const file=[job.scene.id,job.seed,job.seat].join('-')+'.json';
 const old=reference?JSON.parse(fs.readFileSync(path.join(reference,file))).current:play(job,'legacy-weather');
 const current=play(job,'TianShi-D5'),fixed=play(job,'TianShi-D5',old.rounds);
 fs.writeFileSync(path.join(dir,old.gameId+'.json'),JSON.stringify({old,current,fixed}));
 if(fixed.divergence) console.log('prefix',fixed.gameId,fixed.divergence);
 data.old.push(old);data.new.push(current);data.fixed.push(fixed);
 console.log('conditions',data.new.length);
}
const report={comparison:reference?'frontline 2 vs offline 1':'previous scoring vs fc-rules-8'};
for(const [key,list]of Object.entries(data)){
 const sum=f=>list.reduce((n,g)=>n+f(g),0),shape=sum(g=>g.shape),kills=sum(g=>g.kills);
 report[key]={games:list.length,rounds:sum(g=>g.rounds.length),shape,kills,ratio:shape/(shape+kills),
  max:Math.max(...list.flatMap(g=>g.rounds.flatMap(r=>Object.values(r.ledger).map(m=>m.final)))),
  outcomes:Object.fromEntries(['zero','hundred','limit','prefix'].map(k=>[k,sum(g=>+(g.reason===k))]))};
}
fs.writeFileSync(path.join(dir,'report.json'),JSON.stringify(report,null,2));console.log(report);
