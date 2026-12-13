'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');const{startHarness}=require('./fixtures/browser-harness.cjs');const{ready}=require('./check-waiting-browser.cjs');
const out=process.argv[2]||'/tmp/fangcun-weather-network';
async function same(a,b){const states=await Promise.all([a,b].map(p=>p.evaluate(()=>Rules.publicSnapshot(G))));assert.deepEqual(states[0],states[1]);return states;}
async function skip(p){const more=p.locator('[data-choice-panel="move"]');if(!await more.evaluate(e=>e.open))await more.locator('summary').click();await p.locator('[data-move-selection="skip"]').click();await p.locator('#confirmTurn').dblclick();}
async function main(){const h=await startHarness(out),results=[];const deadline=setTimeout(()=>h.browser.close().catch(()=>{}),210000);try{
 const a=await(await h.context({width:1366,height:768},{profile:'TianShi-D5'})).newPage(),b=await(await h.context({width:375,height:844},{profile:'TianShi-D5'})).newPage();for(const p of[a,b]){await p.goto(h.base);await p.locator('#matchMode').selectOption('online');}
 await a.locator('#createInvite').click();const link=await a.locator('#inviteUrl').textContent();assert.equal(new URL(link).searchParams.get('profile'),'TianShi-D5');await b.locator('#inviteCode').fill(await a.locator('#inviteCode').inputValue());await b.locator('#joinInvite').click();await Promise.all([a,b].map(p=>p.waitForFunction(()=>net?.ready)));
 await a.locator('[data-order-preference="second"]').click();await a.locator('#openingConfirm').click();await b.locator('[data-order-preference="first"]').click();await b.locator('#openingConfirm').click();await Promise.all([a,b].map(p=>p.waitForFunction(()=>net?.matchPhase==='playing'&&Rules.weatherReady(G))));assert.equal(await a.evaluate(()=>net.color),'black');assert.equal(await b.evaluate(()=>net.color),'white');results.push({case:'host-black-guest-white-dice-proof',endpoints:await same(a,b)});
 let turns=0;const locks=new Map();while(!await a.evaluate(()=>G.done)){
  await Promise.all([a,b].map(p=>p.waitForFunction(()=>G.done||Rules.weatherReady(G),null,{timeout:20000})));const before=await a.evaluate(()=>({round:G.round,side:currentSide(),turnIndex:G.turnIndex,revision:G.revision,weather:JSON.stringify(G.weather)}));
  if(locks.has(before.round))assert.equal(locks.get(before.round),before.weather);else locks.set(before.round,before.weather);
  const actor=before.side==='white'?b:a;await skip(actor);turns++;await Promise.all([a,b].map(p=>p.waitForFunction(before=>G.done||(G.revision>before.revision&&G.phase==='turn'&&G.round===before.round+(before.turnIndex===1?1:0)&&Rules.weatherReady(G)),before,{timeout:20000})));await same(a,b);assert.ok(turns<=48);
 }
 const final=(await same(a,b))[0];assert.equal(final.round,24);assert.equal(final.roundHistory.length,24);assert.equal(final.actionIds.length,48);assert.equal(locks.size,24);assert.ok(final.roundHistory.every((r,i)=>r.weather.round===i+1&&r.weather.status==='ready'));results.push({case:'complete-24-rounds-with-24-immutable-rolls-and-48-actions',turns,endpoints:await same(a,b)});await b.screenshot({path:path.join(out,'phone-terminal.png'),fullPage:true});
 const reports=await Promise.all([a,b].map(async page=>{
   await page.locator('#resultInspect').click();
   assert.equal(await page.locator('#log .chronicle-round').count(),24);
   const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#log').getByText('下載文字檔').click()]);
   const text=fs.readFileSync(await download.path(),'utf8');
   assert.ok(!text.includes(final.gameId));
   assert.equal(text.split('\n').filter(line=>/^第 \d+ 輪　/.test(line)).length,24);
   await page.locator('#log').getByText('返回結算').click();
   return text;
 }));
 assert.equal(reports[0],reports[1]);
 fs.writeFileSync(path.join(out,'shared-report.txt'),reports[0]);
 results.push({case:'identical exported reports for 24 rounds on host and guest',passed:true});
 const old=final.gameId;await Promise.all([a.locator('#resultRestart').dblclick(),b.locator('#resultRestart').dblclick()]);await Promise.all([ready(a),ready(b)]);await Promise.all([a,b].map(p=>p.waitForFunction(()=>Rules.weatherReady(G))));const fresh=(await same(a,b))[0];assert.notEqual(fresh.gameId,old);assert.equal(fresh.profile,'TianShi-D5');assert.equal(fresh.round,1);assert.equal(fresh.units.length,0);assert.deepEqual(fresh.morale,{white:50,black:50});assert.ok(fresh.weather.rolls.white.id.startsWith(fresh.gameId));results.push({case:'terminal-rematch-remains-dice-new-game-empty-50',endpoints:await same(a,b)});
 // Separate private identities intentionally select incompatible profiles.
 const wrongHost=await(await h.context(undefined,{profile:'TianShi-D5'})).newPage(),wrongGuest=await(await h.context(undefined,{profile:'A-fix-D5'})).newPage();for(const p of[wrongHost,wrongGuest]){await p.goto(h.base);await p.locator('#matchMode').selectOption('online');}await wrongHost.locator('#createInvite').click();await wrongGuest.locator('#inviteCode').fill(await wrongHost.locator('#inviteCode').inputValue());await wrongGuest.locator('#joinInvite').click();await wrongGuest.waitForFunction(()=>connectionPhase==='failed',null,{timeout:15000});assert.match(await wrongGuest.locator('#onlineStatus').innerText(),/規則.*不相容|不同.*規則/);assert.equal(await wrongGuest.evaluate(()=>!!net?.ready),false);results.push({case:'private-room-profile-mismatch-explicit-rejection',passed:true});
 assert.deepEqual(h.errors,[]);console.log('PASS weather network: '+results.length+' groups');
 }catch(e){results.push({error:e.stack});throw e;}finally{clearTimeout(deadline);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({level:'Real encrypted loopback relay and independent Chromium identities; no public queue or physical devices. 24 rounds use normal UI skip actions.',results,pageErrors:h.errors,warnings:h.warnings},null,2));await h.close();}}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
