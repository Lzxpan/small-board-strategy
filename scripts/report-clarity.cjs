'use strict';
// Verify every recorded turn against its engine. With an argument, collate a
// fresh study-clarity output tree. With no argument, use the archived traces.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const zlib=require('node:zlib'),os=require('node:os'),crypto=require('node:crypto');
const R=require('../rules'),J=require('../campaign');
const source=fs.readFileSync(require.resolve('../rules'),'utf8');
const hash=crypto.createHash('sha256').update(source).digest('hex');
const root=process.argv[2];
const archive='study-v0.1.21.json.gz';
function load(){
 if(!root)return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname,'../test/fixtures',archive))));
 const traces={};
 for(const name of ['gate','novice','formation']){
   const read=file=>JSON.parse(fs.readFileSync(path.join(root,name,file+'.json')));
   const plan=read('plan'),{games}=read('report');
   traces[name]={plan,games:games.map(g=>read(g.group+'-'+g.id))};
 }
 fs.writeFileSync(path.join(root,archive),zlib.gzipSync(JSON.stringify(traces),{level:9}));
 return traces;
}
const data=load();
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'formation-replay-'));
const file=path.join(tmp,'variant.cjs');
fs.writeFileSync(file,source.replace('pressure:3,link:2,rescue:5','pressure:3,link:1,rescue:5'));
const one=require(file);
fs.unlinkSync(file);fs.rmdirSync(tmp);
const result={};
for(const [name,{plan,games}] of Object.entries(data)){
 // The archive was produced by v0.1.21. Replay its unchanged scores and
 // outcomes on today's engine, while checking fresh runs against today's source.
 assert.equal(plan.hash,root?hash:'1b8bcbe2b27163ec270fa821888eac5a9b905c115b58c5681e4ea8f2bd944d40');
 assert.equal(games.length,{gate:80,novice:120,formation:160}[name]);
 const totals=result[name]={};
 for(const game of games){
   const engine=game.group==='one'?one:R;
   const s=engine.createState({gameId:game.id,profile:name==='gate'?'A-fix-D5':'TianShi-D5'});
   if(name==='gate'){
     const p=J.empty();p.seals[0]=p.seals[1]=1;p.trained=['shield'];J.setup(s,p,3,game.group==='24');
   }
   const t=totals[game.group]||={games:0,rounds:0,zero:0,hundred:0,limit:0,wins:0,draws:0,links:0,encircle:0};
   t.games++;t.rounds+=game.rounds;t[game.end]++;t.wins+=+(game.winner===(game.tested||'white'));t.draws+=+!game.winner;
   for(const key of ['multi','pursuit','generalDeaths','avoidable','loss','lateFlip','shape','kills']){
     if(key in game)t[key]=(t[key]||0)+Number(game[key]);
   }
   for(const row of game.rows){
     if(row.faces)assert.ok(engine.setRoundWeather(s,row.faces).ok);
     for(const side of s.order)assert.ok(engine.applyTurn(s,side,row[side].move,{actionId:side+s.round}).ok);
     assert.ok(engine.resolveRound(s,{white:row.white.skill,black:row.black.skill}).ok);
     assert.deepEqual([s.morale.white,s.morale.black],row.score);
     for(const m of Object.values(s.lastSettlement.morale)){t.links+=m.link;t.encircle+=m.surround;}
   }
   assert.ok(s.done);assert.equal(s.result.winner,game.winner);assert.equal(s.round,game.rounds);
 }
}
const same=data.novice.games.filter(g=>g.group==='A').flatMap(g=>g.rows.slice(1).map(r=>r.paired));
result.noviceSame={total:same.length};
for(const group of ['A','B','C']){
 const count=test=>same.filter(v=>test(v[group],v.A)).length;
 result.noviceSame[group]={avoidable:count(c=>c.avoidable),newLoss:count((c,a)=>c.loss&&!a.loss),change:count((c,a)=>JSON.stringify(c.turn)!==JSON.stringify(a.turn))};
}
const formation=data.formation.games.filter(g=>g.group==='two');
const changes=formation.flatMap(g=>g.rows.flatMap((r,i)=>Object.entries(r.changes||{}).map(([side,d])=>({id:g.id,round:i+1,side,actual:r[side],scoreBefore:r.score,...d}))));
const countSummary=rows=>({changes:rows.length,moved:rows.filter(d=>d.moved).length,conflicts:rows.filter(d=>d.conflict).length,
  lead:rows.filter(d=>d.changedLead).length,end:rows.filter(d=>d.changedEnd).length,
  link:rows.filter(d=>d.originalIncome.link!==d.alternativeIncome.link).length,
  surround:rows.filter(d=>d.originalIncome.surround!==d.alternativeIncome.surround).length});
result.formationSame={decisions:formation.reduce((n,g)=>n+2*(g.rounds-1),0),...countSummary(changes),
  lateDecisions:formation.reduce((n,g)=>n+2*Math.max(0,g.rounds-18),0),late:countSummary(changes.filter(d=>d.round>18)),
  example:changes.find(d=>d.changedEnd&&d.round>18&&d.moved&&d.originalIncome.link!==d.alternativeIncome.link)};
console.log(JSON.stringify(result,null,2));
