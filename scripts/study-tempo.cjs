'use strict';
// Paired offline comparisons. The real UI has no experiment switch.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {fork}=require('node:child_process'),zlib=require('node:zlib');
const {original,repeatLink,pressureLimit,ratesOnly,sha}=require('./fixtures/tempo-engines.cjs');
const {scenarios,randomStream,diceSequence,coordinate,initialSeed}=require('./compare-ai-depth-minimax.cjs');
const seeds=[220009,230003,240007,250007],profiles=['A-fix-D5','TianShi-D5'];
const levels=['novice','advanced','standard','hard'];
const [batch,dir,worker]=process.argv.slice(2);
const base=path.resolve(__dirname,'..'),out=path.resolve(dir||'/tmp/tempo-'+batch);
const file=f=>path.join(out,f),json=f=>JSON.parse(fs.readFileSync(file(f)));
const jobs=()=>{
  const all=[];
  for(const scenario of scenarios)for(const [i,seed]of seeds.entries())for(const profile of profiles){
    const entry={scenario,seed,profile,testSide:i%2?'B':'A'};
    if(batch==='formation')for(const arm of ['A','B','C'])all.push({...entry,level:'advanced',reference:'advanced',arm});
    if(batch==='calibrate')for(const level of levels.slice(0,-1))for(const arm of ['A','rate','full'])all.push({...entry,level,reference:'novice',arm});
    if(batch==='ladder')for(const [idx,level]of levels.slice(1).entries())all.push({...entry,level,reference:levels[idx],arm:'release'});
  }
  return all.map((j,i)=>({...j,i}));
};
function play(job,leg){
  const {arm,level,reference,profile,scenario,seed,testSide}=job;
  const R=require(file(arm+'.cjs'));
  const who=side=>(side==='white')===(leg===0)?'A':'B';
  const id=[scenario.id,seed,profile,leg].join('-');
  const s=R.createState({mode:'vs-ai',gameId:id,profile,round:scenario.round,
    first:scenario.round%2?'white':'black',morale:{white:scenario.morale,black:scenario.morale}});
  const rng={},dice={},lastLink={},lastShield={},sides={};
  for(const side of R.SIDES){
    const p=who(side);
    dice[side]=diceSequence(scenario.id,seed,p);
    rng[side]=randomStream(initialSeed('jianghu-v20:'+scenario.id+':'+seed+':'+p+':search'));
    for(const [type,at,hp] of scenario.preset?.[p]||[]){
      const c=coordinate(at);R.addUnit(s,side,type,c.x,c.y,{hp,enteredRound:18});
    }
    sides[p]={hands:0,eligible:0,mistakes:0,waits:0,withdrawals:0,exposed:0,shield:0,
      link:0,repeat:0,pressure:0,surround:0,rescue:0,available:0,extension:0};
  }
  const turns=[];
  while(!s.done){
    const round=s.round;
    if(!R.weatherReady(s))assert.ok(R.setRoundWeather(s,Object.fromEntries(R.SIDES.map(side=>[side,dice[side][round-1]]))).ok);
    const choices={},skills={},stats={};
    for(const side of s.order){
      const p=who(side),opening=scenario.opening[p],me=sides[p];
      let choice;
      if(!turns.length)choice={move:{kind:'deploy',unitType:opening.unitType,...coordinate(opening.coord)},skill:null};
      else{
        const state=R.decisionSnapshot(s);
        if(batch==='calibrate'&&p!==testSide)state.aiRevision=26;
        choice=R.chooseAiTurn(state,side,rng[side],{difficulty:p===testSide?level:reference});
        me.hands++;me.eligible+=+choice.decision.eligible;me.mistakes+=+choice.decision.mistake;
        me.waits+=+(choice.move.kind==='skip');me.withdrawals+=+(choice.move.kind==='withdraw');
      }
      assert.ok(R.applyTurn(s,side,choice.move,{actionId:round+'-'+side}).ok);
      choices[side]=[choice.move,choice.skill];skills[side]=choice.skill;
    }
    for(const side of R.SIDES){
      const me=sides[who(side)],m=choices[side][0];
      const unit=m.kind==='deploy'?s.units.find(u=>R.onBoard(u)&&u.x===m.x&&u.y===m.y):null;
      const ids=unit?R.group(s,unit).map(u=>u.id):[];
      const shield=unit?.type==='shield',available=lastShield[side]!=null;
      me.shield+=+shield;me.available+=+available;
      const extension=shield&&available&&ids.includes(lastShield[side]);
      me.extension+=+extension;
      stats[side]={unit,extension,repeat:ids.includes(lastLink[side])};
    }
    assert.ok(R.resolveRound(s,skills).ok);
    const r=s.lastSettlement;
    const row={round,...choices,morale:[s.morale.white,s.morale.black],extra:{}};
    for(const side of R.SIDES){
      const me=sides[who(side)],m=r.morale[side],{unit,extension,repeat}=stats[side];
      const hp=unit&&r.hp.find(o=>o.id===unit.id);
      if(unit?.type==='general'&&!hp.after&&turns.length)me.exposed++;
      for(const k of ['link','pressure','surround','rescue'])me[k]+=m[k];
      if(repeat)me.repeat+=m.link;
      lastLink[side]=m.link?unit.id:null;lastShield[side]=unit?.type==='shield'&&hp.after?unit.id:null;
      row.extra[side]={extension,repeat:repeat&&m.link>0,link:m.link,pressure:m.pressure,losses:m.losses,kills:m.kills};
      if(arm==='B')assert.equal(s.linkAnchor[side],lastLink[side]);
      if(arm==='C')assert.ok(m.pressure<=3);
    }
    turns.push(row);
  }
  const {winner}=s.result;
  return {id,arm,level,reference,testSide,seed,scenario:scenario.id,profile,leg,sides,turns,winner,
    score:winner?+(who(winner)===testSide):.5,limit:!!(s.round===24&&Object.values(s.morale).every(x=>x>0&&x<100))};
}
function analyze(rows){
  const avg=xs=>xs.reduce((a,b)=>a+b,0)/xs.length;
  const score=avg(rows.map(g=>g.score)),rounds=rows.reduce((n,g)=>n+g.turns.length,0);
  const sums={};
  for(const g of rows)for(const side of (batch==='formation'?['A','B']:[g.testSide])){
    for(const [k,v] of Object.entries(g.sides[side]))sums[k]=(sums[k]||0)+v;
  }
  const groups=new Map();
  for(const g of rows){
    const key=g.seed+'-'+g.scenario;
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(g.score);
  }
  const means=[...groups.values()].map(avg),rand=randomStream(initialSeed('tempo27-interval'));
  const samples=Array.from({length:20000},()=>avg(means.map(()=>means[Math.floor(rand()*means.length)]))).sort((a,b)=>a-b);
  const ci=[samples[499],samples[19499]];
  return {games:rows.length,score,ci,orderVerified:score>=.60&&ci[0]>.5,rounds,mean:rounds/rows.length,
    limit:avg(rows.map(g=>Number(g.limit))),...sums,wallRate:sums.extension/sums.available,
    passRate:sums.waits/sums.hands,exposureRate:sums.exposed/rows.length};
}
function report(games){
  const stats={};
  for(const g of games)(stats[g.level+'-'+g.arm]??=[]).push(g);
  const data={};
  for(const [k,rows]of Object.entries(stats)){
    data[k]={pooled:analyze(rows)};
    for(const p of profiles)data[k][p]=analyze(rows.filter(g=>g.profile===p));
  }
  const summary={batch,engines:json('plan.json').engines,stats:data};
  if(batch==='calibrate'){
    summary.selection={};
    for(const level of levels.slice(0,3)){
      const a=data[level+'-A'].pooled;
      summary.selection[level]=['full','rate'].find(arm=>{
        const b=data[level+'-'+arm].pooled;
        return a.score-b.score>=.05-1e-9&&b.passRate-a.passRate<=.05+1e-9&&b.exposureRate-a.exposureRate<=.05+1e-9;
      })||'A';
    }
  }
  fs.writeFileSync(file('games.json.gz'),zlib.gzipSync(JSON.stringify(games),{level:9}));
  fs.writeFileSync(file('report.json'),JSON.stringify(summary,null,2)+'\n');
  console.log('PASS',games.length,'games',summary.selection||'');
}
function calibrationEngine(text){
  const {execFileSync}=require('node:child_process');
  const name=file('full.cjs');
  fs.writeFileSync(name,text);
  execFileSync('patch',['--batch','-s',name,'-i',path.join(__dirname,'fixtures/tempo-calibration.patch')]);
  const src=fs.readFileSync(name,'utf8');
  assert.equal(sha(src),'9861728f58ae147d6a87eb54dc9253ecde0ebdb4e2037752ca7fa8d395e70014');
  return src;
}
function main(){
  assert.ok(['formation','calibrate','ladder'].includes(batch));
  const text=original(),live=fs.readFileSync(path.join(base,'rules.js'),'utf8');
  fs.mkdirSync(out);
  const modes=batch==='formation'?{A:text,B:repeatLink(text),C:pressureLimit(text)}:
    batch==='calibrate'?{A:text,rate:ratesOnly(text),full:calibrationEngine(text)}:{release:live};
  const work=jobs(),engines={};
  for(const [name,src] of Object.entries(modes)){
    fs.writeFileSync(file(name+'.cjs'),src);engines[name]=sha(src);
  }
  fs.writeFileSync(file('plan.json'),JSON.stringify({batch,engines,work,script:sha(fs.readFileSync(__filename))}));
  const results=[];
  let pos=0;
  function send(child){
    if(pos===work.length){child.disconnect();return;}
    child.send(work[pos++]);
  }
  for(let i=0;i<3;i++){
    const child=fork(__filename,[batch,out,'worker']);
    child.on('message',legs=>{
      results.push(...legs);if(results.length%20===0)console.log(results.length,'/',work.length*2);
      send(child);
      if(results.length===work.length*2)report(results.sort((x,y)=>(x.level+x.arm+x.id).localeCompare(y.level+y.arm+y.id)));
    });
    child.on('exit',code=>{if(code)process.exitCode=1;});
    send(child);
  }
}
if(worker)process.on('message',job=>process.send([play(job,0),play(job,1)]));
else main();
