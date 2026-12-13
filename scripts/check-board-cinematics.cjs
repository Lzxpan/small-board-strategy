'use strict';
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const out=process.argv[2]||'/tmp/fangcun-board-cinematics';
async function flankFixture(page){return page.evaluate(()=>{
 cancelPresentations();FangcunDiceView.setFastForward(true);G=Rules.createState({round:6,profile:'TianShi-D5',gameId:'zero-share-flank'});
 for(const[side,type,x,y]of[['black','shield',2,2],['black','spear',2,4],['white','shield',3,2],['white','shield',2,3]])Rules.addUnit(G,side,type,x,y);
 Rules.setRoundWeather(G,{white:[3,4],black:[1,1]});render();
 Rules.applyTurn(G,'white',{kind:'skip'},{actionId:'fixture-w'});Rules.applyTurn(G,'black',{kind:'skip'},{actionId:'fixture-b'});Rules.resolveRound(G);Rules.setRoundWeather(G,{white:[3,4],black:[3,4]});render();
 return {snapshot:Rules.publicSnapshot(G),hp:G.lastSettlement.hp.find(r=>r.coord==='C4'),attacks:G.lastSettlement.visual.attacks};
});}
async function main(){const h=await startHarness(out),results=[];let page;try{
 if(process.argv.includes('--flank-only')){
  const c=await h.context(),baseline=process.env.FANGCUN_PRESENTATION_BASELINE;
  if(baseline)for(const file of['battle-view.js','battle-view.css','presentation-flow.js'])await c.route('**/'+file+'*',route=>route.fulfill({contentType:file.endsWith('.css')?'text/css':'text/javascript',body:execFileSync('git',['show',baseline+':'+file],{cwd:h.root})}));
  page=await c.newPage();await page.goto(h.base);await page.waitForFunction(()=>!!G);const fixture=await flankFixture(page);assert.deepEqual([fixture.hp.before,fixture.hp.after],[14,12]);assert.deepEqual(fixture.attacks.filter(e=>e[1]===4).map(e=>e.slice(0,3)),[[1,4,0],[2,4,3]]);
  results.push({case:'exact-formal-regression',baseline:baseline||'working-tree',fixture});await page.screenshot({path:path.join(out,'flank-regression.png'),fullPage:true});
  const labels=await page.locator('.fc-battle-trace title').allTextContents();assert.equal(labels.some(t=>t.includes('C3→C4')),false,'zero share must not draw a C3→C4 attack even when flank=1');results.at(-1).passed=true;console.log('PASS exact formal zero-share regression');return;
 }
 for(const viewport of[{width:1366,height:768},{width:375,height:844}]){
  const c=await h.context(viewport,{profile:'TianShi-D5'});await c.addInitScript(()=>{try{localStorage.setItem('fangcun.dice.fast-forward.v1','0');localStorage.setItem('fangcun.battle-view.preference.v1','normal');}catch{}});
  page=await c.newPage();await page.goto(h.base);await page.locator('.fc-turn-dice-overlay').waitFor();await page.locator('#board').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>{const a=document.querySelector('.fc-turn-dice-overlay')?.getBoundingClientRect(),b=document.querySelector('#board').getBoundingClientRect();return a&&Math.abs(a.y-b.y)<2;});
  const before=await page.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G)));
  const layout=await page.evaluate(()=>{const o=document.querySelector('.fc-turn-dice-overlay'),p=o.querySelector('.fc-turn-dice-panel'),b=document.querySelector('#board'),r=o.getBoundingClientRect(),q=b.getBoundingClientRect();return{overlay:[r.x,r.y,r.width,r.height],board:[q.x,q.y,q.width,q.height],background:getComputedStyle(o).backgroundColor,panel:getComputedStyle(p).backgroundColor,backdrop:getComputedStyle(o).backdropFilter,bodyOverflow:getComputedStyle(document.body).overflow};});
  assert.ok(layout.overlay.every((v,i)=>Math.abs(v-layout.board[i])<2),JSON.stringify(layout));assert.equal(layout.background,'rgba(0, 0, 0, 0)');assert.equal(layout.panel,'rgba(0, 0, 0, 0)');assert.equal(layout.backdrop,'none');assert.notEqual(layout.bodyOverflow,'hidden');assert.equal(await page.locator('.fc-turn-dice-backdrop').count(),0);
  await page.screenshot({path:path.join(out,`${viewport.width}-dice-rolling.png`)});
  await page.locator('.cell[data-x="0"][data-y="3"]').click();assert.deepEqual(await page.evaluate(()=>[draft.move.x,draft.move.y]),[0,3]);
  await page.locator('.cell[data-x="1"][data-y="3"]').focus();await page.keyboard.press('Enter');assert.deepEqual(await page.evaluate(()=>[draft.move.x,draft.move.y]),[1,3],'dice must not consume board Enter');
  assert.equal(await page.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G))),before);
  await page.locator('.fc-turn-dice-overlay[data-phase="result"]').waitFor();const result=await page.evaluate(()=>({roll:G.weather.rolls.white,faces:[...document.querySelectorAll('.fc-turn-dice-overlay .fc-die')].map(n=>Number(n.dataset.face)),text:document.querySelector('.fc-turn-dice-result').textContent}));assert.deepEqual(result.faces,result.roll.faces);assert.ok(result.text.includes(String(result.roll.total)));await page.screenshot({path:path.join(out,`${viewport.width}-dice-result.png`)});
  await page.keyboard.press('Escape');assert.equal(await page.locator('.fc-turn-dice-overlay').count(),0);assert.equal(await page.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G))),before);
  results.push({case:'transparent-board-dice-and-mouse-keyboard-still-operate',viewport,layout,result,passed:true});
  const fixture=await flankFixture(page);assert.deepEqual([fixture.hp.before,fixture.hp.after],[14,12]);assert.deepEqual(fixture.attacks.filter(a=>a[1]===4).map(a=>a.slice(0,3)),[[1,4,0],[2,4,3]]);
  const window=page.locator('.fc-battle-window');assert.equal(await window.getAttribute('role'),'dialog');assert.equal(await window.getAttribute('aria-modal'),'false');assert.match(await window.locator('h2').innerText(),/第 6 輪交戰/);assert.equal(await window.locator('.fc-battle-piece').count(),4);assert.equal(await page.locator('#board .fc-battle-overlay').count(),0);
  assert.equal(await window.locator('.fc-battle-trace[data-source-id="1"][data-target-id="4"]').count(),0);assert.equal(await window.locator('.fc-battle-unit[data-unit-id="1"][data-strikes="C4"]').count(),0);assert.equal(await window.locator('.fc-battle-trace[data-source-id="2"][data-target-id="4"]').count(),1);assert.equal(await window.locator('[data-coord="C4"] .fc-battle-flank').count(),1);assert.equal(await window.locator('[data-coord="C4"] .fc-battle-flank').textContent(),'有夾擊');assert.doesNotMatch(await page.locator('.fc-battle-live').innerText(),/C3→C4|夾擊\s*[＋+]1/);
  // Sample actual attack frames. Playwright polling + a fixed sleep can
  // otherwise take both readings after the character has returned home.
  await page.evaluate(()=>{
    const win=document.querySelector('.fc-battle-window');
    const hp=win.querySelector('[data-coord="C4"] .fc-battle-hp');
    const attacker=win.querySelector('.fc-battle-unit[data-unit-id="2"][data-strikes="C4"] .fc-battle-piece');
    window.observedHp=[];window.attackFrames=[];
    new MutationObserver(()=>observedHp.push(hp.textContent)).observe(hp,{subtree:true,childList:true,characterData:true});
    function sample(){
      if(!win.isConnected)return;
      if(win.dataset.phase==='attack'){
        const transform=getComputedStyle(attacker).transform;
        const pose=attacker.querySelector('.fc-warrior.has-poses')?.style.backgroundPosition;
        const matrix=new DOMMatrixReadOnly(transform);
        attackFrames.push({transform,pose,x:matrix.m41,scale:matrix.a,hp:hp.textContent});
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  await page.waitForFunction(()=>attackFrames.some(f=>f.hp==='12/14'));
  const hpBar=await window.locator('[data-coord="C4"] .fc-battle-meter i').evaluate(n=>n.style.width);assert.ok(Math.abs(parseFloat(hpBar)-12/14*100)<.01);const bounds=await window.boundingBox();assert.ok(bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=viewport.width+1&&bounds.y+bounds.height<=viewport.height+1);assert.ok((await window.locator('.fc-battle-window-skip').boundingBox()).height>=44);
  await page.screenshot({path:path.join(out,`${viewport.width}-battle-attack.png`)});await page.waitForFunction(()=>!FangcunBattleView.getTiming(document.querySelector('#board')).playing);assert.equal(await page.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G))),JSON.stringify(fixture.snapshot));assert.deepEqual(await page.evaluate(()=>observedHp),['12/14'],'one target HP update, independent of the number of attack shares');
  const frames=await page.evaluate(()=>attackFrames);
  // Small duels stage black on the right. Distinguish lunging from hit recoil.
  const motion=frames.find(f=>f.x < -5 && f.scale>1 && f.pose);
  assert.ok(motion,'C5 must visibly lunge left toward C4 with its character pose loaded');
  assert.ok(frames.slice(frames.indexOf(motion)+1).some(f=>f.pose && f.pose!==motion.pose && f.x>motion.x+3),
    'The character must both change articulated pose and return from the strike');
  results.push({case:'formal-zero-share-flank-and-independent-miniature-battle',viewport,fixture,motion,timing:await page.evaluate(()=>FangcunBattleView.getTiming(document.querySelector('#board'))),passed:true});
  await page.evaluate(()=>{const s=structuredClone(G.lastSettlement);s.hp=s.hp.map(r=>({...r,maxHp:Rules.maxHp(Rules.unitById(G,r.id))}));delete s.visual;s.attackEvents=[];FangcunBattleView.render(document.querySelector('#board'),{gameId:'legacy-no-sources',settlement:s,units:G.units});});assert.equal(await page.locator('.fc-battle-window .fc-battle-trace').count(),0);assert.equal(await page.locator('.fc-battle-window .fc-battle-unit[data-strikes]').count(),0);assert.ok(await page.locator('.fc-battle-window .fc-battle-piece').count()>0);await page.locator('.fc-battle-window-skip').click();
  results.push({case:'legacy-without-sources-only-shows-official-target-HP',viewport,passed:true});await c.close();
 }
 assert.deepEqual(h.errors,[]);console.log('PASS board cinematics: '+results.length+' groups');
 }catch(e){results.push({error:e.stack});if(page)await page.screenshot({path:path.join(out,'failure.png'),fullPage:true}).catch(()=>{});throw e;}finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({level:'Real headless Chromium, controlled engine fixtures; not public internet or physical mobile',results,pageErrors:h.errors},null,2));await h.close();}}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={flankFixture};
