'use strict';
// Real UI autoplay, not human play or retention measurement. White's policy
// receives only a public state; the game's normal black AI keeps its own skills.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs');const R=require('../rules.js');
const out=process.argv[2]||'/tmp/fangcun-dice-20-games';
const plans=[['spearRush','spear','D4'],['shieldDefense','shield','A1'],['surround','shield','C3'],['rescueCounter','general','D3'],['conserveSkills','spear','E5'],['balanced','general','D4'],['spearRush','spear','G4'],['shieldDefense','shield','G7'],['surround','shield','B3'],['conserveSkills','shield','D2']];
const cell=(p,x,y)=>p.locator(`.cell[data-x="${x}"][data-y="${y}"]`);
async function previewTurn(p,turn){
 const move=turn.move;
 if(move.kind==='deploy'){
  if(!await p.locator('[data-unit-type="'+move.unitType+'"]').count()){const more=p.locator('[data-choice-panel="move"]');if(!await more.evaluate(e=>e.open))await more.locator('summary').click();await p.locator('[data-move-selection="deploy"]').click();}
  let selector=`[data-unit-type="${move.unitType}"]`+(move.unitId!==undefined?`[data-unit-id="${move.unitId}"]`:':not([data-unit-id])');await p.locator(selector).click();await cell(p,move.x,move.y).click();
 }else{const more=p.locator('[data-choice-panel="move"]');if(!await more.evaluate(e=>e.open))await more.locator('summary').click();await p.locator(`[data-move-selection="${move.kind}"]`).click();if(move.kind==='withdraw'){const point=await p.evaluate(id=>{const u=Rules.unitById(G,id);return{x:u.x,y:u.y}},move.unitId);await cell(p,point.x,point.y).click();}}
 if(turn.skill){const panel=p.locator('[data-choice-panel="skill"]');if(!await panel.evaluate(e=>e.open))await panel.locator('summary').click();await p.locator(`[data-skill-choice="${turn.skill.skill}"]`).click();
  if(await p.evaluate(()=>draft.skillStage==='actor')){const u=await p.evaluate(id=>{const x=Rules.unitById(G,id);return{x:x.x,y:x.y}},turn.skill.actorId);await cell(p,u.x,u.y).click();}
  if(turn.skill.targetId){const u=await p.evaluate(id=>{const x=Rules.unitById(G,id);return{x:x.x,y:x.y}},turn.skill.targetId);await cell(p,u.x,u.y).click();}
  if(turn.skill.art)await p.locator('#useArt').click();
 }
 assert.equal(await p.locator('#confirmTurn').isEnabled(),true);
}
async function choose(p,turn){
 await previewTurn(p,turn);
 await p.locator('#confirmTurn').click();
}
function branch(publicState,turn){const state=R.copyState(publicState);state.matchMode='vs-ai';const actor=state.order[state.turnIndex];const own=R.applyTurn(state,actor,turn.move,{actionId:'branch-own'});if(!own.ok)return{error:own.reason};if(state.phase!=='reveal'){const next=state.order[state.turnIndex];const reply=R.applyTurn(state,next,{kind:'skip'},{actionId:'branch-fixed-reply'});if(!reply.ok)return{error:reply.reason};}const result=R.resolveRound(state,{[actor]:turn.skill||null});return result.ok?{morale:state.morale,result:state.result,units:state.units.map(u=>({id:u.id,owner:u.owner,type:u.type,x:u.x,y:u.y,hp:u.hp,alive:u.alive})),settlement:state.lastSettlement}:{error:result.reason};}
async function main(){const h=await startHarness(out),games=[];let index=0;const deadline=setTimeout(()=>h.browser.close().catch(()=>{}),900000);async function play(i,profile){const [style,type,coord]=plans[i],start=performance.now(),c=await h.context({width:1366,height:768},{profile});await c.addInitScript(seed=>{let n=seed;Math.random=()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;}},i+1234);const p=await c.newPage();p.setDefaultTimeout(12000);const changes=[];let moves=0;
try{await p.goto(h.base);while(true){await p.waitForFunction(()=>G&&(G.done||canAct()),null,{timeout:45000});if(await p.evaluate(()=>G.done))break;
 const choice=await p.evaluate(({style,type,coord,moves})=>{const options={style,moveLimit:3,replyLimit:2,skillLimit:2,replySkillLimit:1};const state=Rules.publicSnapshot(G);state.matchMode='vs-ai';let turn;
  if(!moves)turn={move:{kind:'deploy',unitType:type,x:coord.charCodeAt(0)-65,y:Number(coord[1])-1},skill:null};else turn=Rules.chooseAiTurn(state,'white',()=>0.37,options);
  let neutral=null;if(Rules.weatherEnabled(state)&&moves){const copy=Rules.copyState(state);copy.weather.proof=null;for(const side of Rules.SIDES){copy.weather.rolls[side].faces=[3,4];copy.weather.rolls[side].total=7;copy.weather.rolls[side].modifier=0;}neutral=Rules.chooseAiTurn(copy,'white',()=>0.37,options);}
  return{turn,neutral,round:G.round,state};},{style,type,coord,moves});assert.ok(choice.turn,'no white legal action');
 if(choice.neutral&&JSON.stringify([choice.turn.move,choice.turn.skill])!==JSON.stringify([choice.neutral.move,choice.neutral.skill])&&changes.length<3){changes.push({round:choice.round,publicStart:choice.state,actualChoice:choice.turn,neutralCounterfactual:choice.neutral,branches:[{name:'actual-choice-under-actual-dice',intent:choice.turn,outcome:branch(choice.state,choice.turn)},{name:'neutral-policy-choice-under-actual-dice',intent:choice.neutral,outcome:branch(choice.state,choice.neutral)}],assumption:'Same actual dice and public opponent move; unknown opponent skill=null; if opponent has not placed, fixed skip. Engine counterfactual, not played branch.'});}
 await choose(p,choice.turn);moves++;assert.ok(moves<=24);
 }
 const state=await p.evaluate(()=>Rules.publicSnapshot(G));assert.equal(state.done,true);const totals={activatedSkills:0,cancelledSkills:0,skillFees:0,kills:0,surroundIncome:0,positiveRolls:0,negativeRolls:0,neutralRolls:0};for(const r of state.roundHistory){for(const skill of r.skills){if(skill.status==='activated')totals.activatedSkills++;else totals.cancelledSkills++;totals.skillFees+=skill.cost;}totals.kills+=r.deaths.length;totals.surroundIncome+=r.morale.white.surround+r.morale.black.surround;if(r.weather)for(const side of R.SIDES){const m=r.weather.rolls[side].modifier;totals[m>0?'positiveRolls':m<0?'negativeRolls':'neutralRolls']++;}}
 const game={pair:i+1,profile,style,opening:coord+type,elapsedSeconds:Math.round((performance.now()-start)/100)/10,rounds:state.round,winner:state.result.winner,morale:state.morale,reason:state.result.reason,firstContactRound:state.roundHistory.find(r=>r.hp.some(u=>u.after<u.healed))?.round||null,totals,decisionChanges:changes,state};games.push(game);fs.writeFileSync(path.join(out,`${i+1}-${profile}.json`),JSON.stringify(game,null,2));console.log(`PASS pair ${i+1} ${profile}: R${game.rounds}, ${game.winner}, ${game.morale.white}:${game.morale.black}, ${game.elapsedSeconds}s`);if(i===0)await p.screenshot({path:path.join(out,`${profile}-terminal.png`),fullPage:true});
}catch(e){await p.screenshot({path:path.join(out,`${i+1}-${profile}-failure.png`),fullPage:true}).catch(()=>{});fs.writeFileSync(path.join(out,`${i+1}-${profile}-error.json`),JSON.stringify({error:e.stack,state:await p.evaluate(()=>G).catch(()=>null)},null,2));throw e;}finally{await c.close();}}
try{const jobs=plans.flatMap((_,i)=>['A-fix-D5','TianShi-D5'].map(profile=>({i,profile})));async function worker(){while(index<jobs.length){const job=jobs[index++];await play(job.i,job.profile);}}await Promise.all([worker(),worker(),worker()]);assert.equal(games.length,20);assert.deepEqual(h.errors,[]);console.log('PASS 20 actual browser autoplay games (10 classic, 10 dice); not humans.');}finally{clearTimeout(deadline);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({level:'Real browser normal UI autoplay against game AI, 10 paired openings/styles/AI seeds; weather uses actual independent crypto rolls. Not human play, retention or public multiplayer.',games:games.sort((a,b)=>a.pair-b.pair||a.profile.localeCompare(b.profile)),pageErrors:h.errors,warnings:h.warnings},null,2));await h.close();}}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});module.exports={choose,previewTurn};
