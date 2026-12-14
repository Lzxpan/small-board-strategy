'use strict';
// Replay recorded public turns, never invoke AI or read executable code from a recording.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {gunzipSync}=require('node:zlib');
const {scenarios,diceSequence,coordinate}=require('./compare-ai-depth-minimax.cjs');
const {original,pressureLimit}=require('./fixtures/tempo-engines.cjs');
const current=require('../rules.js');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'tempo-check-'));
function frozen(name,source){
  const file=path.join(temp,name+'.cjs');
  fs.writeFileSync(file,source);return require(file);
}
function start(R,g){
  const sc=scenarios.find(v=>v.id===g.scenario);
  const s=R.createState({profile:g.profile,gameId:g.id,first:sc.round%2?'white':'black',round:sc.round,
    morale:{white:sc.morale,black:sc.morale}});
  const dice={};
  for(const side of R.SIDES){
    const who=(side==='white')===(g.leg===0)?'A':'B';
    dice[side]=diceSequence(g.scenario,g.seed,who);
    for(const [type,label,hp]of sc.preset?.[who]||[]){
      const c=coordinate(label);
      R.addUnit(s,side,type,c.x,c.y,{hp,enteredRound:18});
    }
  }
  return {s,dice};
}
function step(R,s,turn,dice){
  assert.equal(s.round,turn.round);
  if(!R.weatherReady(s))assert.ok(R.setRoundWeather(s,{white:dice.white[s.round-1],black:dice.black[s.round-1]}).ok);
  for(const side of s.order)assert.ok(R.applyTurn(s,side,turn[side][0],{actionId:s.round+'-'+side}).ok);
  assert.ok(R.resolveRound(s,{white:turn.white[1],black:turn.black[1]}).ok);
}
function check(R,g){
  const {s,dice}=start(R,g);
  for(const t of g.turns){
    step(R,s,t,dice);
    assert.deepEqual([s.morale.white,s.morale.black],t.morale,g.id+' round '+t.round);
    for(const side of R.SIDES){
      const m=s.lastSettlement.morale[side];
      for(const k of ['pressure','link','losses','kills'])assert.equal(m[k],t.extra[side][k]);
      if(g.arm==='B'||g.arm==='release'){
        assert.equal(s.lastSettlement.surrounds.some(e=>e.side===side&&e.repeat&&e.award>0),t.extra[side].repeat);
      }
    }
  }
  assert.ok(s.done);assert.equal(s.result.winner,g.winner);
}
function branches(games){
  // First differing choice. Freeze the response and apply both moves under fc-rules-9.
  const R=current;
  for(const [id,round,side] of [
    ['center-250007-A-fix-D5-1',7,'black'],
    ['corner-240007-TianShi-D5-1',8,'white'],
    ['flank-230003-TianShi-D5-0',5,'black'],
    ['general-250007-TianShi-D5-0',3,'black'],
  ]){
    const [a,b]=['A','B'].map(arm=>games.find(g=>g.id===id&&g.arm===arm));
    const {s,dice}=start(R,b);
    for(let i=0;i<round-1;i++){
      for(const key of ['white','black','morale'])assert.deepEqual(a.turns[i][key],b.turns[i][key]);
      step(R,s,b.turns[i],dice);
    }
    const actual=b.turns[round-1],outcomes=[];
    assert.deepEqual(actual[R.other(side)],a.turns[round-1][R.other(side)]);
    for(const g of [a,b]){
      const trial=R.copyState(s),action=g.turns[round-1][side];
      step(R,trial,{...actual,[side]:action},dice);
      const r=trial.lastSettlement,m=r.morale[side];
      outcomes.push({move:R.coord(action[0]),type:action[0].unitType,skill:action[1]?.skill,link:m.link,
        pressure:m.pressure,morale:trial.morale,fallen:r.deaths.map(t=>t.coord)});
    }
    assert.notEqual(outcomes[0].move,outcomes[1].move);
    console.log(id,round,side,JSON.stringify(outcomes));
  }
}
try{
  const originalText=original();
  const A=frozen('base',originalText),C=frozen('pressure',pressureLimit(originalText));
  for(const batch of process.argv.length>2?process.argv.slice(2):['formation','calibrate','ladder']){
    const games=JSON.parse(gunzipSync(fs.readFileSync(path.resolve(__dirname,'../test/fixtures/tempo-'+batch+'-v0.1.27.json.gz'))));
    assert.equal(games.length,batch==='calibrate'?720:240);
    for(const g of games)check(g.arm==='C'?C:['B','release'].includes(g.arm)?current:A,g);
    console.log('PASS',batch,games.length,'games',games.reduce((n,g)=>n+g.turns.length,0),'rounds');
    if(batch==='formation')branches(games);
  }
}finally{
  for(const name of ['base','pressure']){
    const file=path.join(temp,name+'.cjs');
    if(fs.existsSync(file))fs.unlinkSync(file);
  }
  fs.rmdirSync(temp);
}
