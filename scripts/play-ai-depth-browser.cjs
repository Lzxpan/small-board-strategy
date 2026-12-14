'use strict';
// Complete games through normal UI. This is scripted browser QA, not human play.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const {choose}=require('./play-dice-comparison-browser.cjs');
const out=process.argv[2]||'/tmp/fangcun-ai-depth-games';
const calibration=process.argv.includes('--calibration');
const tempo=process.argv.includes('--tempo'),quota=[8,6,6,4];
const openings=tempo?['D4盾','C3槍','D3將','C5盾','D4槍','G4槍','A1盾','E4盾']:calibration?['D4盾','C3槍','D3將','C5盾','D4槍']:process.argv.includes('--clarity')?['D4盾','C3槍','D3將','A1盾','C5盾']
  :process.argv.includes('--all')?['D4盾','C3盾','D4槍','D3將','C5盾']:['D4盾'];
const levels=['novice','advanced','standard','hard'];
(async()=>{
 const h=await startHarness(out),games=[];
 try{
  async function play(index,difficulty){
  for(const opening of openings.slice(0,tempo?quota[index]:openings.length)){
   const key=difficulty+(openings.length>1?'-'+opening:'');
   const profile=(tempo?openings.indexOf(opening)<quota[index]/2:calibration&&openings.indexOf(opening)<3)?'A-fix-D5':'TianShi-D5';
   const c=await h.context(index%2?{width:375,height:844}:{width:1366,height:768},{profile});
   await c.addInitScript(tempo=>{
    // Playwright also runs init on the initial opaque about:blank document.
    if(location.protocol==='http:')localStorage.setItem('fangcun.battle-view.preference.v1',tempo?'direct':'fast');
    window.qaAiResults=[];const Native=Worker;
    window.Worker=class extends Native{constructor(...args){super(...args);this.addEventListener('message',e=>{if(e.data.turn)qaAiResults.push({turn:e.data.turn,elapsedMs:e.data.elapsedMs});});}};
   },tempo);
   const p=await c.newPage(),start=performance.now();let moves=0;
   p.setDefaultTimeout(15000);
   try{
    await p.goto(h.base);await p.waitForFunction(()=>G&&Rules.weatherReady(G));
    await p.locator('#aiDifficulty').selectOption(difficulty);
    while(true){
     await p.waitForFunction(()=>G&&(G.done||canAct()&&!document.querySelector('.fc-battle-window')),null,{timeout:60000});
     if(await p.evaluate(()=>G.done))break;
     const turn=await p.evaluate(({first,calibration,tempo})=>{
      if(first)return {move:{kind:'deploy',unitType:({'盾':'shield','槍':'spear','將':'general'})[first[2]],x:first.charCodeAt(0)-65,y:Number(first[1])-1},skill:null};
      // Only the public position is supplied. No opponent hidden intent access.
      const s=Rules.publicSnapshot(G);s.matchMode='vs-ai';if(tempo)s.aiRevision=26;
      return Rules.chooseAiTurn(s,'white',Rules.aiRandom(s,'white'),{difficulty:calibration||tempo?'advanced':'novice',roundDepth:1});
     },{first:moves===0?opening:null,calibration,tempo});
     assert.ok(turn);await choose(p,turn);moves++;assert.ok(moves<=24);
    }
    // Wait for the actual result UI, rather than capturing an in-flight battle.

    await p.locator('#result').waitFor({state:'visible',timeout:10000});
    const sample=await p.evaluate(()=>({state:Rules.publicSnapshot(G),ai:qaAiResults,difficulty:G.aiDifficulty,next:document.querySelector('#nextAiDifficulty').value,result:document.querySelector('#resultTitle').textContent}));
    assert.equal(sample.state.done,true);assert.equal(sample.state.roundHistory.length,sample.state.round);
    assert.equal(sample.state.actionIds.length,sample.state.round*2);assert.equal(sample.difficulty,difficulty);assert.equal(sample.next,difficulty);
    for(const side of ['white','black'])assert.ok(sample.state.morale[side]>=0&&sample.state.morale[side]<=100);
    for(const unit of sample.state.units)assert.ok(unit.hp>=0);
    assert.equal(sample.ai.length,sample.state.round,'one black hand per round');
    for(const a of sample.ai)assert.equal(a.turn.difficulty,difficulty);
    assert.match(sample.result,new RegExp(sample.state.result.winner==='black'?'黑方':sample.state.result.winner==='white'?'白方':'[和平]'));
    assert.equal(sample.state.profile,profile);
    const entry={difficulty,opening,profile,viewport:p.viewportSize(),seconds:(performance.now()-start)/1000,rounds:sample.state.round,winner:sample.state.result.winner,morale:sample.state.morale,reason:sample.state.result.reason,mistakes:sample.ai.filter(a=>a.turn.decision.mistake).length,eligible:sample.ai.filter(a=>a.turn.decision.eligible).length,aiMs:sample.ai.map(a=>a.elapsedMs),...sample};
    games.push(entry);fs.writeFileSync(path.join(out,key+'.json'),JSON.stringify(entry,null,2));
    await p.screenshot({path:path.join(out,key+'-terminal.png'),fullPage:true});
    console.log(`PASS ${key}: R${entry.rounds} ${entry.morale.white}:${entry.morale.black}, ${entry.seconds.toFixed(1)}s, errors ${entry.mistakes}/${entry.eligible} eligible`);
   }catch(e){await p.screenshot({path:path.join(out,key+'-failure.png'),fullPage:true}).catch(()=>{});throw e;}finally{await c.close();}
  }
  }
  const parallel=calibration?4:2;
  for(let i=0;i<levels.length;i+=parallel)await Promise.all(levels.slice(i,i+parallel).map((d,k)=>play(i+k,d)));
  assert.equal(games.length,tempo?quota.reduce((a,b)=>a+b):levels.length*openings.length);assert.deepEqual(h.errors,[]);
 }finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({level:'Full controlled Chromium games through UI; public-only scripted player. Actual independent dice; not paired strength/real human/public multiplayer/mobile hardware evidence.',games,pageErrors:h.errors,warnings:h.warnings},null,2));await h.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
