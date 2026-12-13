'use strict';

// Real DOM and CSS at CSS-pixel viewports. The 21 rounds are recorded
// public actions, installed only by this local Playwright harness.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {startHarness} = require('./fixtures/browser-harness.cjs');
const {replay} = require('./fixtures/faction-replay.cjs');
const R = require('../rules.js');
const history = replay(R);
const out = process.argv[2] || '/tmp/fangcun-factions';
const sizes = [[375,844],[1366,768],[320,740],[390,844],[540,900],[844,375],[1920,1080]];
const cell = (p,coord)=>p.locator('#board .cell[aria-label^="'+coord+'"]');
const stage = async(p,state)=>{
  await p.evaluate(g=>{
    cancelPresentations();
    lastPresentedGame=null;
    G=g; inspectedUnitId=null; resetDraft(); render();
  },state);
  await p.waitForFunction(()=>boardEl.querySelectorAll('.cell').length===49);
  await p.evaluate(async()=>{
    await document.fonts.ready;
    await Promise.all([...new Set([...boardEl.querySelectorAll('.stone')].map(s=>getComputedStyle(s,'::after').backgroundImage))].map(url=>{
      const img=new Image(); img.src=url.slice(5,-2); return img.decode();
    }));
  });
};

async function checkBoard(p,g){
  const expected=g.units.filter(R.onBoard).map(u=>[R.coord(u),u.owner,u.type,R.CONFIG.units[u.type].glyph,String(u.hp)]).sort();
  const result=await p.evaluate(()=>{
    const rows=[],errors=[];
    for(const stone of boardEl.querySelectorAll('.has-unit .stone')){
      const cell=stone.closest('.cell'),coord=cell.ariaLabel.slice(0,2);
      const owner=stone.classList.contains('white')?'white':'black';
      const role=stone.dataset.type;
      const face=getComputedStyle(stone,'::after'),plate=getComputedStyle(stone,'::before');
      const bar=stone.querySelector('.unit-hp-bar').getBoundingClientRect();
      const rank=stone.querySelector('.unit-rank'),hp=stone.querySelector('.hp-tag');
      const box=cell.getBoundingClientRect(),surface=stone.getBoundingClientRect();
      if(!face.backgroundImage.includes('/'+owner+'-'+role+'-idle.webp'))errors.push(coord+' portrait');
      if((owner==='black')!==(face.transform!=='none'))errors.push(coord+' facing');
      if((owner==='black')!==(plate.clipPath!=='none'))errors.push(coord+' silhouette');
      if(surface.width/box.width<.8||surface.width/box.width>.91)errors.push(coord+' plate');
      if(rank.getBoundingClientRect().right>hp.getBoundingClientRect().left)errors.push(coord+' labels');
      for(const el of cell.querySelectorAll('.unit-rank,.hp-tag,.unit-state-tag,.cell-coordinate')){
        if(!el.offsetWidth)continue;
        const r=el.getBoundingClientRect();
        if(r.left<box.left-1||r.right>box.right+1||r.bottom>box.bottom+1)errors.push(coord+' spill '+el.className);
        if(r.top<bar.bottom && r.right>bar.left && r.left<bar.right)errors.push(coord+' bar covered by '+el.className);
      }
      rows.push([coord,owner,role,rank.textContent,hp.textContent]);
    }
    return {rows:rows.sort(),errors,overflow:document.documentElement.scrollWidth-innerWidth};
  });
  assert.deepEqual(result.rows,expected);
  assert.deepEqual(result.errors,[]);
  assert.ok(result.overflow<=0);
  return result.rows.length;
}

async function exercise(h,width,height){
  const c=await h.context({width,height});
  const p=await c.newPage();
  p.setDefaultTimeout(5000);
  await p.goto(h.base+'/?play=1');
  await p.waitForSelector('#board .cell');
  const shot=name=>p.screenshot({path:path.join(out,width+'-'+name+'.png'),animations:'disabled'});
  const snap=()=>p.evaluate(()=>JSON.stringify({G,draft}));
  let checked=0;
  try{
    for(const [round,phase] of [[4,'post'],[6,'decision'],[8,'both'],[12,'both'],[20,'post'],[21,'both']]){
      const g=history[round-1][phase];
      await stage(p,g);
      checked+=await checkBoard(p,g);
      if(width===375||width===1366)await p.locator('#board').screenshot({path:path.join(out,width+'-R'+round+'.png'),animations:'disabled'});
    }
    for(const skin of ['0','1','2','3']){
      await p.evaluate(s=>document.body.dataset.skin=s,skin);
      checked+=await checkBoard(p,history[20].both);
      if(width===375){
        for(const filter of ['none','grayscale(1)','brightness(0.45)']){
          await p.evaluate(f=>boardEl.style.filter=f,filter);
          await p.locator('#board').screenshot({path:path.join(out,'skin-'+skin+'-'+filter.split('(')[0]+'.png'),animations:'disabled'});
        }
      }
    }
    await p.evaluate(()=>{boardEl.style.filter='';document.body.dataset.skin='0';});
    const sixth=history[5].decision;
    await stage(p,sixth);
    assert.equal(await p.locator('#boardSeat').textContent(),'你執白');
    assert.equal(await p.locator('#fieldSeat').textContent(),'你執白');
    assert.ok(await cell(p,'D1').locator('.stone.black[data-type=shield]').count());
    assert.equal(await p.locator('#board .opponent-last-move').count(),1);
    assert.match(await cell(p,'D1').getAttribute('aria-label'),/黑方盾兵.*電腦第 6 輪/);
    await cell(p,'E2').click();
    await p.waitForSelector('#lethalNote[data-check=done]',{state:'attached'});
    const orig=await snap();
    assert.equal(await cell(p,'E2').locator('.ghost.white .hp-tag').textContent(),'14');
    await cell(p,'D1').click();
    const info=p.locator('#inspectionSummary');
    assert.match(await info.textContent(),/敵方・黑方盾兵｜D1｜HP 14\/14｜\d+ 氣/);
    await shot('inspect');
    assert.match(await p.locator('#publicRisk').textContent(),/敵方・黑方 D1盾兵/);
    assert.match(await p.locator('#publicRisk').textContent(),/我方・白方 D2盾兵/);
    const visible=await info.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el;
    });
    assert.ok(visible,'Inspection must be visible '+width);
    const bounds=await p.evaluate(()=>{
      const r=boardEl.getBoundingClientRect(),chip=$('#inspectionSummary').getBoundingClientRect();
      return [chip.top,fieldStatus.getBoundingClientRect().bottom,r.bottom,innerHeight];
    });
    assert.ok(bounds[0]>=bounds[1]-1&&bounds[2]<=bounds[3]+1,'summary / board clipped '+width+' '+bounds);
    await checkBoard(p,sixth);
    const reach=await p.evaluate(()=>[...document.querySelectorAll('#board .cell,#confirmTurn')].filter(el=>{
      const r=el.getBoundingClientRect();
      return !el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }).map(el=>el.ariaLabel||el.id));
    assert.deepEqual(reach,[],'unreachable '+width+' '+reach.join(', '));
    await cell(p,'D2').focus();await p.keyboard.press('Enter');
    assert.match(await info.textContent(),/我方・白方盾兵｜D2｜HP 12\/14/);
    assert.ok(await cell(p,'D2').evaluate(el=>el===document.activeElement));
    await p.keyboard.press('Space');
    assert.ok(await info.isHidden());
    assert.equal(await snap(),orig);
    assert.equal(await p.locator('.opponent-arrival').count(),0);
    assert.ok(await p.locator('#confirmTurn').isEnabled());
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
    if(width===375||width===1366){
      await stage(p,history[4].decision);
      await p.locator('[data-unit-type=spear]').click();
      await cell(p,'B2').click();
      assert.match(await p.locator('#publicRisk').textContent(),/白方對黑方 B1 槍兵 逼氣/);
      await skillAndReview(p,shot);
    }
    console.log('PASS',width,height,checked,'pieces');
    return {width,height,checked};
  }catch(e){await shot('failure');throw e;}finally{await c.close();}
}

async function skillAndReview(p,shot){
  const g=R.createState({gameId:'skills',round:5});
  for(const [side,type,x,y,hp] of [['white','general',3,3,16],['white','shield',2,3,9],['white','shield',3,2,8],['black','shield',4,3,14]]){
    R.addUnit(g,side,type,x,y,{enteredRound:1,hp});
  }
  await stage(p,g);
  await cell(p,'C5').click();
  const open=async option=>{
    const selector=p.locator('[data-skill-choice="'+option+'"]');
    if(!await selector.isVisible())await p.locator('[data-choice-panel=skill] summary').click();
    await selector.click();
  };
  for(const [skill,stageName,choice] of [['guard','actor','C4'],['heal','target','D3']]){
    await open(skill);
    assert.equal(await p.evaluate(()=>draft.skillStage),stageName);
    const before=await p.evaluate(()=>JSON.stringify({G,draft}));
    await cell(p,'E4').click();
    assert.match(await p.locator('#boardTask').textContent(),/敵方・黑方盾兵/);
    assert.equal(await p.evaluate(()=>JSON.stringify({G,draft})),before);
    assert.ok(await p.locator('#confirmTurn').isDisabled());
    await checkBoard(p,g);
    await cell(p,choice).click();
    assert.equal(await p.evaluate(()=>draft.skill.skill),skill);
    assert.ok(await p.locator('#confirmTurn').isEnabled());
  }
  await shot('rescue');
  const withdraw=p.locator('[data-move-selection=withdraw]');
  if(!await withdraw.isVisible())await p.locator('[data-choice-panel=move] summary').click();
  await withdraw.click();await cell(p,'D4').click();
  assert.equal(await p.locator('.withdraw-preview .stone.white').count(),1);
  assert.deepEqual(await p.evaluate(()=>[draft.move.kind,G.morale.white]),['withdraw',50]);
  await stage(p,history[20].post);
  await p.waitForSelector('#result[open]');
  await p.evaluate(()=>openRoundReview(21,document.querySelector('#resultRestart')));
  await p.waitForSelector('#roundReview[open]');
  assert.match(await p.locator('#reviewEvents').textContent(),/白方對黑方 A6 槍兵 逼氣/);
  assert.ok(await p.locator('.review-token.white').count());
  assert.ok(await p.locator('.review-token.black').count());
  await shot('review');
  await p.keyboard.press('Escape');await p.locator('#resultRestart').click();
  await p.waitForFunction(()=>G.round===1&&!G.units.length);
  assert.ok(await p.locator('#inspectionSummary').isHidden());
  assert.equal(await p.locator('.opponent-last-move').count(),0);
}

(async()=>{
  const h=await startHarness(out),cases=[];
  try{
    for(const [w,hgt] of sizes)cases.push(await exercise(h,w,hgt));
    assert.deepEqual(h.errors,[]);
  }finally{
    fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify({cases,errors:h.errors},null,2));
    await h.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
