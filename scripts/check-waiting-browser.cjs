'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const {fixture}=require('./check-v0114-browser.cjs');
const R=require('../rules.js');
const out=process.argv[2]||'/tmp/fangcun-waiting-browser';
const cell=(p,c)=>p.locator('button.cell[aria-label^="'+c+'"]');
async function chooseMove(p,type,coord){await p.locator('[data-unit-type="'+type+'"]').click();await cell(p,coord).click();}
async function ready(p){await p.waitForFunction(()=>net?.ready&&net?.partnerId);if(await p.evaluate(()=>net.matchPhase!=='playing'&&!net.opening.own)){await p.locator('[data-order-preference="'+await p.evaluate(()=>net.host?'first':'second')+'"]').click();await p.locator('#openingConfirm').click();}await p.waitForFunction(()=>net?.matchPhase==='playing');}
async function snapshot(p){return p.evaluate(()=>({diagnosticId,color:net?.color||null,gameId:G.gameId,round:G.round,state:Rules.publicSnapshot(G),stage:document.querySelector('#turnDock').dataset.waitingStage,reason:document.querySelector('#confirmReason').textContent,task:document.querySelector('#boardTask').textContent}));}
async function same(a,b){const [x,y]=await Promise.all([snapshot(a),snapshot(b)]);assert.deepEqual(x.state,y.state);return[x,y];}
async function main(){const h=await startHarness(out),results=[];if(process.env.FANGCUN_WAIT_BASELINE){const original=h.context;h.context=async(...args)=>{const c=await original(...args);for(const file of ['game.js','match-ui.js','index.html','style.css','relay-room.mjs'])await c.route('**/'+file+'*',route=>route.fulfill({contentType:file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'text/javascript',body:fs.readFileSync(path.join(process.env.FANGCUN_WAIT_BASELINE,file))}));return c;};}let a,b;try{
const c=await h.context(),p=await c.newPage();await p.goto(h.base);
const s=R.createState({mode:'online',gameId:'constructed-status',round:3});R.applyTurn(s,'white',{kind:'skip'},{actionId:'one'});await fixture(p,s);
await p.evaluate(()=>{onlineStatus('中繼暫拒',false,'retrying');render();});
assert.match((await snapshot(p)).reason,/正在恢復連線/);assert.equal(await p.locator('#confirmTurn').isDisabled(),true);results.push({case:'recovery-has-priority-over-confirmation',snapshot:await snapshot(p),level:'constructed UI state'});
await p.evaluate(()=>onlineStatus('連線正常',true));assert.match((await snapshot(p)).reason,/本手已確認，等待對手/);
await p.evaluate(()=>{net.outbox={actionId:'pending'};render();});assert.match((await snapshot(p)).reason,/已送出，等待確認/);
await c.close();
a=await(await h.context()).newPage();b=await(await h.context()).newPage();for(const p of[a,b]){await p.goto(h.base);await p.locator('#matchMode').selectOption('online');}
await a.locator('#createInvite').click();await b.locator('#inviteCode').fill(await a.locator('#inviteCode').inputValue());await b.locator('#joinInvite').click();await Promise.all([ready(a),ready(b)]);
await chooseMove(a,'spear','D4');await a.locator('#confirmTurn').dblclick();await b.waitForFunction(()=>G.confirmations.white);await chooseMove(b,'shield','D5');await b.locator('#confirmTurn').dblclick();await Promise.all([a,b].map(p=>p.waitForFunction(()=>G.round===2)));await same(a,b);
assert.deepEqual(await a.evaluate(()=>G.units.map(u=>u.hp)),[8,11]);assert.deepEqual(await a.evaluate(()=>G.morale),{white:50,black:50});
await chooseMove(b,'spear','C5');if(!await b.locator('[data-choice-panel="skill"]').evaluate(e=>e.open))await b.locator('[data-choice-panel="skill"] > summary').click();await b.locator('[data-skill-choice="guard"]').click();await b.locator('#confirmTurn').dblclick();await a.waitForFunction(()=>G.confirmations.black);const committed=await same(a,b);assert.match(committed[1].reason,/本手已確認/);
assert.doesNotMatch(JSON.stringify(committed[0].state.confirmations.black),/guard|actorId|targetId/);const pendingLogs=await Promise.all([a,b].map(p=>p.evaluate(()=>Chronicle.plain(Chronicle.build(G)))));
assert.equal(pendingLogs[0],pendingLogs[1]);
assert.match(pendingLogs[0],/第 2 輪（尚未結算）/);
assert.doesNotMatch(pendingLogs[0],/架盾|實扣 4 士氣/);
const gid=committed[0].gameId,action=committed[0].state.confirmations.black.actionId;
await a.screenshot({path:path.join(out,'normal-wait-white.png')});await b.screenshot({path:path.join(out,'normal-wait-black.png')});
await a.locator('#battleMenu').click();const drawerId=await a.evaluate(()=>G.gameId);await b.reload();await Promise.all([ready(a),ready(b)]);assert.equal(await a.locator('#battleDrawer').evaluate(e=>e.open),true);assert.equal(await a.evaluate(()=>G.gameId),drawerId);await a.locator('#closeBattleDrawer').click();assert.equal(await b.evaluate(()=>net.secretTurn.skill.skill),'guard');assert.equal(await b.evaluate(()=>G.confirmations.black.actionId),action);assert.equal(await b.evaluate(()=>G.gameId),gid);assert.doesNotMatch(await a.evaluate(()=>JSON.stringify(G.confirmations.black)),/guard|actorId|targetId/);results.push({case:'confirmed-refresh-secret-restored',endpoints:await same(a,b)});
await chooseMove(a,'spear','D6');await a.locator('#confirmTurn').dblclick();await Promise.all([a,b].map(p=>p.waitForFunction(()=>G.round===3)));const settled=await same(a,b);
const published=await Promise.all([a,b].map(p=>p.evaluate(()=>Chronicle.plain(Chronicle.build(G)))));
assert.equal(published[0],published[1]);
assert.equal(published[0].match(/架盾，實扣 4 士氣/g)?.length,1);
fs.writeFileSync(path.join(out,'published.txt'),published[0]);
assert.deepEqual(settled[0].state.morale,{white:50,black:48});assert.equal(settled[0].state.roundHistory[1].morale.black.link,2);assert.equal(Math.abs(settled[0].state.roundHistory[1].morale.black.skill),4);assert.deepEqual(await a.evaluate(()=>['D4','C5','D5','D6'].map(c=>G.units.find(u=>Rules.coord(u)===c).hp)),[7,10,3,9]);assert.equal(settled[0].state.actionIds.length,4);results.push({case:'exact-D4-D5-C5-D6-one-settlement',endpoints:settled});
await chooseMove(a,'shield','E4');await a.locator('#confirmTurn').click();await b.waitForFunction(()=>G.confirmations.white);
// Exercise a real socket interruption; no fake peer or public relay.
h.relay.disconnectClients();await a.waitForFunction(()=>document.querySelector('#turnDock').dataset.waitingStage==='recovering');const recovering=await same(a,b);assert.equal(recovering[0].gameId,gid);await a.screenshot({path:path.join(out,'socket-recovery.png')});results.push({case:'socket-interruption',endpoints:recovering});await Promise.all([a,b].map(p=>p.waitForFunction(()=>connectionPhase==='ready',{},{timeout:20000})));
const before=await snapshot(a);a.once('dialog',d=>d.dismiss());await a.locator('#leaveMatch').click();assert.deepEqual((await snapshot(a)).state,before.state);assert.equal(await a.evaluate(()=>net.gameId),gid);results.push({case:'leave-cancel-preserves-state',passed:true,endpoints:await same(a,b)});
h.relay.mutePresenceFrom(await b.evaluate(()=>net.userId));await a.waitForFunction(()=>net.peerDeparture==='unavailable',null,{timeout:23000});const recoveryStarted=await a.evaluate(()=>net.disconnectedAt);assert.match((await snapshot(a)).reason,/暫時收不到對手/);results.push({case:'heartbeat-loss-neutral',host:await snapshot(a),guest:await snapshot(b)});
b.once('dialog',d=>d.accept());await b.locator('#leaveMatch').click();await a.waitForFunction(()=>net.peerDeparture==='room-left');assert.equal(await a.evaluate(()=>net.disconnectedAt),recoveryStarted,'late leave does not restart restoration window');assert.match((await snapshot(a)).reason,/對手已離開/);assert.deepEqual((await snapshot(a)).state,before.state);assert.equal(await b.locator('#onlineLobby').evaluate(e=>e.open),true);assert.equal(await b.locator('#matchMode').inputValue(),'online');await a.screenshot({path:path.join(out,'verified-room-left.png')});results.push({case:'formal-leave-after-heartbeat-expiry',host:await snapshot(a),guest:await snapshot(b),guestMode:await b.locator('#matchMode').inputValue()});
assert.deepEqual(h.errors,[]);console.log('PASS waiting browser: '+results.length+' scenarios');
}catch(e){results.push({failed:e.stack,endpoints:await Promise.all([a,b].filter(Boolean).map(p=>snapshot(p).catch(()=>null)))});throw e;}finally{fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({level:'Real Chromium, separate identities, encrypted transport over controlled loopback relay. Not public/cross-device.',results,errors:h.errors},null,2));await h.close();}}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={ready,chooseMove,snapshot,same};
