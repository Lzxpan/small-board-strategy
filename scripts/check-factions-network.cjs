'use strict';
// Two independent Chromium processes. The local relay never contacts the public lobby.
const assert = require('node:assert/strict');
const path = require('node:path');
const {startHarness} = require('./fixtures/browser-harness.cjs');
const {chooseMove} = require('./check-waiting-browser.cjs');
const out = process.argv[2] || '/tmp/fangcun-factions-network';

async function setSeat(page,white){
  await page.waitForFunction(()=>net?.ready&&net.partnerId&&net.matchPhase==='choosing-order');
  await page.locator('[data-order-preference="'+(white?'first':'second')+'"]').click();
  await page.locator('#openingConfirm').click();
  await page.waitForFunction(()=>net?.matchPhase==='playing'&&Rules.weatherReady(G));
  assert.equal(await page.evaluate(()=>net.color),white?'white':'black');
}
async function checkSeat(p,own){
  const seat='你執'+(own==='white'?'白':'黑');
  for(const id of ['boardSeat','fieldSeat'])assert.equal(await p.locator('#'+id).textContent(),seat);
  for(const [coord,color] of [['D4','white'],['D5','black']]){
    const cell=p.locator('#board .cell[aria-label^="'+coord+'"]');
    assert.equal(await cell.locator('.stone.'+color).count(),1);
    assert.equal(await cell.evaluate(e=>e.classList.contains('opponent-last-move')),color!==own);
    await cell.click();
    const name=(color===own?'我方':'敵方')+'・'+(color==='white'?'白方':'黑方')+'盾兵';
    assert.ok((await p.locator('#inspectionSummary').textContent()).includes(name));
    await cell.click();
    assert.ok(await p.locator('#inspectionSummary').isHidden());
  }
}
async function play(h,guest,hostWhite){
  const ca=await h.context({width:1366,height:768});
  const cb=await h.context({width:375,height:844},{instance:guest});
  for(const [ctx,speed] of [[ca,'static'],[cb,'fast']]){
    await ctx.addInitScript(pref=>{
      if (location.protocol==='http:') localStorage.setItem('fangcun.battle-view.preference.v1',pref);
    },speed);
  }
  const a=await ca.newPage(),b=await cb.newPage(),pages=[a,b];
  const [white,black]=hostWhite?[a,b]:[b,a];
  const snap=p=>p.evaluate(()=>Rules.publicSnapshot(G));
  try{
    for(const p of pages){
      p.setDefaultTimeout(13000);
      await p.goto(h.base+'/?play=1');
      await p.locator('#matchMode').selectOption('online');
    }
    await a.locator('#createInvite').click();
    await b.locator('#inviteCode').fill(await a.locator('#inviteCode').inputValue());
    await b.locator('#joinInvite').click();
    await Promise.all([setSeat(white,true),setSeat(black,false)]);
    const initial=await snap(white);
    assert.deepEqual(initial,await snap(black));
    assert.equal(initial.units.length,0);
    assert.equal(initial.round,1);
    assert.deepEqual(initial.morale,{white:50,black:50});
    await chooseMove(white,'shield','D4');
    await white.locator('#confirmTurn').dblclick();
    await black.waitForFunction(()=>G.confirmations.white);
    await chooseMove(black,'shield','D5');
    assert.equal(await black.locator('.stone.black.ghost').count(),1);
    assert.equal(await white.locator('#board .stone.black').count(),0);
    await black.locator('#confirmTurn').dblclick();
    await Promise.all(pages.map(p=>p.waitForFunction(()=>G.round===2&&!FangcunBattleView.getTiming(boardEl)?.playing)));
    const original=await snap(white);
    assert.deepEqual(original,await snap(black));
    assert.equal(original.actionIds.length,2);
    assert.equal(original.roundHistory.length,1);
    assert.deepEqual(original.units.map(u=>u.hp),[13,13]);
    await checkSeat(white,'white');
    await checkSeat(black,'black');
    await b.reload();
    await Promise.all(pages.map(p=>p.waitForFunction(()=>net?.ready&&net.partnerId&&G?.round===2)));
    await checkSeat(b,hostWhite?'black':'white');
    assert.deepEqual(await snap(b),original);
    await b.screenshot({path:path.join(out,'guest-'+(hostWhite?'black':'white')+'.png')});
    console.log('PASS independent browsers, host',hostWhite?'white':'black','both viewpoints, duplicate confirm, guest reload');
    return initial.gameId;
  }catch(e){
    for(const [i,p] of pages.entries())await p.screenshot({path:path.join(out,'failure-'+i+'.png')});
    throw e;
  }finally{await cb.close();await ca.close();}
}
(async()=>{
  const h=await startHarness(out);
  const guest=await h.browser.browserType().launch({headless:true,executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  try{
    const first=await play(h,guest,true),second=await play(h,guest,false);
    assert.ok(first&&second);
    assert.notEqual(first,second);
    assert.deepEqual(h.errors,[]);
  }finally{await guest.close();await h.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
