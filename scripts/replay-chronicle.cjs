'use strict';
// Reconstruct the three independent long games. Branch *after* the match,
// holding the actual opponent response fixed. This cannot prove a forced win.
const fs=require('node:fs'), assert=require('node:assert/strict'), path=require('node:path');
const R=require('../rules'), J=require('../campaign'), C=require('../chronicle');
const folder=process.argv[2],data=[];
const take=t=>({move:t.move,skill:t.skill||null});
function play(s,row){
  for(const side of s.order)if(!R.applyTurn(s,side,row[side].move,{actionId:s.round+side}).ok)return null;
  if(!R.resolveRound(s,{white:row.white.skill,black:row.black.skill}).ok)return null;
  return s;
}
for(const i of [1,3,5]){
  const {plan,moves,report}=JSON.parse(fs.readFileSync(path.join(folder,i+'.json')));
  const book=J.empty();book.seals[0]=book.seals[1]=7;book.trained=['shield'];
  const s=R.createState({gameId:plan.seed});J.setup(s,book,3,true);
  const rows=[];
  for(const m of moves){
    const r=m.round;
    const prior=R.copyState(s),row={round:r,white:take(m.changed?m.alternate:m.original)};
    const turn=R.copyState(prior);
    if(turn.first==='white')assert.ok(R.applyTurn(turn,'white',row.white.move,{actionId:'white'+r}).ok);
    const snapshot=R.decisionSnapshot({...turn,roundHistory:[],lastSettlement:null});
    row.black=take(R.chooseAiTurn(snapshot,'black',R.aiRandom(snapshot,'black'),{difficulty:turn.aiDifficulty}));
    assert.ok(play(s,row));
    const entry=C.roundEntry(s,s.lastSettlement);
    assert.deepEqual(entry.actions,report.rounds[r-1].actions);
    assert.deepEqual(entry.ledger,report.rounds[r-1].ledger);
    assert.deepEqual(entry.boards.after,report.rounds[r-1].boards.after);
    row.score=[s.morale.white,s.morale.black];
    if(r>16 && entry.lead.flip){
      row.branches=[];
      const alternatives=[{kind:'skip'}];
      if(row.white.move.kind==='deploy'&&!row.white.move.unitId){
        const swap=row.white.move.unitType==='shield'?'spear':'shield';
        alternatives.push({...row.white.move,unitType:swap});
      }
      for(const move of alternatives){
        const branch=play(R.copyState(prior),{...row,white:{...row.white,move}});
        if(!branch)continue;
        const e=C.roundEntry(branch,branch.lastSettlement);
        const alternative={move,ledger:e.ledger,outcomes:e.outcomes,score:[branch.morale.white,branch.morale.black]};
        row.branches.push(alternative);
      }
      console.log(plan.seed,r,entry.actions.join(' / '),row.score,row.branches.map(b=>b.score));
    }
    rows.push(row);
  }
  assert.ok(s.done);data.push({plan,rows});
}
fs.writeFileSync(path.join(folder,'branches.json'),JSON.stringify(data,null,2));
