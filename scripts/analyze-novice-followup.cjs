'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]||'/tmp/fangcun-novice-study'),mode=process.argv[3]||'prepare';
const sha=x=>crypto.createHash('sha256').update(x).digest('hex');
const source=()=>fs.readFileSync(path.join(root,'rules.js'),'utf8');
const archive=()=>fs.readFileSync(path.join(root,'test/fixtures/v0.1.16-browser-games.json.gz'));
function load(text){const context={module:{exports:{}},console};vm.runInNewContext(text,context);return context.module.exports;}
function studySource(text){return text.replace('    CONFIG, PROFILES, AI_STYLES, AI_LEVELS, SIDES,','    _studyRankedMoves:rankedMoves, CONFIG, PROFILES, AI_STYLES, AI_LEVELS, SIDES,');}
function candidate(text){const marker='value:scorePosition(outcome,side)});';assert.equal(text.split(marker).length,2);
 const helper=`function weakChasePenalty(before,after,side){if(after.done)return 0;const ids=new Set(before.units.filter(u=>onBoard(u)&&u.owner!==side&&u.enteredRound<before.round&&u.hp<=4).map(u=>u.id));const fallen=new Set((after.lastSettlement?.deaths||[]).filter(u=>ids.has(u.id)).map(u=>u.id));const hit=new Set((after.lastSettlement?.visual?.attacks||[]).filter(([a,b,n])=>n>0&&fallen.has(b)&&unitById(after,a)?.owner===side).map(e=>e[1]));return Math.max(0,hit.size-1)*20;}\n  `;
 return text.replace('  function chooseAiTurn(',helper+'function chooseAiTurn(').replace(marker,"value:scorePosition(outcome,side)-(difficulty==='novice'?weakChasePenalty(state,outcome,side):0)});");
}
function weak(R,s){return s.units.filter(u=>R.onBoard(u)&&u.owner==='white'&&u.enteredRound<s.round&&u.hp<=4).map(u=>u.id);}
function collect(R){const groups=[];for(const game of JSON.parse(zlib.gunzipSync(archive())).games.filter(g=>g.profile==='TianShi-D5')){
 const old=game.state,s=R.createState({mode:'online',profile:game.profile,gameId:old.gameId}),positions=[];
 for(const r of old.roundHistory){R.setRoundWeather(s,{white:r.weather.rolls.white.faces,black:r.weather.rolls.black.faces},{proof:r.weather.proof});
  for(const side of s.order){if(side==='black'&&s.round<24&&weak(R,s).length>=2)positions.push({archivePair:game.pair,round:s.round,side:'black',state:R.publicSnapshot(s)});assert.equal(R.applyTurn(s,side,r.moves[side],{actionId:`replay-${r.round}-${side}`,commitment:'recorded-public'}).ok,true);}
  const intents={};for(const k of r.skills.filter(k=>k.status==='activated')){const actor=s.units.find(u=>R.onBoard(u)&&R.coord(u)===k.actor);intents[k.side]={skill:k.skill,actorId:actor.id};if(k.target)intents[k.side].targetId=s.units.find(u=>R.onBoard(u)&&R.coord(u)===k.target).id;}
  assert.equal(R.resolveRound(s,intents).ok,true);assert.equal(JSON.stringify(s.morale),JSON.stringify({white:r.morale.white.final,black:r.morale.black.final}));
 }
 groups.push(positions);
 }
 const selected=[];for(let i=0;selected.length<20&&groups.some(g=>g[i]);i++)for(const g of groups){if(g[i])selected.push(g[i]);if(selected.length===20)break;}return{selected,available:groups.map(g=>g.length)};
}
function runBranch(R,s,turn){const q=R.projectMove(s,'black',turn.move);if(q.phase!=='reveal'){const side=q.order[q.turnIndex];assert.equal(R.applyTurn(q,side,{kind:'skip'},{actionId:'fixed-response',commitment:'no-skill-test'}).ok,true);}assert.equal(R.resolveRound(q,{black:turn.skill,white:null}).ok,true);
 const ids=new Set(weak(R,s)),deaths=q.lastSettlement.deaths;
 return{move:turn.move,skill:turn.skill,value:turn.value,outcomeRank:turn.outcomeRank,search:turn.search,weakKills:deaths.filter(u=>ids.has(u.id)&&u.owner==='white').length,ownDeaths:deaths.filter(u=>u.owner==='black').length,morale:q.morale,result:q.result,settlement:q.lastSettlement};}
function openingAudit(R){const result=[],openings=[['shield',3,3],['shield',2,2],['spear',3,3],['general',3,2],['shield',2,4]],dice=[[[3,4],[3,4]],[[6,6],[1,1]],[[1,1],[6,6]]];
 for(const[type,x,y]of openings)for(const faces of dice){const s=R.createState({profile:'TianShi-D5',mode:'online',gameId:'opening-study'});R.setRoundWeather(s,{white:faces[0],black:faces[1]});R.applyTurn(s,'white',{kind:'deploy',unitType:type,x,y},{actionId:'public-opening',commitment:'sealed'});
  const scores={};for(const m of R.listLegalMoves(s,'black').filter(m=>m.kind==='deploy')){const value=R.scorePosition(R.projectMove(s,'black',m),'black')-R.scorePosition(s,'black');scores[m.unitType]=Math.max(scores[m.unitType]??-Infinity,value);}
  const levels={};for(const difficulty of Object.keys(R.AI_LEVELS)){const level=R.AI_LEVELS[difficulty],style={...R.AI_STYLES.balanced,...level.style};levels[difficulty]={candidateTypes:[...new Set(R._studyRankedMoves(s,'black',level.moveLimit,style).filter(m=>m.kind==='deploy').map(m=>m.unitType))],choice:R.chooseAiTurn(s,'black',()=>.37,{difficulty})};}
  result.push({opening:{type,x,y},faces,projectedScoreGains:scores,levels});
 }return result;
}
function prepare(){fs.mkdirSync(out,{recursive:true});assert.ok(!fs.existsSync(path.join(out,'plan.json')),'use a new output directory');const text=source(),R=load(studySource(text)),pool=collect(R),plan={id:'novice-weak-chase-v1',kind:'20 fixed public positions, NOT new games or browser play',rulesSha256:sha(text),archiveSha256:sha(archive()),scriptSha256:sha(fs.readFileSync(__filename)),preregistrationSha256:sha(fs.readFileSync(path.join(root,'docs/NOVICE_BEHAVIOR_STUDY.md'))),candidateWeight:20,maxWeakHp:4,availableByGame:pool.available,positions:pool.selected};
 fs.writeFileSync(path.join(out,'baseline.cjs'),text);fs.writeFileSync(path.join(out,'candidate.cjs'),candidate(text));fs.writeFileSync(path.join(out,'plan.json'),JSON.stringify(plan,null,2));console.log(JSON.stringify({prepared:out,selected:plan.positions.length,available:plan.availableByGame}));}
function run(){const plan=JSON.parse(fs.readFileSync(path.join(out,'plan.json')));assert.ok(!fs.existsSync(path.join(out,'report.json')),'do not overwrite a completed study');assert.equal(sha(source()),plan.rulesSha256);assert.equal(sha(archive()),plan.archiveSha256);assert.equal(sha(fs.readFileSync(__filename)),plan.scriptSha256);assert.equal(sha(fs.readFileSync(path.join(root,'docs/NOVICE_BEHAVIOR_STUDY.md'))),plan.preregistrationSha256);
 const base=fs.readFileSync(path.join(out,'baseline.cjs'),'utf8');assert.equal(sha(base),plan.rulesSha256);const modified=fs.readFileSync(path.join(out,'candidate.cjs'),'utf8');assert.equal(modified,candidate(base));const R=load(studySource(base)),C=load(modified),results=[];
 for(const [i,p]of plan.positions.entries()){const before=JSON.stringify(p.state),old=R.chooseAiTurn(p.state,'black',()=>.37,{difficulty:'novice'}),next=C.chooseAiTurn(p.state,'black',()=>.37,{difficulty:'novice'});assert.equal(JSON.stringify(p.state),before);const a=runBranch(R,p.state,old),b=runBranch(C,p.state,next),changed=JSON.stringify([a.move,a.skill])!==JSON.stringify([b.move,b.skill]);results.push({index:i,archivePair:p.archivePair,round:p.round,changed,baseline:a,candidate:b});}
 let otherLevelsUnchanged=true;for(const i of[0,5,10,15].filter(i=>plan.positions[i]))for(const difficulty of['advanced','standard','hard']){const s=plan.positions[i].state,a=R.chooseAiTurn(s,'black',()=>.37,{difficulty}),b=C.chooseAiTurn(s,'black',()=>.37,{difficulty});if(JSON.stringify(a)!==JSON.stringify(b))otherLevelsUnchanged=false;}assert.equal(otherLevelsUnchanged,true);
 const helpful=results.filter(r=>r.changed&&r.candidate.weakKills<r.baseline.weakKills),extraLosses=results.filter(r=>r.candidate.ownDeaths>r.baseline.ownDeaths),rank=q=>q.result?(q.result.winner==='black'?1:q.result.winner==='white'?-1:0):0,downgrades=results.filter(r=>r.baseline.result?.winner==='black'&&rank(r.candidate)<1);
 const audit=openingAudit(R),summary={positions:results.length,changed:results.filter(r=>r.changed).length,lessWeakChase:helpful.length,extraOwnLossCases:extraLosses.length,officialWinDowngrades:downgrades.length,otherLevelsUnchanged,recommendForHumanComparison:results.length===20&&helpful.length>=5&&!extraLosses.length&&!downgrades.length};
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({id:plan.id,level:plan.kind,sourceSha256:plan.rulesSha256,summary,results,openingAudit:audit},null,2));console.log(JSON.stringify(summary));}
if(mode==='prepare')prepare();else if(mode==='run')run();else throw Error('prepare or run required');
