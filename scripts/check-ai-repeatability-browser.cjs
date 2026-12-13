'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),R=require('../rules.js');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const out=process.argv[2]||'/tmp/fangcun-ai-repeatability';
(async()=>{const h=await startHarness(out),results=[];let p;try{
 const c=await h.context({width:375,height:844},{profile:'TianShi-D5'});let requests=0;
 await c.route('**/ai-worker.js*',async route=>{requests++;if(requests===1)await new Promise(r=>setTimeout(r,3000));await route.continue().catch(()=>{});});
 // Distinguish the pre-confirmation risk check from the actual AI request.
 await c.addInitScript(()=>{
   window.aiInputs=[];window.aiResults=[];window.previewRequests=0;
   const Native=Worker;
   window.Worker=class extends Native {
     constructor(url,...args){
       super(url,...args);
       this.script=new URL(url,location.href).pathname.split('/').pop();
       if(this.script==='ai-worker.js')this.addEventListener('message',e=>{
         if(e.data.turn)aiResults.push(e.data.turn);
       });
     }
     postMessage(data,...args){
       if(this.script==='ai-worker.js')aiInputs.push(structuredClone(data));
       if(this.script==='reply-worker.js')window.previewRequests++;
       super.postMessage(data,...args);
     }
   };
 });
 p=await c.newPage();await p.goto(h.base);await p.waitForFunction(()=>!!G&&Rules.weatherReady(G));await p.locator('#aiDifficulty').selectOption('novice');await p.locator('[data-unit-type="shield"]').click();await p.locator('.cell[data-x="3"][data-y="3"]').click();await p.locator('#confirmTurn').click();await p.waitForFunction(()=>aiInputs.length===1);
 const before=await p.evaluate(()=>({input:aiInputs[0],gameId:G.gameId,weather:structuredClone(G.weather),actions:G.actionIds.length}));assert.equal(before.input.side,'black');
 assert.equal(before.input.difficulty,'novice');
 assert.equal(before.input.state.aiRevision,26);
 assert.equal(before.actions,1);
 assert.ok(await p.evaluate(()=>previewRequests>0));
 const expected=R.chooseAiTurn(before.input.state,before.input.side,R.aiRandom(before.input.state,before.input.side),{difficulty:before.input.difficulty});
 await p.reload();await p.waitForFunction(()=>aiResults.length>=1,null,{timeout:45000});const actual=await p.evaluate(()=>({turn:aiResults[0],gameId:G.gameId}));assert.equal(actual.gameId,before.gameId);for(const key of['move','skill','decision','search'])assert.deepEqual(actual.turn[key],expected[key]);await p.waitForFunction(()=>G.round>=2&&canAct(),null,{timeout:45000});assert.equal(await p.evaluate(()=>G.roundHistory.length),1);assert.equal(await p.evaluate(()=>G.actionIds.length),3);results.push({case:'refresh-does-not-reroll-AI-error-or-change-first-AI-hand',gameId:before.gameId,decision:actual.turn.decision,passed:true});await c.close();
 // A cloned pre-v26 save must keep its original policy until restart.
 const legacy=await h.context();
 p=await legacy.newPage();await p.goto(h.base);await p.waitForFunction(()=>G);
 await p.selectOption('#aiDifficulty','standard');
 await p.evaluate(()=>{
  const key='fangcun.local-game.v1';
  const save=JSON.parse(sessionStorage.getItem(key));
  delete save.state.aiRevision;
  sessionStorage.setItem(key,JSON.stringify(save));
 });
 await p.reload();await p.waitForFunction(()=>G);
 assert.equal(await p.evaluate(()=>G.aiRevision),25);
 assert.match(await p.locator('#difficultyHelp').textContent(),/舊局.*3輪/);
 const old=await p.evaluate(async()=>await requestAiTurn(G,'white',G.aiDifficulty));
 assert.equal(old.search.targetRounds,3);
 assert.equal(old.decision.mistakeRate,0);
 await p.click('#restartSolo');
 assert.deepEqual(await p.evaluate(()=>[G.aiRevision,G.aiDifficulty]),[26,'standard']);
 const current=await p.evaluate(async()=>await requestAiTurn(G,'white',G.aiDifficulty));
 assert.equal(current.search.targetRounds,2);
 assert.equal(current.decision.mistakeRate,.15);
 results.push({case:'old-save-uses-v25-and-restart-uses-v26',passed:true});
 await legacy.close();
 const fallback=await h.context({width:1366,height:768});await fallback.addInitScript(()=>{window.Worker=undefined;});p=await fallback.newPage();await p.goto(h.base);await p.waitForFunction(()=>G);await p.locator('.cell[data-x="3"][data-y="3"]').click();
 assert.match(await p.locator('#lethalNote').innerText(),/未能檢查/);
 assert.ok(await p.isEnabled('#confirmTurn'));
 const consistency=await p.evaluate(async()=>{const s=Rules.publicSnapshot(G);s.matchMode='vs-ai';const a=await requestAiTurn(s,'white','advanced'),b=Rules.chooseAiTurn(s,'white',Rules.aiRandom(s,'white'),{difficulty:'advanced'});return{same:JSON.stringify(a)===JSON.stringify(b),decision:a.decision,search:a.search};});assert.equal(consistency.same,true);assert.equal(consistency.search.targetRounds,1);assert.equal(consistency.decision.mistakeRate,.35);results.push({case:'no-Worker-fallback-uses-the-same-seed-and-depth',...consistency,passed:true});
 assert.deepEqual(h.errors,[]);console.log('PASS AI repeatability browser: '+results.length+' cases');
 }catch(e){results.push({error:e.stack});if(p)await p.screenshot({path:path.join(out,'failure.png'),fullPage:true}).catch(()=>{});throw e;}finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({level:'Controlled Chromium solo UI, real Worker / fallback / refresh; not public multiplayer or physical mobile',results,pageErrors:h.errors},null,2));await h.close();}})().catch(e=>{console.error(e);process.exitCode=1});
