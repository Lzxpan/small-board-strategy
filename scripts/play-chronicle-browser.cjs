'use strict';
// Local browser decision probe. White uses a deliberately simple public-board
// policy and ordinary UI controls. It never calls chooseAiTurn or reads secrets.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const {previewTurn}=require('./play-dice-comparison-browser.cjs');
const J=require('../campaign');
const out=process.argv[2]||'/tmp/fangcun-chronicle-study';
const probe=process.argv.includes('--probe20');
const plans=[];
fs.mkdirSync(out,{recursive:true});
// Only the isolated test server and its policy process see the 20-round candidate.
function variant(file,from,to) {
  const code=fs.readFileSync(require.resolve('../'+file),'utf8');
  assert.equal(code.split(from).length,2);
  return code.replace(from,to);
}
let R=require('../rules');
const patches={};
if(probe){
  patches['rules.js']=variant('rules.js','limit===16 &&','limit===20 &&');
  patches['campaign.js']=variant('campaign.js','limit:i===2?16:', 'limit:i===2?20:');
  fs.writeFileSync(path.resolve(out,'engine.cjs'),patches['rules.js']);
  R=require(path.resolve(out,'engine.cjs'));
}
for(const [type,at] of [['shield','D4'],['spear','C3'],['general','D3']]){
  for(const limit of (probe?[20]:[16,24]))plans.push({stage:3,type,at,limit,seed:'wall-'+type});
}
if(!probe)for(const level of ['novice','advanced','standard','hard'])plans.push({level,type:'shield',at:'D4',limit:24,seed:'free-'+level});
const gap=s=>s.morale.white-s.morale.black;
function score(s,t,style){
  const next=R.projectMove(s,'white',t.move);
  const end=next.phase==='reveal'?next:R.projectMove(next,'black',{kind:'skip'});
  assert.ok(R.resolveRound(end,{white:t.skill}).ok);
  const hp=end.lastSettlement.hp;
  const cost=hp.reduce((n,u)=>n+(u.owner==='white'?1:-1)*(u.after-u.before),0);
  const board=end.lastSettlement.morale.white;
  let taste=0;
  if(t.move.kind==='deploy'){
    const {x,y,unitType}=t.move;
    taste=.13*(6-Math.abs(x-3)-Math.abs(y-3))+(style===unitType ? .68 : 0);
    if(style==='spear')taste+=.18*Math.abs(x-3);
    if(style==='general'&&s.units.some(u=>u.alive&&u.owner==='white'&&u.type==='general'&&Math.abs(u.x-x)+Math.abs(u.y-y)===1))taste+=1;
    if(style==='shield')taste+=(board.rescue+board.link)*.35;
  }
  return gap(end)+cost*.32+taste;
}
function policy(s,plan){
  if(s.round===1)return [{move:{kind:'deploy',unitType:plan.type,x:plan.at.charCodeAt(0)-65,y:+plan.at[1]-1},skill:null}];
  const rank=(a,b)=>b.score-a.score;
  const options=R.listLegalMoves(s,'white').map(move=>({move,skill:null,score:score(s,{move},plan.type)})).sort(rank);
  for(const {move} of options.slice(0,5)){
    for(const skill of R.listSkillChoices(R.projectMove(s,'white',move),'white').filter(Boolean)){
      const t={move,skill}, value=score(s,t,plan.type);
      if(value>options[0].score)options.push({...t,score:value});
    }
  }
  options.sort(rank);
  const first=options[0];
  const alternative=options.find(t=>t.move.kind==='deploy'&&t.score>=first.score-2&&
    (t.move.x!==first.move.x||t.move.y!==first.move.y));
  return alternative?[first,alternative]:[first];
}
async function preview(p,t){
  if(await p.evaluate(()=>!!draft.skill)){
    const panel=p.locator('[data-choice-panel=skill]');
    if(!await panel.evaluate(e=>e.open))await panel.locator('summary').click();
    await p.click('#noSkill');
  }
  await previewTurn(p,t);
  await p.waitForSelector('#lethalNote[data-check=done]',{state:'attached'});
  return p.evaluate(()=>({move:draft.move,skill:draft.skill,
    risk:document.querySelector('#lethalNote').textContent,
    estimatedDeaths:turnPreview.units.filter(u=>u.owner==='white'&&!u.expectedHp).map(u=>u.coord)}));
}
function compare(s,t,record) {
  let end=R.projectMove(s,'white',t.move);
  if(end.phase!=='reveal')end=R.projectMove(end,'black',record.moves.black);
  if(!end)return {excluded:'conflict'};
  const k=record.skills.find(u=>u.side==='black');
  if(k&&k.status!=='activated')return {excluded:'cancelled, no public actor'};
  const id=coord=>record.hp.find(u=>u.coord===coord)?.id;
  const skill=k?{skill:k.skill,actorId:id(k.actor),...(k.target?{targetId:id(k.target)}:{})}:null;
  if(skill&&!R.canUseSkill(end,'black',skill))return {excluded:'incompatible reply'};
  assert.ok(R.resolveRound(end,{white:t.skill,black:skill}).ok);
  return {gap:gap(end),score:end.morale,lost:end.lastSettlement.deaths.filter(u=>u.owner==='white').map(u=>u.coord)};
}
async function play(h,index){
  const plan=plans[index], group=plan.stage?'gate':'free';
  const c=await h.context(index%2?{width:375,height:844}:{width:1366,height:768},{profile:plan.stage?'A-fix-D5':'TianShi-D5'});
  for(const [file,body] of Object.entries(patches)){
    await c.route('**/'+file+'*',route=>route.fulfill({contentType:'text/javascript',body}));
  }
  const book=J.empty();book.seals[0]=book.seals[1]=7;book.trained=['shield'];
  await c.addInitScript(({seed,book})=>{
    if(location.protocol!=='http:')return;
    localStorage.setItem('fangcun.jianghu.v1',JSON.stringify(book));
    localStorage.setItem('fangcun.battle-view.preference.v1','fast');
    const uuid=crypto.randomUUID.bind(crypto);let count=0;
    crypto.randomUUID=()=>++count===2?seed:uuid();
  },{seed:plan.seed,book});
  const p=await c.newPage();p.setDefaultTimeout(16000);
  const moves=[];
  try {
    const trial=plan.stage&&plan.limit===24;
    await p.goto(h.base+(trial?'/?trial=gate3-24':'/?home=1'));
    if(!trial){
      await p.click(plan.stage?'[data-route=road]':'[data-route=free]');
      if(!plan.stage)await p.selectOption('#menuLevel',plan.level);
      await p.click(plan.stage?'[data-start-stage]':'#startMode');
    }
    assert.equal(await p.evaluate(()=>G.gameId),plan.seed);
    assert.equal(await p.evaluate(()=>Rules.settingsFor(G).roundLimit),plan.limit);
    if(plan.stage)assert.deepEqual(await p.evaluate(()=>[G.campaign.trained,G.campaign.art]),[['shield'],'guard']);
    while(true){
      await p.waitForFunction(()=>G.done||canAct()&&!document.querySelector('.fc-battle-window'),null,{timeout:45000});
      if(await p.evaluate(()=>G.done))break;
      const s=await p.evaluate(()=>Rules.decisionSnapshot({...G,roundHistory:[],lastSettlement:null,log:[]}));
      const [first,second]=policy(s,plan);
      const original=await preview(p,first);
      let alternate,changed=false;
      if(original.risk&&second){
        alternate=await preview(p,second);
        changed=!alternate.risk&&alternate.estimatedDeaths.length<=original.estimatedDeaths.length;
        if(!changed)await preview(p,first);
      }
      const selected=changed?alternate:original;
      await p.click('#confirmTurn');
      await p.waitForFunction(n=>G.roundHistory.length===n,s.round,{timeout:50000});
      const r=await p.evaluate(()=>G.roundHistory.at(-1));
      assert.deepEqual(r.moves.white,selected.move);
      const row={round:s.round,original,alternate,changed,gap:r.morale.white.final-r.morale.black.final};
      if(alternate){
        row.otherBranch=compare(s,changed?original:alternate,r);
        row.actual=compare(s,selected,r);
        if(!row.actual.excluded)assert.equal(row.actual.gap,row.gap);
      }
      moves.push(row);
    }
    await p.waitForSelector('#result[open]');
    const end=await p.evaluate(()=>({state:Rules.decisionSnapshot(G),result:G.result,seals:book.seals}));
    assert.equal(end.state.actionIds.length,moves.length*2);
    if(trial)assert.deepEqual(end.seals,book.seals);
    // Match the local report exactly, including reserve HP that public
    // snapshots may omit. Never use a private draft in the output.
    const report=await p.evaluate(()=>Chronicle.build(G));
    assert.ok(report.result);
    fs.writeFileSync(path.join(out,index+'.json'),JSON.stringify({plan,moves,report}));
    console.log('PASS',index,group,plan.seed,moves.length,report.result.white,report.result.black,
      'warnings',moves.filter(m=>m.original.risk).length,'changed',moves.filter(m=>m.changed).length);
  }catch(e){
    console.error('game',index,'after',moves.length,'rounds',h.errors);
    await p.screenshot({path:path.join(out,index+'-failure.png')}).catch(()=>{});
    throw e;
  }finally{await c.close();}
}
(async()=>{
  const h=await startHarness(out);
  try{
    fs.writeFileSync(path.join(out,'plan.json'),JSON.stringify(plans,null,2));
    const jobs=plans.map((_,i)=>i);
    async function worker(){while(jobs.length)await play(h,jobs.shift());}
    await Promise.all([worker(),worker()]);
    assert.deepEqual(h.errors,[]);assert.deepEqual(h.network,[]);
  }finally{await h.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
