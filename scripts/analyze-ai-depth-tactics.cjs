'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const R=require('../rules.js'),out=process.argv[2]||'/tmp/fangcun-ai-depth-tactics';fs.mkdirSync(out,{recursive:true});
// Historical v26 experiment. Keep both the AI and formation policy frozen.
const J=require('../campaign'),results=[];
const dice=require('../test/fixtures/formation-100-v0.1.20.json');
const gate=require('../test/fixtures/gate3-defense-v0.1.25.json');
function positionsFrom(line) {
 const state=R.createState({gameId:line.gameId,profile:line.profile});
 if(line===gate){
  const book=J.empty();book.seals.fill(1,0,2);book.trained=gate.trained;
  J.setup(state,book,3);
 }
 state.rulesVersion='fc-rules-8';state.aiRevision=26;delete state.linkAnchor;
 const positions=[];
 for(const row of line.rounds||line.rows){
  if(row.dice)assert.ok(R.setRoundWeather(state,row.dice).ok);
  const moves=row.moves||row;
  for(const side of state.order){
   if(side==='black'&&[1,2,3,4,6,8,10,12,15,16].includes(state.round)){
    positions.push({state:R.decisionSnapshot(state),archivePair:line.gameId,round:state.round});
   }
   assert.ok(R.applyTurn(state,side,moves[side].move,{actionId:side+state.round}).ok);
  }
  assert.ok(R.resolveRound(state,{white:moves.white.skill,black:moves.black.skill}).ok);
  assert.deepEqual([state.morale.white,state.morale.black],row.dice?row.morale:[row.morale.white,row.morale.black]);
 }
 return positions;
}
const baseline=require('../test/fixtures/ai-policy-v0.1.25.json');
const plan={positions:[...positionsFrom(dice),...positionsFrom(gate)]};
assert.equal(plan.positions.length,20);
for(const [index,position]of plan.positions.entries()){
 const s=position.state,before=JSON.stringify(s),levels={};
 for(const difficulty of Object.keys(R.AI_LEVELS)){const t=performance.now(),choice=R.chooseAiTurn(s,'black',()=>baseline.random,{difficulty});assert.equal(JSON.stringify(s),before);assert.equal(R.validateMove(s,'black',choice.move).ok,true);assert.equal(choice.decision.mistake,false);levels[difficulty]={choice,elapsedMs:performance.now()-t};}
 const [gameId,round,novice,advanced,,hard]=baseline.positions[index];
 assert.deepEqual([gameId,round],[position.archivePair,position.round]);
 for(const [d,expected] of Object.entries({advanced:novice,standard:advanced,hard})){
   const c=levels[d].choice;
   assert.deepEqual([c.move,c.skill,c.search.simulations],expected,d+' changed on '+gameId+' R'+round);
 }
 const ablations={};for(const difficulty of['standard','hard']){const shallow=R.chooseAiTurn(s,'black',()=>.99,{difficulty,roundDepth:1}),full=levels[difficulty].choice;ablations[difficulty]={oneRound:shallow,changed:JSON.stringify([shallow.move,shallow.skill])!==JSON.stringify([full.move,full.skill])};}
 results.push({index,archivePair:position.archivePair,round:position.round,levels,ablations});
}
const changed={};for(const [a,b]of[['novice','advanced'],['advanced','standard'],['standard','hard']])changed[a+'-'+b]=results.filter(r=>JSON.stringify([r.levels[a].choice.move,r.levels[a].choice.skill])!==JSON.stringify([r.levels[b].choice.move,r.levels[b].choice.skill])).length;
const mistakeRates={};for(const difficulty of Object.keys(R.AI_LEVELS)){const pool=[{move:{kind:'deploy',unitType:'shield',x:0,y:0},skill:null,value:20,immediateRank:0,outcomeRank:0},{move:{kind:'deploy',unitType:'spear',x:1,y:0},skill:null,value:10,immediateRank:0,outcomeRank:0}],random=R.aiRandom({gameId:'frequency',round:1,revision:0},'black');let mistakes=0;for(let i=0;i<10000;i++)mistakes+=R.pickAiChoice(pool,random,{difficulty,aiRevision:26}).decision.mistake?1:0;mistakeRates[difficulty]={eligibleSamples:10000,mistakes,rate:mistakes/10000};}
const report={kind:'20 fc-rules-8 public positions from v0.1.20 weather and v0.1.25 campaign records, not new games; no hidden skills supplied',sourceSha256:crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'../rules.js'))).digest('hex'),positions:results.length,changed,depthAblations:Object.fromEntries(['standard','hard'].map(d=>[d,results.filter(r=>r.ablations[d].changed).length])),mistakeRates,results};fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({positions:report.positions,changed,depthAblations:report.depthAblations,mistakeRates}));
