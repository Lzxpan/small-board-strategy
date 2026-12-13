'use strict';
// Measure from drafting a legal hand to the visible result, not just the worker.
const {startHarness}=require('./fixtures/browser-harness.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const out=process.argv[2]||'/tmp/fangcun-counter-timing';
async function main(){
 const h=await startHarness(out);
 try{
  const c=await h.context({width:375,height:844}),p=await c.newPage();
  await p.goto(h.base);
  await p.waitForFunction(()=>G&&canAct());
  const samples=await p.evaluate(async()=>{
    const results=[];
    for(const dense of [false,true]){
      // One straddling contact or two lines of wounded pieces plus rear support.
      G=Rules.createState({round:15,gameId:dense?'dense':'front'});
      draft=emptyDraft();
      for(let x=0;x<(dense?7:1);x++){
        Rules.addUnit(G,'white','shield',x,2,{hp:10,enteredRound:1});
        Rules.addUnit(G,'black','spear',x,3,{hp:8,enteredRound:1});
        if(dense)Rules.addUnit(G,'black','shield',x,4,{hp:9,enteredRound:2});
      }
      const moves=Rules.listLegalMoves(G,'white').filter(m=>m.unitType==='shield');
      for(let i=0;i<30;i++){
        const start=performance.now();
        setDraftMove(moves[i%moves.length]);
        const disabled=document.querySelector('#confirmTurn').disabled;
        const note=document.querySelector('#lethalNote');
        if(note.dataset.check==='pending')await new Promise(resolve=>{
          const observer=new MutationObserver(()=>{observer.disconnect();resolve();});
          observer.observe(note,{attributes:true,attributeFilter:['data-check']});
        });
        results.push({dense,elapsed:performance.now()-start,status:note.dataset.check,disabled});
      }
    }
    return results;
  });
  const metrics=[false,true].map(dense=>{
    const times=samples.filter(s=>s.dense===dense).map(s=>s.elapsed).sort((a,b)=>a-b);
    return {units:dense?21:2,n:times.length,p50:times[14],p95:times[28],max:times.at(-1)};
  });
  console.log(metrics);
  fs.writeFileSync(path.join(out,'timing.json'),JSON.stringify({metrics,samples}));
  assert.deepEqual(h.errors,[]);
  assert.ok(samples.every(s=>!s.disabled&&s.status==='done'));
  assert.ok(metrics[0].p95<=300&&metrics[1].p95<=800);
 }finally{await h.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
