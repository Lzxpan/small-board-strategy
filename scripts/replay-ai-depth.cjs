'use strict';
// Audit the frozen paired engine run. Never opens a browser or relay.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const out=path.resolve(process.argv[2]||'/tmp/ai-depth-pairs');
const report=JSON.parse(fs.readFileSync(path.join(out,'report.json'))),plan=JSON.parse(fs.readFileSync(path.join(out,'plan.json')));
const source=fs.readFileSync(plan.snapshotPath);assert.equal(crypto.createHash('sha256').update(source).digest('hex'),plan.sourceSha256);
assert.equal(report.completedGames,120);assert.equal(report.completedPairs,60);
const R=require(plan.snapshotPath),totals={};let games=0,rounds=0;
for(const pair of report.pairs)for(const ref of pair.games){
 const g=JSON.parse(fs.readFileSync(path.join(out,ref.file))),s=R.copyState(g.initial);let steps=0,skills={white:null,black:null};
 for(const a of g.actions){
  if(!R.weatherReady(s)){const who=color=>g.colorOf.A===color?'A':'B';assert.equal(R.setRoundWeather(s,{white:g.dice[who('white')][s.round-1],black:g.dice[who('black')][s.round-1]}).ok,true);}
  assert.equal(s.round,a.round);assert.equal(s.order[s.turnIndex],a.color);assert.equal(s.done,false);
  assert.equal(R.applyTurn(s,a.color,a.move,{actionId:`${s.round}-${a.color}-${++steps}`,commitment:'benchmark-sealed-skill'}).ok,true);
  skills[a.color]=a.skill;
  if(!a.forcedOpening){
   const t=totals[a.difficulty]||= {decisions:0,eligible:0,mistakes:0,recruits:{general:0,shield:0,spear:0},redeploys:0};
   t.decisions++;t.eligible+=+a.decision.eligible;t.mistakes+=+a.decision.mistake;
   if(a.move.kind==='deploy'){if(a.move.unitId!=null)t.redeploys++;else t.recruits[a.move.unitType]++;}
   assert.equal(a.search.targetRounds,R.AI_LEVELS[a.difficulty].roundDepth);assert.ok(a.search.chosenDepth<=a.search.targetRounds);
   assert.equal(a.decision.mistakeRate,R.AI_LEVELS[a.difficulty].mistakeRate);
  }
  if(s.phase==='reveal'){assert.equal(R.resolveRound(s,skills).ok,true);skills={white:null,black:null};rounds++;}
 }
 assert.deepEqual(R.publicSnapshot(s),g.finalState,'fixed-action replay must reproduce full final public state: '+g.gameId);games++;
}
const audit={level:'Fixed-intent replay of frozen engine simulation, not additional games/browser/human play',games,rounds,sourceSha256:plan.sourceSha256,totals};
fs.writeFileSync(path.join(out,'replay-audit.json'),JSON.stringify(audit,null,2));console.log(JSON.stringify(audit,null,2));
