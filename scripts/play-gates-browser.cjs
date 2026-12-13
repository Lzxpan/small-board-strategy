'use strict';
// Repeatable campaign UI checks. White replays scripted choices. The real black
// worker decides again from the seeded public position in every browser game.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const {choose}=require('./play-dice-comparison-browser.cjs');
const paths=require('../test/fixtures/gates-v0.1.21.json');
const {oldGate}=require('./fixtures/old-solo.cjs');
const R=require('../rules'),J=require('../campaign');
const out=process.argv[2]||'/tmp/fangcun-gates-ui';
const steps=['1-1','1-A2','2-1','2-C5','2-D6','3-1','3-12','3-2','3-D4','3-24'];
const key='fangcun.local-game.v1';
function legacySave(book){
  const line=paths['3-24'],s=R.createState({gameId:line.gameId});
  J.setup(s,book,3);s.campaign.limit=24;delete s.aiRevision;
  for(const entry of line.steps.slice(0,16)){
    for(const side of s.order)assert.ok(R.applyTurn(s,side,entry[side].move,{actionId:side+s.round}).ok);
    assert.ok(R.resolveRound(s,{white:entry.white.skill,black:entry.black.skill}).ok);
    assert.deepEqual([s.morale.white,s.morale.black],entry.score);
  }
  assert.equal(s.round,17);assert.equal(s.done,false);
  return JSON.stringify({rulesVersion:s.rulesVersion,profile:s.profile,state:s,roundSecrets:{white:null,black:null}});
}
async function play(p,name,start=0){
 const line=paths[name],stage=Number(name[0]),limit=line?.limit||J.stages[stage-1].limit;
 const choices=[];
 await p.waitForFunction(()=>G?.campaign&&canAct());
 assert.equal(await p.evaluate(()=>Rules.settingsFor(G).roundLimit),limit);
 if(line)assert.equal(await p.evaluate(()=>G.gameId),line.gameId);
 assert.match(await p.locator('#stageInfo').innerText(),new RegExp('/'+limit));
 for(let i=start;i<limit;i++){
   await p.waitForFunction(()=>G.done||canAct()&&!document.querySelector('.fc-battle-window'),null,{timeout:30000});
   if(await p.evaluate(()=>G.done))break;
   assert.equal(await p.evaluate(()=>G.round),i+1);
   const t=line?line.steps[i].white:await p.evaluate(coord=>{
     if(G.round===1)return {move:{kind:'deploy',unitType:coord==='C5'?'spear':'shield',x:coord.charCodeAt(0)-65,y:+coord[1]-1},skill:null};
     const s=Rules.decisionSnapshot(G);
     const {move,skill}=Rules.chooseAiTurn(s,'white',Rules.aiRandom(s,'white'),{difficulty:'advanced'});
     return {move,skill};
   },name.slice(2));
   choices.push(t);await choose(p,t);
   if(i===3){
     await p.waitForFunction(()=>G.round===5&&canAct());
     const before=await p.evaluate(()=>JSON.stringify(G));
     await p.reload();await p.waitForFunction(()=>!!G&&canAct());
     assert.equal(await p.evaluate(()=>JSON.stringify(G)),before);
   }
 }
 await p.waitForSelector('#result[open]');
 const end=await p.evaluate(()=>({gameId:G.gameId,stage:G.campaign.stage,limit:G.campaign.limit,trial:!!G.campaign.trial,
    winner:G.result.winner,morale:G.morale,rounds:G.roundHistory.length,actions:G.actionIds.length,
    scores:G.roundHistory.map(r=>[r.morale.white.final,r.morale.black.final]),seals:book.seals,reward:G.reward}));
 assert.equal(end.actions,end.rounds*2);assert.equal(end.stage,stage);
 if(line)assert.deepEqual(end.scores,line.steps.map(s=>s.score));
 const book=await p.evaluate(()=>localStorage.getItem(Jianghu.key));
 await p.reload();await p.waitForSelector('#result[open]');
 assert.equal(await p.evaluate(()=>localStorage.getItem(Jianghu.key)),book);
 assert.equal(await p.evaluate(()=>G.round),end.rounds);
 console.log('PASS',name,start?'saved':'full',end.rounds,end.morale);
 return {...end,start,choices};
}
async function main(){
 const h=await startHarness(out),report={games:[]};let p;
 try{
 for(const [n,name] of steps.entries()){
   const stage=Number(name[0]),book=J.empty(),trial=name==='3-24';
   book.seals.fill(7,0,stage-1);if(stage>1)book.trained=['shield'];
   const archived=paths[name]?JSON.stringify(oldGate(book,name)):null;
   const saved=trial?legacySave(book):archived;
   const c=await h.context(n%2?{width:375,height:844}:{width:1366,height:768});
   await c.addInitScript(({book,saved,key,seed,trial,archived})=>{
     if(location.protocol!=='http:')return;
     if(!localStorage.getItem('fangcun.jianghu.v1')){
       localStorage.setItem('fangcun.jianghu.v1',JSON.stringify(book));
       localStorage.setItem('fangcun.battle-view.preference.v1','fast');
       if(saved)sessionStorage.setItem(key,saved);
       if(trial)sessionStorage.setItem('fangcun.trial-gate3.v1',archived);
       const native=crypto.randomUUID.bind(crypto);
       let diagnostic=true;
       crypto.randomUUID=()=>{if(diagnostic){diagnostic=false;return native();}crypto.randomUUID=native;return seed;};
     }
   },{book,saved,key,trial,archived,seed:paths[name]?.gameId||'local-'+name});
   p=await c.newPage();p.setDefaultTimeout(18000);
   await p.goto(h.base+(trial?'/?trial=gate3-24':'/?home=1'));
   if(!saved){await p.click('[data-route=road]');await p.click('[data-start-stage]');}
   await p.waitForFunction(()=>!!G);
   assert.equal(await p.evaluate(()=>G.aiRevision),saved?25:26);
   const end=await play(p,name);report.games.push({name,...end});
   if(stage===3)await p.screenshot({path:path.join(out,name+'.png')});
   if(trial){
     assert.ok(end.trial);assert.equal(end.winner,'white');assert.deepEqual(end.seals,book.seals);
     assert.ok(!end.reward);assert.ok(await p.isHidden('#nextStage'));
     assert.equal(await p.evaluate(key=>sessionStorage.getItem(key),key),saved);
     await p.click('#resultRestart');assert.deepEqual(await p.evaluate(()=>[G.campaign.limit,G.round,G.campaign.trial,G.aiRevision]),[24,1,true,26]);
     p.once('dialog',dialog=>dialog.accept());await p.click('.home-return');
     // homeExit navigates. Do not evaluate lexical globals on the loading document.
     await p.waitForURL('**/?home=1',{waitUntil:'load'});
     await p.waitForFunction(()=>G?.round===17);
     report.legacy=await play(p,name,16);
     assert.equal(report.legacy.winner,'white');assert.ok(report.legacy.seals[2]);assert.ok(await p.isVisible('#nextStage'));
     await p.click('#resultRestart');assert.deepEqual(await p.evaluate(()=>[G.campaign.limit,G.aiRevision]),[16,26]);
   }else if(name==='3-12'){
     assert.ok(end.seals[2]);await p.click('#nextStage');assert.equal(await p.evaluate(()=>G.campaign.stage),4);
   }else if(name==='3-1'){
     assert.equal(end.winner,'black');assert.equal(end.seals[2],0);assert.ok(await p.isHidden('#nextStage'));
     await p.click('#resultRestart');assert.deepEqual(await p.evaluate(()=>[G.campaign.limit,G.round]),[16,1]);
   }
   await c.close();
 }
 assert.deepEqual(h.errors,[]);assert.deepEqual(h.network,[]);
 }catch(e){await p?.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});throw e;}
 finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({...report,errors:h.errors}));await h.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
