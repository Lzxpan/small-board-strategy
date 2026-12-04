'use strict';
// Fixed agent-specific opening positions; exchange first mover, then re-search.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const R=require('../rules.js');
const variants={AI_fixed:R};
const output=process.argv[2]||'/tmp/fangcun-v0110/controlled-openings-fixed.json';
fs.mkdirSync(path.dirname(output),{recursive:true});
const openings=[['shield-adjacent',['shield',3,3],['shield',4,3]],['spear-adjacent',['spear',3,3],['spear',4,3]],['generals-separated',['general',2,2],['general',4,4]],['corner-v-edge',['general',0,0],['general',1,0]],['reported-spear-v-shield',['spear',3,3],['shield',2,3]]];
const budget={moveLimit:3,skillLimit:2,replyLimit:2,replySkillLimit:2};
const prng=label=>{let n=crypto.createHash('sha256').update(label).digest().readUInt32LE();return()=>{n+=0x6d2b79f5;let t=n;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296;};};
const rows=[];
for(const [variant,R]of Object.entries(variants))for(const [opening,A,B]of openings)for(const seed of [101,707])for(const firstA of [true,false]){
 const s=R.createState(),random={A:prng(opening+seed+'A'),B:prng(opening+seed+'B')},history=[];let intents={},moves={},steps=0,firstDamage=null;
 while(!s.done){if(++steps>48)throw Error('loop');const side=s.order[s.turnIndex],agent=(side==='white')===firstA?'A':'B';
 const o=agent==='A'?A:B;const choice=s.round===1?{move:{kind:'deploy',unitType:o[0],x:o[1],y:o[2]},skill:null}:R.chooseAiTurn(s,side,random[agent],budget);
 moves[side]=choice.move;intents[side]=choice.skill;const applied=R.applyTurn(s,side,choice.move,{actionId:'x-'+steps});if(!applied.ok)throw Error(applied.reason);
 if(s.phase!=='reveal')continue;const round=s.round;const out=R.resolveRound(s,intents);if(!out.ok)throw Error(out.reason);
 if(firstDamage==null&&[...out.combat.damage.values()].some(n=>n>0))firstDamage=round;
 history.push({round,moves,intents,morale:{...s.morale},settlement:s.lastSettlement,units:s.units.map(u=>({id:u.id,owner:u.owner,type:u.type,x:u.x,y:u.y,hp:u.hp,alive:u.alive}))});moves={};intents={};}
 rows.push({variant,opening,seed,firstA,winner:s.result.winner,winnerAgent:s.result.winner?((s.result.winner==='white')===firstA?'A':'B'):null,rounds:s.round,morale:s.morale,reason:s.result.reason,firstDamage,history});
 console.error('PASS: controlled opener '+rows.length+'/20 '+variant+' '+opening+' '+firstA+' '+s.result.winner);

}
const summary=Object.keys(variants).map(variant=>{const gs=rows.filter(g=>g.variant===variant);return{variant,games:gs.length,firstWins:gs.filter(g=>g.winner==='white').length,secondWins:gs.filter(g=>g.winner==='black').length,draws:gs.filter(g=>!g.winner).length,meanRounds:gs.reduce((n,g)=>n+g.rounds,0)/gs.length,byOpening:Object.fromEntries(openings.map(([op])=>[op,gs.filter(g=>g.opening===op).map(g=>({seed:g.seed,firstA:g.firstA,winner:g.winner}))]))};});
fs.writeFileSync(output,JSON.stringify({kind:'Offline controlled opening games under current formal rules; agent-specific positions and hashed seeds, order exchanged; not live public play',budget,summary,games:rows},null,2));console.log(JSON.stringify(summary,null,2));
