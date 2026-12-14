'use strict';
const R=require('../../rules'), J=require('../../campaign'), assert=require('node:assert/strict');
const games=require('./gates-v0.1.21.json');

// A constructed position matching the public R24 ledger and eight HP changes.
// The unseen pieces and previous 23 rounds cannot be inferred from the excerpt.
function comeback() {
  const s=R.createState({gameId:'reversal',round:24,first:'black',morale:{white:34,black:39},profile:'TianShi-D5'});
  for(const [owner,type,x,y,hp] of [
    ['black','shield',1,1,3],['black','spear',1,2,5],['black','shield',0,1,14],
    ['white','shield',1,0,13],['white','shield',2,1,4],['white','spear',2,0,2],
    ['white','shield',3,2,14],['black','shield',0,2,11],
    ['white','shield',5,0,6],['black','shield',6,0,8]
  ]) R.addUnit(s,owner,type,x,y,{hp,enteredRound:22});
  assert.ok(R.setRoundWeather(s,{white:[6,2],black:[6,2]}).ok);
  for(const side of s.order) {
    const i=side==='white'?2:0;
    assert.ok(R.applyTurn(s,side,{kind:'deploy',unitType:'shield',x:i,y:i},{actionId:side}).ok);
  }
  assert.ok(R.resolveRound(s).ok);
  return s;
}
function gate(key) {
  const f=games[key], id=Number(key[0]),book=J.empty(),s=R.createState({gameId:f.gameId});
  book.seals.fill(7,0,id-1);
  if(id>1)book.trained=['shield'];
  // Archived lines omit black choices, so replay them under the original policy.
  J.setup(s,book,id,key==='3-24');
  // Archived score sheet predates the same-chain rule.
  s.rulesVersion='fc-rules-8';delete s.linkAnchor;
  s.aiRevision=R.LEGACY_AI_REVISION;
  for(const row of f.steps){
    const intents={};
    for(const side of s.order){
      const t=row[side]||R.chooseAiTurn(s,side,R.aiRandom(s,side),{difficulty:s.aiDifficulty});
      intents[side]=t.skill;
      assert.ok(R.applyTurn(s,side,t.move,{actionId:side+s.round}).ok);
    }
    assert.ok(R.resolveRound(s,intents).ok);
    assert.deepEqual([s.morale.white,s.morale.black],row.score);
  }
  return s;
}
module.exports={gate,comeback,games};
