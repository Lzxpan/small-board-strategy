'use strict';
const path=require('node:path'), fs=require('node:fs'), assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const {gate,comeback}=require('../test/fixtures/chronicle.cjs');
const C=require('../chronicle');
const out=process.argv[2]||'/tmp/fangcun-chronicle';
const testGame=gate('3-24');
const example=comeback();
async function show(p,state){
  await p.evaluate(s=>{
    for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
    cancelAiSearch(); if(aiTimer)clearTimeout(aiTimer);
    cancelPresentations();setGameProfile(s.profile);G=s;
    draft=emptyDraft();resultDismissed=true;render();openBattleDrawer('history');
  },state);
}
async function run(){
 const h=await startHarness(out),checks=[];
 let p;
 try{
 for (const width of [1366,375]){
  const c=await h.context({width,height:width===375?844:768});
  await c.grantPermissions(['clipboard-write','clipboard-read'],{origin:h.base});
  p=await c.newPage();p.setDefaultTimeout(7500);await p.goto(h.base);
  await show(p,testGame);
  const log=p.locator('#log');
  assert.equal(await log.locator('.chronicle-round').count(),24);
  assert.equal(await log.locator('.chronicle-round[open]').count(),1);
  await log.getByText('複製全文',{exact:true}).click();
  await log.locator('[role=status]').getByText(/已依回合/).waitFor();
  const text=await p.evaluate(()=>navigator.clipboard.readText());
  assert.equal(text,C.plain(C.build(testGame)));
  const [file]=await Promise.all([p.waitForEvent('download'),log.getByText('下載文字檔').click()]);
  assert.equal(fs.readFileSync(await file.path(),'utf8'),'\ufeff'+text);
  await log.getByText('首輪',{exact:true}).click();
  assert.match(await p.evaluate(()=>document.activeElement.innerText),/第 1 輪/);
  await log.locator('select').selectOption({label:'第 11 輪'});
  assert.match(await p.evaluate(()=>document.activeElement.innerText),/第 11 輪/);
  await log.getByText('末輪',{exact:true}).click();
  assert.match(await p.evaluate(()=>document.activeElement.innerText),/第 24 輪/);
  await log.locator('.chronicle-round').first().getByText('回看盤面').click();
  assert.equal(await p.locator('.review-grid').count(),2);
  await p.keyboard.press('Escape');
  await show(p,example);
  await p.evaluate(async()=>{await document.fonts.ready;document.querySelector('#battleDrawer').scrollTop=0;});
  const card=log.locator('.chronicle-round');
  assert.match(await card.innerText(),/白方落後 5 → 白方領先 3/);
  await card.getByText('佈陣、技能與交戰明細').click();
  assert.match(await card.innerText(),/B2 盾兵.*傷害 6，實扣 3/);
  await card.getByText('佈陣、技能與交戰明細').click();
  await p.evaluate(()=>{
    const rect=q=>document.querySelector(q).getBoundingClientRect();
    document.querySelector('#battleDrawer').scrollTop+=rect('#log .chronicle-result').top-rect('#battleDrawer .drawer-heading').bottom-10;
  });
  await p.waitForTimeout(240);
  await p.screenshot({path:path.join(out,width+'-reversal.png')});
  assert.ok(await p.locator('#battleDrawer').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  await p.locator('#battleDrawer [data-archive]').click();
  await p.locator('.archive-row').first().waitFor();
  assert.equal(await p.locator('.archive-row').count(),1);
  await p.locator('[data-archive-type=trials]').click();
  await p.locator('.archive-row').first().getByText(/對照/).first().click();
  assert.equal(await p.locator('#archiveReport .chronicle-round').count(),24);
  await p.locator('#archiveReport').getByText('首輪',{exact:true}).click();
  await p.locator('#archiveReport .chronicle-round').last().getByText('回看盤面').click();
  assert.match(await p.locator('#reviewTitle').innerText(),/第 1 輪/);
  await p.keyboard.press('Escape');
  await p.goto(h.base+'/?home=1');
  await p.click('.home-tools [data-archive]');
  await p.locator('.archive-row').first().waitFor();
  assert.equal(await p.locator('.archive-row').count(),1);
  await p.locator('.archive-row').first().getByText(/自由對戰/).click();
  assert.match(await p.locator('#archiveReport').innerText(),/39.*36/s);
  await p.getByText('返回對局列表').click();
  p.once('dialog',d=>d.accept());
  await p.getByText('刪除',{exact:true}).click();
  await p.locator('#archiveList').getByText('還沒有完賽戰報。').waitFor();
  if(width===1366){
    await p.goto(h.base);
    await p.evaluate(s=>{
      for(let i=0;i<22;i++)BattleReports.update({...s,gameId:'test-'+i});
    },example);
    await p.waitForFunction(()=>new Promise(resolve=>{
      const req=indexedDB.open('fangcun.chronicle');
      req.onsuccess=()=>{
        const count=req.result.transaction('matches').objectStore('matches').count();
        count.onsuccess=()=>resolve(count.result===20);
        req.result.close();
      };
    }));
    await p.evaluate(s=>BattleReports.update({...s,gameId:'test-0'}),example);
    await p.click('#battleMenu');await p.click('#tabHistory');await p.click('#battleDrawer [data-archive]');
    await p.locator('.archive-row').first().waitFor();
    assert.equal(await p.locator('.archive-row').count(),20);
  }
  // Starting another game from the report must follow the current game's
  // level, even when the menu default in storage is different.
  await p.goto(h.base+'/?play=1');
  const level=width===1366?'hard':'advanced';
  await show(p,{...example,gameId:'again-'+level,aiDifficulty:level});
  await p.evaluate(()=>localStorage.setItem('fangcun.aiDifficulty','novice'));
  await p.locator('#log').getByText('返回結算').click();
  assert.equal(await p.inputValue('#nextAiDifficulty'),level);
  await p.click('#resultRestart');
  await p.waitForFunction(()=>!G.done && G.round===1);
  assert.deepEqual(await p.evaluate(()=>[G.aiDifficulty,Rules.settingsFor(G).roundLimit,G.roundHistory.length]),[level,24,0]);
  checks.push({width,lines:text.split('\n').length,rematch:level,passed:true});
  console.log('PASS archive, copy, download, R1–24, saved-board review, deletion',width);
  await c.close();
 }
 const c=await h.context();await c.addInitScript(()=>Object.defineProperty(window,'indexedDB',{value:null}));
 p=await c.newPage();await p.goto(h.base);await show(p,example);
 await p.locator('.chronicle-error').waitFor({timeout:4000});
 assert.ok(await p.locator('#log').getByText('下載文字檔').isEnabled());
 assert.deepEqual(h.errors,[]);console.log('PASS unavailable storage');
 }catch(e){
   await p?.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});
   console.error(h.errors);throw e;
 }finally{
   fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify({checks,errors:h.errors},null,2));
   await h.close();
 }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
