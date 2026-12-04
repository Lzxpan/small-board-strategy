'use strict';
// Fixed-intent, one-skill-at-a-time counterfactuals of recorded browser games.
// This analysis never creates extra browser games or predicts later player choices.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),R=require('../rules.js');
const inputs=process.argv.slice(2);
if(!inputs.length)throw Error('Provide one or more browser.json paths');
const output=process.env.FANGCUN_ANALYSIS_OUTPUT||'/tmp/fangcun-v0110/browser-analysis.json';
const rows=[];
for(const input of inputs)for(const game of JSON.parse(fs.readFileSync(input)).games){
 const s=R.createState({mode:'online',gameId:game.gameId});
 const counts={killIncome:0,deathLoss:0,skillFees:0,withdrawalFees:0,surroundIncome:0,surroundCancelled:0,surroundAlreadyScored:0,
  recruited:{general:0,shield:0,spear:0},deaths:{general:0,shield:0,spear:0},skills:{charge:0,guard:0,heal:0},eligibleSkillRounds:{charge:0,guard:0,heal:0},cancelledSkills:0,firstContact:null};
 const effects=[];
 for(const recorded of game.final.history){
  assert.equal(s.round,recorded.round);
  for(const side of s.order){const move=recorded.moves[side];
   if(move.kind==='deploy'&&move.unitId===undefined)counts.recruited[move.unitType]++;
   assert.ok(R.applyTurn(s,side,move,{actionId:`analysis-${s.round}-${side}`}).ok);
   if(counts.firstContact===null&&s.units.some(u=>R.onBoard(u)&&R.neighbors(s,u).some(v=>v.owner!==u.owner)))counts.firstContact=s.round;
  }
  const before=R.copyState(s),intents={};
  for(const side of R.SIDES){const available=new Set(R.listSkillChoices(before,side).filter(intent=>intent&&(intent.skill==='heal'||R.neighbors(before,R.unitById(before,intent.actorId)).some(u=>u.owner!==side))).map(intent=>intent.skill));
   for(const skill of available)counts.eligibleSkillRounds[skill]++;}
  for(const entry of recorded.skills){
   if(entry.status!=='activated'){counts.cancelledSkills++;continue;}
   const actor=before.units.find(u=>R.onBoard(u)&&u.owner===entry.side&&R.coord(u)===entry.actor);
   assert.ok(actor,'recorded actor must exist on the pre-combat board');
   const intent={skill:entry.skill,actorId:actor.id};
   if(entry.target){const target=before.units.find(u=>R.onBoard(u)&&u.owner===entry.side&&R.coord(u)===entry.target);assert.ok(target);intent.targetId=target.id;}
   intents[entry.side]=intent;counts.skills[entry.skill]++;
  }
  assert.ok(R.resolveRound(s,intents).ok);
  for(const hp of recorded.hp)assert.equal(R.unitById(s,hp.id).hp,hp.after,`game ${game.game} round ${recorded.round} HP ${hp.id}`);
  for(const side of R.SIDES){assert.equal(s.morale[side],recorded.morale[side].final);const l=recorded.morale[side];
   counts.killIncome+=l.kills;counts.deathLoss-=l.losses;counts.skillFees-=l.skill;counts.withdrawalFees-=l.withdrawal;counts.surroundIncome+=l.surround;}
  counts.surroundCancelled+=recorded.surrounds.filter(x=>x.reason.startsWith('本輪陣亡')).length;
  counts.surroundAlreadyScored+=recorded.surrounds.filter(x=>x.reason==='已計過分').length;
  for(const death of recorded.deaths)counts.deaths[death.type]++;
  for(const entry of recorded.skills.filter(x=>x.status==='activated')){
   const noSkill=R.copyState(before);assert.ok(R.resolveRound(noSkill,{...intents,[entry.side]:null}).ok);
   const changedDeaths=s.units.filter(u=>u.alive!==R.unitById(noSkill,u.id).alive).map(u=>({id:u.id,owner:u.owner,type:u.type,cell:R.coord(u),withSkillAlive:u.alive,withoutSkillAlive:R.unitById(noSkill,u.id).alive}));
   effects.push({round:recorded.round,side:entry.side,skill:entry.skill,cost:entry.cost,actor:entry.actor,target:entry.target,changedDeaths,
    withSkillMorale:{...s.morale},withoutSkillMorale:{...noSkill.morale}});
  }
 }
 assert.ok(s.done);assert.deepEqual(s.morale,game.final.morale);assert.deepEqual(s.result,game.final.result);
 rows.push({source:path.basename(path.dirname(input)),game:game.game,opening:game.opening,firstPolicyA:game.firstPolicyA,rounds:s.round,winner:s.result.winner,morale:s.morale,reason:s.result.reason,counts,effects});
}
const summary={games:rows.length,rounds:rows.reduce((n,g)=>n+g.rounds,0),firstWins:rows.filter(g=>g.winner==='white').length,secondWins:rows.filter(g=>g.winner==='black').length,draws:rows.filter(g=>g.winner===null).length,
 endings:{zero:rows.filter(g=>g.reason.includes('歸零')).length,hundred:rows.filter(g=>!g.reason.includes('歸零')&&!g.reason.includes('裁決')).length,round24:rows.filter(g=>g.reason.includes('裁決')).length},
 skills:Object.fromEntries(['charge','guard','heal'].map(skill=>{const effects=rows.flatMap(g=>g.effects).filter(x=>x.skill===skill);return[skill,{activated:effects.length,eligiblePlayerRounds:rows.reduce((n,g)=>n+g.counts.eligibleSkillRounds[skill],0),changedThisRoundDeaths:effects.filter(e=>e.changedDeaths.length).length}];})),
 units:Object.fromEntries(['general','shield','spear'].map(type=>[type,{recruited:rows.reduce((n,g)=>n+g.counts.recruited[type],0),deaths:rows.reduce((n,g)=>n+g.counts.deaths[type],0)}])),
 totals:Object.fromEntries(['killIncome','deathLoss','skillFees','withdrawalFees','surroundIncome','surroundCancelled','surroundAlreadyScored','cancelledSkills'].map(k=>[k,rows.reduce((n,g)=>n+g.counts[k],0)]))};
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify({kind:'Recorded browser games replayed with current rules; fixed-intent per-round skill ablation, not new games or proof of future skill value',summary,games:rows},null,2));
console.log(JSON.stringify({output,summary},null,2));
