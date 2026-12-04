'use strict';
// Offline deterministic engine experiments. Never opens a lobby or public relay.
const fs = require('node:fs');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const R = require('../rules.js');
const profiles = ['A-fix','S-stack','D5','No75'];
const styles = ['spearRush','shieldDefense','surround','rescueCounter','conserveSkills'];
const seeds = [104729,130363,155921,196613];
const search = { moveLimit:3, skillLimit:2, replyLimit:2, replySkillLimit:2 };
const opening = {
  spearRush:[['spear',3,3],['spear',3,4]], shieldDefense:[['shield',3,3],['shield',3,4]],
  surround:[['shield',2,3],['shield',4,3]], rescueCounter:[['general',2,3],['shield',3,3]],
  conserveSkills:[['general',1,1],['general',5,5]],
};
const random = seed => { let value=seed>>>0; return ()=>((value=(Math.imul(value,1664525)+1013904223)>>>0)/4294967296); };
const contact = s => s.units.some(u=>R.onBoard(u)&&R.neighbors(s,u).some(v=>v.owner!==u.owner));
const board = s => s.units.filter(R.onBoard).map(u=>[u.id,u.owner,u.type,u.x,u.y,u.hp,u.level]);
function play(profile,style,seed,swapped){
  const first=swapped?'black':'white', s=R.createState({profile,first,gameId:'offline-'+style+'-'+seed+'-'+Number(swapped)});
  const rng={ [first]:random(seed^0x51ed270b), [R.other(first)]:random(seed^0xa3c59ac3) };
  const metric = ()=>({closures:0,libertyRescues:0,kills:0,surround:0,casualty:0,skillFees:0,withdrawal:0,
    skills:{charge:0,guard:0,heal:0},cancelled:0,skillsChangedLife:0,surroundCancelledByDeath:0,stackedUnits:0,cross75:0,
    deployed:{general:0,shield:0,spear:0},promotions:[],everBehind:false});
  const metrics={white:metric(),black:metric()}, history=[];
  let intents={},moves={}, firstContactRound=null;
  const started=performance.now();
  while(!s.done){
    const side=s.order[s.turnIndex], round=s.round;
    const spec=opening[style][side===first?0:1];
    const choice=round===1 ? {move:{kind:'deploy',unitType:spec[0],x:spec[1],y:spec[2]},skill:null}
      : R.chooseAiTurn(s,side,rng[side],{...search,style});
    if(!choice) throw Error('No legal AI choice');
    const preview=R.analyzeMovePreview(s,side,choice.move);
    for(const c of preview?.changedChains||[]){
      if(c.owner!==side&&c.closesLastAir)metrics[side].closures++;
      if(c.owner===side&&c.beforeAir<=1&&Math.max(...c.afterAir)>c.beforeAir)metrics[side].libertyRescues++;
    }
    if(choice.move.kind==='deploy')metrics[side].deployed[choice.move.unitType]++;
    moves[side]=choice.move;intents[side]=choice.skill;
    const applied=R.applyTurn(s,side,choice.move,{actionId:'offline-'+round+'-'+side,commitment:'opaque'});
    if(!applied.ok)throw Error(applied.reason);
    if(firstContactRound==null&&contact(s))firstContactRound=round;
    if(s.phase!=='reveal')continue;
    const before=R.copyState(s), preMorale={...s.morale};
    const out=R.resolveRound(s,intents);if(!out.ok)throw Error(out.reason);
    const settled=s.lastSettlement;
    for(const side of R.SIDES){
      const ledger=out.moraleBreakdown[side], m=metrics[side];
      m.kills+=ledger.kills;m.surround+=ledger.surround;m.casualty-=ledger.losses;m.skillFees-=ledger.skill;m.withdrawal-=ledger.withdrawal;
      if(preMorale[side]>=75&&out.combat.moraleForAttack[side]<75&&R.settingsFor(s).attackMoraleBonus)m.cross75++;
      for(const entry of settled.skills.filter(x=>x.side===side)){
        if(entry.status==='cancelled')m.cancelled++;
        else {
          m.skills[entry.skill]++;
          const without=R.copyState(before);R.resolveRound(without,{...intents,[side]:null});
          if(s.units.some(u=>u.alive!==R.unitById(without,u.id)?.alive))m.skillsChangedLife++;
        }
      }
      const ownSurrounds=settled.surrounds.filter(x=>x.side===side);
      m.surroundCancelledByDeath+=ownSurrounds.filter(x=>x.reason.startsWith('本輪陣亡')).length;
      m.stackedUnits+=ownSurrounds.filter(x=>x.award>0&&settled.deaths.some(d=>d.id===x.id)).length;
      m.promotions.push(...settled.promotions.filter(x=>x.owner===side).map(x=>({round,level:x.level})));
      if(s.morale[side]<s.morale[R.other(side)])m.everBehind=true;
    }
    history.push({round,first:before.first,moves,intents,settlement:settled,board:board(s),morale:{...s.morale}});
    moves={};intents={};
  }
  const reason=s.result.reason;
  return {profile,style,seed,swapped,first,rounds:s.round,firstContactRound,winner:s.result.winner,morale:s.morale,
    ending:reason.includes('裁決')?'round24':reason.includes('歸零')?'zero':'100',
    comeback:!!s.result.winner&&metrics[s.result.winner].everBehind,metrics,history,
    elapsedMs:Math.round(performance.now()-started)};
}
function enrich(rows){
  for(const row of rows){
    const replay=R.createState({profile:row.profile,first:row.first});
    for(const side of R.SIDES){row.metrics[side].recruited={general:0,shield:0,spear:0};row.metrics[side].redeployed=0;}
    for(const step of row.history){
      for(const side of [...replay.order]){
        const move=step.moves[side];
        if(move.kind==='deploy'){
          if(move.unitId!==undefined)row.metrics[side].redeployed++;
          else row.metrics[side].recruited[move.unitType]++;
        }
        const applied=R.applyTurn(replay,side,move,{actionId:'verify-'+step.round+'-'+side});
        if(!applied.ok)throw Error('Replaying generated candidate: '+applied.reason);
      }
      R.resolveRound(replay,step.intents);
      if(JSON.stringify(board(replay))!==JSON.stringify(step.board)||JSON.stringify(replay.morale)!==JSON.stringify(step.morale))throw Error('Candidate replay drift');
    }
    for(const side of R.SIDES)row.metrics[side].surviving=Object.fromEntries(['general','shield','spear'].map(type=>[type,replay.units.filter(u=>u.owner===side&&u.type===type&&u.alive).length]));
    row.finalUnits=replay.units;
  }
}
function summary(rows){
  return profiles.map(profile=>{
    const games=rows.filter(x=>x.profile===profile), total=key=>games.reduce((n,g)=>n+g.metrics.white[key]+g.metrics.black[key],0);
    const income=total('kills')+total('surround');
    return {profile,games:games.length,endings:Object.fromEntries(['zero','100','round24'].map(k=>[k,games.filter(g=>g.ending===k).length])),
      averageRounds:games.reduce((n,g)=>n+g.rounds,0)/games.length,
      firstContact:games.reduce((n,g)=>n+(g.firstContactRound||0),0)/games.length,
      surroundIncome:total('surround'),killIncome:total('kills'),surroundIncomeShare:income?total('surround')/income:0,
      highestObservedMorale:Math.max(50,...games.flatMap(g=>g.history.flatMap(h=>Object.values(h.morale)))),
      recruited:Object.fromEntries(['general','shield','spear'].map(k=>[k,games.reduce((n,g)=>n+g.metrics.white.recruited[k]+g.metrics.black.recruited[k],0)])),
      surviving:Object.fromEntries(['general','shield','spear'].map(k=>[k,games.reduce((n,g)=>n+g.metrics.white.surviving[k]+g.metrics.black.surviving[k],0)])),
      skills:Object.fromEntries(['charge','guard','heal'].map(k=>[k,games.reduce((n,g)=>n+g.metrics.white.skills[k]+g.metrics.black.skills[k],0)])),
      skillFees:total('skillFees'),skillsChangedLife:total('skillsChangedLife'),closures:total('closures'),libertyRescues:total('libertyRescues'),
      cross75:total('cross75'),stackedUnits:total('stackedUnits'),surroundCancelledByDeath:total('surroundCancelledByDeath'),
      comeback:games.filter(g=>g.comeback).length,
      wins:Object.fromEntries(['white','black',null].map(side=>[side||'draw',games.filter(g=>g.winner===side).length]))};
  });
}
if(!isMainThread){
  const rows=[];for(const style of styles)for(const seed of seeds)for(const swapped of [false,true]){
    rows.push(play(workerData,style,seed,swapped));
    if(rows.length%4===0)parentPort.postMessage({progress:rows.length,profile:workerData});
  }
  parentPort.postMessage({rows});
}else{
  (async()=>{
    if(process.argv[3]==='--enrich-existing'){
      const output=process.argv[2],result=JSON.parse(fs.readFileSync(output,'utf8'));
      enrich(result.rows);result.summary=summary(result.rows);result.derivedStatsVerifiedAt=new Date().toISOString();
      fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');console.log('Verified all generated replays; added recruit/survival stats.');return;
    }
    const started=new Date().toISOString();
    const chunks=await Promise.all(profiles.map(profile=>new Promise((resolve,reject)=>{
      const worker=new Worker(__filename,{workerData:profile});let result;
      worker.on('message',m=>{if(m.rows)result=m.rows;else console.error(m.profile+': '+m.progress+'/40 engine games');});
      worker.on('error',reject);worker.on('exit',code=>code===0?resolve(result):reject(Error('worker exit '+code)));
    })));
    const rows=chunks.flat();enrich(rows);
    const paired=rows.filter(x=>x.profile!=='A-fix').map(row=>{
      const baseline=rows.find(b=>b.profile==='A-fix'&&b.style===row.style&&b.seed===row.seed&&b.swapped===row.swapped);
      const at=row.history.findIndex((r,i)=>JSON.stringify([r.moves,r.intents])!==JSON.stringify([baseline.history[i]?.moves,baseline.history[i]?.intents]));
      return {profile:row.profile,style:row.style,seed:row.seed,swapped:row.swapped,winnerChanged:row.winner!==baseline.winner,
        endingChanged:row.ending!==baseline.ending,firstTraceDivergence:at<0?null:at+1,
        firstDifferentActions:at<0?null:{baseline:{moves:baseline.history[at]?.moves,intents:baseline.history[at]?.intents},candidate:{moves:row.history[at].moves,intents:row.history[at].intents}},
        warning:'After state diverges this is not a same-board causal strategy improvement.'};
    });
    const output=process.argv[2]||'/tmp/fangcun-afix-qa/compare.json';fs.mkdirSync(path.dirname(output),{recursive:true});
    const result={kind:'deterministic offline engine simulation; not browser or human play',started,ended:new Date().toISOString(),
      rulesVersion:R.CONFIG.networkVersion,profiles,styles,seeds,search,groups:20,colorAndFirstSwaps:true,rows,paired,summary:summary(rows)};
    fs.writeFileSync(output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({output,summary:result.summary},null,2));
  })().catch(e=>{console.error(e);process.exitCode=1;});
}
