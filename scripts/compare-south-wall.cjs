'use strict';
// Isolated AI inclination experiment. Never imported by the game or public queue.
const fs=require('node:fs'),path=require('node:path'),Module=require('node:module'),crypto=require('node:crypto');
const out=process.argv[2]||'/tmp/fangcun-south-wall';fs.mkdirSync(out,{recursive:true});
const source=fs.readFileSync(path.join(__dirname,'../rules.js'),'utf8'),needle='+ tactics.rescue * style.rescue + tactics.combat * style.combat + typeBias;';
if(!source.includes(needle))throw new Error('AI ranking seam changed; re-register experiment');
const candidate=source.replace(needle,needle.slice(0,-1)+" + (move.kind==='deploy' && state.round<=6 ? 0.8*(3-Math.abs(move.y-3))+0.3*(3-Math.abs(move.x-3)) : 0);");
const load=s=>{const m=new Module(__filename,module);m.filename=__filename;m.paths=module.paths;m._compile(s,__filename);return m.exports;},R={baseline:load(source),earlyCenter:load(candidate)};
const seeds=[577,997,1987,3253,4721,6947,8443,10009,12007,15013];
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
const plan={kind:'Engine simulation, not browser or humans',seeds,roles:['wall-white','wall-black'],variants:['baseline','earlyCenter'],games:40,firstMoves:{wall:'A7 shield',AI:'D1 shield'},wallPolicy:'row 7 A..G, then row 6, then 5; first legal deployment, no skill',singleChange:'Only rounds 1..6 placement ranking adds 0.8*(3-|y-3|)+0.3*(3-|x-3|). Same standard AI, official rule table and all costs.',thresholds:{contactMedianReductionRounds:3,adoption:'Diagnostic only; cannot infer strongest wall strategy or human retention from a scripted wall.'},sourceSHA:crypto.createHash('sha256').update(source).digest('hex')};
const planFile=path.join(out,'plan.json');if(fs.existsSync(planFile)&&JSON.stringify(JSON.parse(fs.readFileSync(planFile)))!==JSON.stringify(plan))throw new Error('Existing plan differs; never overwrite it');if(!fs.existsSync(planFile))fs.writeFileSync(planFile,JSON.stringify(plan,null,2));if(!fs.existsSync(path.join(out,'rules.snapshot.cjs')))fs.writeFileSync(path.join(out,'rules.snapshot.cjs'),source);
const games=[];
for(const seed of seeds)for(const wallSide of ['white','black'])for(const variant of plan.variants){
 const priorFile=path.join(out,`${seed}-${wallSide}-${variant}.json`);if(fs.existsSync(priorFile)){games.push(JSON.parse(fs.readFileSync(priorFile)));console.log(`RETAIN completed wall ${games.length}/40 ${variant} ${wallSide}`);continue;}
 const A=R[variant],enemy=A.other(wallSide),random=rng(seed),raw=rng(seed^0x13579),dice=Array.from({length:24},()=>Object.fromEntries(['wall','AI'].map(id=>[id,[1+Math.floor(raw()*6),1+Math.floor(raw()*6)]])));
 const s=A.createState({mode:'online',gameId:`wall-${seed}-${wallSide}`,profile:'TianShi-D5'}),turns=[];let firstContactRound=null,aiMs=0;
 while(!s.done){const round=s.round;A.setRoundWeather(s,{[wallSide]:dice[round-1].wall,[enemy]:dice[round-1].AI});const privateSkills={};
  for(const side of s.order){let choice;if(round===1)choice={move:{kind:'deploy',unitType:'shield',x:side===wallSide?0:3,y:side===wallSide?6:0},skill:null};
   else if(side===wallSide){const squares=[];for(let y=6;y>=0;y--)for(let x=0;x<7;x++)squares.push({x,y});const p=squares.find(p=>A.isLegalPlacement(s,side,p.x,p.y));choice={move:p?{kind:'deploy',unitType:'shield',...p}:{kind:'skip'},skill:null};}
   else{const publicState=A.publicSnapshot(s),start=performance.now();choice=A.chooseAiTurn(publicState,side,random,{difficulty:'standard'});aiMs+=performance.now()-start;}
   const ok=A.applyTurn(s,side,choice.move,{actionId:`${round}-${side}`,commitment:'isolated'});if(!ok.ok)throw new Error(ok.reason);privateSkills[side]=choice.skill;turns.push({round,side,move:choice.move,skill:choice.skill||null});}
  if(firstContactRound===null&&s.units.some(u=>A.onBoard(u)&&A.neighbors(s,u).some(v=>v.owner!==u.owner)))firstContactRound=round;
  const result=A.resolveRound(s,privateSkills);if(!result.ok)throw new Error(result.reason);
 }
 const game={seed,variant,wallSide,firstContactRound,rounds:s.round,winner:s.result.winner,morale:s.morale,wallScore:s.result.winner===wallSide?1:s.result.winner===null?.5:0,aiMs,turns,dice,history:s.roundHistory};games.push(game);fs.writeFileSync(path.join(out,`${seed}-${wallSide}-${variant}.json`),JSON.stringify(game));console.log(`PASS wall ${games.length}/40 ${variant} ${wallSide} contact=${firstContactRound} R${s.round}`);
}
const median=xs=>{xs=[...xs].sort((a,b)=>a-b);return(xs[Math.floor((xs.length-1)/2)]+xs[Math.floor(xs.length/2)])/2;};
const summary=Object.fromEntries(plan.variants.map(v=>{const gs=games.filter(g=>g.variant===v);return[v,{games:gs.length,contactMedian:median(gs.map(g=>g.firstContactRound??25)),meanRounds:gs.reduce((a,g)=>a+g.rounds,0)/gs.length,wallPoints:gs.reduce((a,g)=>a+g.wallScore,0),AIthinkMs:gs.reduce((a,g)=>a+g.aiMs,0)}];}));
fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({plan,summary,contactReduction:summary.baseline.contactMedian-summary.earlyCenter.contactMedian,recommendation:'Experiment only, formal AI unchanged. Results do not establish wall dominance, human fun, or the original round-19 report.',games:games.map(({history,turns,dice,...g})=>g)},null,2));console.log(JSON.stringify(summary));
