'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),R=require('../rules.js');
test('difficulty contract separates practice from the three competitive search budgets',()=>{
 assert.deepEqual(Object.values(R.AI_LEVELS).map(x=>x.roundDepth),[1,1,2,4]);
 assert.deepEqual(Object.values(R.AI_LEVELS).map(x=>x.mistakeRate),[.75,.50,.15,0]);
});
test('every opening level retains general, shield and spear before deep search',()=>{
 const s=R.createState({mode:'online',gameId:'opening-coverage'});R.applyTurn(s,'white',{kind:'deploy',unitType:'shield',x:3,y:3},{actionId:'white',commitment:'sealed'});
 for(const difficulty of Object.keys(R.AI_LEVELS)){const before=JSON.stringify(s),a=R.chooseAiTurn(s,'black',()=>.99,{difficulty});assert.deepEqual([...a.search.rootTypes].sort(),['general','shield','spear']);assert.equal(JSON.stringify(s),before);}
});
test('public game/round seed reproduces selection without reading hidden or future data',()=>{
 const a=R.createState({gameId:'seeded-ai',round:6});assert.equal(typeof R.aiRandom,'function');const first=R.aiRandom(a,'black'),second=R.aiRandom({...a,roundSecrets:'must-not-read',futureWeather:'must-not-read'},'black');assert.deepEqual(Array.from({length:10},()=>first()),Array.from({length:10},()=>second()));
 const replay=R.aiRandom(a,'black'),third=R.aiRandom({...a,gameId:'different'},'black');assert.notDeepEqual(Array.from({length:5},()=>replay()),Array.from({length:5},()=>third()));
});
test('error sampling picks an actual inferior legal candidate, never an avoidable immediate loss',()=>{
 assert.equal(typeof R.pickAiChoice,'function');
 const candidates=[{move:{kind:'deploy',unitType:'shield',x:0,y:0},skill:null,value:20,immediateRank:0,outcomeRank:0},{move:{kind:'deploy',unitType:'spear',x:1,y:0},skill:null,value:10,immediateRank:0,outcomeRank:0},{move:{kind:'skip'},skill:null,value:-100000,immediateRank:-1,outcomeRank:-1}];
 for(const difficulty of ['novice','advanced','standard']){const a=R.pickAiChoice(candidates,()=>0,{difficulty});assert.equal(a.value,10);assert.equal(a.decision.mistake,true);const b=R.pickAiChoice(candidates,()=>.99,{difficulty});assert.equal(b.value,20);assert.equal(b.decision.mistake,false);}
 assert.equal(R.pickAiChoice(candidates,()=>0,{difficulty:'hard'}).value,20);
});
test('depth changes real continuations, and deeper counterplay still protects the general now',()=>{
 const s=R.createState({gameId:'depth-ablation'});
 for(const [side,x]of[['white',0],['black',1]])assert.equal(R.applyTurn(s,side,{kind:'deploy',unitType:'general',x,y:0},{actionId:side}).ok,true);
 R.resolveRound(s);const before=JSON.stringify(s),shallow=R.chooseAiTurn(s,'black',()=>.5,{roundDepth:1}),deep=R.chooseAiTurn(s,'black',()=>.5,{roundDepth:3});
 assert.equal(shallow.search.chosenDepth,1);assert.equal(deep.search.maxDepthReached,3);assert.ok(deep.search.forecastNodes>0);assert.notDeepEqual(shallow.move,deep.move,'the horizon must change a real tactical decision');
 const p=R.projectMove(s,'black',deep.move);for(const reply of R.listLegalMoves(p,'white')){const q=R.projectMove(p,'white',reply);for(const skill of R.listSkillChoices(q,'white')){const a=R.copyState(q);R.resolveRound(a,{black:deep.skill,white:skill});assert.equal(R.generalOf(a,'black').alive,true);}}
 assert.equal(JSON.stringify(s),before);
});
test('lower-level nominal mistake rates are reproducible on eligible decisions',()=>{
 const choices=[{move:{kind:'deploy',unitType:'shield',x:0,y:0},skill:null,value:20,immediateRank:0,outcomeRank:0},{move:{kind:'deploy',unitType:'spear',x:1,y:0},skill:null,value:10,immediateRank:0,outcomeRank:0}];
 for(const[difficulty,p]of[['novice',.75],['advanced',.50],['standard',.15],['hard',0]]){const rng=R.aiRandom({gameId:'frequency',round:1,revision:0},'black');let n=0;for(let i=0;i<10000;i++)n+=R.pickAiChoice(choices,rng,{difficulty}).decision.mistake?1:0;assert.ok(Math.abs(n/10000-p)<.02,`${difficulty}: ${n}/10000`);}
 for(const[difficulty,p]of[['novice',.75],['advanced',.50],['standard',.15]]){
  let n=0;for(let i=0;i<10000;i++){
   const rng=R.aiRandom({gameId:'decision-'+i,rulesVersion:R.CONFIG.networkVersion,profile:'TianShi-D5',round:i%24+1,revision:i%48},'black');
   n+=+R.pickAiChoice(choices,rng,{difficulty}).decision.mistake;
  }
  assert.ok(Math.abs(n/10000-p)<.02,`${difficulty} per-decision reseed: ${n}/10000`);
 }
});
test('random mistakes never choose a known immediate morale-zero loss when a safe hand exists',()=>{
 const s=R.createState({gameId:'low-morale-error-guard',round:6,first:'white',morale:{white:50,black:8}});
 R.addUnit(s,'white','shield',3,3);R.addUnit(s,'white','spear',2,4);R.addUnit(s,'black','spear',3,4,{hp:5});R.addUnit(s,'black','general',6,6);
 R.applyTurn(s,'white',{kind:'skip'},{actionId:'white-fixed'});
 for(const difficulty of Object.keys(R.AI_LEVELS))for(const sample of[0,.99]){const t=R.chooseAiTurn(s,'black',()=>sample,{difficulty});const after=R.projectMove(s,'black',t.move);assert.equal(R.resolveRound(after,{black:t.skill,white:null}).ok,true);assert.ok(after.morale.black>0,`${difficulty}: ${JSON.stringify(t)}`);}
});
test('all four real choosers preserve official last-round victory with or without a necessary guard',()=>{
 for(const [hp,whiteMorale,needsGuard]of [[14,40,false],[11,36,true]]){
  const s=R.createState({round:24,first:'white',morale:{white:whiteMorale,black:41},gameId:'all-levels-terminal'});
  for(let y=0;y<7;y++)for(let x=0;x<7;x++)R.addUnit(s,x===3&&y===3?'black':'white','shield',x,y,{hp:x===3&&y===3?hp:14,scoredBy:{white:true,black:true},enteredRound:x===3&&y===3?0:24});
  R.applyTurn(s,'white',{kind:'skip'},{actionId:'white'});
  for(const difficulty of Object.keys(R.AI_LEVELS)){
   const choice=R.chooseAiTurn(s,'black',()=>0,{difficulty});const q=R.projectMove(s,'black',choice.move);
   R.resolveRound(q,{black:choice.skill,white:null});assert.equal(q.result.winner,'black');assert.equal(choice.skill?.skill==='guard',needsGuard);assert.equal(choice.decision.mistake,false);assert.equal(choice.search.chosenDepth,1);
  }
 }
});

test('practice sees only current placements, including the opponent move when acting second',()=>{
 for(const first of ['black','white']){
  const s=R.createState({gameId:'practice',round:7,first});
  R.addUnit(s,'white','shield',3,3);
  R.addUnit(s,'black','spear',3,4);
  if(first==='white')assert.ok(R.applyTurn(s,'white',{kind:'deploy',unitType:'spear',x:2,y:4},{actionId:'visible'}).ok);
  const pick=R.chooseAiTurn(s,'black',()=>.99,{difficulty:'novice'});
  assert.equal(pick.coverage,'current-board');
  assert.equal(pick.search.simulations,pick.search.choices);
  assert.equal(pick.search.forecastNodes,0);
  const branch=R.projectMove(s,'black',pick.move);
  if(first==='black')assert.ok(R.applyTurn(branch,'white',{kind:'skip'},{actionId:'none'}).ok);
  assert.ok(R.resolveRound(branch,{black:pick.skill}).ok);
 }
});
test('solo policy persists only in the decision copy, and old and new names map to the same search',()=>{
 const s=R.createState({gameId:'switch-policy',round:3,first:'black'});
 R.addUnit(s,'white','general',2,3);R.addUnit(s,'black','shield',3,3);
 assert.equal(s.aiRevision,27);
 assert.equal(R.decisionSnapshot(s).aiRevision,27);
 assert.ok(!('aiRevision' in R.publicSnapshot(s)));
 assert.ok(!('aiRevision' in R.createState({mode:'online'})));
 for(const [level,old] of [['advanced','novice'],['standard','advanced'],['hard','hard']]){
   for(const roll of [0,.99]){
     const a=R.chooseAiTurn(R.decisionSnapshot({...s,aiRevision:26}),'black',()=>roll,{difficulty:level});
     const b=R.chooseAiTurn(R.decisionSnapshot({...s,aiRevision:25}),'black',()=>roll,{difficulty:old});
     assert.deepEqual({...a,difficulty:old},b);
   }
 }
});
test('practice mistake range is inclusive and rejects a known sacrifice or lower outcome class',()=>{
 const candidates=[0,1,2,60,61].map(gap=>({move:{kind:'deploy',unitType:'shield',x:0,y:0},value:60-gap,outcomeRank:0}));
 candidates.push({...candidates[2],outcomeRank:-1},{...candidates[2],_sacrifice:true});
 for(const roll of [0,.74,.75]){
   const choice=R.pickAiChoice(candidates,()=>roll,{difficulty:'novice'});
   assert.equal(choice.decision.alternativeCount,2);
   assert.equal(choice.decision.scoreGap,roll===0?2:roll===.74?60:0);
   assert.ok(!('_sacrifice' in choice));
 }
});
