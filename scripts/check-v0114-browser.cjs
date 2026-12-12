'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const R=require('../rules.js'),F=require('../test/fixtures/decision-preview.cjs')(R);
const {startHarness}=require('./fixtures/browser-harness.cjs');
const output=process.argv[2]||'/tmp/fangcun-v0114-browser';
const baseline=process.env.FANGCUN_V0114_BASELINE;
function terminal(white=22,black=0,round=17,reserve=false){
 const s=R.createState({mode:'online',gameId:'constructed-terminal',round,morale:{white,black}});
 if(reserve){R.addUnit(s,'white','general',-1,-1,{inReserve:true,hp:7});R.addUnit(s,'black','general',-1,-1,{inReserve:true,hp:6});}
 for(const side of s.order)assert.ok(R.applyTurn(s,side,{kind:'skip'},{actionId:'terminal-'+side}).ok);
 assert.ok(R.resolveRound(s).ok);return s;
}
async function fixture(p,state,{render=true}={}){
 await p.evaluate(({state,paint})=>{
  cleanupOnline();if(aiTimer)clearTimeout(aiTimer);
  for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
  G=Rules.copyState(state);draft=emptyDraft();inspectedUnitId=null;if(typeof placementFeedback!=='undefined')placementFeedback=null;skillNotice='';busy=false;resolving=false;lastSubmitted=null;roundFlow=[];resultDismissed=false;choicePanels={move:false,skill:false};
  net={stage:'match',host:true,color:'white',ready:true,partnerId:'qa-peer',userId:'qa-self',gameId:G.gameId,matchPhase:'playing',chat:{messages:[],unread:0},send:async()=>{}};
  document.querySelector('#matchMode').value='online';if(paint)window.render();
 },{state,paint:render});
}
const cell=(p,name)=>p.locator('button.cell[aria-label^="'+name+'"]');
async function selectMove(p,f){
 if(f.move.kind==='skip'){
  await p.locator('[data-choice-panel="move"]').evaluate(el=>el.open=true);
  await p.locator('[data-move-selection="skip"]').click();
 }else{
  await p.locator('[data-unit-type="'+f.move.unitType+'"]').click();
  await cell(p,String.fromCharCode(65+f.move.x)+(f.move.y+1)).click();
 }
 if(f.skill){
  const panel=p.locator('[data-choice-panel="skill"]');
  if(!await panel.evaluate(el=>el.open))await panel.locator('summary').click();
  await p.locator('[data-skill-choice="'+f.skill.skill+'"]').click();
  if(f.skill.targetId)await cell(p,R.coord(R.unitById(f.state,f.skill.targetId))).click();
 }
}
async function main(){
 const h=await startHarness(output),reports=[],shots=[];let p,active='initial';
 const report={type:'Constructed-position UI tests in real Chromium; not a reproduction of original game 9 or public human play',baseline:!!baseline,reports};
 const shot=async(name,fullPage=false)=>{const file=path.join(output,name+'.png');await p.screenshot({path:file,fullPage,mask:[p.locator('#inviteCode'),p.locator('#inviteUrl')]});shots.push(file);};
 try{
  for(const [width,height]of [[1366,768],[375,844]]){
   const context=await h.context({width,height});
   if(baseline)for(const file of ['index.html','rules.js','game.js','match-ui.js','style.css'])await context.route('**/'+file+'*',route=>route.fulfill({contentType:file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'text/javascript',body:fs.readFileSync(path.join(baseline,file),'utf8')}));
   p=await context.newPage();await p.goto(h.base);
   active='stale-open-result-'+width;
   await fixture(p,terminal(),{render:false});
   await p.evaluate(()=>{document.querySelector('#resultTitle').textContent='黑方獲勝';document.querySelector('#resultText').textContent='黑方士氣歸零。';document.querySelector('#result').showModal();render();});
   await shot((baseline?'before':'after')+'-terminal-'+width);
   assert.equal(await p.locator('#resultTitle').innerText(),'白方獲勝');
   assert.ok((await p.getByRole('dialog',{name:'白方獲勝'}).count())===1);
   assert.match(await p.locator('#resultText').innerText(),/黑方士氣歸零.*白方 22／黑方 0/);
   reports.push({case:active,passed:true,provenance:'constructed stale DOM; original observation root not confirmed'});
   for(const [white,black,round,reserve]of [[0,22,17,false],[0,0,17,false],[100,100,17,false],[100,0,17,false],[5,4,24,false],[50,50,24,true],[50,50,24,false]]){
    const state=terminal(white,black,round,reserve);await fixture(p,state);
    assert.equal(await p.locator('#resultTitle').innerText(),R.resultPresentation(state).title);
    const text=await p.locator('#resultText').innerText();
    if(round===24){
     // The adjudication already names the scores. Check its one full sentence,
     // including the tiebreaker, without requiring a duplicate score line.
     assert.equal(text,state.result.reason);
     assert.ok(text.includes(white===black?`雙方士氣同為 ${white}`:`白方士氣 ${white}、黑方士氣 ${black}`));
     if(reserve)assert.match(text,/白方活棋總 HP 7、黑方活棋總 HP 6/);
    }else assert.equal(text,`${state.result.reason} 第 ${round} 輪，白方 ${white}／黑方 ${black} 士氣。`);
   }
   const incomplete=terminal();incomplete.result=null;await fixture(p,incomplete);
   assert.equal(await p.locator('#resultTitle').innerText(),'結果核對中');assert.equal(await p.locator('#resultRestart').isDisabled(),true);
   active='late-state-'+width;await fixture(p,terminal());
   const late=await p.evaluate(async()=>{
    onlineHelpers=await import('/online.mjs');const original=JSON.stringify(Rules.publicSnapshot(G));
    const bad=Rules.copyState(G);bad.result.winner='black';bad.revision++;
    const accepted=acceptPublicState(bad);const changed=JSON.stringify(Rules.publicSnapshot(G))!==original;
    const conflict=Rules.copyState(G);conflict.log.unshift('conflicting terminal');conflict.revision++;
    const acceptedConflict=acceptPublicState(conflict);
    render();return{accepted,changed,acceptedConflict};
   });
   assert.deepEqual(late,{accepted:false,changed:false,acceptedConflict:false});
   assert.equal(await p.locator('#resultTitle').innerText(),'白方獲勝');reports.push({case:active,passed:true});
   active='button-dom-and-accessible-name-'+width;const basic=F.basic();await fixture(p,basic.state);
   const button=p.locator('#confirmTurn');assert.equal(await button.isDisabled(),true);
   assert.match(await button.ariaSnapshot(),/確認本手/);
   await selectMove(p,basic);assert.equal(await button.isEnabled(),true);assert.match(await button.ariaSnapshot(),/確認本手/);
   const formalBefore=await p.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G)));
   await p.evaluate(()=>{busy=true;render();});assert.equal(await button.isDisabled(),true);assert.match(await button.ariaSnapshot(),/正在送出/);
   await p.evaluate(()=>{busy=false;resolving=true;render();});assert.match(await button.ariaSnapshot(),/結算中/);
   await p.evaluate(()=>{resolving=false;render();});assert.equal(await button.isEnabled(),true);
   assert.equal(await p.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G))),formalBefore);
   await button.dblclick();await p.waitForFunction(()=>G.confirmations.white);
   assert.equal(await button.isDisabled(),true);assert.match(await button.ariaSnapshot(),/等待對手/);
   assert.equal(await p.evaluate(()=>G.actionIds.length),1);reports.push({case:active,passed:true,reportedEnabledWaitingName:'NOT REPRODUCED'});
   for(const [name,f]of [['basic',F.basic()],['split',F.split()],['focus',F.focus()],['heal',F.heal()],['corner-live',F.corner()],['corner-dead',F.corner(1)],['corner-scored',F.corner(14,true)],['cap',F.cap()],['guard75',F.guard(75)]]){
    active=name+'-'+width;await fixture(p,f.state);const before=await p.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G)));
    await selectMove(p,f);
    if(f.targetId&&!f.skill)await cell(p,R.coord(R.unitById(f.state,f.targetId))).click();
    const expected=R.analyzeTurnPreview(f.state,f.side,f.move,f.skill||null);
    assert.deepEqual(await p.evaluate(()=>turnPreview),expected);
    assert.equal(await p.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G))),before);
    await p.locator('#inspectTurn').click();
    assert.equal(await p.locator('#publicRisk').isVisible(),true);
    assert.match(await p.locator('#publicRisk').innerText(),/假設對手不放技能/);
    await p.locator('#publicRisk details').evaluate(el=>el.open=true);
    if(name==='split')assert.match(await p.locator('#publicRisk').innerText(),/佈陣前來傷 3 → 本手預估 1/);
    if(name==='focus'){
     const text=await p.locator('#publicRisk').innerText();assert.match(text,/C4/);assert.match(text,/D5/);assert.match(text,/夾擊合計 2/);assert.match(text,/預估陣亡/);
     assert.equal(await p.locator('.damage-source').count(),2);
     const privateBefore=await p.locator('#publicRisk').innerText();
     await p.evaluate(()=>{net.reveals={black:{skill:{skill:'charge',actorId:999},salt:'NEVER-SHOW'}};render();});
     assert.equal(await p.locator('#publicRisk').innerText(),privateBefore);assert.doesNotMatch(privateBefore,/NEVER-SHOW|999/);
     await p.locator('#publicRisk').scrollIntoViewIfNeeded();await shot('after-focus-'+width,true);
    }
    if(name==='corner-live'){
     assert.match(await p.locator('#publicRisk').innerText(),/沒有接氣空格/);assert.match(await p.locator('#publicRisk').innerText(),/包圍 \+6/);
     await shot('after-corner-'+width,true);
    }
    if(name==='corner-dead')assert.match(await p.locator('#publicRisk').innerText(),/只計擊殺/);
    if(name==='corner-scored')assert.match(await p.locator('#publicRisk').innerText(),/已計過包圍分/);
    await p.locator('#closeBattleDrawer').click();
    await p.locator('#confirmTurn').scrollIntoViewIfNeeded();const dock=await p.locator('#confirmTurn').boundingBox();assert.ok(dock.y>=0&&dock.y+dock.height<=height+1,'confirmation remains reachable outside board');
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
    reports.push({case:active,passed:true});
   }
   active='one-liberty-and-keyboard-'+width;const corner=F.corner();await fixture(p,corner.state);
   await cell(p,'A1').focus();await p.keyboard.press('Enter');
   assert.equal(await p.locator('.last-liberty').count(),1);assert.match(await cell(p,'B1').ariaSnapshot(),/唯一氣位/);
   assert.equal(await cell(p,'B1').locator('.liberty-tag').innerText(),'氣');
   await p.keyboard.press('Tab');await shot('after-one-liberty-'+width,true);reports.push({case:active,passed:true});
  }
  active='private-two-browser-confirm-names';
  const a=await (await h.context({width:1366,height:768})).newPage(),b=await (await h.context({width:375,height:844})).newPage();
  for(const page of [a,b]){await page.goto(h.base);await page.locator('#matchMode').selectOption('online');}
  await a.locator('#createInvite').click();await b.locator('#inviteCode').fill(await a.locator('#inviteCode').inputValue());await b.locator('#joinInvite').click();
  await Promise.all([a,b].map(page=>page.waitForFunction(()=>net?.ready,null,{timeout:12000})));
  for(const [page,preference]of [[a,'first'],[b,'second']]){await page.locator('[data-order-preference="'+preference+'"]').click();await page.locator('#openingConfirm').click();}
  await Promise.all([a,b].map(page=>page.waitForFunction(()=>net?.matchPhase==='playing',null,{timeout:12000})));
  for(let count=0;count<4;count++){
   const position=await a.evaluate(()=>({side:currentSide(),revision:G.revision})),actor=position.side==='white'?a:b;
   const panel=actor.locator('[data-choice-panel="move"]');if(!await panel.evaluate(el=>el.open))await panel.locator('summary').click();
   await actor.locator('[data-move-selection="skip"]').click();
   assert.equal(await actor.locator('#confirmTurn').isEnabled(),true);assert.match(await actor.locator('#confirmTurn').ariaSnapshot(),/確認本手/);
   await actor.locator('#confirmTurn').dblclick();
   await Promise.all([a,b].map(page=>page.waitForFunction(revision=>G.revision>revision&&G.phase==='turn',position.revision,{timeout:12000})));
   const states=await Promise.all([a,b].map(page=>page.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G)))));assert.equal(states[0],states[1]);
  }
  assert.equal(await a.evaluate(()=>G.actionIds.length),4);assert.equal(await b.evaluate(()=>G.actionIds.length),4);
  reports.push({case:active,passed:true,turns:4,roundsSettled:2,reportedEnabledWaitingName:'NOT REPRODUCED'});
  assert.deepEqual(h.errors,[]);assert.deepEqual(h.warnings,[]);report.passed=true;
 }catch(error){report.passed=false;report.failedCase=active;report.error=error.message;throw error;}
 finally{
  report.pageErrors=h.errors;report.warnings=h.warnings;report.screenshots=shots;
  fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(report,null,2));await h.close();
 }
 console.log(JSON.stringify({output,cases:reports.length,passed:true}));
}
module.exports={fixture,selectMove,terminal};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
