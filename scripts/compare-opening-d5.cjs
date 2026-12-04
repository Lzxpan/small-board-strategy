'use strict';
// Independent policy re-search after exchanging roles, never a mirrored replay.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const Old=require('../test/fixtures/v0.1.9/rules.cjs'),Current=require('../rules.js');
const mode=process.argv[3]||'ai';
if(!['ai','death'].includes(mode))throw Error('comparison mode must be ai or death');
const versions=mode==='death' ? [['v0.1.9-A-fix',Old,'A-fix'],['D5-before-AI-fix',Old,'D5']] : [['D5-before-AI-fix',Old,'D5'],['v0.1.10-D5-AI-fixed',Current,Current.CONFIG.profileId]];
const styles=['spearRush','shieldDefense','surround','rescueCounter','conserveSkills'];
const budget={moveLimit:3,skillLimit:2,replyLimit:2,replySkillLimit:2};
const rng=seed=>()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296;};
const board=s=>s.units.map(({id,owner,type,x,y,hp,alive,inReserve,level,experience})=>({id,owner,type,x,y,hp,alive,inReserve,level,experience}));
const rows=[];
for(const [version,R,profile]of versions)for(const style of styles)for(let seed=1;seed<=4;seed++)for(const firstA of [true,false]){
 const initialSeed=agent=>crypto.createHash('sha256').update(`opening-v2:${style}:${seed}:${agent}`).digest().readUInt32LE();
 const s=R.createState({profile}), started=performance.now(), random={A:rng(initialSeed('A')),B:rng(initialSeed('B'))},history=[];
 const metrics={kills:0,casualties:0,skillFees:0,surround:0,withdrawals:0,skills:{charge:0,guard:0,heal:0},recruited:{general:0,shield:0,spear:0}};
 let intents={},moves={},firstContact=null,steps=0;const behind={A:false,B:false};
 while(!s.done){
  if(++steps>48)throw Error('action limit');
  const side=s.order[s.turnIndex],agent=(side==='white')===firstA?'A':'B';
  const choice=R.chooseAiTurn(s,side,random[agent],{...budget,style:agent==='A'?style:'balanced'});
  moves[side]=choice.move;intents[side]=choice.skill;
  if(choice.move.kind==='deploy'&&choice.move.unitId==null)metrics.recruited[choice.move.unitType]++;
  const out=R.applyTurn(s,side,choice.move,{actionId:`${steps}-${side}`});if(!out.ok)throw Error(out.reason);
  if(firstContact==null&&s.units.some(u=>R.onBoard(u)&&R.neighbors(s,u).some(v=>v.owner!==u.owner)))firstContact=s.round;
  if(s.phase!=='reveal')continue;
  const round=s.round;const result=R.resolveRound(s,intents);if(!result.ok)throw Error(result.reason);
  for(const player of R.SIDES){const l=result.moraleBreakdown[player];metrics.kills+=l.kills;metrics.casualties-=l.losses;metrics.skillFees-=l.skill;metrics.surround+=l.surround;metrics.withdrawals-=l.withdrawal;
   const who=(player==='white')===firstA?'A':'B';if(s.morale[player]<s.morale[R.other(player)])behind[who]=true;}
  for(const skill of s.lastSettlement.skills)if(skill.status==='activated')metrics.skills[skill.skill]++;
  history.push({round,moves,intents,morale:{...s.morale},settlement:s.lastSettlement,board:board(s)});moves={};intents={};
 }
 const winnerAgent=s.result.winner?((s.result.winner==='white')===firstA?'A':'B'):null;
 rows.push({version,style,seed,firstA,firstAgent:firstA?'A':'B',winnerAgent,winner:s.result.winner,morale:s.morale,rounds:s.round,
  reason:s.result.reason,firstContact,comeback:!!winnerAgent&&behind[winnerAgent],metrics,history,elapsedMs:Math.round(performance.now()-started)});
 if(rows.length%10===0)console.error('PASS: independently searched engine games '+rows.length+'/80');
}
const summary=versions.map(([version])=>{const games=rows.filter(g=>g.version===version);return{version,games:games.length,
 firstWins:games.filter(g=>g.winner==='white').length,secondWins:games.filter(g=>g.winner==='black').length,draws:games.filter(g=>g.winner==null).length,
 endings:{zero:games.filter(g=>g.reason.includes('歸零')).length,hundred:games.filter(g=>!g.reason.includes('歸零')&&!g.reason.includes('裁決')).length,round24:games.filter(g=>g.reason.includes('裁決')).length},
 meanRounds:games.reduce((n,g)=>n+g.rounds,0)/games.length,firstContact:games.reduce((n,g)=>n+(g.firstContact||0),0)/games.length,
 metrics:Object.fromEntries(['kills','casualties','skillFees','surround','withdrawals'].map(key=>[key,games.reduce((n,g)=>n+g.metrics[key],0)])),comebacks:games.filter(g=>g.comeback).length};});
const output=process.argv[2]||'/tmp/fangcun-v0110/opening-comparison.json';fs.mkdirSync(path.dirname(output),{recursive:true});
fs.writeFileSync(output,JSON.stringify({kind:'80 offline engine games; independent re-search, not mirrored traces or human play',seedScheme:'SHA-256 opening-v2:style:seed:agent -> xorshift32; roles exchange with the same agent seeds',comparisonMode:mode,budgetNote:'AI mode uses the same limits but corrected code evaluates bounded extra shield/spear alternatives; actual node counts are not equal. Death mode uses the identical frozen AI.',budget,summary,games:rows},null,2));
console.log(JSON.stringify({output,summary},null,2));
