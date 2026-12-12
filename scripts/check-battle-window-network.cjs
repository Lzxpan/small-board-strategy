'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs'),{ready,chooseMove}=require('./check-waiting-browser.cjs');
const out=process.argv[2]||'/tmp/fangcun-battle-window-network';
(async()=>{const h=await startHarness(out),results=[];let a,b,guestBrowser;try{
 const ca=await h.context({width:1366,height:768},{profile:'TianShi-D5'});
 guestBrowser=await h.browser.browserType().launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const cb=await guestBrowser.newContext({viewport:{width:375,height:844}});
 await cb.addInitScript(()=>{try{localStorage.setItem('fangcun.rulesProfile','TianShi-D5');localStorage.setItem('fangcun.dice.fast-forward.v1','1');}catch{}});
 await cb.route('**/*',route=>route.request().url().startsWith(h.base+'/')||route.request().url().startsWith('data:')?route.continue():route.abort());
 await cb.route('**/online-config.js*',route=>route.fulfill({contentType:'text/javascript',body:'window.FANGCUN_ONLINE_CONFIG='+JSON.stringify({transport:'relay',relayUrls:[h.relay.url]})}));
 cb.on('page',p=>p.on('pageerror',e=>h.errors.push(e.message)));
 await ca.addInitScript(()=>{try{localStorage.setItem('fangcun.battle-view.preference.v1','normal')}catch{}});await cb.addInitScript(()=>{try{localStorage.setItem('fangcun.battle-view.preference.v1','static')}catch{}});
 a=await ca.newPage();b=await cb.newPage();for(const p of[a,b]){await p.goto(h.base+"/?play=1");await p.locator('#matchMode').selectOption('online');}
 await a.locator('#createInvite').click();await b.locator('#inviteCode').fill(await a.locator('#inviteCode').inputValue());await b.locator('#joinInvite').click();await Promise.all([ready(a),ready(b)]);await Promise.all([a,b].map(p=>p.waitForFunction(()=>Rules.weatherReady(G))));
 const snap=p=>p.evaluate(()=>Rules.publicSnapshot(G));const start=await Promise.all([snap(a),snap(b)]);assert.deepEqual(start[0],start[1]);
 await chooseMove(a,'spear','D4');await a.locator('#confirmTurn').dblclick();await b.waitForFunction(()=>G.confirmations.white);await chooseMove(b,'shield','D5');await b.locator('#confirmTurn').dblclick();await Promise.all([a,b].map(p=>p.waitForFunction(()=>G.round===2&&Rules.weatherReady(G))));const r1=await Promise.all([snap(a),snap(b)]);assert.deepEqual(r1[0],r1[1]);assert.equal(r1[0].actionIds.length,2);
 const modes=await Promise.all([a,b].map(p=>p.evaluate(()=>FangcunBattleView.getTiming(document.querySelector('#board')))));assert.equal(modes[0].mode,'3d');assert.equal(modes[0].playing,true);assert.equal(modes[1].mode,'2d');
 // Capture without serially blocking the second move behind two screenshots.
 const screenshots=Promise.all([a.screenshot({path:path.join(out,'host-normal-battle.png')}),b.screenshot({path:path.join(out,'guest-simplified-battle.png')})]);
 await b.locator('.fc-battle-window-skip').click();
 // Guest legally starts round 2 while host is still watching round 1.
 await chooseMove(b,'shield','C5');await b.locator('#confirmTurn').dblclick();await a.waitForFunction(()=>G.confirmations.black);
 const independent=await a.evaluate(()=>({playing:FangcunBattleView.getTiming(document.querySelector('#board')).playing,round:G.round,blackConfirmed:!!G.confirmations.black,actions:G.actionIds.length}));assert.equal(independent.playing,true,'remote action must arrive before host cinema finishes');assert.equal(independent.blackConfirmed,true);assert.equal(independent.actions,3);assert.deepEqual(await snap(a),await snap(b));
 await a.locator('.fc-battle-window-skip').click();await screenshots;const beforeReload=await snap(a);await a.reload();await Promise.all([ready(a),ready(b)]);await a.waitForFunction(()=>Rules.weatherReady(G));assert.deepEqual(await snap(a),beforeReload);assert.equal(await a.locator('.fc-battle-window').count(),0);assert.equal(await a.locator('.fc-turn-dice-overlay').count(),0);
 await chooseMove(a,'spear','D6');await a.locator('#confirmTurn').dblclick();await Promise.all([a,b].map(p=>p.waitForFunction(()=>G.round===3&&Rules.weatherReady(G))));const r2=await Promise.all([snap(a),snap(b)]);assert.deepEqual(r2[0],r2[1]);assert.equal(r2[0].actionIds.length,4);assert.equal(r2[0].roundHistory.length,2);
 await b.evaluate(()=>FangcunBattleView.skip(document.querySelector('#board')));const final=await snap(b);await b.reload();await Promise.all([ready(a),ready(b)]);await b.waitForFunction(()=>Rules.weatherReady(G));assert.deepEqual(await snap(b),final);assert.equal(await b.locator('.fc-battle-window').count(),0);
 results.push({case:'independent-normal-and-2d-speeds-skip-refresh-and-once-only-resolution',browserProcesses:2,passed:true,gameId:final.gameId,profiles:[start[0].profile,start[1].profile],r1,r2,independent,modes});assert.deepEqual(h.errors,[]);console.log('PASS battle window network: independent encrypted Chromium endpoints, two rounds / four actions');
 }catch(e){results.push({error:e.stack});for(const[p,n]of[[a,'host'],[b,'guest']])if(p)await p.screenshot({path:path.join(out,n+'-failure.png'),fullPage:true}).catch(()=>{});throw e;}finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({level:'Two separately launched Chromium browsers / independent identities over controlled encrypted loopback; NOT public internet or physical mobile',results,pageErrors:h.errors},null,2));await guestBrowser?.close();await h.close();}})().catch(e=>{console.error(e);process.exitCode=1});
