'use strict';
// Audit the frozen paired engine run. Never opens a browser or relay.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {gzipSync,gunzipSync}=require('node:zlib');
const checksum=data=>crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
const out=path.resolve(process.argv[2]||'/tmp/ai-depth-pairs');
// A portable replay contains only data. Never execute code from the archive.
const portable=out.endsWith('.json.gz');
if(portable){
 const bundle=JSON.parse(gunzipSync(fs.readFileSync(out)));
 let R=require('../rules');
 if(bundle.rulesVersion==='fc-rules-8'){
   // Keep public log wording and the snapshot hash exactly as recorded.
   // This source is pinned by Git object and SHA256, never supplied by a replay.
   const scope={};
   require('node:vm').runInNewContext(require('./fixtures/tempo-engines.cjs').original(),scope);
   R=scope.FangcunRules;
 }
 assert.equal(bundle.rulesVersion,R.CONFIG.networkVersion);
 assert.equal(bundle.games.length,bundle.count);
 assert.equal(new Set(bundle.games.map(g=>g.initial.gameId)).size,bundle.count);
 let rounds=0;
 for(const game of bundle.games){
   const s=game.initial;
   assert.equal(s.rulesVersion,bundle.rulesVersion);
   let steps=0;
   for(const row of game.turns){
     if(row.dice)assert.ok(R.setRoundWeather(s,row.dice).ok);
     const skills={};
     for(const side of s.order){
       const [move,skill]=row[side];
       assert.ok(R.applyTurn(s,side,move,{actionId:`${s.round}-${side}-${++steps}`,commitment:'benchmark-sealed-skill'}).ok);
       skills[side]=skill;
     }
     assert.ok(R.resolveRound(s,skills).ok);
     rounds++;
   }
   assert.equal(s.done,true);
   assert.equal(checksum(R.publicSnapshot(s)),game.finalSha256,s.gameId);
 }
 console.log('PASS portable replay',bundle.count,'games',rounds,'rounds');
 return;
}
const report=JSON.parse(fs.readFileSync(path.join(out,'report.json'))),plan=JSON.parse(fs.readFileSync(path.join(out,'plan.json')));
const source=fs.readFileSync(plan.snapshotPath);assert.equal(crypto.createHash('sha256').update(source).digest('hex'),plan.sourceSha256);
assert.equal(report.completedGames,plan.jobs.length*2);assert.equal(report.completedPairs,plan.jobs.length);
assert.deepEqual(report.pairs.map(p=>p.id).sort(),plan.jobs.map(p=>p.id).sort());
const records=[],archive=[];
const R=require(plan.snapshotPath),totals={};let games=0,rounds=0;
for(const pair of report.pairs)for(const ref of pair.games){
 const g=JSON.parse(fs.readFileSync(path.join(out,ref.file))),s=R.copyState(g.initial);let steps=0,skills={white:null,black:null};
 const sides={},turns=[];
 for(const side of R.SIDES){
   const level=g.levels[g.colorOf.A===side?'A':'B'];
   sides[side]={side,level,decisions:0,skips:0,withdrawals:0,multiKills:0,backToBack:0,
     activated:0,cancelled:0,spent:0};
 }
 const recent={};
 for(const a of g.actions){
  if(!R.weatherReady(s)){const who=color=>g.colorOf.A===color?'A':'B';assert.equal(R.setRoundWeather(s,{white:g.dice[who('white')][s.round-1],black:g.dice[who('black')][s.round-1]}).ok,true);}
  assert.equal(s.round,a.round);assert.equal(s.order[s.turnIndex],a.color);assert.equal(s.done,false);
  assert.equal(R.applyTurn(s,a.color,a.move,{actionId:`${s.round}-${a.color}-${++steps}`,commitment:'benchmark-sealed-skill'}).ok,true);
  skills[a.color]=a.skill;
  if(!a.forcedOpening){
   const t=totals[a.difficulty]||= {decisions:0,eligible:0,mistakes:0,recruits:{general:0,shield:0,spear:0},redeploys:0};
   t.decisions++;t.eligible+=+a.decision.eligible;t.mistakes+=+a.decision.mistake;
   if(a.move.kind==='deploy'){if(a.move.unitId!=null)t.redeploys++;else t.recruits[a.move.unitType]++;}
   const level=a.difficulty==='standard25'?R.aiLevelsFor({aiRevision:25}).standard:R.AI_LEVELS[a.difficulty];
   assert.equal(a.search.targetRounds,level.roundDepth);assert.ok(a.search.chosenDepth<=a.search.targetRounds);
   assert.equal(a.decision.mistakeRate,level.mistakeRate);
   const me=sides[a.color];
   me.decisions++;
   me.skips+=+(a.move.kind==='skip');
   me.withdrawals+=+(a.move.kind==='withdraw');
  }
  if(s.phase==='reveal'){
   assert.equal(R.resolveRound(s,skills).ok,true);skills={white:null,black:null};rounds++;
   const r=s.lastSettlement;
   const recorded=g.history[r.round-g.initial.round];
   const turn={};
   if(recorded.weather?.rolls)turn.dice=Object.fromEntries(R.SIDES.map(side=>[side,recorded.weather.rolls[side].faces]));
   for(const a of g.actions.slice(steps-2,steps))turn[a.color]=[a.move,a.skill];
   turns.push(turn);
   assert.deepEqual(r,recorded.settlement);
   for(const side of R.SIDES){
     const me=sides[side],kills=r.deaths.filter(u=>u.owner!==side);
     me.multiKills+=+(kills.length>1);
     const wounded=kills.some(u=>u.type!=='general'&&r.hp.find(h=>h.id===u.id).before<=5);
     if(!s.done&&recent[side]&&wounded)me.backToBack++;
     recent[side]=wounded;
     for(const skill of r.skills.filter(k=>k.side===side)){
       if(skill.status==='activated')me.activated++;else me.cancelled++;
       me.spent+=skill.cost;
     }
   }
  }
 }
 for(const side of R.SIDES){
   const me=sides[side],general=s.units.find(u=>u.type==='general'&&u.owner===side);
   me.general=general?general.alive?'alive':'dead':'absent';
   me.gap=s.morale[side]-s.morale[R.other(side)];
 }
 const end=Object.values(s.morale).includes(0)?'zero':Object.values(s.morale).includes(100)?'hundred':'limit';
 records.push({id:g.gameId,profile:g.initial.profile,contest:g.higher+'-'+g.lower,
   scenario:g.scenario,seed:g.seed,rounds:g.roundsPlayed,firstContact:g.firstContact,end,
   winner:g.winner,morale:s.morale,sides});
 archive.push({initial:g.initial,levels:g.levels,colorOf:g.colorOf,turns,finalSha256:checksum(g.finalState)});
 assert.deepEqual(R.publicSnapshot(s),g.finalState,'fixed-action replay must reproduce full final public state: '+g.gameId);games++;
}
assert.equal(new Set(records.map(r=>r.id)).size,games);
fs.writeFileSync(path.join(out,'replays.json.gz'),gzipSync(JSON.stringify({
 rulesVersion:R.CONFIG.networkVersion,sourceSha256:plan.sourceSha256,count:games,games:archive
}),{level:9}));
fs.writeFileSync(path.join(out,'metrics.json'),JSON.stringify(records,null,2));
const audit={level:'Fixed-intent replay of frozen engine simulation, not additional games/browser/human play',games,rounds,sourceSha256:plan.sourceSha256,totals};
fs.writeFileSync(path.join(out,'replay-audit.json'),JSON.stringify(audit,null,2));console.log(JSON.stringify(audit,null,2));
