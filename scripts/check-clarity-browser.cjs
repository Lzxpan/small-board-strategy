'use strict';
// Controlled Chromium. No network visits, no game test route or private opponent data.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const out=process.argv[2]||'/tmp/fangcun-clarity';
const cases=[[375,844],[390,844],[540,900],[844,375],[1366,640],[1366,768]];
const cell=(p,name)=>p.locator('button.cell[aria-label^="'+name+'"]');
const waitRisk=p=>p.waitForSelector('#lethalNote[data-check=done]',{state:'attached'});
function seedBook(){
  if(location.protocol==='http:'&&!localStorage.getItem('fangcun.jianghu.v1')){
    localStorage.setItem('fangcun.jianghu.v1',JSON.stringify({version:1,seals:[7,0,0,0,0,0,0,0,0],trained:[],skin:0,title:0,art:'guard'}));
  }
}
async function capture(p,name){
  await waitRisk(p);
  const result=await p.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const view=q=>document.querySelector(q).getBoundingClientRect();
    const hit=e=>{
      const b=e.getBoundingClientRect(),at=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
      return e.contains(at);
    };
    return {css:[innerWidth,innerHeight],board:[view('#board').top,view('#board').bottom],dock:view('#turnDock').top,
      blocked:[...document.querySelectorAll('.cell,#confirmTurn')].filter(e=>!hit(e)).map(e=>e.id||e.ariaLabel),
      sticky:!fieldStatus.hidden,header:view('.match-head').top,preview:battlePreview.innerText,
      status:fieldStatus.textContent,overflow:document.documentElement.scrollWidth-innerWidth};
  });
  await p.screenshot({path:path.join(out,name+'.png')});
  assert.deepEqual(result.blocked,[],name+' '+JSON.stringify(result));
  assert.equal(result.sticky,result.header<0);
  assert.ok(result.overflow<=0);
  assert.match(result.status,/1\/8 輪.*你行動.*白 50.*黑 50/s);
  assert.match(result.preview,/對手尚未佈陣.*假設對手不放技能/);
  assert.match(result.preview,/新棋 C5槍兵 7 HP.*舊棋/);
  assert.match(result.preview,/有致命反制.*C5槍兵/);
  assert.doesNotMatch(result.preview,/B5|✓|安全|對手.*將軍/);
  return result;
}
async function main(){
 const h=await startHarness(out),runs=[];
 let p;
 try{
  for(const [width,height] of cases){
    const c=await h.context({width,height});await c.addInitScript(seedBook);
    p=await c.newPage();p.setDefaultTimeout(8000);
    await p.goto(h.base+'/?home=1');
    await p.click('[data-route=road]');await p.click('[data-start-stage]');
    const before=await p.evaluate(()=>JSON.stringify(G));
    await p.click('[data-unit-type=spear]');await cell(p,'C5').click();
    const name=width+'x'+height;
    const first=await capture(p,name+'-first');
    await p.click('[data-choice-panel=skill] summary');await p.click('[data-skill-choice=charge]');
    const skill=await capture(p,name+'-skill');
    if(width<=900)assert.equal(await p.locator('[data-choice-panel=skill]').evaluate(e=>e.open),false);
    assert.match(skill.preview,/破陣突刺.*5/);
    const panel=p.locator('[data-choice-panel=skill]');
    if(!await panel.evaluate(e=>e.open))await panel.locator('summary').click();
    await p.click('#noSkill');
    await p.focus('[data-unit-type=shield]');await p.keyboard.press('Enter');
    await cell(p,'D6').focus();await p.keyboard.press('Enter');await waitRisk(p);
    const defense=await p.locator('#battlePreview').innerText();
    assert.match(defense,/D6盾兵 13 HP/);assert.doesNotMatch(defense,/有致命反制|✓|安全/);
    assert.equal(await p.evaluate(()=>JSON.stringify(G)),before);
    if(width===375)await p.screenshot({path:path.join(out,'D6-defense.png')});
    assert.ok(await p.isEnabled('#confirmTurn'));
    await p.reload();await waitRisk(p);
    assert.equal(await p.locator('#battlePreview').innerText(),defense);
    runs.push({name,first,skill,defense});
    console.log('PASS',name);await c.close();
  }
  // A queued/stale answer, a broken worker and a quick confirmation must be harmless.
  const c=await h.context();await c.addInitScript(seedBook);p=await c.newPage();
  await p.goto(h.base+'/?home=1');await p.click('[data-route=road]');await p.click('[data-start-stage]');
  await p.evaluate(()=>{
    window.jobs=[];
    const Native=Worker;
    window.Worker=class{
      constructor(url){if(!url.href.includes('reply-worker'))return new Native(url);}
      postMessage(req){jobs.push({req,reply:this.onmessage});}
      terminate(){}
    };
  });
  await p.click('[data-unit-type=spear]');await cell(p,'C5').click();
  await p.click('[data-unit-type=shield]');await cell(p,'D6').click();
  assert.ok(await p.isEnabled('#confirmTurn'));
  await p.evaluate(()=>{
    const old=jobs[0],last=jobs.at(-1);
    last.reply({data:{id:last.req.id,result:{ids:[],together:0}}});
    old.reply({data:{id:old.req.id,result:{ids:[1],together:1}}});
  });
  await waitRisk(p);
  assert.doesNotMatch(await p.locator('#battlePreview').innerText(),/有致命反制/);
  await cell(p,'E6').click();await p.evaluate(()=>jobs.at(-1).reply({data:{id:jobs.at(-1).req.id,result:null}}));
  assert.match(await p.locator('#lethalNote').innerText(),/未能檢查/);
  await cell(p,'D6').click();assert.equal(await p.locator('#lethalNote').getAttribute('data-check'),'pending');
  await p.locator('#confirmTurn').dblclick();
  await p.waitForFunction(()=>G.round===2&&canAct());
  assert.deepEqual(await p.evaluate(()=>[G.roundHistory.length,G.actionIds.length]),[1,3]);
  assert.deepEqual(h.errors,[]);
  console.log('PASS stale reply + failure + submit while pending');
 }catch(e){await p?.screenshot({path:path.join(out,'failure.png')}).catch(()=>{});throw e;}
 finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({runs,errors:h.errors},null,2));await h.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
