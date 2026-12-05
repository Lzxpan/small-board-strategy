'use strict';
// Private, local-only presentation controls. This never enables public A/B modes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const R=require('../rules.js'),F=require('../test/fixtures/decision-preview.cjs')(R);
const {startHarness}=require('./fixtures/browser-harness.cjs');
const {fixture,selectMove}=require('./check-v0114-browser.cjs');
const output=process.argv[2]||'/tmp/fangcun-decision-study';
async function main(){
 const h=await startHarness(output),cases=[];
 try{
  const context=await h.context({width:1366,height:768}),p=await context.newPage();await p.goto(h.base);
  const attack=F.corner();attack.move={kind:'skip'};
  const defense=F.corner();defense.move={kind:'skip'};for(const u of defense.state.units)u.owner=R.other(u.owner);
  for(const [id,factor,f]of [['D1','damage',F.focus()],['D2','damage',F.split()],['L1','liberty',attack],['L2','liberty',defense]]){
   await fixture(p,f.state);await selectMove(p,f);if(f.targetId)await p.locator('button.cell[aria-label^="'+R.coord(R.unitById(f.state,f.targetId))+'"]').click();
   await p.locator('#publicRisk summary').click();
   const stateBefore=await p.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G)));
   const images=[];
   for(const [label,enabled]of [['X',false],['Y',true]]){
    await p.evaluate(({factor,enabled})=>{
     let style=document.querySelector('#private-study-style');if(!style){style=document.createElement('style');style.id='private-study-style';document.head.append(style);}
     const hide=[];if(factor!=='damage'||!enabled)hide.push('damage');if(factor!=='liberty'||!enabled)hide.push('liberty');
     style.textContent=hide.map(x=>`[data-hint="${x}"]{display:none!important}`).join('\n')
      +(hide.includes('damage')?'.damage-focus .stone,.damage-source .stone{outline:none!important}':'')
      +(hide.includes('liberty')?'.last-liberty{box-shadow:none!important}':'');
     for(const tag of document.querySelectorAll('.last-liberty .liberty-tag'))tag.textContent=hide.includes('liberty')?'1':'氣';
    },{factor,enabled});
    await p.evaluate(()=>scrollTo(0,0));const file=id+'-'+label+'.png';await p.screenshot({path:path.join(output,file),fullPage:true,mask:[p.locator('#inviteCode'),p.locator('#inviteUrl')]});images.push({file,enabled});
    assert.equal(await p.evaluate(()=>JSON.stringify(Rules.publicSnapshot(G))),stateBefore);
   }
   const preview=R.analyzeTurnPreview(f.state,f.side,f.move,f.skill||null);
   cases.push({id,factor,images,state:f.state,move:f.move,targetId:f.targetId,preview});
  }
  assert.deepEqual(h.errors,[]);assert.deepEqual(h.warnings,[]);
  fs.writeFileSync(path.join(output,'operator-only.json'),JSON.stringify({type:'Prepared single-factor presentation controls; no participant results',cases},null,2));
  fs.writeFileSync(path.join(output,'tasks.md'),'# 私人可讀性測試素材\n\n這是構造盤與單因素呈現對照，尚無真人結果。每題只展示X或Y一張，30秒內請受測者指出危險／氣位、說一個合法改手及對方回應，再確認他知道預估有假設。四題順序與X/Y先後輪替；不要先給operator-only.json答案，不把同人看過答案後的第二次作答當獨立樣本。D1/D2只改傷害提示；L1/L2只改新增氣／包圍提示。原有棋群檢視保留，兩版本正式盤面完全相同。\n');
  console.log(JSON.stringify({output,cases:cases.length,images:cases.length*2,formalStatesUnchanged:true,humanResults:'NOT TESTED'}));
 }finally{await h.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
