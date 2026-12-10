'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),R=require('../rules.js');
const root=process.argv[2]||'/workspace/fangcun-rework-qa/south-wall-optimized';const report=JSON.parse(fs.readFileSync(path.join(root,'report.json')));let rounds=0,maxBytesWithProofs=0;
for(const summary of report.games){const g=JSON.parse(fs.readFileSync(path.join(root,`${summary.seed}-${summary.wallSide}-${summary.variant}.json`))),s=R.createState({mode:'online',gameId:`wall-${g.seed}-${g.wallSide}`,profile:'TianShi-D5'}),opponent=R.other(g.wallSide);
 for(let i=0;i<g.turns.length;i+=2){const round=s.round;R.setRoundWeather(s,{[g.wallSide]:g.dice[round-1].wall,[opponent]:g.dice[round-1].AI});const intents={};for(const t of g.turns.slice(i,i+2)){assert.equal(R.applyTurn(s,t.side,t.move,{actionId:`${round}-${t.side}`,commitment:'isolated'}).ok,true);intents[t.side]=t.skill;}assert.equal(R.resolveRound(s,intents).ok,true);assert.deepEqual(s.roundHistory.at(-1),g.history.find(r=>r.round===round));rounds++;
  const pub=R.publicSnapshot(s),proof={commits:{white:'0'.repeat(64),black:'0'.repeat(64)},reveals:{white:'0'.repeat(64),black:'0'.repeat(64)}};for(const w of [...pub.roundHistory.map(r=>r.weather),pub.weather,pub.lastSettlement?.weather].filter(Boolean))if(w.status==='ready'&&!w.proof)w.proof=proof;
  const bytes=Buffer.byteLength(JSON.stringify(pub));maxBytesWithProofs=Math.max(maxBytesWithProofs,bytes);assert.ok(bytes<131072,'history with normal-sized public dice proofs must fit existing relay cap');
 }assert.deepEqual(s.morale,g.morale);assert.equal(s.result.winner,g.winner);
}
console.log(JSON.stringify({passed:true,games:report.games.length,rounds,maxEstimatedBytesWith64HexProofs:maxBytesWithProofs,transportLimitBytes:131072,kind:'Fixed-intent replay and synthetic proof-size estimate; not another 40 played games or live network throughput'}));
