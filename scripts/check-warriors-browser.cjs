'use strict';
// Isolated Chromium game. Consecutive real settlements from a constructed
// fifth round, including simultaneous strikes, both heals and two deaths.
// Optional capture taps only this page's game mix and rendered frames.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const out=process.argv[2]||'/tmp/warriors',record=process.argv.includes('--record');

async function capture(page){
  const session=await page.context().newCDPSession(page),frames=[];
  session.on('Page.screencastFrame',({data,metadata,sessionId})=>{
    session.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});
    frames.push({t:metadata.timestamp*1000,data});
  });
  await session.send('Page.startScreencast',{format:'jpeg',quality:92,everyNthFrame:1});
  const start=await page.evaluate(()=>{
    const chunks=[];
    window.rec=new MediaRecorder(mixStream.stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:160000});
    rec.ondataavailable=e=>chunks.push(e.data);
    window.saved=new Promise(resolve=>{rec.onstop=()=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(new Blob(chunks));
    };});
    rec.start();return Date.now();
  });
  return async()=>{
    const {end,audio}=await page.evaluate(async()=>{
      const end=Date.now();rec.stop();return {end,audio:await saved};
    });
    await session.send('Page.stopScreencast');
    const list=[];
    frames.forEach(({t,data},i)=>{
      const ms=Math.min(frames[i+1]?.t??end,end)-Math.max(t,start);
      if(ms<=0)return;
      const name='shot-'+i+'.jpg';
      fs.writeFileSync(path.join(out,name),Buffer.from(data,'base64'));
      list.push("file '"+name+"'","duration "+ms/1000);
    });
    assert.ok(list.length>100);
    fs.writeFileSync(path.join(out,'frames.ffconcat'),['ffconcat version 1.0',...list,list.at(-2),''].join('\n'));
    fs.writeFileSync(path.join(out,'game.webm'),Buffer.from(audio,'base64'));
  };
}

async function check(h,viewport){
  const c=await h.context(viewport),width=viewport.width;
  await c.addInitScript(()=>{
    const Native=window.AudioContext;
    window.AudioContext=class extends Native{
      createDynamicsCompressor(){
        const limiter=super.createDynamicsCompressor();
        window.mixStream=this.createMediaStreamDestination();limiter.connect(mixStream);
        return limiter;
      }
    };
  });
  const p=await c.newPage();
  await p.goto(h.base+'/?play=1');
  await p.waitForFunction(()=>window.FangcunBattleView&&document.querySelectorAll('#board .cell').length===49);
  await p.locator('[data-sound]:visible').first().click();
  await p.waitForFunction(()=>window.mixStream);
  await p.evaluate(async()=>{
    resetDraft();
    G=Rules.createState({gameId:'local-stage',round:5});
    for(const args of [['white','spear',3,3],['black','shield',4,3],['white','general',2,3],['black','general',5,3]])
      Rules.addUnit(G,...args,{enteredRound:1});
    render();
    await document.fonts.ready;
    const assets=['white','black'].flatMap(side=>['general','shield','spear'].flatMap(type=>[side+'-'+type,side+'-'+type+'-idle']));
    await Promise.all(['pass',...assets].map(n=>{
      const img=new Image();img.src='assets/warriors/'+n+'.webp';return img.decode();
    }));
    window.cues=[];
    const play=WarSound.effect;
    WarSound.effect=(name,group)=>{
      if(group==='battle')cues.push([G.lastSettlement.round,name,document.querySelector('.fc-battle-window')?.dataset.phase]);
      play(name,group);
    };
  });
  const metrics=[];
  const done=record&&width===1366?await capture(p):null;
  const shot=async tag=>{
    if(!done)await p.screenshot({path:path.join(out,width+'-'+tag+'.png')});
  };
  await shot('start');await p.waitForTimeout(650);
  for(const round of [5,6,7,8]){
    const before=await p.evaluate(round=>{
      const moves={};
      if(round===6){
        moves.white={kind:'deploy',unitType:'shield',x:2,y:4};
        moves.black={kind:'deploy',unitType:'spear',x:3,y:4};
      }
      if(round===7)moves.white={kind:'deploy',unitType:'spear',x:4,y:4};
      if(round===8)moves.black={kind:'deploy',unitType:'spear',x:3,y:2};
      for(const side of G.order){
        const a=Rules.applyTurn(G,side,moves[side]||{kind:'skip'},{actionId:round+side});
        if(!a.ok)throw Error(a.reason);
      }
      const skills={
        5:{white:{skill:'charge',actorId:1},black:{skill:'guard',actorId:2}},
        6:{white:{skill:'heal',actorId:3,targetId:1},black:{skill:'heal',actorId:4,targetId:2}},
        7:{white:{skill:'charge',actorId:1},black:{skill:'charge',actorId:5}}
      };
      const result=Rules.resolveRound(G,skills[round]);
      if(!result.ok)throw Error(result.reason);
      render();return JSON.stringify(G);
    },round);
    if(round===6){
      await p.waitForSelector('.fc-battle-window[data-phase=heal]');
      assert.match(await p.locator('[data-coord=D4] .fc-battle-hp').textContent(),/^10\/10 \+3/);
      await shot('heal');
    }
    await p.waitForSelector('.fc-battle-window[data-phase=attack]');
    const snapshot=await p.evaluate(()=>{
      const win=document.querySelector('.fc-battle-window'),r=G.lastSettlement;
      const cards=[...win.querySelectorAll('.fc-battle-unit')];
      const active=r.visual.attacks.filter(t=>t[2]>0);
      return {
        allPosed:cards.every(u=>!!u.querySelector('.has-poses')&&u.querySelector('.fc-warrior').offsetHeight>0),
        correctKit:cards.every(u=>{
          const owner=r.hp.find(row=>row.id===+u.dataset.unitId).owner;
          return getComputedStyle(u.querySelector('.fc-warrior')).backgroundImage.includes('/'+owner+'-'+u.dataset.type+'.webp');
        }),
        moved:cards.some(u=>u.dataset.strikes&&u.querySelector('.fc-battle-piece').style.transform),
        sources:cards.filter(u=>u.dataset.strikes).map(u=>+u.dataset.unitId).sort(),
        expected:[...new Set(active.map(t=>t[0]))].sort(),
        inBounds:cards.every(u=>{const b=u.querySelector('.fc-battle-unit-heading').getBoundingClientRect();
          return b.left>=0&&b.right<=innerWidth&&b.bottom<=innerHeight;}),
        actual:cards.map(u=>+u.querySelector('.fc-battle-hp').textContent.split('/')[0]),
        final:cards.map(u=>r.hp.find(h=>h.id===+u.dataset.unitId).after),
        deaths:r.deaths.length,score:[G.morale.white,G.morale.black],
      };
    });
    assert.ok(snapshot.allPosed&&snapshot.correctKit&&snapshot.moved&&snapshot.inBounds,JSON.stringify(snapshot));
    assert.deepEqual(snapshot.sources,snapshot.expected);
    assert.deepEqual(snapshot.actual,snapshot.final);
    assert.deepEqual(snapshot.score,[[45,46],[42,41],[35,34],[35,34]][round-5]);
    if(round===7)assert.equal(snapshot.deaths,2);
    await shot('strike-'+round);
    await p.evaluate(()=>FangcunBattleView.whenIdle(boardEl));
    assert.equal(await p.evaluate(()=>JSON.stringify(G)),before);
    const timing=await p.evaluate(()=>FangcunBattleView.getTiming(boardEl));
    metrics.push({round,snapshot,timing});
    if(round===6)await shot('board');
    await p.waitForTimeout(520);
  }
  if(done)await done();
  const sounds=await p.evaluate(()=>cues);
  for(const {round} of metrics){
    const impacts=sounds.filter(([r,n])=>r===round&&['impact','flank'].includes(n));
    assert.equal(impacts.length,1);assert.equal(impacts[0][2],'attack');
  }
  assert.ok(sounds.some(([,name,phase])=>name==='guard'&&phase==='heal'));
  assert.ok(sounds.some(([,name,phase])=>name==='heal'&&phase==='heal'));
  assert.ok(sounds.some(([,name,phase])=>name==='death'&&phase==='casualties'));
  fs.writeFileSync(path.join(out,width+'.json'),JSON.stringify({metrics,sounds},null,2));
  console.log('PASS',width,'four consecutive rounds, poses, sources, HP, scores, sound timing');
  await c.close();
}
(async()=>{
  const h=await startHarness(out);
  try{
    await check(h,{width:1366,height:768});
    if(!record)await check(h,{width:375,height:844});
    assert.deepEqual(h.errors,[]);
  }finally{await h.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
