'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const {chooseMove}=require('./check-waiting-browser.cjs');
const out=process.argv[2]||'/tmp/fangcun-tempo';
async function check(){
 const h=await startHarness(out),checks=[];
 try{
  for(const viewport of [{width:375,height:844},{width:1366,height:768}]){
   const ctx=await h.context(viewport),p=await ctx.newPage();
   const shot=label=>p.screenshot({path:path.join(out,viewport.width+'-'+label+'.png')});
   await p.goto(h.base);await p.waitForFunction(()=>G&&canAct());
   assert.equal(await p.inputValue('#aiDifficulty'),'novice');
   await p.selectOption('#aiDifficulty','advanced');
   await p.click('[data-preferences]:visible');
   await p.selectOption('#fightSpeed','direct');
   await p.click('#preferences .ink-action');
   await p.reload();await p.waitForFunction(()=>G&&canAct());
   assert.deepEqual(await p.evaluate(()=>[G.aiDifficulty,FangcunBattleView.getPreference()]),['advanced','direct']);
   const duel=await p.evaluate(()=>{
     startGame('vs-ai');
     const deploy=(unitType,x,y)=>({kind:'deploy',unitType,x,y});
     function play(white,black){
       for(const side of G.order)if(!Rules.applyTurn(G,side,{white,black}[side],{actionId:G.round+side}).ok)throw Error(side);
       if(!Rules.resolveRound(G,{}).ok)throw Error('settlement');
       render();
     }
     play(deploy('spear',3,3),deploy('shield',3,4));
     const one=[G.units.map(u=>u.hp),G.morale,FangcunBattleView.getTiming(boardEl).reason];
     render();render();FangcunBattleView.skip(boardEl);
     return {one,history:G.roundHistory.length,actions:G.actionIds.length,visible:!!document.querySelector('.fc-battle-window')};
   });
   assert.deepEqual(duel,{one:[[8,11],{white:50,black:50},'direct'],history:1,actions:2,visible:false});
   await p.evaluate(()=>{
     startGame('vs-ai');G.round=3;
     Rules.addUnit(G,'white','shield',2,3);
     Rules.addUnit(G,'black','shield',3,4);
     Rules.addUnit(G,'black','shield',3,2);render();
   });
   await chooseMove(p,'spear','D4');
   await p.waitForFunction(()=>!document.querySelector('#lethalNote')?.textContent.includes('檢查反制中'));
   assert.equal(await p.isEnabled('#confirmTurn'),true);
   assert.deepEqual(await p.evaluate(()=>[G.units.length,G.actionIds.length,G.morale.white]),[3,0,50]);
   await shot('preview');
   await p.click('#inspectTurn');
   if(!await p.locator('#publicRisk details').evaluate(d=>d.open))await p.click('#publicRisk summary');
   const paths=await p.locator('[data-hint=outgoing] li').allTextContents();
   assert.equal(paths.length,2);
   assert.match(paths.slice().sort().join(' '),/D4 → D3盾.*分配 4.*實扣 1 HP.*D4 → D5盾.*分配 3.*實扣 1 HP/);
   await p.locator('[data-hint=outgoing]').scrollIntoViewIfNeeded();
   await shot('split');
   await p.keyboard.press('Escape');
   assert.equal(await p.evaluate(()=>draft.move.x),3);
   const timing=await p.evaluate(()=>{
     startGame('vs-ai');
     FangcunBattleView.setPreference(boardEl,'normal');
     for(const side of G.order)Rules.applyTurn(G,side,{kind:'deploy',unitType:side==='white'?'spear':'shield',x:3,y:side==='white'?3:4},{actionId:side});
     Rules.resolveRound(G,{});render();
     const pre=document.querySelector('.fc-battle-live').textContent;
     const button=document.querySelector('.fc-battle-window-controls [data-mode=direct]');
     const box=button.getBoundingClientRect();
     const visible=box.width>0&&box.x>=0&&box.right<=innerWidth&&box.bottom<=innerHeight;
     button.click();render();
     return {pre,visible,mode:FangcunBattleView.getPreference(),post:document.querySelector('.fc-battle-live').textContent,history:G.roundHistory.length};
   });
   assert.equal(timing.visible,true);assert.match(timing.pre,/交戰中/);assert.doesNotMatch(timing.pre,/HP|已結算/);
   assert.match(timing.post,/D4槍 HP 10→10→8/);assert.equal(timing.mode,'direct');assert.equal(timing.history,1);
   const legacy=await p.evaluate(async()=>{
     startGame('vs-ai');
     G.rulesVersion='fc-rules-8';G.aiRevision=26;delete G.linkAnchor;
     setGameProfile('TianShi-D5');localStorage.setItem('fangcun.rulesProfile',NETWORK_PROFILE);G.profile=NETWORK_PROFILE;G.weather=Rules.createState({profile:NETWORK_PROFILE}).weather;
     await ensureWeather();
     saveLocalGame();
     return {gameId:G.gameId,rolls:G.weather.rolls};
   });
   await p.reload();await p.waitForFunction(()=>G&&Rules.weatherReady(G));
   const restored=await p.evaluate(()=>({gameId:G.gameId,rolls:G.weather.rolls,rev:G.aiRevision,rules:G.rulesVersion,rate:Rules.aiLevelsFor(G).advanced.mistakeRate}));
   assert.deepEqual(restored,{...legacy,rev:26,rules:'fc-rules-8',rate:.35});
   await p.evaluate(()=>startGame('vs-ai'));
   assert.deepEqual(await p.evaluate(()=>[G.rulesVersion,G.aiRevision,G.aiDifficulty]),['fc-rules-9',27,'advanced']);
   checks.push({viewport,duel,paths,timing,oldSave:true});
   await ctx.close();console.log('PASS direct, split, versioned save, preferences',viewport);
  }
  assert.deepEqual(h.errors,[]);assert.deepEqual(h.network,[]);
 }finally{
  fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({checks,errors:h.errors},null,2));
  await h.close();
 }
}
check().catch(e=>{console.error(e);process.exitCode=1;});
