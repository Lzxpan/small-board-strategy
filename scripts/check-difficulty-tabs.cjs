'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const out=process.argv[2]||'/tmp/fangcun-difficulty-tabs';
async function finish(page){return page.evaluate(()=>{
 cancelAiSearch();cancelPresentations();const difficulty=G.aiDifficulty,gameId=G.gameId;
 G=Rules.createState({mode:'vs-ai',profile:'A-fix-D5',gameId,round:24});G.aiDifficulty=difficulty;
 for(const side of G.order)Rules.applyTurn(G,side,{kind:'skip'},{actionId:'end-'+side});Rules.resolveRound(G);render();return{gameId:G.gameId,difficulty:G.aiDifficulty,round:G.round,result:G.result};
});}
async function state(page){return page.evaluate(()=>({gameId:G.gameId,difficulty:G.aiDifficulty,round:G.round,units:G.units.length,morale:G.morale,current:document.querySelector('#aiDifficulty').value,next:document.querySelector('#nextAiDifficulty').value}));}
(async()=>{const h=await startHarness(out),results=[];let pages=[];try{
 const c=await h.context({width:1366,height:768});await c.addInitScript(()=>{const Native=Worker;window.Worker=class extends Native{postMessage(m,...args){window.lastWorkerDifficulty=m.difficulty;super.postMessage(m,...args);}};});
 for(const difficulty of['hard','advanced','novice']){const p=await c.newPage();pages.push(p);await p.goto(h.base);await p.waitForFunction(()=>!!G);await p.locator('#aiDifficulty').selectOption(difficulty);}
 const [a,b,third]=pages;const endings=await Promise.all(pages.map(finish));const shown=await Promise.all(pages.map(state));
 await a.locator('#nextAiDifficulty').selectOption('hard');await b.locator('#nextAiDifficulty').selectOption('novice');await third.locator('#nextAiDifficulty').selectOption('standard');
 await a.locator('#resultRestart').click();const restartA=await state(a);results.push({case:'three-tabs-hard-rematch-does-not-read-other-tab-standard',endings,shown,restartA});assert.equal(restartA.difficulty,'hard','A explicitly chose hard; C must not replace it with standard');assert.equal(restartA.current,'hard');assert.notEqual(restartA.gameId,endings[0].gameId);assert.equal(restartA.units,0);assert.equal(restartA.round,1);assert.deepEqual(restartA.morale,{white:50,black:50});results.at(-1).passed=true;
 await b.locator('#resultRestart').click();const restartB=await state(b);assert.equal(restartB.difficulty,'novice');assert.equal(restartB.next,'novice');assert.equal((await state(a)).difficulty,'hard');results.push({case:'advanced-to-novice-after-other-tab-restarts',restartB,passed:true});
 // The default next-game selector must reflect this game, not its initial dropdown value.
 assert.deepEqual(shown.map(s=>s.next),['hard','advanced','novice']);await finish(a);assert.equal((await state(a)).next,'hard');await a.locator('#resultRestart').click();assert.equal((await state(a)).difficulty,'hard');results.push({case:'single-tab-hard-to-hard-default-visible-selection',passed:true});
 await third.locator('#resultRestart').click();await third.locator('#aiDifficulty').selectOption('advanced');await a.locator('#restartSolo').click();assert.equal((await state(a)).difficulty,'hard');assert.equal((await state(third)).difficulty,'advanced');results.push({case:'empty-board-restart-keeps-own-level',passed:true});
 await a.locator('[data-unit-type="shield"]').click();await a.locator('.cell[data-x="3"][data-y="3"]').click();await a.locator('#confirmTurn').click();await a.waitForFunction(()=>G.round>=2&&canAct(),null,{timeout:45000});assert.equal(await a.evaluate(()=>lastWorkerDifficulty),'hard');assert.equal((await state(a)).difficulty,'hard');assert.equal(await a.locator('#aiDifficulty').isDisabled(),true);results.push({case:'worker-uses-page-owned-level-after-cross-tab-writes',passed:true});
 assert.deepEqual(h.errors,[]);console.log('PASS difficulty tabs: '+results.length+' scenarios');
 }catch(e){results.push({error:e.stack});for(let i=0;i<pages.length;i++)await pages[i].screenshot({path:path.join(out,'tab-'+i+'-final.png'),fullPage:true}).catch(()=>{});throw e;}finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({level:'Real Chromium same-origin tabs sharing localStorage; controlled official terminal fixture, not complete playtests',results,pageErrors:h.errors},null,2));await h.close();}})().catch(e=>{console.error(e);process.exitCode=1});
