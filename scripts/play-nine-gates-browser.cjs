'use strict';
// Controlled UI autoplay. Start with an empty browser and only unlock via play.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const {choose}=require('./play-dice-comparison-browser.cjs');
const out=process.argv[2]||'/tmp/fangcun-road';
async function main(){
 const h=await startHarness(out),games=[];
 const c=await h.context({width:1366,height:768});
 await c.addInitScript(()=>{
   if(location.protocol==='http:')localStorage.setItem('fangcun.battle-view.preference.v1','fast');
   const Original=Worker;
   window.searches=[];
   window.Worker=class extends Original{
     constructor(...args){super(...args);this.addEventListener('message',e=>{
       if(e.data.turn)searches.push({level:e.data.turn.difficulty,depth:e.data.turn.search.targetRounds});
     });}
   };
 });
 const p=await c.newPage();
 p.setDefaultTimeout(30000);
 const click=selector=>p.locator(selector).click();
 const toMenu=async()=>{await click('#result [data-home]');await p.waitForSelector('#homeScreen');};
 const write=(name,value)=>fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(value,null,2));
 try{
   await p.goto(h.base+'/?home=1');
   for(let stage=1;stage<=9;stage++){
     await click('[data-route=road]');
     if(stage===1)assert.equal(await p.locator('[data-stage]:disabled').count(),8);
     if(stage===2||stage===5){
       await click('#journeyBody [data-route=library]');
       await click(stage===2?'[data-train=shield]':'[data-train=spear]');
       await click('[data-road-back]');
     }
     await click('[data-start-stage="'+stage+'"]');
     let clearedAt=0;
     for(let attempt=1;attempt<=18;attempt++){
       const start=performance.now();
       await p.waitForFunction(id=>G?.campaign?.stage===id&&G.round===1&&!G.done,stage);
       const offset=await p.evaluate(()=>searches.length);
       let moves=0;
       while(true){
         await p.waitForFunction(()=>G.done||canAct()&&!document.querySelector('.fc-battle-window'),null,{timeout:60000});
         if(await p.evaluate(()=>G.done))break;
         const turn=await p.evaluate(()=>{
           if(G.campaign.stage===1&&G.round===1)return {move:{kind:'deploy',unitType:'shield',x:0,y:1}};
           const s=Rules.decisionSnapshot(G);
           const {move,skill}=Rules.chooseAiTurn(s,'white',Rules.aiRandom(s,'white'),{difficulty:'hard'});
           return {move,skill};
         });
         await choose(p,turn);
         assert.ok(++moves<=24);
       }
       await p.waitForSelector('#result[open]');
       const end=await p.evaluate(offset=>({
         id:G.gameId,level:G.aiDifficulty,revision:G.aiRevision,stage:G.campaign.stage,round:G.round,
         winner:G.result.winner,score:[G.morale.white,G.morale.black],earned:G.reward.earned,
         progress:book.seals,actions:G.actionIds.length,workers:searches.slice(offset),
         history:G.roundHistory
       }),offset);
       assert.equal(end.revision,26);assert.equal(end.stage,stage);
       assert.equal(end.level,stage<=2?'novice':stage<=5?'advanced':stage<=8?'standard':'hard');
       assert.equal(end.actions,end.round*2);assert.equal(end.round,moves);
       assert.equal(end.workers.length,moves);assert.equal(end.history.length,moves);
       assert.ok(end.workers.every(w=>w.level===end.level&&w.depth==={novice:1,advanced:1,standard:2,hard:4}[end.level]));
       if(end.earned&&!clearedAt)clearedAt=attempt;
       const key='stage-'+stage+'-'+attempt;
       write(key,end);
       const {history,workers,...summary}=end;
       games.push({...summary,attempt,extra:!!clearedAt&&attempt>clearedAt,seconds:+((performance.now()-start)/1000).toFixed(1)});
       console.log('PASS',key,end.level,'R'+end.round,end.score.join(':'),'seal mask',end.earned);
       if(clearedAt&&attempt===clearedAt+([5,7].includes(stage)?3:0)){
         await p.screenshot({path:path.join(out,key+'.png')});
         await toMenu();break;
       }
       await click('#resultRestart');
     }
     assert.ok(clearedAt,'stage '+stage+' not cleared');
   }
   await p.reload();await p.waitForSelector('#homeScreen');
   assert.equal(await p.evaluate(()=>Jianghu.clears(book)),9);
   assert.deepEqual(h.errors,[]);assert.deepEqual(h.network,[]);
   console.log('PASS nine gates with reload',games.length,'games');
 }catch(e){
   await p.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});
   throw e;
 }finally{
   write('report',{level:'Local Chromium, scripted white hard via decision snapshot, no public multiplayer or human play',games,errors:h.errors});
   await h.close();
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
