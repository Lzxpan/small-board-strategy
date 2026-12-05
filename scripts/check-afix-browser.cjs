'use strict';
// Actual DOM and encrypted loopback sockets; no public matchmaking or Internet.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const output=process.argv[2]||'/tmp/fangcun-afix-qa';
const timeout=20000, checks=[],screenshots=[],layout=[],contrast=[];
const cell=(p,c)=>p.locator('.cell[aria-label^="'+c+'"]').first();
async function fixture(p,{units=[],morale=50,round=6,blackConfirmed=false}={}){
  await p.evaluate(options=>{
    if(aiTimer)clearTimeout(aiTimer);aiTimer=null;aiTimerKey=null;aiRunKeys=new Set();
    for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();busy=false;net=null;startGame('vs-ai');
    G=Rules.createState({round:options.round,first:options.blackConfirmed?'black':'white',morale:{white:options.morale,black:50}});
    for(const u of options.units)Rules.addUnit(G,u.owner,u.type,u.cell.charCodeAt(0)-65,Number(u.cell.slice(1))-1,{...u,enteredRound:u.enteredRound??options.round-1});
    if(options.blackConfirmed){Rules.applyTurn(G,'black',{kind:'skip'},{actionId:'fixture-black'});roundSecrets.black={skill:null};}
    choicePanels={move:true,skill:true};render();
  },{units,morale,round,blackConfirmed});
}
const u=(owner,type,cell,hp,extra={})=>({owner,type,cell,hp,...extra});
async function skip(p){await p.locator('[data-choice-panel="move"]').evaluate(el=>el.open=true);await p.locator('[data-move-selection="skip"]').click();}
async function main(){
 const h=await startHarness(output);
 const screenshot=async(p,name)=>{const file=path.join(output,name+'.png');await p.screenshot({path:file,fullPage:false});screenshots.push(file);};
 try{
  for(const [width,height] of [[320,667],[375,844],[768,1024],[1366,768],[1521,735]]){
   const c=await h.context({width,height}),p=await c.newPage();
   if([375,1521].includes(width)){await p.goto(h.base+'/legacy/');await screenshot(p,'before-'+width+'x'+height);}
   await p.goto(h.base);
   assert.equal(await p.title(),'方寸兵略');assert.ok((await p.locator('main').innerText()).includes('戰場'));
   const measure=await p.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,
    board:(()=>{const r=boardEl.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};})(),
    dock:(()=>{const r=document.querySelector('#turnDock').getBoundingClientRect();return{y:r.y,bottom:r.bottom};})(),
    actionTop:document.querySelector('.action-box').getBoundingClientRect().y,boardTop:document.querySelector('.board-panel').getBoundingClientRect().y,
    minCell:Math.min(...[...document.querySelectorAll('.cell')].map(el=>el.getBoundingClientRect().width))}));
   layout.push({...measure,height});assert.ok(measure.scroll<=width+1,'no horizontal overflow at '+width);
   await p.locator('#confirmTurn').scrollIntoViewIfNeeded();const reachable=await p.locator('#confirmTurn').boundingBox();assert.ok(reachable.y>=0&&reachable.y+reachable.height<=height,'confirmation reachable without covering board');await p.evaluate(()=>scrollTo(0,0));
   assert.ok(measure.minCell>=43.9,'44px board targets at '+width);
   if(width>900){assert.ok(Math.abs(measure.actionTop-measure.boardTop)<2,'desktop top alignment');assert.ok(measure.board.y+measure.board.height<=height,'full desktop board in initial viewport');}
   assert.equal(await p.locator('#confirmTurn').isDisabled(),true);
   assert.equal(await p.locator('.cell[aria-selected="true"]').count(),0);
   assert.equal(await p.locator('.cell-coordinate').count(),49);
   assert.equal(await cell(p,'D4').locator('.cell-coordinate').innerText(),'D4');
   if([375,1521].includes(width))await screenshot(p,'after-initial-'+width+'x'+height);
   await p.locator('[data-unit-type="spear"]').click();await cell(p,'D4').click();
   assert.equal(await p.evaluate(()=>G.units.length),0);assert.equal(await p.locator('#confirmTurn').isEnabled(),true);
   assert.match(await p.locator('#turnSummary').innerText(),/D4.*不施放/);
   assert.equal(await p.locator('.cell[aria-selected="true"]').count(),1);
   await screenshot(p,'after-'+width+'x'+height);
   await c.close();
  }
  const c=await h.context({width:375,height:844}),p=await c.newPage();await p.goto(h.base);
  // Regression: last-air highlighting accepts one submission and hands off to the real AI.
  for(const withSkill of [false,true]){
   const units=[u('white','shield','A1',14),u('black','shield','C1',14),u('black','shield','B2',14)];
   if(withSkill)units.push(u('white','shield','D4',14),u('black','shield','D5',14));
   await fixture(p,{round:3,units});await cell(p,'A1').click();
   await p.locator('#inspectTurn').click();assert.match(await p.locator('#boardInsights').innerText(),/2 氣/);await p.locator('#closeBattleDrawer').click();
   await cell(p,'B1').click();
   if(withSkill){await p.locator('[data-skill-choice="guard"]').click();await cell(p,'D4').click();}
   await p.locator('#confirmTurn').dblclick();
   await p.waitForFunction(()=>G.round>=4||G.done,null,{timeout});
   assert.equal(await p.evaluate(()=>G.log.filter(x=>x.includes('第 03 輪')&&x.includes('白方新募盾兵至 B1')).length),1);
   assert.equal(await p.evaluate(()=>busy),false);
   if(withSkill)assert.equal(await p.evaluate(()=>G.lastSettlement.morale.white.skill),-4);
  }
  checks.push({case:'A1-B1 last-air regression, with/without selected guard, double confirm, actual AI handoff',passed:true});
  // Preview is cancellable and does not mutate the board; a dying target gives only kill income.
  for(const hp of [14,1]){
   await fixture(p,{units:[u('black','shield','A1',hp),u('white','shield','A2',14)]});
   const before=await p.evaluate(()=>JSON.stringify(G));await cell(p,'B1').click();
   await p.locator('#inspectTurn').click();assert.match(await p.locator('#boardInsights').innerText(),/1→0 氣/);
   assert.match(await p.locator('#boardInsights').innerText(),/可能 \+5/);
   assert.equal(await p.evaluate(()=>JSON.stringify(G)),before);
   await p.locator('#cancelMovePreview').click();assert.equal(await p.evaluate(()=>JSON.stringify(G)),before);await p.locator('#closeBattleDrawer').click();
   await cell(p,'B1').click();await p.locator('#confirmTurn').dblclick();
   await p.waitForFunction(()=>G.round>=7||G.done,null,{timeout});
   assert.equal(await p.evaluate(()=>G.lastSettlement.morale.white.surround),hp===14?5:0);
  }
  checks.push({case:'last-liberty preview/cancel/confirm, survivor +5 and same-round death kill-only',passed:true});
  // Multiple casters, entrants, explicit healing targets, and retained legal selections.
  const support=[u('white','general','B4',16),u('white','spear','C4',9),u('white','shield','B3',9),u('white','shield','F1',10),u('black','shield','G1',14)];
  await fixture(p,{units:support});await cell(p,'D4').click();await p.locator('[data-skill-choice="guard"]').click();
  assert.equal(await p.locator('.caster-eligible').count(),2);
  await cell(p,'D4').click();assert.match(await p.locator('#boardTask').innerText(),/本輪新棋/);
  await cell(p,'F1').click();assert.match(await p.locator('#turnSummary').innerText(),/F1.*架盾.*−4/);
  await p.locator('[data-choice-panel="move"]').evaluate(el=>el.open=true);await p.locator('[data-unit-type="spear"]').click();await cell(p,'D3').click();
  assert.equal(await p.evaluate(()=>draft.skill.actorId===Rules.boardUnitAt(G,5,0).id),true);
  await p.locator('[data-skill-choice="heal"]').click();
  assert.equal(await p.evaluate(()=>draft.skillStage),'target');assert.equal(await p.locator('.skill-target').count(),2);
  assert.equal(await p.locator('#confirmTurn').isDisabled(),true);assert.match(await p.locator('#boardTask').innerText(),/C4 9\/10，可補 1/);
  const targetGeometry=await p.evaluate(()=>({board:boardEl.getBoundingClientRect().bottom,dock:document.querySelector('#turnDock').getBoundingClientRect().top}));
  assert.ok(targetGeometry.board<targetGeometry.dock,'complete mobile board visible above dock when choosing target');
  await screenshot(p,'mobile-rescue-targets');await cell(p,'C4').click();
  assert.equal(await p.evaluate(()=>draft.skill.targetId===Rules.boardUnitAt(G,2,3).id),true);
  await p.locator('[data-choice-panel="move"]').evaluate(el=>el.open=true);await p.locator('[data-move-selection="withdraw"]').click();await cell(p,'B4').click();
  assert.equal(await p.evaluate(()=>draft.skill),null);assert.match(await p.locator('#actionContent').innerText(),/已取消此技能/);
  await fixture(p,{units:[u('white','general','B4',16),u('white','spear','C4',9)]});await skip(p);await p.locator('[data-skill-choice="heal"]').click();
  assert.equal(await p.evaluate(()=>draft.skillStage),'target','even the sole target must be explicitly selected');
  await p.locator('[data-choice-panel="move"]').evaluate(el=>el.open=true);await p.locator('[data-move-selection="deploy"]').click();await p.locator('[data-unit-type="spear"]').click();
  await cell(p,'D3').click();assert.equal(await p.evaluate(()=>draft.skill),null);
  assert.match(await p.locator('#actionContent').innerText(),/尚未完成的技能選擇已取消/);
  await p.locator('[data-skill-choice="heal"]').click();
  await cell(p,'C4').click();
  await p.locator('#inspectTurn').click();await p.locator('#cancelMovePreview').click();await p.locator('#closeBattleDrawer').click();assert.equal(await p.evaluate(()=>draft.skill),null);assert.equal(await p.locator('#confirmTurn').isDisabled(),true);
  assert.match(await p.locator('#boardTask').innerText(),/相關技能選擇一併取消/);
  checks.push({case:'all casters highlight, new entrants rejected, unique caster auto-select, healing targets always explicit, change/cancel',passed:true});
  for(const morale of [75,79]){
   await fixture(p,{morale,units:[u('white','shield','F1',14),u('black','shield','G1',14)]});await skip(p);await p.locator('[data-skill-choice="guard"]').click();
   const warning=await p.locator('#moraleWarning').innerText();assert.match(warning,morale===75?/75→71.*將失效/:/79→75.*仍有效/);
  }
  await fixture(p,{units:[u('white','spear','F1',10)]});await skip(p);await p.locator('[data-skill-choice="charge"]').click();
  assert.match(await p.locator('#turnSummary').innerText(),/結算無接敵則不收費/);
  checks.push({case:'75→71 warning, 79→75 retained, conditional charge fee',passed:true});
  await fixture(p);const d4=cell(p,'D4');await d4.focus();await d4.press('ArrowRight');await p.keyboard.press('Enter');
  assert.equal(await p.evaluate(()=>draft.move.x),4);assert.equal(await p.evaluate(()=>document.activeElement.dataset.x),'4');
  await p.locator('#rulesBtn').click();await p.locator('#rules [data-close="rules"]').last().click();assert.equal(await p.evaluate(()=>document.activeElement.id),'rulesBtn');
  checks.push({case:'keyboard grid arrows/Enter, selection focus, dialog focus return',passed:true});
  const colors=await p.evaluate(()=>{
    const selectors=['#confirmTurn','#turnSummary','#confirmReason','#boardTask','.action-help'];
    return selectors.map(selector=>{const el=document.querySelector(selector),style=getComputedStyle(el);let node=el,backgrounds=[];
      while(node&&backgrounds.length===0){const css=getComputedStyle(node);backgrounds=(css.backgroundImage.match(/rgba?\([^)]+\)/g)||[]).filter(c=>!c.startsWith('rgba')||c.endsWith(', 1)'));
        if(!backgrounds.length&&css.backgroundColor!=='rgba(0, 0, 0, 0)')backgrounds=[css.backgroundColor];node=node.parentElement;}
      return{selector,color:style.color,backgrounds};});
  });
  const luminance=color=>{const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(n=>{const c=n/255;return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;});return rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722;};
  for(const item of colors){const fg=luminance(item.color);const ratios=item.backgrounds.map(bg=>{const value=luminance(bg);return(Math.max(fg,value)+0.05)/(Math.min(fg,value)+0.05);});item.minimumRatio=Math.min(...ratios);assert.ok(item.minimumRatio>=4.5,item.selector+' text contrast');contrast.push(item);}
  await p.emulateMedia({reducedMotion:'reduce'});assert.equal(await p.locator('#whiteMeter').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
  const undersized=await p.locator('button:not(.cell),select,summary').evaluateAll(els=>els.filter(el=>el.getClientRects().length&&!el.disabled&&el.getBoundingClientRect().height<43.9).map(el=>el.id||el.textContent));assert.deepEqual(undersized,[]);
  checks.push({case:'selected text contrast >=4.5, visible control heights >=44px, reduced motion',passed:true});
  await p.setViewportSize({width:1366,height:768});await p.evaluate(()=>document.documentElement.style.zoom='2');await screenshot(p,'after-200-percent');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'200% CSS zoom reflows without horizontal overflow');
  checks.push({case:'200% CSS zoom reflow (not physical browser toolbar zoom)',passed:true});
  await c.close();
  await networkFlows(h);
  assert.deepEqual(h.errors,[]);assert.deepEqual(h.network,[],'no HTTP request to a public service');
 }finally{
  fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'browser.json'),JSON.stringify({kind:'real Chromium DOM and encrypted loopback Nostr; no public Internet, no human or physical-device test',checks,layout,contrast,screenshots,pageErrors:h.errors,warnings:h.warnings,blockedNetwork:h.network},null,2)+'\n');
  await h.close();
 }
 console.log(JSON.stringify({output,checks:checks.length,layout:layout.length,screenshots:screenshots.length},null,2));
}
async function networkFlows(h){
 const instrument=async c=>{
  const source=fs.readFileSync(path.join(h.root,'relay-room.mjs'),'utf8').replace('export function joinRoom(options, roomName) {','function actualJoinRoom(options, roomName) {');
  const wrapper='\nexport function joinRoom(options,name){const room=actualJoinRoom(options,name);const record={name,active:true,handlers:[]};(window.__testRooms||=[]).push(record);return {...room,getSelf:async()=>{const self=await room.getSelf();if(window.__delayRoom)await new Promise(resolve=>window.__releaseRoom=resolve);return self;},leave:async()=>{record.active=false;return room.leave();},makeAction:channel=>{const action=room.makeAction(channel);return {...action,onMessage:fn=>{record.handlers.push(fn);return action.onMessage(fn);},send:(data,options)=>{if(data.type===\'turn\')window.__lastPublicTurn=structuredClone(data);if(window.__blockHello&&data.type===\'hello\')return Promise.resolve();return action.send(data,options);}};}};}';
  await c.route('**/relay-room.mjs*',route=>route.fulfill({contentType:'text/javascript',body:source+wrapper}));
 };
 const ca=await h.context(),cb=await h.context({width:375,height:844});await instrument(ca);await instrument(cb);
 const a=await ca.newPage(),b=await cb.newPage();
 for(const p of [a,b]){await p.goto(h.base);await p.locator('#matchMode').selectOption('online');}
 const ready=()=>Promise.all([a,b].map(async p=>{
  await p.waitForFunction(()=>net?.ready&&net.partnerId,null,{timeout});
  if(await p.evaluate(()=>net.matchPhase!=='playing'&&!net.opening.own)){
    const preference=await p.evaluate(()=>net.host?'first':'second');
    await p.locator('[data-order-preference="'+preference+'"]').click();await p.locator('#openingConfirm').click();
  }
  await p.waitForFunction(()=>net?.matchPhase==='playing',null,{timeout});
 }));
 const diagnose=p=>p.evaluate(()=>({diagnosticId,phase:connectionPhase,stages:connectionTrace,rulesVersion:RULES_VERSION,profile:G.profile,gameId:G.gameId,color:net?.color}));
 const hash=async p=>p.evaluate(async()=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(Rules.publicSnapshot(G)))))).map(n=>n.toString(16).padStart(2,'0')).join(''));
 const same=async()=>{const values=await Promise.all([hash(a),hash(b)]);assert.equal(values[0],values[1]);return values[0];};
 await a.locator('#createInvite').click();await b.locator('#inviteCode').fill(await a.locator('#inviteCode').inputValue());await b.locator('#joinInvite').click();await ready();
 const initialDiagnostics=await Promise.all([diagnose(a),diagnose(b)]);
 assert.notEqual(await a.evaluate(()=>net.userId),await b.evaluate(()=>net.userId));await same();
 // One confirmed hand, an unconfirmed opponent, and an explicit exit with consequences.
 await cell(a,'D4').click();await a.locator('#confirmTurn').dblclick();await b.waitForFunction(()=>!!G.confirmations.white,null,{timeout});
 assert.equal(await a.locator('#leaveMatch').isVisible(),true);
 a.once('dialog',d=>d.dismiss());await a.locator('#leaveMatch').click();assert.equal(await a.evaluate(()=>net.ready),true);
 assert.match(await a.locator('#turnSummary').innerText(),/D4/);
 await b.evaluate(()=>net.room.leave());await a.waitForFunction(()=>!!net.disconnectedAt,null,{timeout});
 await a.clock.install();await a.clock.fastForward(31000);
 assert.match(await a.locator('#instructionLine').innerText(),/不判負|不會自動判負/);assert.equal(await a.evaluate(()=>G.done),false);
 await a.clock.setFixedTime(new Date());await b.reload();await ready();
 await same();assert.equal(await a.evaluate(()=>G.confirmations.black),null,'missing action must remain missing after reconnect');
 checks.push({case:'independent-identity invite, waiting exit/cancel, 30s disconnect no forfeit, reconnect same public hash',passed:true,simulatedClock:true,initialDiagnostics,reconnectedDiagnostics:await Promise.all([diagnose(a),diagnose(b)])});
 const games=new Set(),rematches=[];
 for(let i=0;i<10;i++){
  const host=await a.evaluate(()=>net.host)?a:b;
  await host.evaluate(()=>{
    const revision=G.revision;G=Rules.createState({mode:'online',round:24,first:'black',gameId:net.gameId});G.revision=revision+1;
    net.secretTurn=null;net.outbox=null;net.reveals={};net.revealRequestedRound=null;roundFlow=[];lastSubmitted=null;resultDismissed=false;resetDraft();render();sendState();
  });
  await Promise.all([a,b].map(p=>p.waitForFunction(()=>G.round===24&&!G.done,null,{timeout})));
  const black=await a.evaluate(()=>net.color==='black')?a:b,white=black===a?b:a;
  await skip(black);await black.locator('#confirmTurn').dblclick();await white.waitForFunction(()=>!!G.confirmations.black,null,{timeout});
  // Replay the identical public action on the real encrypted data channel.
  await black.evaluate(()=>net.send(window.__lastPublicTurn,{target:net.partnerId}));assert.equal(await host.evaluate(()=>G.actionIds.length),1);
  await skip(white);await white.locator('#confirmTurn').dblclick();
  await Promise.all([a,b].map(p=>p.waitForFunction(()=>G.done,null,{timeout})));const oldHash=await same();
  const oldId=await a.evaluate(()=>G.gameId);assert.equal(games.has(oldId),false);games.add(oldId);
  await a.evaluate(()=>{window.__oldHandler=window.__testRooms.findLast(x=>x.handlers.length)?.handlers[0];window.__oldPacket={type:'state',rulesVersion:RULES_VERSION,profile:NETWORK_PROFILE,gameId:G.gameId,state:Rules.publicSnapshot(G)};});
  await Promise.all([a.locator('#resultRestart').dblclick(),b.locator('#resultRestart').dblclick()]);await ready();
  assert.equal(await a.evaluate(()=>G.matchMode),'online');assert.equal(await b.evaluate(()=>G.matchMode),'online');
  const newId=await a.evaluate(()=>G.gameId);assert.notEqual(newId,oldId);
  const fresh=await same();await a.evaluate(()=>window.__oldHandler(window.__oldPacket,{userId:'old-peer'}));assert.equal(await hash(a),fresh);
  for(const p of [a,b])assert.equal(await p.evaluate(()=>window.__testRooms.filter(x=>x.active&&x.name.startsWith('public-quick-match')).length),0,'queue released after handshake');
  rematches.push({index:i+1,oldId,newId,terminalHash:oldHash,newHash:fresh,diagnostics:await Promise.all([diagnose(a),diagnose(b)])});
  console.error('PASS: rematch '+(i+1)+'/10, online retained, stale callback rejected');
 }
 checks.push({case:'10 terminal-fixture → UI rematches; unique game IDs, duplicate action, old callback, no AI fallback',passed:true,fixtureTerminations:true,rematches});
  const white=await a.evaluate(()=>net.color==='white')?a:b,black=white===a?b:a;
  await skip(white);await white.locator('#confirmTurn').click();await black.waitForFunction(()=>!!G.confirmations.white,null,{timeout});
  white.once('dialog',d=>d.accept());await white.locator('#leaveMatch').click();
  assert.equal(await white.evaluate(()=>net),null);assert.equal(await white.evaluate(()=>G.matchMode),'online');
  assert.equal(await white.evaluate(()=>sessionStorage.getItem(sessionStorageKey())),null);
  black.once('dialog',d=>d.accept());await black.locator('#leaveMatch').click();
  checks.push({case:'confirmed hand waiting for opponent can explicitly abandon with consequences and return to online lobby',passed:true});
  await Promise.all([ca.close(),cb.close()]);
 // Cancel while getSelf is still pending; its late room must be left, not installed.
 const cc=await h.context();await instrument(cc);const cancel=await cc.newPage();await cancel.goto(h.base);await cancel.locator('#matchMode').selectOption('online');await cancel.evaluate(()=>window.__delayRoom=true);
  await cancel.evaluate(()=>window.__delayRoom=false);h.relay.rejectNext(2);
  await cancel.locator('#quickMatch').dblclick();await cancel.waitForFunction(()=>document.querySelector('#onlineStatus').textContent.includes('正在重試'),null,{timeout});
  await cancel.evaluate(()=>net.queue.set(net.queue.get()));
  await cancel.waitForFunction(()=>document.querySelector('#onlineStatus').textContent.includes('已恢復'),null,{timeout});
  assert.equal(await cancel.evaluate(()=>window.__testRooms.filter(x=>x.active&&x.name.startsWith('public-quick-match')).length),1);
  checks.push({case:'actual relay rejects then accepts presence; UI says retry/no action and clears stale error, one queue only',passed:true});
  await cancel.locator('#cancelOnline').click();await cancel.evaluate(()=>window.__delayRoom=true);
 await cancel.locator('#quickMatch').dblclick();await cancel.waitForFunction(()=>!!window.__releaseRoom,null,{timeout});
 await cancel.locator('#cancelOnline').click();await cancel.evaluate(()=>window.__releaseRoom());
 await cancel.waitForFunction(()=>!onlineStartBusy&&window.__testRooms.every(x=>!x.active),null,{timeout});assert.equal(await cancel.evaluate(()=>net),null);assert.equal(await cancel.evaluate(()=>G.matchMode),'online');
 checks.push({case:'double-click pending queue, cancel before identity resolves, late join cleaned without opening a game',passed:true});
 await cc.close();
}
main().catch(error=>{console.error(error);process.exitCode=1;});
