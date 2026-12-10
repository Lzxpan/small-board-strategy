'use strict';

// Offline, single-process, preregistered one-round diagnostics. Never writes
// production rules/profiles or contacts a room, relay, browser or opponent.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const TABLES = {
  O: [-3,-2,-1,0,0,0,0,1,2,3,4],
  C: [-2,-2,-1,0,0,0,0,1,2,2,2],
  M: [-2,-2,0,0,0,0,0,1,2,2,2],
};
const AI_OPTIONS = { difficulty:'standard', style:'balanced', moveLimit:7, replyLimit:4, skillLimit:4, replySkillLimit:3 };
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
const clone = value => JSON.parse(JSON.stringify(value));
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));
function writeJson(file, value) { fs.mkdirSync(path.dirname(file), {recursive:true}); fs.writeFileSync(file, json(value)); }
function seeded(seed) { let value=seed>>>0; return () => {value=(Math.imul(value,1664525)+1013904223)>>>0; return value/4294967296;}; }
function facesFor(total) { for(let a=1;a<=6;a++) for(let b=1;b<=6;b++) if(a+b===total)return[a,b]; throw new Error('Invalid total'); }
function moveFrom(spec) {
  const move = clone(spec);
  if(move.at) { move.x=move.at.charCodeAt(0)-65; move.y=Number(move.at.slice(1))-1; delete move.at; }
  return move;
}

function register(directory) {
  fs.mkdirSync(directory,{recursive:true});
  assert.equal(fs.existsSync(path.join(directory,'plan.json')),false,'Existing preregistration must not be overwritten; choose another output directory.');
  const inputs = {
    'rules.source.js':path.join(root,'rules.js'),
    'positions.json':path.join(root,'test/fixtures/weather-study-positions.json'),
    'preregistered.md':path.join(root,'docs/WEATHER_EXPERIMENT_PREREGISTERED.md'),
    'analyzer.cjs':__filename,
  };
  const hashes={};
  for(const [name,file] of Object.entries(inputs)) { const data=fs.readFileSync(file); fs.writeFileSync(path.join(directory,name),data); hashes[name]=sha(data); }
  const fixture=readJson(path.join(directory,'positions.json'));
  assert.ok(fixture.positions.length>=12);
  assert.ok(fixture.positions.every(p=>p.branches.length===2));
  const plan={schemaVersion:1,registeredAtUtc:new Date().toISOString(),status:'PREREGISTERED; no results calculated',
    evidenceLevel:'Engine-only fixed-public-reply diagnostics; not browser games, humans, global balance or retention',
    sourceHashes:hashes,tables:TABLES,rawSamples:fixture.samples,positionIds:fixture.positions.map(p=>p.id),
    ai:{options:AI_OPTIONS,seed:20261210,version:'Exact frozen rules.source.js SHA-256; same budget/algorithm for all tables'},
    unknownOpponentSkill:null,workers:0,processes:1,
    noSolution:'All legal own moves and post-own-move skills; no action preserves designated old unit alive with HP>0 (reserve counts) AND avoids official defeat this round, against the one fixed public reply only.',
    reversal:'For two registered branches, lexicographic [official outcome win=1, unresolved/draw=0, loss=-1; goal alive=1/0] has strict opposite signs across registered raw samples. Ties are not reversals.',
    gates:{conditionalNoSolutionReductionAtLeast:0.25,usefulReversalRetentionAtLeast:0.8,zeroDenominator:'NOT APPLICABLE; never automatic pass',globalExchangedDiceSequences:'NOT VERIFIED',humanReplayIntent:'NOT VERIFIED',adoption:'NOT RECOMMENDED until all required gates and later evidence pass'},
  };
  const bytes=json(plan); fs.writeFileSync(path.join(directory,'plan.json'),bytes);fs.writeFileSync(path.join(directory,'plan.sha256'),sha(bytes)+'\n');
  console.log(json({registered:true,planSha256:sha(bytes),directory,positions:fixture.positions.length,resultsCalculated:false}));
}

function verifyInputs(directory) {
  const bytes=fs.readFileSync(path.join(directory,'plan.json'));
  assert.equal(sha(bytes),fs.readFileSync(path.join(directory,'plan.sha256'),'utf8').trim(),'Preregistered plan changed');
  const plan=JSON.parse(bytes);
  for(const [name,hash] of Object.entries(plan.sourceHashes)) assert.equal(sha(fs.readFileSync(path.join(directory,name))),hash,`${name} differs from preregistration`);
  assert.deepEqual(plan.tables,TABLES,'Executed tables must equal registered tables');
  return plan;
}

function loadRules(source, values) {
  const pattern=/modifiers:\s*\{\s*2:-3,\s*3:-2,\s*4:-1,\s*5:0,\s*6:0,\s*7:0,\s*8:0,\s*9:1,\s*10:2,\s*11:3,\s*12:4\s*\}/g;
  assert.equal([...source.matchAll(pattern)].length,1,'Expected exactly one centralized production dice table');
  const replacement='modifiers: { '+values.map((n,i)=>`${i+2}:${n}`).join(', ')+' }';
  const modified=source.replace(pattern,replacement);
  // Only this one centralized table may differ; no public profile is added.
  const math=Object.create(Math);math.random=seeded(20261210);
  const context=vm.createContext({module:{exports:{}},Math:math,console:{log(){},warn(){},error(){}}});
  new vm.Script(modified,{filename:'offline-weather-rules.js'}).runInContext(context,{timeout:1500});
  return {R:context.module.exports,resetRandom:()=>{math.random=seeded(20261210);},modifiedSha256:sha(modified)};
}

function makeState(R, position, sample) {
  let state;
  if(position.publicStart) state=R.copyState(position.publicStart);
  else {
    state=R.createState({profile:'TianShi-D5',round:position.round,first:position.first,morale:position.morale});
    for(const spec of position.units) {
      const {id,owner,type,at,hp,...options}=spec;
      R.addUnit(state,owner,type,at?at.charCodeAt(0)-65:-1,at?Number(at.slice(1))-1:-1,{...options,id,hp});
    }
  }
  state.gameId=`weather-study-${position.id}`;
  state.rulesVersion=R.CONFIG.networkVersion;state.matchMode='vs-ai';state.profile='TianShi-D5';
  state.roundHistory=[];state.lastSettlement=null;state.log=[];state.roundStart=null;
  state.weather={round:state.round,status:'ready',proof:null,rolls:{}};
  for(const side of ['white','black']) {
    const faces=facesFor(sample[`${side}Total`]),total=faces[0]+faces[1];
    state.weather.rolls[side]={faces,total,modifier:R.diceModifier(total),id:`${state.gameId}:r${state.round}:${side}`};
  }
  assert.equal(R.validateWeather(state),true,`${position.id} weather`);
  assert.equal(state.order[state.turnIndex],position.actor,`${position.id} current actor`);
  const goal=R.unitById(state,position.goalId);
  assert.ok(goal&&goal.owner===position.actor&&goal.alive&&goal.enteredRound<state.round,'Goal must be a designated old friendly unit');
  return state;
}

function prepareOwn(R, initial, position, intent, actionId) {
  const state=R.copyState(initial),move=moveFrom(intent.move);
  const accepted=R.applyTurn(state,position.actor,move,{actionId,commitment:'offline-public-study'});
  assert.equal(accepted.ok,true,`${position.id}: ${JSON.stringify(move)} ${accepted.reason||''}`);
  if(intent.skill) assert.equal(R.canUseSkill(state,position.actor,intent.skill),true,`${position.id} registered skill must be legal`);
  return state;
}
function finish(R, afterOwn, position, skill, actionId) {
  const state=R.copyState(afterOwn),enemy=R.other(position.actor);
  if(state.phase!=='reveal') {
    assert.equal(position.opponent.alreadyConfirmed,undefined);
    const accepted=R.applyTurn(state,enemy,moveFrom(position.opponent.move),{actionId,commitment:'fixed-public-reply'});
    assert.equal(accepted.ok,true,`${position.id} fixed opponent ${accepted.reason||''}`);
  }
  assert.equal(position.opponent.skill,null,'Unknown actual opposing skill must stay null');
  const outcome=R.resolveRound(state,{[position.actor]:skill||null,[enemy]:null});
  assert.equal(outcome.ok,true,`${position.id} settlement: ${outcome.reason||''}`);
  const goal=R.unitById(state,position.goalId),grade=state.done?(state.result.winner===position.actor?1:state.result.winner===enemy?-1:0):0;
  const metrics={officialGrade:grade,goalAlive:!!(goal?.alive&&goal.hp>0),goalInReserve:!!goal?.inReserve,goalHp:goal?.hp||0,
    viable:!!(goal?.alive&&goal.hp>0)&&grade!==-1,done:state.done,result:state.result,morale:clone(state.morale),
    goalId:position.goalId,moraleLedger:clone(state.lastSettlement.morale),deaths:clone(state.lastSettlement.deaths),surrounds:clone(state.lastSettlement.surrounds),skills:clone(state.lastSettlement.skills)};
  return {state,metrics};
}
const rankCompare=(a,b)=>Math.sign(a.officialGrade-b.officialGrade)||Math.sign(Number(a.goalAlive)-Number(b.goalAlive));

function mathematics() {
  const single={},joint=[];
  for(const [name,table] of Object.entries(TABLES)) {
    let sum=0,squaredSum=0,zeros=0;const counts={};
    for(let a=1;a<=6;a++)for(let b=1;b<=6;b++) {const value=table[a+b-2];sum+=value;squaredSum+=value*value;zeros+=value===0;counts[value]=(counts[value]||0)+1;}
    single[name]={outcomes:36,sum,squaredSum,mean:sum/36,variance:squaredSum/36-(sum/36)**2,zeroCount:zeros,zeroProbability:zeros/36,modifierCounts:counts,absoluteGapAtLeast3Count:0,whiteMinusBlackAtLeast3Count:0};
  }
  for(let a=1;a<=6;a++)for(let b=1;b<=6;b++)for(let c=1;c<=6;c++)for(let d=1;d<=6;d++) {
    const row={whiteFaces:[a,b],blackFaces:[c,d],whiteTotal:a+b,blackTotal:c+d,tables:{}};
    for(const [name,table] of Object.entries(TABLES)) {const white=table[a+b-2],black=table[c+d-2],difference=white-black;row.tables[name]={white,black,difference};single[name].absoluteGapAtLeast3Count+=Math.abs(difference)>=3;single[name].whiteMinusBlackAtLeast3Count+=difference>=3;}
    joint.push(row);
  }
  for(const row of Object.values(single)) {row.absoluteGapAtLeast3Probability=row.absoluteGapAtLeast3Count/1296;row.whiteMinusBlackAtLeast3Probability=row.whiteMinusBlackAtLeast3Count/1296;}
  assert.equal(joint.length,1296);assert.equal(single.O.sum,10);assert.equal(single.C.sum,7);assert.equal(single.M.sum,10);
  assert.equal(single.O.zeroCount,20);assert.equal(single.M.zeroCount,23);
  return {single,joint};
}

function summaryMarkdown(summary) {
  const n=value=>typeof value==='number'?value.toFixed(4):String(value);
  const rows=Object.entries(summary.math).map(([name,s])=>`|${name}|${n(s.mean)}|${n(s.variance)}|${n(s.zeroProbability)}|${s.absoluteGapAtLeast3Count}/1296 (${n(s.absoluteGapAtLeast3Probability)})|`).join('\n');
  const comparisons=Object.entries(summary.tables).map(([name,s])=>`|${name}|${s.samples}|${s.noSolutionSamples}|${s.usefulReversalPositions.length? s.usefulReversalPositions.join(', '):'0'}|${s.aiChangedFromO}|`).join('\n');
  return `# 天時骰表獨立診斷結果\n\n證據層級：封存引擎、固定公開對手的一輪分析。不是瀏覽器實玩、真人、完整局或留存測試。\n\n預註冊 SHA-256：\`${summary.planSha256}\`。規則來源：\`${summary.rulesSourceSha256}\`。\n\n## 精確骰子數學\n\n兩方各自兩顆骰，共1296組。下表「差」為雙方修正值絕對差；另外方向性機率在 mathematics.json。\n\n|表|單方均值|方差|零值機率|雙方差≥3|\n|---|---:|---:|---:|---:|\n${rows}\n\nC 同時降低均值，不是只壓低波動。M 與 O 均值相同，但零值比例提高，仍不是純方差控制。\n\n## 12盤 × 6組固定骰比較\n\n六組等權壓力樣本，不按自然骰機率加權。無解已枚舉所有合法己方動作和技能，但只針對該盤固定公開對手分支。\n\n|表|盤×骰樣本|條件式無解|有用反轉盤|AI選手與O不同數|\n|---|---:|---:|---|---:|\n${comparisons}\n\nC 無解相對減少：${summary.gates.noSolutionReduction===null?'不適用（O分母為0）':n(summary.gates.noSolutionReduction)}；門檻25%。C 保留 O 反轉比例：${summary.gates.reversalRetention===null?'不適用（O分母為0）':n(summary.gates.reversalRetention)}；門檻80%。\n\n**採用結論：NOT RECOMMENDED / NOT VERIFIED。正式 O 不變。** ${summary.gates.numericPass?'固定盤數字門檻通過，仍不構成採用證據。':'固定盤數字門檻未通過或分母不足。'} 全局骰序換手與真人立即再玩兩項都未完成。M 僅作診斷，不是正式候選。\n\n## 證據與限制\n\n- positions.json、rules.source.js、analyzer.cjs、preregistered.md、plan.json/sha256 是跑前封存。\n- joint-1296.json 保存完整四骰聯合樣本。branches/ 保存每表每盤每骰的兩條可重播輸入、完整公開結果與結算帳。enumeration/ 保存全合法己方枚舉及存活/官方結果，ai-choices.json 另存同版本、同預算當輪AI選手。\n- 反轉只按官方勝負與指定舊棋是否存活，不以任意估值或單純多分冒充策略改善。零反轉照實列0。\n- P01–P11對手固定略過，P12已公開黑將重派；不能推論對任意對手都有解/無解。將軍撤回算活著，但另列備戰旗標與成本，不能說守住原戰線。\n- 不知道的對手技能始終null。沒有讀未來骰序。不同骰下固定兩分支與AI重新選手分欄保存；全部都是引擎分析。\n- 未測：全局成對骰序換手、真實雙端網路、真人喜好、立即再玩率、FPS/硬體。\n- 單process、0 worker；總耗時 ${summary.elapsedMs}ms；枚舉結算 ${summary.enumerationSettlements} 次；AI模擬 ${summary.aiSimulations} 次。\n`;
}

function run(directory) {
  const start=Date.now(),plan=verifyInputs(directory),fixture=readJson(path.join(directory,'positions.json'));
  assert.equal(fs.existsSync(path.join(directory,'summary.json')),false,'Do not overwrite completed evidence; register a new directory.');
  const source=fs.readFileSync(path.join(directory,'rules.source.js'),'utf8'),engines={};
  for(const [name,table] of Object.entries(plan.tables))engines[name]=loadRules(source,table);
  const maths=mathematics();writeJson(path.join(directory,'mathematics.json'),maths.single);writeJson(path.join(directory,'joint-1296.json'),maths.joint);
  const branchRows=[],aiRows=[],enumerationRows=[];let enumerationSettlements=0,aiSimulations=0;
  // Stage 1 is all preregistered branches, before exhaustive search/AI.
  for(const [name,{R}] of Object.entries(engines))for(const position of fixture.positions)for(const sample of fixture.samples) {
    const initial=makeState(R,position,sample),branches=[];
    for(const branch of position.branches) {
      const after=prepareOwn(R,initial,position,branch,`branch-${position.id}-${branch.id}`);
      const result=finish(R,after,position,branch.skill,`reply-${position.id}-${branch.id}`);
      branches.push({branchId:branch.id,label:branch.label,intent:{move:moveFrom(branch.move),skill:branch.skill},metrics:result.metrics,
        outcome:{publicState:R.publicSnapshot(result.state),settlement:result.state.lastSettlement}});
    }
    const comparison=rankCompare(branches[0].metrics,branches[1].metrics);
    branchRows.push({table:name,positionId:position.id,sampleId:sample.id,comparison});
    writeJson(path.join(directory,'branches',name,position.id,`${sample.id}.json`),{table:name,positionId:position.id,sample,initialPublicState:initial,fixedOpponent:position.opponent,branches,comparison});
  }
  console.log(`PREREGISTERED_BRANCHES_COMPLETE ${branchRows.length*2} branches; elapsed ${Date.now()-start}ms. Starting one-process all-own-legal enumeration.`);
  // All own moves are compatible because every still-unplayed fixed reply is
  // skip. P12's opposing deployment is already in its public starting state.
  for(const [name,engine] of Object.entries(engines))for(const position of fixture.positions)for(const sample of fixture.samples) {
    const {R}=engine,initial=makeState(R,position,sample),actions=[];
    let moveIndex=0;
    for(const move of R.listLegalMoves(initial,position.actor)) {
      const after=prepareOwn(R,initial,position,{move},`enumerate-${position.id}-${moveIndex++}`);
      for(const skill of R.listSkillChoices(after,position.actor)) {
        const result=finish(R,after,position,skill,`enum-reply-${position.id}`);
        actions.push({move,skill,metrics:result.metrics});enumerationSettlements++;
      }
    }
    assert.ok(actions.length>0);
    const viable=actions.filter(a=>a.metrics.viable),row={table:name,positionId:position.id,sampleId:sample.id,legalMoves:moveIndex,legalActions:actions.length,viableActions:viable.length,noSolution:viable.length===0};
    enumerationRows.push(row);writeJson(path.join(directory,'enumeration',name,position.id,`${sample.id}.json`),{...row,actions});
    engine.resetRandom();
    const decision=R.chooseAiTurn(R.copyState(initial),position.actor,seeded(plan.ai.seed),plan.ai.options);
    assert.ok(decision);
    const after=prepareOwn(R,initial,position,decision,`ai-study-${position.id}`),outcome=finish(R,after,position,decision.skill,`ai-study-reply-${position.id}`);
    aiSimulations+=decision.search?.simulations||0;
    aiRows.push({table:name,positionId:position.id,sampleId:sample.id,decision,metrics:outcome.metrics,unknownOpponentSkill:null});
    if(enumerationRows.length%18===0)console.log(`ENUMERATION_PROGRESS ${enumerationRows.length}/216, settlements=${enumerationSettlements}, elapsed=${Date.now()-start}ms`);
  }
  writeJson(path.join(directory,'branch-comparisons.json'),branchRows);writeJson(path.join(directory,'enumeration-summary.json'),enumerationRows);writeJson(path.join(directory,'ai-choices.json'),aiRows);
  const tables={};
  for(const name of Object.keys(TABLES)) {
    const useful=fixture.positions.filter(p=>{const signs=branchRows.filter(r=>r.table===name&&r.positionId===p.id).map(r=>r.comparison);return signs.includes(-1)&&signs.includes(1);}).map(p=>p.id);
    const rows=enumerationRows.filter(r=>r.table===name);
    tables[name]={samples:rows.length,noSolutionSamples:rows.filter(r=>r.noSolution).length,usefulReversalPositions:useful,aiChangedFromO:0};
    if(name!=='O')tables[name].aiChangedFromO=aiRows.filter(r=>r.table===name).filter(r=>{const other=aiRows.find(o=>o.table==='O'&&o.positionId===r.positionId&&o.sampleId===r.sampleId);return JSON.stringify([r.decision.move,r.decision.skill])!==JSON.stringify([other.decision.move,other.decision.skill]);}).length;
  }
  const reduction=tables.O.noSolutionSamples?(tables.O.noSolutionSamples-tables.C.noSolutionSamples)/tables.O.noSolutionSamples:null;
  const retained=tables.O.usefulReversalPositions.length?tables.O.usefulReversalPositions.filter(id=>tables.C.usefulReversalPositions.includes(id)).length/tables.O.usefulReversalPositions.length:null;
  const summary={schemaVersion:1,evidenceLevel:plan.evidenceLevel,planSha256:fs.readFileSync(path.join(directory,'plan.sha256'),'utf8').trim(),rulesSourceSha256:plan.sourceHashes['rules.source.js'],modifiedSourceHashes:Object.fromEntries(Object.entries(engines).map(([name,e])=>[name,e.modifiedSha256])),
    math:maths.single,tables,branches:branchRows.length*2,enumerationSettlements,aiSimulations,elapsedMs:Date.now()-start,
    gates:{noSolutionReduction:reduction,reversalRetention:retained,numericPass:reduction!==null&&retained!==null&&reduction>=0.25&&retained>=0.8,globalExchangedDiceSequences:'NOT VERIFIED',humanReplayIntent:'NOT VERIFIED',adoption:'NOT RECOMMENDED / NOT VERIFIED; keep official O'},
  };
  verifyInputs(directory);writeJson(path.join(directory,'summary.json'),summary);fs.writeFileSync(path.join(directory,'report.md'),summaryMarkdown(summary));
  console.log(json(summary));
}

function verify(directory) {
  const plan=verifyInputs(directory),summary=readJson(path.join(directory,'summary.json')),fixture=readJson(path.join(directory,'positions.json'));
  const expected=3*fixture.positions.length*fixture.samples.length;
  assert.equal(summary.branches,expected*2);assert.equal(readJson(path.join(directory,'joint-1296.json')).length,1296);
  assert.equal(readJson(path.join(directory,'branch-comparisons.json')).length,expected);
  assert.equal(readJson(path.join(directory,'enumeration-summary.json')).length,expected);
  assert.equal(readJson(path.join(directory,'ai-choices.json')).length,expected);
  for(const name of Object.keys(plan.tables))for(const position of fixture.positions)for(const sample of fixture.samples) {
    const b=readJson(path.join(directory,'branches',name,position.id,`${sample.id}.json`)),e=readJson(path.join(directory,'enumeration',name,position.id,`${sample.id}.json`));
    assert.equal(b.branches.length,2);assert.equal(b.fixedOpponent.skill,null);assert.equal(e.actions.length,e.legalActions);assert.equal(e.actions.filter(a=>a.metrics.viable).length,e.viableActions);
  }
  assert.equal(summary.gates.adoption,'NOT RECOMMENDED / NOT VERIFIED; keep official O');
  console.log(json({verified:true,planSha256:sha(fs.readFileSync(path.join(directory,'plan.json'))),positions:fixture.positions.length,branches:expected*2,allLegalSamples:expected,formalTableChanged:false}));
}

const command=process.argv[2],directory=path.resolve(process.argv[3]||'/workspace/fangcun-rework-qa/weather-study');
try {
  if(command==='--register')register(directory);
  else if(command==='--run')run(directory);
  else if(command==='--verify')verify(directory);
  else throw new Error('Usage: node scripts/analyze-weather-candidates.cjs --register|--run|--verify [output-directory]');
} catch(error) {console.error(error.stack);process.exitCode=1;}
