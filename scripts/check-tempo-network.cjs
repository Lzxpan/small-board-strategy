'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const {ready,chooseMove}=require('./check-waiting-browser.cjs');
const out=process.argv[2]||'/tmp/fangcun-tempo-network';
async function run(){
  const h=await startHarness(out),checks=[];
  const peer=await h.browser.browserType().launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  try{
    const ca=await h.context(),cb=await h.context({width:375,height:844},{instance:peer});
    const a=await ca.newPage(),b=await cb.newPage(),pages=[a,b];
    for(const p of pages){
      await p.goto(h.base);await p.waitForFunction(()=>G&&canAct());
      await p.click('[data-preferences]:visible');
      await p.selectOption('#fightSpeed',p===a?'normal':'direct');
      await p.click('#preferences .ink-action');
      await p.selectOption('#matchMode','online');
    }
    await a.click('#createInvite');await b.fill('#inviteCode',await a.inputValue('#inviteCode'));await b.click('#joinInvite');
    const connected=()=>Promise.all(pages.map(p=>ready(p)));
    await connected();
    const state=async label=>{
      const [s,t]=await Promise.all(pages.map(p=>p.evaluate(()=>Rules.publicSnapshot(G))));
      assert.deepEqual(s,t);
      assert.equal(s.rulesVersion,'fc-rules-9');
      const hash=createHash('sha256').update(JSON.stringify(s)).digest('hex');
      checks.push({label,game:s.gameId,hash,round:s.round,actions:s.actionIds.length,morale:s.morale,link:s.linkAnchor});
      return s;
    };
    const id=(await state('empty')).gameId;
    for(const [i,coords] of [['D4','D5'],['C4','C5'],['E4','E5']].entries()){
      for(const p of i===1?[b,a]:pages){
        await p.waitForFunction(n=>G.round===n&&canAct()&&!document.querySelector('.fc-battle-window'),i+1);
        await chooseMove(p,'shield',coords[p===a?0:1]);
        if(i===2)assert.match(await p.innerText('#battlePreview'),/同串續接 \+1/);
        await p.dblclick('#confirmTurn');
      }
      await Promise.all(pages.map(p=>p.waitForFunction(r=>G.round===r&&G.roundHistory.length===r-1,i+2)));
      const s=await state('R'+(i+1));
      assert.equal(s.gameId,id);assert.equal(s.actionIds.length,2*(i+1));
      assert.equal(await b.locator('.fc-battle-window').count(),0);
      for(const c of ['white','black'])assert.equal(s.lastSettlement.morale[c].link,[0,2,1][i]);
      await a.evaluate(()=>FangcunBattleView.skip(boardEl));
      if(i===1){
        await b.reload();await connected();await b.waitForFunction(()=>G?.round===3);
        assert.deepEqual(await state('restored'),s);
        assert.equal(await b.evaluate(()=>FangcunBattleView.getPreference()),'direct');
      }
    }
    assert.deepEqual(h.errors,[]);assert.deepEqual(h.network,[]);
    console.log('PASS two isolated browsers, three rounds, identical states, persistent same-chain credit and direct mode');
  }finally{
    fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({checks,errors:h.errors},null,2));
    await peer.close();await h.close();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
