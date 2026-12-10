'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const output=process.argv[2]||'/tmp/fangcun-invite-qa/browser';
const scenario=process.env.FANGCUN_INVITE_CASE||'clock-skew';
const clockIndependent=scenario.includes('clock-independent');
const baseline=process.env.FANGCUN_HANDSHAKE_BASELINE;
const timeout=12000;
async function main(){
 const h=await startHarness(output);let host,guest;
 const state=async p=>p.evaluate(()=>({gameId:net?.gameId||null,host:!!net?.host,color:net?.color||null,ready:!!net?.ready,failed:!!net?.failed,partnerAccepted:!!net?.partnerId,
  phase:connectionPhase,stages:connectionTrace,message:document.querySelector('#onlineStatus').textContent,
  diagnostics:JSON.parse(document.querySelector('#connectionDiagnostics').textContent||'{}')}));
 let result={scenario,baseline:!!baseline,kind:'Private encrypted loopback Chromium test; public two-endpoint acceptance NOT VERIFIED'};
 try{
  const contexts=[await h.context({width:1366,height:768}),await h.context({width:375,height:844})];
  if(baseline)for(const context of contexts)for(const file of ['game.js','relay-room.mjs','rules.js','network-clock.mjs'])if(fs.existsSync(path.join(baseline,file)))await context.route(`**/${file}*`,route=>route.fulfill({contentType:'text/javascript',body:fs.readFileSync(path.join(baseline,file),'utf8')}));
  if(scenario==='clock-skew'||clockIndependent){
   const skewMs=Number(process.env.FANGCUN_INVITE_CLOCK_SKEW_MS)||(clockIndependent?140000:20000);result.clockSkewMs=skewMs;
   await contexts[0].addInitScript(skew=>{const NativeDate=Date;window.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[NativeDate.now()+skew]));}static now(){return NativeDate.now()+skew;}};},skewMs);
   if(clockIndependent)for(const [index,context]of contexts.entries())await context.route(h.base+'/**',async route=>{
    if(route.request().method()!=='HEAD')return route.fallback();
    result.timeRequests=(result.timeRequests||0)+1;
    return route.fulfill({status:200,headers:{Date:new Date(Date.now()+(index===0?140000:0)).toUTCString(),Age:'0','Cache-Control':'no-store'}});
   });
  }
  if(scenario==='closed-subscription')h.relay.closeNextSubscription();
  if(scenario==='deduplicated-first-data')h.relay.dropNextData();
  if(scenario==='old-room-protocol')await contexts[1].route('**/relay-room.mjs*',route=>route.fulfill({contentType:'text/javascript',body:fs.readFileSync(path.join(h.root,'relay-room.mjs'),'utf8').replace('const ROOM_PROTOCOL = 2;','const ROOM_PROTOCOL = 1;')}));
  host=await contexts[0].newPage();guest=await contexts[1].newPage();
  for(const p of [host,guest]){await p.goto(h.base);await p.locator('#matchMode').selectOption('online');}
  result.startedAtUtc=new Date().toISOString();
  if(scenario==='quick-clock-independent')await Promise.all([host.locator('#quickMatch').click(),guest.locator('#quickMatch').click()]);
  else{
   await host.locator('#createInvite').click();
   const code=await host.locator('#inviteCode').inputValue();
   await guest.locator('#inviteCode').fill(code);await guest.locator('#joinInvite').click();
  }
  if(scenario==='old-room-protocol'){
   await host.waitForFunction(()=>document.querySelector('#onlineStatus').textContent.includes('舊版房間'),null,{timeout});
   result.protocolRejected=true;result.passed=true;
   assert.equal((await state(host)).ready,false);
   assert.ok((await state(host)).diagnostics.events.some(e=>e.reason==='room-protocol-mismatch'));
   await host.screenshot({path:path.join(output,'host-protocol-rejected.png'),mask:[host.locator('#inviteCode'),host.locator('#inviteUrl')]});
   return;
  }
  // Before the fix, retain the real 45s/15s outcomes, not an unrelated test timeout.
  await Promise.all([host,guest].map(p=>p.waitForFunction(()=>net?.ready||net?.failed,null,{timeout:50000})));
  result.beforeSelection={host:await state(host),guest:await state(guest)};
  await host.screenshot({path:path.join(output,'host-before-selection.png'),mask:[host.locator('#inviteCode'),host.locator('#inviteUrl')]});
  await guest.screenshot({path:path.join(output,'guest-before-selection.png'),mask:[guest.locator('#inviteCode'),guest.locator('#inviteUrl')]});
  assert.ok(result.beforeSelection.host.ready&&result.beforeSelection.guest.ready,'both peers must complete the invitation handshake');
  assert.equal(result.beforeSelection.host.gameId,result.beforeSelection.guest.gameId);
  for(const side of [result.beforeSelection.host,result.beforeSelection.guest])assert.equal(side.gameId,side.diagnostics.gameId,'the copied UI diagnostics must show the agreed game ID');
  for(const [page,other,label]of [[host,guest,'Codex'],[guest,host,'Dot']]){
   await page.locator('#openingChat').click();await page.locator('#chatInput').fill(`private handshake test: ${label}`);await page.locator('#chatSend').click();
   await other.waitForFunction(label=>net.chat.messages.some(m=>m.text===`private handshake test: ${label}`),label,{timeout});await page.locator('#closeChat').click();
  }
  for(const [page,label]of [[host,'host'],[guest,'guest']]){
   await page.locator('#openingChat').click();const text=await page.locator('#chatMessages').innerText();assert.ok(text.includes('private handshake test: Codex')&&text.includes('private handshake test: Dot'));
   await page.screenshot({path:path.join(output,`${label}-identity-chat.png`),mask:[page.locator('#inviteCode'),page.locator('#inviteUrl')]});await page.locator('#closeChat').click();
  }
  await host.locator('[data-order-preference="first"]').click();await host.locator('#openingConfirm').click();
  await guest.locator('[data-order-preference="second"]').click();await guest.locator('#openingConfirm').click();
  await Promise.all([host,guest].map(p=>p.waitForFunction(()=>net?.matchPhase==='playing',null,{timeout})));
  const publicStates=await Promise.all([host,guest].map(p=>p.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G)))));
  assert.equal(publicStates[0],publicStates[1]);assert.equal(JSON.parse(publicStates[0]).units.length,0);
  assert.equal(JSON.parse(publicStates[0]).rulesVersion,require('../rules.js').CONFIG.networkVersion);assert.equal(JSON.parse(publicStates[0]).profile,'A-fix-D5');
  result.emptyBoardHash=crypto.createHash('sha256').update(publicStates[0]).digest('hex');
  if(clockIndependent){
   await host.locator('[data-unit-type="spear"]').click();await host.locator('button.cell[aria-label^="D4"]').click();await host.locator('#confirmTurn').dblclick();
   await guest.waitForFunction(()=>!!G.confirmations.white,null,{timeout});
   await guest.locator('[data-unit-type="shield"]').click();await guest.locator('button.cell[aria-label^="D5"]').click();await guest.locator('#confirmTurn').dblclick();
   await Promise.all([host,guest].map(p=>p.waitForFunction(()=>G.round===2,null,{timeout})));
   const settled=await Promise.all([host,guest].map(p=>p.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G)))));assert.equal(settled[0],settled[1]);
   const s=JSON.parse(settled[0]);assert.deepEqual(s.units.map(u=>[u.owner,u.hp]),[['white',8],['black',11]]);assert.equal(s.actionIds.length,2);
   result.firstRound={publicStateHash:crypto.createHash('sha256').update(settled[0]).digest('hex'),morale:s.morale,hp:s.units.map(u=>[u.owner,u.hp]),actions:s.actionIds.length};
   assert.equal(result.timeRequests||0,0,'the fixed client must not query external time or HTTP Date');
  }
  await host.reload();await Promise.all([host,guest].map(p=>p.waitForFunction(()=>net?.ready&&net.matchPhase==='playing',null,{timeout})));
  const resumed=await Promise.all([host,guest].map(p=>p.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G)))));assert.equal(resumed[0],resumed[1]);
  result.afterReconnect={host:await state(host),guest:await state(guest)};
  assert.equal(result.afterReconnect.host.gameId,result.beforeSelection.host.gameId);
  assert.equal(result.afterReconnect.guest.gameId,result.beforeSelection.host.gameId);
  // Quick rooms use their already-public gameId as the routing password.
  // Continue checking actual invite passwords, private keys and secret nonces.
  const secrets=await Promise.all([host,guest].map(p=>p.evaluate(()=>[net.password!==net.gameId?net.password:null,net.peerToken,net.userId,sessionStorage.getItem('fangcun.relay-tab-key.v1'),net.opening.own?.nonce].filter(Boolean))));
  for(const side of [result.beforeSelection.host,result.beforeSelection.guest,result.afterReconnect.host,result.afterReconnect.guest]){
   const text=JSON.stringify(side.diagnostics);for(const secret of secrets.flat())assert.ok(!text.includes(secret),'diagnostics must not include room secrets or raw keys');
  }
  const peers=[result.beforeSelection.host,result.beforeSelection.guest];
  assert.ok(peers.find(p=>p.host).diagnostics.events.some(e=>e.type==='hello'&&e.decision==='accepted'));
  assert.ok(peers.find(p=>!p.host).diagnostics.events.some(e=>e.type==='welcome'&&e.decision==='accepted'));
  if(scenario==='closed-subscription')assert.ok(result.beforeSelection.host.diagnostics.events.some(e=>e.type==='subscription'&&e.decision==='rejected'&&e.reason==='rate-limited'));
  result.chatBothDirections=true;result.complementaryOpening=true;result.reconnected=true;result.passed=true;
  assert.deepEqual(h.errors,[]);assert.deepEqual(h.warnings,[]);
  await host.screenshot({path:path.join(output,'host-empty-board.png'),mask:[host.locator('#inviteCode'),host.locator('#inviteUrl')]});await guest.screenshot({path:path.join(output,'guest-empty-board.png'),mask:[guest.locator('#inviteCode'),guest.locator('#inviteUrl')]});
 }catch(error){result.passed=false;result.error=error.message;throw error;}
 finally{
  result.finishedAtUtc=new Date().toISOString();result.pageErrors=h.errors;result.warnings=h.warnings;
  result.relayModel={eventIdDeduplication:true,duplicateCount:h.relay.duplicateCount,droppedDataCount:h.relay.droppedDataCount};
  if(host&&guest)result.final={host:await state(host).catch(()=>null),guest:await state(guest).catch(()=>null)};
  fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(result,null,2));await h.close();
 }
 console.log(JSON.stringify({output,scenario,passed:result.passed}));
}
main().catch(error=>{console.error(error);process.exitCode=1;});
