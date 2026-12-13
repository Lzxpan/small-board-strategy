'use strict';
// Same public moves and AI seeds, two promotion criteria. No simulated retention.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const R=require('../rules'),J=require('../campaign');
const out=process.argv[2]||'/tmp/fangcun-first-chapter';
fs.mkdirSync(out,{recursive:true});
const results=[];
for(const [id,position,type] of [[1,'A2','shield'],[2,'D6','shield'],[3,'D4','shield'],[3,'C3','spear'],[3,'D3','general']]){
  for(let seed=1;seed<=6;seed++){
    const p=J.empty();
    p.seals.fill(1,0,id-1);
    if(id!==1&&seed%2===0)p.trained.push('shield');
    const gameId='chapter-'+id+'-'+position+'-'+seed;
    const s=R.createState({gameId,profile:J.stages[id-1].profile});
    J.setup(s,p,id);
    const rows=[];
    while(!s.done){
      const row={};
      for(const side of s.order){
        const publicState=R.decisionSnapshot(s);
        const {move,skill=null}=side==='white'&&s.round===1?
          {move:{kind:'deploy',unitType:type,x:position.charCodeAt(0)-65,y:+position[1]-1}}:
          R.chooseAiTurn(publicState,side,R.aiRandom(publicState,side),{difficulty:side==='white'?'novice':s.aiDifficulty});
        assert.ok(R.applyTurn(s,side,move,{actionId:side+s.round}).ok);
        row[side]={move,skill};
      }
      assert.ok(R.resolveRound(s,{white:row.white.skill,black:row.black.skill}).ok);
      row.morale={...s.morale};
      rows.push(row);
    }
    const oldBook=structuredClone(p),legacy=structuredClone(s);
    delete legacy.campaign.mission;
    const old=J.award(oldBook,legacy),now=J.award(p,s);
    assert.equal(!!old,s.result.winner==='white');
    if(old||id===2)assert.equal(now,old);
    const links=s.roundHistory.filter(r=>r.morale.white.link||r.morale.white.rescue).length;
    results.push({gameId,id,position,trained:p.trained,winner:s.result.winner,round:s.round,links,old,now,...s.morale});
    fs.writeFileSync(path.join(out,gameId+'.json'),JSON.stringify({gameId,rows,history:s.roundHistory}));
  }
}
fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(results,null,2));
for(const id of [1,2,3]){
  const entries=results.filter(r=>r.id===id);
  console.log('Gate',id,entries.length,'duels, old vs new',entries.filter(r=>r.old).length,entries.filter(r=>r.now).length,'clears');
}
