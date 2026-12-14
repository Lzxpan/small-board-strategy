'use strict';
// Chromium, loopback only. Install recorded public positions via the test
// harness, never by adding a cheat or a stage unlock to the site.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const defense=require('../test/fixtures/gate3-defense-v0.1.25.json');
const dense=require('./fixtures/faction-replay.cjs').replay(require('../rules'))[14].post;
const out=process.argv[2]||'/tmp/fangcun-chapter';
const shot=(p,name)=>p.screenshot({path:path.join(out,name+'.png')});
async function sample(p,mode,reply,skip=false){
 await p.evaluate(({mode,reply,skip})=>{
   launchStage(1);FangcunBattleView.setPreference(boardEl,mode);
   function play(o,m){if(!Rules.applyTurn(G,o,m,{actionId:o+G.round}).ok)throw Error('fixture move');}
   play('white',{kind:'deploy',unitType:'shield',x:0,y:1});
   play('black',reply==='skip'?{kind:'skip'}:{kind:'deploy',unitType:'general',x:reply==='block'?1:5,y:1});
   if(!Rules.resolveRound(G,{}).ok)throw Error('fixture settlement');
   render();
   window.observed={frames:0,phases:[],bad:[],finished:false};
   function inspect(){
     const w=document.querySelector('.fc-battle-window'),o=window.observed;
     if(!w){o.finished=true;return;}
     const text=q=>document.querySelector(q).textContent;
     const phase=w.dataset.phase;
     if(!o.phases.includes(phase))o.phases.push(phase);
     const black=phase==='accounts'?G.morale.black:50;
     const visible=q=>getComputedStyle(document.querySelector(q)).visibility==='visible'&&
       document.querySelector(q).getClientRects().length;
     if(!text('#fieldRound').includes('1/6')||text('#fieldAction')!=='結算中'||
       text('#fieldBlack')!=='黑 '+black||parseInt(text('#blackMorale'))!==black||
       parseInt(text('#whiteMorale'))!==(phase==='accounts'?G.morale.white:50)||!text('#stageInfo').includes('1/6')||
       !text('#turnTitle').includes('第 1 輪結算中')||!text('#confirmReason').includes('第 1 輪結算中')||
       text('#roundNum')!=='01'||visible('#roundTransition')||visible('#missionNote')||
       !text('.fc-battle-accounts').endsWith(String(black)))o.bad.push([phase,text('#fieldBlack'),text('#stageInfo'),text('#confirmReason')]);
     o.frames++;
     requestAnimationFrame(inspect);
   }
   inspect();
   // Rerender while playing to exercise duplicate network/worker updates.
   render();
   if(skip){document.querySelector('.fc-battle-window-skip').click();FangcunBattleView.skip(boardEl);}
 },{mode,reply,skip});
 if(mode==='normal'&&!skip)await shot(p,'settling-'+reply);
 await p.waitForFunction(()=>window.observed.finished);
 const result=await p.evaluate(()=>({...window.observed,lesson:missionNote.innerText,round:fieldRound.innerText,
   actor:fieldAction.textContent,score:{...G.morale},hp:G.units.map(u=>u.hp),history:G.roundHistory.length,actions:G.actionIds.length}));
 assert.ok(result.frames>0);assert.deepEqual(result.bad,[]);assert.equal(result.actions,2);
 assert.equal(result.history,1);assert.match(result.round,/2\/6/);assert.equal(result.actor,'等電腦');
 if(reply==='block'){
   assert.deepEqual(result.score,{white:50,black:55});assert.deepEqual(result.hp,[13,13,11,15]);
   assert.match(result.lesson,/兩枚盾兵都存活.*未得解圍分.*B2 將.*A3/s);
 }else assert.match(result.lesson,/解圍 \+5.*A3、B2/);
 if(!skip)assert.ok(result.phases.includes('accounts'));
 return {mode,reply,skip,...result};
}

async function main(){
 const h=await startHarness(out);
 let p;
 const report=[];
 let zoomed;
 async function openIsolated(page){
   page.on('pageerror',err=>h.errors.push(err.message));
   await page.route('**/*',route=>{
     const url=route.request().url();
     if(url.startsWith(h.base+'/')||url.startsWith('data:'))return route.continue();
     h.network.push(url.split('?')[0]);return route.abort();
   });
   await page.goto(h.base+'/?play=1');
   await page.waitForFunction(()=>G);
 }
 try{
   const ctx=await h.context({width:375,height:844});
   p=await ctx.newPage();p.setDefaultTimeout(12000);
   let release;
   const loading=new Promise(resolve=>{release=resolve;});
   await p.route('**/game.js*',async r=>{await loading;await r.continue();},{times:1});
   try{
     await p.goto(h.base+'/?home=1',{waitUntil:'commit'});
     await p.waitForFunction(()=>typeof syncFieldStatus==='function');
     await p.evaluate(()=>{dispatchEvent(new Event('scroll'));dispatchEvent(new Event('resize'));});
   }finally{release();}
   await p.waitForSelector('#homeScreen');assert.deepEqual(h.errors,[]);
   report.push({earlyResizeAndScroll:true});
   await p.click('[data-route=road]');
   await p.click('[data-start-stage]');await p.locator('.cell[aria-label^="A2"]').click();
   assert.match(await p.locator('#battlePreview').innerText(),/對手尚未佈陣.*A2 可接氣.*解圍分未定.*兩氣.*解圍 \+5/s);
   await p.evaluate(()=>document.fonts.ready);await shot(p,'a2-preview');
   for(const mode of ['normal','fast','static'])report.push(await sample(p,mode,'block'));
   await shot(p,'held-no-rescue');
   report.push(await sample(p,'normal','block',true));
   report.push(await sample(p,'fast','skip'));await shot(p,'held-rescue');
   report.push(await sample(p,'fast','far'));
   const id=await p.evaluate(()=>{
     launchStage(1);FangcunBattleView.setPreference(boardEl,'normal');
     for(const [i,side] of G.order.entries())Rules.applyTurn(G,side,{kind:'deploy',unitType:i?'general':'shield',x:i,y:1},{actionId:side+G.round});
     Rules.resolveRound(G,{});render();return G.gameId;
   });
   assert.ok(await p.locator('.fc-battle-window').count());
   await p.reload();await p.waitForFunction(()=>G?.round===2&&canAct());
   const restored=await p.evaluate(()=>[G.gameId,G.roundHistory.length,G.morale.black,!!document.querySelector('.fc-battle-window'),missionNote.innerText]);
   assert.deepEqual(restored.slice(0,4),[id,1,55,false]);assert.match(restored[4],/B2 將/);
   report.push({restored});
   // New 16-round gate, one credited defense. Use exact public inputs from
   // the offline corpus. Verify no rewards or next-round UI before the last blow.
   const finish=await p.evaluate(f=>{
     book.seals.fill(1,0,2);book.trained=f.trained;writeBook();launchStage(3);
     // This is the v25 archived defense, not a new ladder sample.
     G.rulesVersion='fc-rules-8';G.aiRevision=25;delete G.linkAnchor;
     for(const row of f.rows){
       for(const side of G.order)if(!Rules.applyTurn(G,side,row[side].move,{actionId:G.round+side}).ok)throw Error('illegal history');
       if(!Rules.resolveRound(G,{white:row.white.skill,black:row.black.skill}).ok)throw Error('invalid resolution');
     }
     render();render();
     return [!!document.querySelector('.fc-battle-window'),fieldRound.textContent,fieldAction.textContent,document.querySelector('#result').open,book.seals[2]];
   },defense);
   assert.deepEqual(finish,[true,'第 16/16 輪','結算中',false,0]);
   await p.click('.fc-battle-window-skip');await p.waitForSelector('#result[open]');
   assert.match(await p.locator('#resultTitle').innerText(),/黑方獲勝/);
   assert.match(await p.locator('#stageRewards').innerText(),/任務通關.*6\/6.*第 8 輪.*E2 盾架盾/s);
   await shot(p,'boss-result');
   const ending=()=>p.evaluate(()=>[G.roundHistory.length,G.actionIds.length,G.morale.white,G.morale.black,G.reward.earned,book.seals[2]]);
   assert.deepEqual(await ending(),[16,32,23,53,1,1]);
   await p.reload();await p.waitForSelector('#result[open]');
   assert.deepEqual(await ending(),[16,32,23,53,1,1]);
   await p.click('.retry-tip');
   assert.equal(await p.locator('.review-grid:visible').count(),1);
   assert.match(await p.locator('#reviewPiece').innerText(),/E2/);
   await p.click('#reviewSwitch button:last-child');assert.equal(await p.locator('.review-grid:visible [aria-pressed=true]').getAttribute('data-coord'),'E2');
   await shot(p,'retry-review');await p.keyboard.press('Escape');
   await p.click('#nextStage');assert.equal(await p.evaluate(()=>G.campaign.stage),4);
   report.push({finish,defense:true});
   for(const width of [1366,375,683]){
     if(width===1366)await p.setViewportSize({width,height:768});
     if(width===375){
       p=await h.browser.newPage({hasTouch:true,viewport:{width,height:844}});
       await openIsolated(p);
     }
     if(width===683){
       const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'fangcun-review-'));
       fs.mkdirSync(path.join(dir,'Default'));
       fs.writeFileSync(path.join(dir,'Default/Preferences'),JSON.stringify({partition:{default_zoom_level:{x:Math.log(2)/Math.log(1.2)}}}));
       zoomed=await h.browser.browserType().launchPersistentContext(dir,{headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',
         viewport:null,args:['--no-sandbox','--window-size=1366,768']});
       p=await zoomed.newPage();await openIsolated(p);
       assert.deepEqual(await p.evaluate(()=>[devicePixelRatio,innerWidth,visualViewport.scale,getComputedStyle(document.body).zoom]),[2,683,1,'1']);
     }
     const height=await p.evaluate(()=>innerHeight);
     await p.evaluate(g=>{cancelPresentations();lastPresentedGame=null;G=g;resetDraft();render();openRoundReview(15,document.querySelector('#battleMenu'));},dense);
     const grids=p.locator('.review-grid:visible');
     assert.equal(await grids.count(),width===1366?2:1);
     const focus=grids.first().locator('[data-coord="B3"]');
     if(width===375)await focus.tap();else await focus.click();
     assert.match(await p.locator('#reviewPiece').innerText(),/B3.*13.*8.*實扣 5/);
     if(width!==1366)await p.click('#reviewSwitch button:last-child');
     await grids.first().locator('[data-coord="B3"]').focus();await p.keyboard.press('ArrowRight');
     assert.match(await p.locator('#reviewPiece').innerText(),/C3.*陣亡/);
     const metrics=await p.evaluate(()=>{
       const visible=[...document.querySelectorAll('.review-token')].filter(t=>t.offsetWidth);
       const gaps=visible.map(t=>{
         const name=document.createRange();name.selectNodeContents(t.firstChild);
         return t.lastChild.getBoundingClientRect().top-name.getBoundingClientRect().bottom;
       });
       return {twoDigits:visible.some(t=>t.lastChild.textContent.length===2),minGap:Math.min(...gaps),
         overflow:roundReview.scrollWidth-roundReview.clientWidth};
     });
     if(width===683){
       // With viewport:null the default Playwright clip can crop a zoomed page.
       const cdp=await p.context().newCDPSession(p);
       const {data}=await cdp.send('Page.captureScreenshot',{format:'png'});
       fs.writeFileSync(path.join(out,'review-683.png'),Buffer.from(data,'base64'));
       await cdp.detach();
     }else await shot(p,'review-'+width);
     report.push({viewport:[width,height],dense:true,touch:width===375,zoom:width===683?2:1,metrics});
     assert.ok(metrics.twoDigits&&metrics.minGap>=0&&metrics.overflow<=0,'HP and unit labels must fit '+width+' '+JSON.stringify(metrics));await p.keyboard.press('Escape');
   }
   assert.deepEqual(h.errors,[]);assert.deepEqual(h.network,[]);
   console.log('PASS first chapter: preview, simultaneous presentation, reload, completion and review',report.length);
 }catch(e){
   if(p)await shot(p,'failure').catch(()=>{});report.push({error:e.stack});throw e;
 }finally{
   fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({report,errors:h.errors},null,2));await zoomed?.close();await h.close();
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
