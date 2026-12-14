'use strict';
// Preregistered paired engine simulation. Never contacts a site or relay.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads');
const id='jianghu-v20',root=path.resolve(__dirname,'..');
const seeds=[220009,230003,240007,250007];
// Keep the v20 stream identifiers so historical scenarios, dice and RNG match.
const contests=[{id:'advanced-vs-novice',higher:'advanced',lower:'novice'},{id:'standard-vs-advanced',higher:'standard',lower:'advanced'},{id:'old-standard-vs-standard',higher:'standard25',lower:'standard'},{id:'hard-vs-standard',higher:'hard',lower:'standard'}];
const profiles=['A-fix-D5','TianShi-D5'];
const comparisons=contests.flatMap(c=>profiles.map(profile=>({...c,profile,contest:c.id,id:profile+'-'+c.id})));
const scenarios=[
 {id:'center',round:1,morale:50,opening:{A:{unitType:'spear',coord:'D4'},B:{unitType:'shield',coord:'C4'}}},
 {id:'flank',round:1,morale:50,opening:{A:{unitType:'spear',coord:'G4'},B:{unitType:'shield',coord:'F4'}}},
 {id:'corner',round:1,morale:50,opening:{A:{unitType:'shield',coord:'A1'},B:{unitType:'shield',coord:'B2'}}},
 {id:'general',round:1,morale:50,opening:{A:{unitType:'general',coord:'D3'},B:{unitType:'spear',coord:'E5'}}},
 {id:'endgame',round:20,morale:30,opening:{A:{unitType:'shield',coord:'C5'},B:{unitType:'shield',coord:'E3'}},preset:{A:[['general','D2',7],['shield','C3',5],['spear','D3',6],['shield','B4',3],['spear','C4',4]],B:[['general','D6',7],['shield','E5',5],['spear','D5',6],['shield','F4',3],['spear','E4',4]]}},
];
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
function initialSeed(label){return crypto.createHash('sha256').update(label).digest().readUInt32LE()||1;}
function randomStream(seed){let value=seed>>>0||1;const uint=()=>{value^=value<<13;value^=value>>>17;value^=value<<5;return value>>>0;};const random=()=>uint()/4294967296;random.uint=uint;return random;}
function faces(random){const one=()=>{let n;do{n=random.uint();}while(n>=4294967292);return n%6+1;};return[one(),one()];}
function diceSequence(scenario,seed,identity){const random=randomStream(initialSeed(`${id}:${scenario}:${seed}:${identity}:dice`));return Array.from({length:24},()=>faces(random));}
function allJobs(){return comparisons.flatMap(comparison=>scenarios.flatMap(scenario=>seeds.map((seed,index)=>({id:`${comparison.id}-${scenario.id}-${seed}`,comparison,scenario,seed,higherIdentity:index%2===0?'A':'B',dice:{A:diceSequence(scenario.id,seed,'A'),B:diceSequence(scenario.id,seed,'B')}}))));}
function engine(snapshotPath){return require(snapshotPath);}
function coordinate(value){return{x:value.charCodeAt(0)-65,y:Number(value[1])-1};}
function board(state){return state.units.map(({id,owner,type,x,y,hp,alive,inReserve,level,enteredRound,experience,killIds,scoredBy})=>({id,owner,type,x,y,hp,alive,inReserve,level,enteredRound,experience,killIds,scoredBy}));}
function setup(R,job,leg){
 const colorOf={A:leg===0?'white':'black',B:leg===0?'black':'white'},s=R.createState({mode:'online',profile:job.comparison.profile,gameId:`${job.id}-leg${leg}`,round:job.scenario.round,first:job.scenario.round%2?'white':'black',morale:{white:job.scenario.morale,black:job.scenario.morale}});
 for(const identity of ['A','B'])for(const [type,at,hp]of job.scenario.preset?.[identity]||[])R.addUnit(s,colorOf[identity],type,coordinate(at).x,coordinate(at).y,{hp,enteredRound:18,level:0,experience:0});
 assert.equal(s.rulesVersion,'fc-rules-8');assert.equal(s.profile,job.comparison.profile);return{s,colorOf};
}
function play(R,job,leg){
 const started=performance.now(),{s,colorOf}=setup(R,job,leg),who=color=>colorOf.A===color?'A':'B',levelOf=identity=>identity===job.higherIdentity?job.comparison.higher:job.comparison.lower;
 const random={A:randomStream(initialSeed(`${id}:${job.scenario.id}:${job.seed}:A:search`)),B:randomStream(initialSeed(`${id}:${job.scenario.id}:${job.seed}:B:search`))};
 const initial=R.publicSnapshot(s),actions=[],history=[],usedOpening={A:false,B:false};let skills={white:null,black:null},steps=0,firstContact=null;
 while(!s.done){
  if(!R.weatherReady(s)){const r=s.round;assert.equal(R.setRoundWeather(s,{white:job.dice[who('white')][r-1],black:job.dice[who('black')][r-1]}).ok,true);}
  if(++steps>48)throw Error('A game exceeded 48 actions');
  const color=s.order[s.turnIndex],identity=who(color),difficulty=levelOf(identity),publicState=R.publicSnapshot(s),inputBefore=JSON.stringify(publicState),decisionStart=performance.now();
  let choice,forcedOpening=false;
  if(!usedOpening[identity]){const opening=job.scenario.opening[identity];choice={move:{kind:'deploy',unitType:opening.unitType,...coordinate(opening.coord)},skill:null};forcedOpening=true;usedOpening[identity]=true;}
  else if(difficulty==='standard25'){
    const previous={...publicState,aiRevision:R.LEGACY_AI_REVISION};
    choice=R.chooseAiTurn(previous,color,random[identity],{difficulty:'standard'});
  }else choice=R.chooseAiTurn(publicState,color,random[identity],{difficulty});
  const elapsedMs=performance.now()-decisionStart;assert.ok(choice?.move,`${job.id} ${leg} ${s.round} ${identity} did not return a move`);assert.equal(JSON.stringify(publicState),inputBefore,'AI must not mutate its supplied public state');
  const actionId=`${s.round}-${color}-${steps}`,applied=R.applyTurn(s,color,choice.move,{actionId,commitment:'benchmark-sealed-skill'});assert.equal(applied.ok,true,applied.reason);skills[color]=choice.skill||null;
  actions.push({round:s.round,color,identity,difficulty,forcedOpening,elapsedMs,publicStateHash:sha(inputBefore),move:choice.move,skill:choice.skill||null,value:choice.value??null,outcomeRank:choice.outcomeRank??null,search:choice.search??null,decision:choice.decision??null});
  if(firstContact===null&&s.units.some(u=>R.onBoard(u)&&R.neighbors(s,u).some(enemy=>enemy.owner!==u.owner)))firstContact=s.round;
  if(s.phase!=='reveal')continue;
  const round=s.round,weather=R.copyState(s.weather),result=R.resolveRound(s,skills);assert.equal(result.ok,true,result.reason);
  history.push({round,weather,skills:R.copyState(skills),settlement:R.copyState(s.lastSettlement),morale:{...s.morale},units:board(s),result:s.result?{...s.result}:null});skills={white:null,black:null};
 }
 const winnerIdentity=s.result.winner?who(s.result.winner):null,scoreHigher=winnerIdentity===null?.5:winnerIdentity===job.higherIdentity?1:0;
 return{gameId:s.gameId,pairId:job.id,leg,scenario:job.scenario.id,seed:job.seed,higher:job.comparison.higher,lower:job.comparison.lower,higherIdentity:job.higherIdentity,colorOf,firstIdentity:who(job.scenario.round%2?'white':'black'),levels:{A:levelOf('A'),B:levelOf('B')},initial,dice:job.dice,actions,history,rounds:s.round,roundsPlayed:history.length,firstContact,winner:s.result.winner,winnerIdentity,scoreHigher,morale:{...s.morale},reason:s.result.reason,elapsedMs:performance.now()-started,finalState:R.publicSnapshot(s)};
}
function quantile(sorted,p){const x=(sorted.length-1)*p,low=Math.floor(x),weight=x-low;return sorted[low]*(1-weight)+sorted[Math.min(sorted.length-1,low+1)]*weight;}
function summarizePairs(comparison,pairs,groupSize=2){
 const values=pairs.map(p=>p.scoreHigher),mean=values.reduce((a,b)=>a+b,0)/values.length,random=randomStream(initialSeed(`${id}:bootstrap:${comparison.id}`)),samples=[];
 for(let b=0;b<20000;b++){let sum=0;for(let i=0;i<values.length;i++)sum+=values[Math.floor(random()*values.length)];samples.push(sum/values.length);}samples.sort((a,b)=>a-b);
 const interval=[quantile(samples,.025),quantile(samples,.975)],complete=pairs.length===20&&pairs.every(p=>p.games.length===groupSize);
 return{...comparison,pairs:pairs.length,games:pairs.reduce((n,p)=>n+p.games.length,0),meanScoreHigher:mean,ci95:interval,bootstrapSamples:20000,bootstrapUnit:groupSize===2?'paired two-game cluster':'matched four-game cluster',bootstrapSeed:initialSeed(`${id}:bootstrap:${comparison.id}`),criteria:{meanAtLeast:.60,ciLowerStrictlyGreaterThan:.50},status:!complete?'INCOMPLETE':mean>=.60&&interval[0]>.50?'VERIFIED':'NOT VERIFIED'};
}
function prepare(out){
 fs.mkdirSync(out,{recursive:true});if(fs.existsSync(path.join(out,'report.json'))||fs.existsSync(path.join(out,'pairs')))throw Error('Do not overwrite a started batch; choose a new output directory');
 const rulesSource=require('./fixtures/tempo-engines.cjs').original(),snapshot=path.join(out,'rules.snapshot.cjs');fs.writeFileSync(snapshot,rulesSource);const R=engine(snapshot);
 for(const name of ['novice','advanced','standard','hard'])assert.ok(R.AI_LEVELS?.[name],`Rules.AI_LEVELS.${name} is not ready`);
 assert.deepEqual(['moveLimit','skillLimit','replyLimit','replySkillLimit'].map(key=>R.AI_LEVELS.standard[key]),[5,3,2,2],'standard must use the v25 advanced budget');
 // Check every prescribed opening before consuming any statistical sample.
 for(const job of allJobs())for(const leg of [0,1]){const {s,colorOf}=setup(R,job,leg),who=color=>colorOf.A===color?'A':'B';if(R.weatherEnabled(s))assert.equal(R.setRoundWeather(s,{white:job.dice[who('white')][s.round-1],black:job.dice[who('black')][s.round-1]}).ok,true);for(const color of s.order){const opening=job.scenario.opening[who(color)];const result=R.applyTurn(s,color,{kind:'deploy',unitType:opening.unitType,...coordinate(opening.coord)},{actionId:`preflight-${color}`,commitment:'preflight-sealed'});assert.equal(result.ok,true,`${job.scenario.id} ${leg}: ${result.reason}`);}}
 const plan={id,registeredAtUtc:new Date().toISOString(),level:'Preregistered offline engine simulation, not browser or human play',rulesVersion:R.CONFIG.networkVersion,profiles,sourceSha256:sha(rulesSource),scriptSha256:sha(fs.readFileSync(__filename)),preregistrationSha256:sha(fs.readFileSync(path.join(root,'docs/AI_CALIBRATION_v0.1.26.md'))),AI_LEVELS:R.AI_LEVELS,snapshotPath:snapshot,workers:3,criteria:{meanScoreAtLeast:.60,ci95LowerStrictlyGreaterThan:.50,clusterPairs:20,bootstrapReplicates:20000,interval:'two-sided percentile type-7'},jobs:allJobs()};
 fs.writeFileSync(path.join(out,'plan.json'),JSON.stringify(plan,null,2)+'\n');console.log(JSON.stringify({prepared:out,jobs:plan.jobs.length,games:plan.jobs.length*2,sourceSha256:plan.sourceSha256,AI_LEVELS:plan.AI_LEVELS},null,2));
}
async function run(out,smoke){
 const plan=JSON.parse(fs.readFileSync(path.join(out,'plan.json'),'utf8'));assert.equal(plan.sourceSha256,sha(require('./fixtures/tempo-engines.cjs').original()),'Rules changed after prepare; register a new batch before any results');assert.equal(plan.scriptSha256,sha(fs.readFileSync(__filename)),'Script changed after prepare');assert.equal(plan.preregistrationSha256,sha(fs.readFileSync(path.join(root,'docs/AI_CALIBRATION_v0.1.26.md'))),'Preregistration changed after prepare');assert.equal(plan.sourceSha256,sha(fs.readFileSync(plan.snapshotPath)),'Frozen rules snapshot changed');
 if(fs.existsSync(path.join(out,'report.json'))||fs.existsSync(path.join(out,'pairs')))throw Error('A batch already started; do not overwrite or cherry-pick retries');
 fs.mkdirSync(path.join(out,'games'));fs.mkdirSync(path.join(out,'pairs'));const jobs=smoke?plan.jobs.slice(0,1):plan.jobs,pairs=[],workers=[],started=performance.now();let next=0,completed=0;
 await new Promise((resolve,reject)=>{
  let failed=false;function stop(error){if(failed)return;failed=true;for(const w of workers)w.terminate();fs.writeFileSync(path.join(out,'failure.json'),JSON.stringify({error:String(error.stack||error),completed,expected:jobs.length},null,2));reject(error);}
  function dispatch(worker){if(next<jobs.length)worker.postMessage(jobs[next++]);else if(completed===jobs.length){for(const w of workers)w.terminate();resolve();}}
  for(let i=0;i<Math.min(3,jobs.length);i++){const worker=new Worker(__filename,{workerData:{snapshotPath:plan.snapshotPath}});workers.push(worker);worker.on('message',message=>{
    if(message.error){stop(new Error(message.error));return;}const result=message.result,gameRefs=[];for(const game of result.games){const name=`${game.gameId}.json`;fs.writeFileSync(path.join(out,'games',name),JSON.stringify(game,null,2));gameRefs.push({file:`games/${name}`,gameId:game.gameId,leg:game.leg,scoreHigher:game.scoreHigher,winner:game.winner,winnerIdentity:game.winnerIdentity,morale:game.morale,rounds:game.rounds,reason:game.reason,elapsedMs:game.elapsedMs});}
    const pair={id:result.id,comparison:result.comparison,scenario:result.scenario,seed:result.seed,higherIdentity:result.higherIdentity,scoreHigher:result.games.reduce((n,g)=>n+g.scoreHigher,0)/2,games:gameRefs,decisionTimes:result.games.flatMap(g=>g.actions.filter(a=>!a.forcedOpening).map(a=>({difficulty:a.difficulty,elapsedMs:a.elapsedMs})))};fs.writeFileSync(path.join(out,'pairs',result.id+'.json'),JSON.stringify(pair,null,2));pairs.push(pair);completed++;console.log(`PASS paired engine simulations ${completed}/${jobs.length}: ${pair.id}, higher score=${pair.scoreHigher}`);dispatch(worker);
  });worker.on('error',stop);worker.on('exit',code=>{if(code!==0&&!failed&&completed<jobs.length)stop(new Error('Simulation worker exited '+code));});dispatch(worker);}
 });
 pairs.sort((a,b)=>a.id.localeCompare(b.id));
 const times=pairs.flatMap(p=>p.decisionTimes),timing={};for(const difficulty of ['novice','advanced','standard','standard25','hard']){const values=times.filter(x=>x.difficulty===difficulty).map(x=>x.elapsedMs).sort((a,b)=>a-b);if(values.length)timing[difficulty]={decisions:values.length,meanMs:values.reduce((n,x)=>n+x,0)/values.length,medianMs:quantile(values,.5),p95Ms:quantile(values,.95),maxMs:values[values.length-1]};}
 // Pair the same scenario/seed across profiles before resampling.
 const combined=smoke?[]:contests.map(contest=>{
   const matched=scenarios.flatMap(scenario=>seeds.map(seed=>{
     const group=pairs.filter(p=>p.scenario===scenario.id&&p.seed===seed&&profiles.some(profile=>p.comparison===profile+'-'+contest.id));
     assert.equal(group.length,2);
     return {games:group.flatMap(p=>p.games),scoreHigher:(group[0].scoreHigher+group[1].scoreHigher)/2};
   }));
   return summarizePairs(contest,matched,4);
 });
 const report={id,combined,level:plan.level,smokeOnly:smoke,rulesVersion:plan.rulesVersion,profiles:plan.profiles,sourceSha256:plan.sourceSha256,scriptSha256:plan.scriptSha256,AI_LEVELS:plan.AI_LEVELS,expectedPairs:smoke?1:plan.jobs.length,completedPairs:pairs.length,completedGames:pairs.length*2,elapsedMs:performance.now()-started,summary:comparisons.filter(c=>pairs.some(p=>p.comparison===c.id)).map(c=>summarizePairs(c,pairs.filter(p=>p.comparison===c.id))),decisionTiming:timing,pairs:pairs.map(({decisionTimes,...pair})=>pair)};
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({output:out,completedGames:report.completedGames,summary:report.summary,decisionTiming:timing},null,2));
}
if(!isMainThread){const R=engine(workerData.snapshotPath);parentPort.on('message',job=>{try{const games=[play(R,job,0),play(R,job,1)];parentPort.postMessage({result:{id:job.id,comparison:job.comparison.id,scenario:job.scenario.id,seed:job.seed,higherIdentity:job.higherIdentity,games}});}catch(error){parentPort.postMessage({error:error.stack||String(error)});}});}
else if(require.main===module){const out=path.resolve(process.argv[2]||'/tmp/fangcun-ai-levels'),mode=process.argv[3]||'prepare';if(!['prepare','run','smoke'].includes(mode))throw Error('mode must be prepare, run or smoke');Promise.resolve(mode==='prepare'?prepare(out):run(out,mode==='smoke')).catch(error=>{console.error(error);process.exitCode=1;});}

module.exports={scenarios,randomStream,diceSequence,coordinate,initialSeed};
