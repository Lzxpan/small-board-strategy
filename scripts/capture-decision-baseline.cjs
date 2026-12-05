'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const R=require('../rules.js'),F=require('../test/fixtures/decision-preview.cjs')(R);
const {startHarness}=require('./fixtures/browser-harness.cjs'),{fixture,selectMove,terminal}=require('./check-v0114-browser.cjs');
const output=process.argv[2]||'/tmp/fangcun-v0114-before',ref='f962a76fd60b1da98e81a0ca71631eabaa823272';
async function main(){
 const h=await startHarness(output),reports=[];
 try{
  for(const [width,height]of [[1366,768],[375,844]]){
   const c=await h.context({width,height});
   for(const file of ['index.html','style.css','game.js','match-ui.js','rules.js'])await c.route('**/'+file+'*',route=>route.fulfill({contentType:file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'text/javascript',body:execFileSync('git',['show',ref+':'+file],{cwd:h.root})}));
   const p=await c.newPage();await p.goto(h.base+'/index.html');await fixture(p,terminal(),{render:false});
   await p.evaluate(()=>{document.querySelector('#resultTitle').textContent='黑方獲勝';document.querySelector('#resultText').textContent='黑方士氣歸零。';document.querySelector('#result').showModal();render();});
   assert.equal(await p.locator('#resultTitle').innerText(),'黑方獲勝');
   await p.screenshot({path:path.join(output,'before-terminal-'+width+'.png'),mask:[p.locator('#inviteCode'),p.locator('#inviteUrl')]});
   const f=F.focus();await fixture(p,f.state);await selectMove(p,f);await p.locator('button.cell[aria-label^="D4"]').click();
   assert.equal(await p.locator('#publicRisk').isVisible(),false);
   await p.screenshot({path:path.join(output,'before-no-skill-'+width+'.png'),fullPage:true,mask:[p.locator('#inviteCode'),p.locator('#inviteUrl')]});
   reports.push({width,height,source:ref,staleModal:'constructed stale-DOM path retained its incorrect title',noSkillDamagePreview:'absent'});
  }
  assert.deepEqual(h.errors,[]);assert.deepEqual(h.warnings,[]);fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({type:'Historical source and constructed inputs; not original game 9',reports},null,2));
  console.log(JSON.stringify({output,viewports:2,screenshots:4,source:ref}));
 }finally{await h.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
