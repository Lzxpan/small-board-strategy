'use strict';
// QA of the test itself. Answers below are scripted and cannot measure human recognition.
const {startHarness} = require('./fixtures/browser-harness.cjs');
const R = require('../rules.js');
const games = require('./fixtures/faction-replay.cjs').replay(R);
const assert = require('node:assert/strict');
const path = require('node:path');

(async()=>{
  const h=await startHarness(process.argv[2]||'/tmp/fangcun-quiz');
  try{
    const c=await h.context({width:375,height:844});
    const p=await c.newPage();
    p.setDefaultTimeout(5000);
    await p.goto(h.base+'/docs/teams-v0.1.24/index.html');
    await p.waitForSelector('#new:enabled');
    const cases=await p.evaluate(()=>tasks);
    assert.equal(cases.length,20);
    assert.equal(cases.filter(q=>q.side==='白').length,10);
    for(const q of cases){
      const phase=q.round===6?'decision':[4,20].includes(q.round)?'post':'both';
      const g=games[q.round-1][phase];
      const u=R.boardUnitAt(g,q.coord.charCodeAt(0)-65,Number(q.coord[1])-1);
      assert.equal(u.owner,q.side==='白'?'white':'black');
    }
    for(const v of ['new','old']){
      await p.locator('#'+v).click();
      for(let i=0;i<cases.length;i++){
        await p.waitForFunction(n=>!document.querySelector('#white').disabled&&answers.length===n,i);
        if(i===0)await p.screenshot({path:path.join(h.output,v+'.png')});
        if(v==='old'&&i===0){await p.waitForFunction(()=>answers.length===1);continue;}
        const correct=await p.evaluate(()=>deck[answers.length].side==='白');
        const pickWhite=i===3?!correct:correct;
        if(i%2)await p.keyboard.press(pickWhite?'ArrowLeft':'ArrowRight');
        else await p.locator(pickWhite?'#white':'#black').click();
      }
      await p.waitForSelector('#result:not([hidden])');
      const expected=v==='new'?19:18;
      assert.equal(await p.evaluate(()=>answers.filter(a=>a.ok).length),expected);
      assert.ok((await p.locator('#score').textContent()).includes(expected+'／20'));
      await p.locator('#again').click();
      console.log('PASS',v,'scripted responses, clock, score, restart');
    }
    assert.deepEqual(h.errors,[]);
  }finally{await h.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
