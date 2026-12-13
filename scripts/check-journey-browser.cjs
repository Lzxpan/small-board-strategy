'use strict';
// Controlled Chromium only. No request to a public relay, no test hook in the app.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {choose}=require('./play-dice-comparison-browser.cjs');
const {oldGate}=require('./fixtures/old-solo.cjs');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const out=process.argv[2]||'/tmp/fangcun-journey';
const shot=(p,label)=>p.screenshot({path:path.join(out,label+'.png')});
const cell=(p,coord)=>p.locator('.cell[aria-label^="'+coord+'"]');
async function main(){
 const h=await startHarness(out),results=[];
 let p;
 try{
 for(const viewport of [{width:375,height:844},{width:1366,height:768}]){
  const c=await h.context(viewport);
  await c.addInitScript(()=>{
    // Observe the output of the real Web Audio limiter, including silence.
    const Native=window.AudioContext;
    window.AudioContext=class extends Native{
     constructor(...a){super(...a);window.qaAudio=this;}
     createDynamicsCompressor(){const compressor=super.createDynamicsCompressor();window.qaMeter=this.createAnalyser();compressor.connect(qaMeter);return compressor;}
    };
  });
  p=await c.newPage();p.setDefaultTimeout(7000);
  await p.goto(h.base+'/?home=1');await p.waitForSelector('#homeScreen');await p.evaluate(()=>document.fonts.ready);
  await shot(p,viewport.width+'-home');
  const tap=async selector=>p.locator(selector).click();
  assert.ok(await p.evaluate(()=>!window.qaAudio&&!G));
  await tap('#homeScreen [data-sound]');
  await p.waitForFunction(()=>window.qaMeter&&qaAudio.state==='running');
  const peak=await p.evaluate(async()=>{let max=0;for(let i=0;i<18;i++){const a=new Float32Array(qaMeter.fftSize);qaMeter.getFloatTimeDomainData(a);max=Math.max(max,...a.map(Math.abs));await new Promise(resolve=>setTimeout(resolve,20));}return max;});
  assert.ok(peak>0&&peak<1);
  await tap('#homeScreen [data-preferences]');
  await p.selectOption('#rollSpeed','long');await p.selectOption('#fightSpeed','fast');
  await p.evaluate(()=>{const e=document.querySelector('#musicVolume');e.value=12;e.dispatchEvent(new Event('input'));});
  await tap('#preferences .ink-action');
  await tap('#homeScreen [data-sound]');await p.waitForFunction(()=>qaAudio.state==='suspended');
  await p.reload();await p.waitForSelector('#homeScreen');
  assert.deepEqual(await p.evaluate(()=>[FangcunBattleView.getPreference(),FangcunDiceView.getLongRoll(),!!window.qaAudio,JSON.parse(localStorage.getItem('fangcun.audio.v1')).music]),['fast',true,false,12]);
  await tap('[data-route=road]');assert.equal(await p.locator('[data-stage]:disabled').count(),8);
  await shot(p,viewport.width+'-map');await tap('[data-start-stage]');
  await cell(p,'A2').click();
  assert.match(await p.locator('#battlePreview').innerText(),/解圍 \+5/);
  assert.equal(await p.evaluate(()=>G.units.length),2);
  const id=await p.evaluate(()=>G.gameId);
  await shot(p,viewport.width+'-preview');
  await tap('[data-choice-panel=skill] summary');await tap('[data-skill-choice=guard]');await tap('#useArt');
  assert.equal(await p.evaluate(()=>draft.skill.art),true);
  await tap('#confirmTurn');
  await p.waitForFunction(()=>G.round===2&&canAct()&&!document.querySelector('.fc-battle-window'),null,{timeout:18000});
  const snapshot=()=>p.evaluate(()=>({id:G.gameId,art:G.campaign?.used,board:G.units.map(u=>[u.id,u.hp]),round:G.round,morale:G.morale}));
  const before=await snapshot();assert.equal(before.art,true);assert.ok(await p.evaluate(()=>G.roundHistory[0].skills.some(k=>k.art&&k.cost===4&&k.status==='activated')));
  await p.reload();await p.waitForFunction(()=>!!G&&canAct());
  assert.deepEqual(await snapshot(),before);assert.equal(before.id,id);
  await shot(p,viewport.width+'-restored');
  p.once('dialog',dialog=>dialog.accept());await tap('.home-return');await p.waitForSelector('#homeScreen');
  await tap('[data-route=library]');await tap('#journeyBody summary');
  async function selectSave(value){await p.locator('#bookFile').setInputFiles({name:'progress.json',mimeType:'application/json',buffer:Buffer.from(value)});}
  await selectSave('{}');await p.waitForFunction(()=>document.querySelector('#journeyStatus').innerText.includes('無法匯入'));
  p.once('dialog',dialog=>dialog.accept());
  await selectSave(JSON.stringify({version:1,seals:[7,7,7,7,7,7,7,7,1],trained:[],skin:0,title:0,art:'guard'}));
  await p.waitForSelector('[data-art=heal]:enabled');
  await tap('[data-train=shield]');await tap('[data-train=general]');await tap('[data-art=heal]');
  await p.selectOption('[data-equip=skin]','1');
  await tap('#journeyBody summary');
  const dl=p.waitForEvent('download');await tap('#exportBook');const file=await dl;
  const backup=JSON.parse(fs.readFileSync(await file.path(),'utf8'));
  assert.deepEqual(backup.trained,['shield','general']);assert.equal(backup.art,'heal');
  await tap('[data-road-back]');
  for(let i=1;i<=9;i++){
   if(i>1)await tap('[data-route=road]');
   await tap('[data-stage="'+i+'"]');await tap('[data-start-stage]');
   await p.waitForFunction(id=>G?.campaign?.stage===id&&Rules.weatherReady(G),i);
   assert.ok(await p.evaluate(()=>Jianghu.validLoadout(G)&&G.campaign.art==='heal'&&G.campaign.trained.length===2));
   if(i===4){
    const saved=await snapshot();await p.reload();await p.waitForFunction(()=>G&&Rules.weatherReady(G));
    assert.deepEqual(await snapshot(),saved);
    assert.equal(await p.evaluate(()=>Rules.maxHp(G.units[0])),17);
    await shot(p,viewport.width+'-trained');
   }
   p.on('dialog',accept);await tap('.home-return');await p.waitForSelector('#homeScreen');p.off('dialog',accept);
  }
  await tap('[data-route=free]');await p.selectOption('#menuLevel','advanced');await tap('#startMode');
  await p.waitForFunction(()=>G&&canAct());
  assert.ok(await p.evaluate(()=>G.aiDifficulty==='advanced'&&!G.campaign&&G.units.length===0));
  await cell(p,'C3').click();
  assert.equal(await p.evaluate(()=>Rules.maxHp(projectedState().units[0])),14);
  await tap('.home-return');await p.waitForSelector('#homeScreen');
  await tap('[data-route=versus]');await tap('#startMode');await p.waitForSelector('#onlineLobby[open]');
  assert.ok(await p.evaluate(()=>!G.campaign&&G.matchMode==='online'&&!G.units.length));
  results.push({viewport,scope:'first round via UI, restore, backup import/export, nine stage entries with imported book, untrained free game and network lobby',peak,before});
  console.log('PASS journey',viewport,peak);await c.close();
 }
 // Resume the original seeded opening and let the ordinary worker respond.
 const c=await h.context({width:375,height:844});p=await c.newPage();
 await p.goto(h.base+'/?home=1');await p.waitForSelector('#homeScreen');
 await p.evaluate(save=>sessionStorage.setItem('fangcun.local-game.v1',JSON.stringify(save)),
   oldGate(require('../campaign').empty(),'1-1'));
 await p.reload();await p.waitForFunction(()=>G?.aiRevision===25);
 assert.equal(await p.evaluate(()=>G.gameId),'journey-1-1');
 for(const spec of ['C1將','C2槍','B3盾','B1盾','B2盾','skip']){
  await p.waitForFunction(()=>canAct()&&!document.querySelector('.fc-battle-window'));
  const move=spec==='skip'?{kind:'skip'}:{kind:'deploy',unitType:({'盾':'shield','槍':'spear','將':'general'})[spec[2]],x:spec.charCodeAt(0)-65,y:+spec[1]-1};
  await choose(p,{move,skill:null});
 }
 await p.waitForSelector('#result[open]');
 const earned=()=>p.evaluate(()=>({seals:book.seals[0],points:Jianghu.points(book),round:G.round,score:G.morale}));
 const end=await earned();
 assert.deepEqual(end,{seals:7,points:1,round:6,score:{white:66,black:53}});
 await shot(p,'victory');
 await p.reload();await p.waitForSelector('#result[open]');assert.deepEqual(await earned(),end);
 await p.locator('#nextStage').click();
 assert.deepEqual(await p.evaluate(()=>[G.campaign.stage,G.round,G.units.length,G.morale.white,G.morale.black]),[2,1,4,50,50]);
 assert.equal(await p.evaluate(()=>G.aiRevision),26);
 results.push({scope:'seeded first-gate UI clear, award, refresh, next stage',end});
 console.log('PASS seeded victory and next stage');await c.close();
 assert.deepEqual(h.errors,[]);assert.deepEqual(h.network,[]);
 }catch(e){await shot(p,'journey-failed').catch(()=>{});throw e;}
 finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({results,errors:h.errors,warnings:h.warnings,blocked:h.network},null,2));await h.close();}
}
function accept(dialog){return dialog.accept();}
main().catch(e=>{console.error(e);process.exitCode=1;});
