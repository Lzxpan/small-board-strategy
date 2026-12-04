'use strict';
// Actual DOM actions and NIP-44 messages on a private loopback relay. Never public matchmaking.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const output=process.argv[2]||'/tmp/fangcun-v0110/browser', timeout=20000;
const checks=[],games=[],screenshots=[];
const cell=(p,x,y)=>p.locator(`.cell[data-x="${x}"][data-y="${y}"]`);
async function main(){
 const h=await startHarness(output);
 const capture=async(p,name)=>{const file=path.join(output,name+'.png');await p.screenshot({path:file,fullPage:false});screenshots.push(file);};
 async function pair(){
  const contexts=[await h.context({width:1366,height:768}),await h.context({width:375,height:844})];
  const pages=await Promise.all(contexts.map(c=>c.newPage()));
  for(const p of pages){await p.goto(h.base);assert.equal(await p.title(),'方寸兵略');await p.locator('#matchMode').selectOption('online');}
  await pages[0].locator('#createInvite').click();await pages[1].locator('#inviteCode').fill(await pages[0].locator('#inviteCode').inputValue());await pages[1].locator('#joinInvite').click();
  await Promise.all(pages.map(p=>p.waitForFunction(()=>net?.ready&&document.querySelector('#openingDialog').open,null,{timeout})));
  return{pages,contexts,close:()=>Promise.all(contexts.map(c=>c.close()))};
 }
 async function choose(p,preference){await p.locator(`[data-order-preference="${preference}"]`).click();await p.locator('#openingConfirm').click();}
 const playing=pages=>Promise.all(pages.map(p=>p.waitForFunction(()=>net?.matchPhase==='playing'&&net.ready,null,{timeout})));
 async function same(pages){
  const values=await Promise.all(pages.map(p=>p.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G)))));
  assert.equal(values[0],values[1]);return crypto.createHash('sha256').update(values[0]).digest('hex');
 }
 async function chat(p,text,opening=false){
  await p.locator(opening?'#openingChat':'#chatButton').click();await p.locator('#chatInput').fill(text);await p.locator('#chatSend').click();
  await p.waitForFunction(()=>document.querySelector('#chatStatus').textContent.includes('已送出'),null,{timeout});await p.locator('#closeChat').click();
 }
 try{
  // Real first-handshake chat, hidden preferences, and reload before the peer locks.
  let pairState=await pair();let [a,b]=pairState.pages;
  assert.equal(await a.locator('#confirmTurn').isEnabled(),false);
  const before=await a.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G)));
  await chat(a,'我們這局交換先後手。<img src=x onerror="window.chatInjected=true">',true);
  await b.waitForFunction(()=>net.chat.messages.length===1,null,{timeout});
  assert.equal(await a.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G))),before,'chat does not alter the public game');
  await b.locator('#openingChat').click();assert.equal(await b.locator('#chatMessages img').count(),0);assert.equal(await b.evaluate(()=>!!window.chatInjected),false);await b.locator('#closeChat').click();
  await choose(a,'second');
  await b.waitForFunction(()=>!!net.opening.commits.host,null,{timeout});
  assert.equal(await b.evaluate(()=>net.opening.reveals.host),null,'peer preference/nonce not revealed until both commit');
  const commitment=await a.evaluate(()=>net.opening.commits.host);await a.reload();
  await Promise.all([a,b].map(p=>p.waitForFunction(()=>net?.ready,null,{timeout})));
  assert.equal(await a.evaluate(()=>net.opening.commits.host),commitment,'reload retains the exact commitment');
  assert.equal(await a.locator('#openingConfirm').isDisabled(),true);
  await choose(b,'first');await playing([a,b]);
  assert.equal(await a.evaluate(()=>net.color),'black');assert.equal(await b.evaluate(()=>net.color),'white');
  assert.equal(await a.locator('#confirmTurn').isDisabled(),true);
  assert.equal(await b.evaluate(()=>currentSide()),'white');await same([a,b]);
  await capture(a,'desktop-host-black');await capture(b,'mobile-guest-white');
  const geom=await a.evaluate(()=>({bottom:boardEl.getBoundingClientRect().bottom,height:innerHeight}));assert.ok(geom.bottom<=geom.height,'online desktop board fully visible');
  checks.push({case:'pregame chat safely rendered, preference hidden, host reload retains commitment, guest takes white',passed:true});
  // White guest and black host actually commit/deploy and settle together.
  await b.locator('[data-unit-type="spear"]').click();await cell(b,3,3).click();await b.locator('#confirmTurn').dblclick();
  await a.waitForFunction(()=>G.turnIndex===1,null,{timeout});
  await a.locator('[data-unit-type="shield"]').click();await cell(a,3,4).click();await a.locator('#confirmTurn').dblclick();
  await Promise.all([a,b].map(p=>p.waitForFunction(()=>G.round===2,null,{timeout})));await same([a,b]);
  assert.deepEqual(await a.evaluate(()=>G.units.map(u=>[u.owner,u.hp])),[['white',8],['black',11]]);
  // Duplicate chat and a late old-game packet cannot modify gameplay or duplicate UI.
  const count=await b.evaluate(()=>net.chat.messages.length), snapshot=await b.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G)));
  await a.evaluate(()=>{const old=net.chat.messages[0];net.send({type:'chat',gameId:net.gameId,...old},{target:net.partnerId});net.send({type:'chat',gameId:'old-match',id:'late',seat:'host',text:'old',sentAt:Date.now()},{target:net.partnerId});});
  await b.waitForTimeout(100);assert.equal(await b.evaluate(()=>net.chat.messages.length),count);assert.equal(await b.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G))),snapshot);
  await chat(b,'黑方下輪先手，我們確認一下盤面。');await a.waitForFunction(()=>net.chat.messages.length===2,null,{timeout});
  await a.locator('#chatButton').click();await capture(a,'desktop-chat');await a.locator('#closeChat').click();
  await b.locator('#chatButton').click();await capture(b,'mobile-chat');await b.locator('#closeChat').click();
  checks.push({case:'white guest deploy, black host deploy, double confirm, 8/11 regression, private chat dedup/stale packet',passed:true});
  await pairState.close();
  // Both identical preference choices exercise lottery, both verify the proof.
  for(const preference of ['first','second']){
   pairState=await pair();[a,b]=pairState.pages;await capture(b,'mobile-opening-'+preference);
   await choose(a,preference);await choose(b,preference);await playing([a,b]);
   const results=await Promise.all([a,b].map(p=>p.evaluate(()=>({result:net.opening.result,color:net.color,host:net.host}))));
   assert.deepEqual(results[0].result,results[1].result);assert.equal(results[0].result.method,'draw');assert.notEqual(results[0].color,results[1].color);await same([a,b]);
   checks.push({case:'both choose '+preference+' joint lottery',passed:true,whiteSeat:results[0].result.whiteSeat});await pairState.close();
  }
  // Cancel an already locked election. The peer must not invent a second choice.
  pairState=await pair();[a,b]=pairState.pages;await choose(a,'first');
  a.once('dialog',d=>d.accept());await a.locator('#leaveOpening').click();
  await a.waitForFunction(()=>!net,null,{timeout});assert.equal(await a.locator('#matchMode').inputValue(),'online');
  assert.equal(await b.evaluate(()=>net.matchPhase==='playing'),false);assert.equal(await b.evaluate(()=>G.units.length),0);
  checks.push({case:'cancel after commitment leaves online lobby; missing preference never invented',passed:true});await pairState.close();

  // A forged welcome must never supply the guest's missing local consent.
  pairState=await pair();[a,b]=pairState.pages;
  await a.evaluate(async()=>{
   const fake=matchFlow.createOpeningState(),context=openingContext(net);
   for(const seat of matchFlow.SEATS){const nonce=matchFlow.openingNonce();fake.reveals[seat]={preference:seat==='host'?'first':'second',nonce};fake.commits[seat]=await matchFlow.openingCommitment(context,seat,fake.reveals[seat].preference,nonce);}
   net.send({type:'welcome',gameId:net.gameId,color:'black',matchPhase:'playing',opening:matchFlow.publicOpening(fake),state:Rules.publicSnapshot(G)},{target:net.partnerId});
  });
  await b.waitForTimeout(100);assert.equal(await b.evaluate(()=>net.matchPhase==='playing'),false);assert.equal(await b.evaluate(()=>net.opening.own),null);
  await choose(a,'second');await choose(b,'first');await playing([a,b]);await same([a,b]);
  checks.push({case:'peer cannot forge our unconfirmed opening choice in a welcome transcript',passed:true});
  // Only a private fixture tests the result overlay's chat/focus; not counted as a played game.
  await a.evaluate(()=>{G.round=24;G.morale={white:50,black:50};G.confirmations={white:null,black:null};G.phase='turn';G.turnIndex=0;G.first='white';G.order=['white','black'];for(const side of [...G.order])Rules.applyTurn(G,side,{kind:'skip'},{actionId:'result-chat-'+side,commitment:'fixture'});Rules.resolveRound(G);sendState();render();});
  await Promise.all([a,b].map(p=>p.waitForFunction(()=>document.querySelector('#result').open,null,{timeout})));
  await a.locator('#resultChat').click();await a.locator('#chatInput').fill('下一局換你先手，我想試側翼接氣。');await a.locator('#chatSend').click();await b.waitForFunction(()=>net.chat.messages.length===1,null,{timeout});
  await capture(a,'desktop-result-chat');await a.locator('#closeChat').click();assert.equal(await a.locator('#resultChat').evaluate(el=>el===document.activeElement),true);
  await b.locator('#resultChat').click();await capture(b,'mobile-result-chat');await b.locator('#closeChat').click();
  checks.push({case:'result fixture chat remains usable and restores focus; not a complete game',passed:true});await pairState.close();
  if(process.env.FANGCUN_SKIP_FULL_GAMES==='1'){
   assert.deepEqual(h.errors,[]);assert.deepEqual(h.warnings,[]);
   fs.writeFileSync(path.join(output,'flows.json'),JSON.stringify({checks,screenshots,pageErrors:h.errors,warnings:h.warnings},null,2));
   console.log(JSON.stringify({output,flowChecks:checks.length,pageErrors:h.errors}));return;
  }

  // Ten complete DOM-operated games, same two automatic policies, alternating roles.
  // Policies use only public G and their own choice; no reading net.secretTurn.
  pairState=await pair();[a,b]=pairState.pages;
  const styles=['spearRush','shieldDefense','surround','rescueCounter','conserveSkills'];
  const controlledOpenings=[['shield-adjacent',['shield',3,3],['shield',4,3]],['spear-adjacent',['spear',3,3],['spear',4,3]],['generals-separated',['general',2,2],['general',4,4]],['corner-v-edge',['general',0,0],['general',1,0]],['spear-v-shield',['spear',3,3],['shield',2,3]]];
  const controlled=process.env.FANGCUN_OPENING_SET==='controlled';
  for(let game=0;game<10;game++){
   if(game){await Promise.all([a.locator('#resultRestart').click(),b.locator('#resultRestart').click()]);await Promise.all([a,b].map(p=>p.waitForFunction(()=>net?.ready&&document.querySelector('#openingDialog').open,null,{timeout})));}
   const firstA=game%2===0;
   await choose(a,firstA?'first':'second');await choose(b,firstA?'second':'first');await playing([a,b]);
   const gameId=await a.evaluate(()=>G.gameId),started=Date.now(),rounds=[];let lastRound=0;
   assert.ok(!games.some(g=>g.gameId===gameId));
   const pairSeed=Math.floor(game/2)+1;
   const seeds=await Promise.all([0,1].map(async i=>{const {createHash}=require('node:crypto');return createHash('sha256').update(`browser-v2:${pairSeed}:${i}`).digest().readUInt32LE();}));
   await Promise.all([a,b].map((p,i)=>p.evaluate(({seed})=>{window.__qaSeed=seed;},{seed:seeds[i]})));
   while(!await a.evaluate(()=>G.done)){
    const actor=await a.evaluate(()=>currentSide()),p=await a.evaluate(color=>net.color===color,actor)?a:b;
    await p.waitForFunction(()=>canAct(),null,{timeout});
    const opener=controlled?controlledOpenings[Math.floor(game/2)][p===a?1:2]:null;
    const choice=await p.evaluate(({style,opener})=>G.round===1&&opener?{move:{kind:'deploy',unitType:opener[0],x:opener[1],y:opener[2]},skill:null}:Rules.chooseAiTurn(G,net.color,()=>{window.__qaSeed^=window.__qaSeed<<13;window.__qaSeed^=window.__qaSeed>>>17;window.__qaSeed^=window.__qaSeed<<5;return(window.__qaSeed>>>0)/4294967296;},{style,moveLimit:3,skillLimit:2,replyLimit:2,replySkillLimit:2}),{style:p===a?styles[Math.floor(game/2)]:'balanced',opener});
    const beforeRound=await p.evaluate(()=>G.round),second=await p.evaluate(()=>G.turnIndex===1),choiceMove=choice.move;
    await p.locator('[data-choice-panel="move"]').evaluate(el=>el.open=true);
    if(choiceMove.kind==='skip')await p.locator('[data-move-selection="skip"]').click();
    else if(choiceMove.kind==='withdraw'){await p.locator('[data-move-selection="withdraw"]').click();const u=await p.evaluate(id=>Rules.unitById(G,id),choiceMove.unitId);await cell(p,u.x,u.y).click();}
    else{
     if(choiceMove.unitId!==undefined)await p.locator(`[data-unit-id="${choiceMove.unitId}"]`).click();else await p.locator(`[data-unit-type="${choiceMove.unitType}"]:not([data-unit-id])`).click();
     await cell(p,choiceMove.x,choiceMove.y).click();
    }
    if(choice.skill){
     await p.locator(`[data-skill-choice="${choice.skill.skill}"]`).click();
     const stage=await p.evaluate(()=>draft.skillStage);
     if(stage==='actor'){
      const u=await p.evaluate(id=>Rules.unitById(G,id),choice.skill.actorId);await cell(p,u.x,u.y).click();
     }
     if(choice.skill.targetId){const u=await p.evaluate(id=>Rules.unitById(G,id),choice.skill.targetId);await cell(p,u.x,u.y).click();}
    }
    assert.ok(await p.locator('#confirmTurn').isEnabled(),JSON.stringify({choice,context:await p.locator('#boardTask').innerText()}));
    await p.locator('#confirmTurn').click();
    await Promise.all([a,b].map(page=>page.waitForFunction(({round,color,second})=>G.done||G.round>round||(!second&&G.confirmations[color]),{round:beforeRound,color:actor,second},{timeout})));
    if(await a.evaluate(r=>G.done||G.round>r,beforeRound)){
     const hash=await same([a,b]);const state=await a.evaluate(()=>Rules.publicSnapshot(G));
     if(state.lastSettlement.round>lastRound){rounds.push({round:state.lastSettlement.round,hash,settlement:state.lastSettlement});lastRound=state.lastSettlement.round;}
    }
   }
   await Promise.all([a,b].map(p=>p.waitForFunction(()=>document.querySelector('#result').open,null,{timeout})));await same([a,b]);
   const final=await a.evaluate(()=>({round:G.round,morale:G.morale,result:G.result,history:G.roundHistory,diagnosticId,color:net.color}));
   assert.equal(final.history.length,final.round);assert.ok(await a.locator('#resultTurningPoints details').count()>0);
   games.push({game:game+1,gameId,firstPolicyA:firstA,opening:controlled?controlledOpenings[Math.floor(game/2)][0]:'free-choice',seeds,styleA:styles[Math.floor(game/2)],styleB:'balanced',elapsedMs:Date.now()-started,rounds,final});
   console.error(`PASS: complete browser game ${game+1}/10, ${final.round} rounds, ${final.result.winner}, ${final.morale.white}:${final.morale.black}`);
   if(game===0||game===9)await capture(a,'result-game-'+(game+1));
  }
  // Tenth terminal rematch enters the next empty game and is explicitly not an eleventh complete game.
  await Promise.all([a.locator('#resultRestart').click(),b.locator('#resultRestart').click()]);await Promise.all([a,b].map(p=>p.waitForFunction(()=>net?.ready&&document.querySelector('#openingDialog').open,null,{timeout})));
  await choose(a,'second');await choose(b,'first');await playing([a,b]);await same([a,b]);
  assert.equal(await a.evaluate(()=>G.units.length),0);assert.equal(await a.locator('#matchMode').inputValue(),'online');
  checks.push({case:'10 complete encrypted loopback browser games, alternating white 5/5, 10 terminal rematches',passed:true});
  await pairState.close();
  assert.deepEqual(h.errors,[]);assert.deepEqual(h.warnings,[]);
  const report={kind:'real Chromium UI + encrypted loopback relay; automatic public-board policies, NOT Dot/human/cross-Internet tests',checks,games,screenshots,pageErrors:h.errors,warnings:h.warnings,network:h.network};
  fs.writeFileSync(path.join(output,'browser.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({output,checks:checks.length,games:games.length,rounds:games.reduce((n,g)=>n+g.final.round,0),pageErrors:h.errors},null,2));
 }catch(error){
  fs.writeFileSync(path.join(output,'failure.json'),JSON.stringify({error:String(error),stack:error.stack,checks,games,pageErrors:h.errors,warnings:h.warnings},null,2));throw error;
 }finally{await h.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
