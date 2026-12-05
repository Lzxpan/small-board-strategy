'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs'),{fixture}=require('./check-v0114-browser.cjs'),R=require('../rules.js');
const out=process.argv[2]||'/tmp/fangcun-placement-browser',baseline=process.env.FANGCUN_PLACEMENT_BASELINE;
const cell=(p,c)=>p.locator('button.cell[aria-label^="'+c+'"]');
function state(joined=false){const s=R.createState({mode:'online',gameId:'constructed-N07-A1',round:24,first:'white'});R.addUnit(s,joined?'white':'black','shield',1,0,{enteredRound:1});R.addUnit(s,'black','shield',0,1,{enteredRound:1});return s;}
async function main(){const h=await startHarness(out),results=[];try{
for(const size of[{width:1366,height:768},{width:375,height:844}]){
const c=await h.context(size);if(baseline)for(const file of ['game.js','match-ui.js','index.html','style.css'])await c.route('**/'+file+'*',r=>r.fulfill({contentType:file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'text/javascript',body:fs.readFileSync(path.join(baseline,file))}));const p=await c.newPage();await p.goto(h.base);
for(const keyboard of[false,true]){
await fixture(p,state());const before=await p.evaluate(()=>JSON.stringify({G:Rules.publicSnapshot(G),draft}));
if(keyboard){await cell(p,'B1').focus();await p.keyboard.press('ArrowLeft');await p.keyboard.press('Enter');}else await cell(p,'A1').click();
assert.equal(await p.evaluate(()=>JSON.stringify({G:Rules.publicSnapshot(G),draft})),before);
assert.equal(await p.locator('#placementFeedback').isVisible(),true);assert.match(await p.locator('#placementFeedback').innerText(),/A1 無氣，請選有氣的格/);assert.equal(await cell(p,'A1').getAttribute('aria-describedby'),'placementFeedback');assert.equal(await cell(p,'B1').getAttribute('aria-describedby'),null);assert.equal(await cell(p,'A1').getAttribute('aria-label'),'A1');assert.equal(await p.locator('#confirmTurn').isDisabled(),true);
await p.screenshot({path:path.join(out,`${size.width}-${keyboard?'keyboard':'mouse'}-illegal.png`),fullPage:true});
if(keyboard){await cell(p,'A1').focus();for(let i=0;i<4;i++)await p.keyboard.press('ArrowRight');for(let i=0;i<3;i++)await p.keyboard.press('ArrowDown');await p.keyboard.press('Enter');}else await cell(p,'E4').click();
assert.equal(await p.locator('#placementFeedback').isHidden(),true);assert.equal(await p.evaluate(()=>Rules.boardUnitAt(G,4,3)),null);assert.deepEqual(await p.evaluate(()=>[draft.move.x,draft.move.y]),[4,3]);await p.locator('#confirmTurn').dblclick();await p.waitForFunction(()=>G.confirmations.white);assert.equal(await p.evaluate(()=>G.actionIds.length),1);results.push({case:'A1-rejected-E4-confirmed',size,keyboard,state:await p.evaluate(()=>Rules.publicSnapshot(G))});
}
await fixture(p,state(true));await cell(p,'A1').click();assert.deepEqual(await p.evaluate(()=>[draft.move.x,draft.move.y]),[0,0]);assert.equal(await p.locator('#placementFeedback').isHidden(),true);await p.locator('#confirmTurn').click();await p.waitForFunction(()=>G.confirmations.white);results.push({case:'A1-no-individual-air-but-connected-friendly-group-legal',size,state:await p.evaluate(()=>Rules.publicSnapshot(G))});
await c.close();}
assert.deepEqual(h.errors,[]);console.log('PASS placement feedback: '+results.length+' cases');
}catch(e){results.push({failed:e.stack});throw e;}finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({level:'Constructed R24 A1/E4 UI fixtures, not original full N07 replay',results,errors:h.errors},null,2));await h.close();}}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
