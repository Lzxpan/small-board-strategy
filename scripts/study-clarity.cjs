'use strict';
// Local-only comparisons. Each variant is loaded from a fresh, isolated engine
// file. Neither a query parameter nor an online room can enable these changes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {scenarios,randomStream,initialSeed,diceSequence,coordinate}=require('./compare-ai-depth-minimax.cjs');
const R=require('../rules'),J=require('../campaign');
const name=process.argv[2],out=path.resolve(process.argv[3]||'/tmp/fangcun-study-'+name);
assert.ok(['gate','novice','formation'].includes(name));
fs.mkdirSync(out);
const source=fs.readFileSync(require.resolve('../rules'),'utf8');
const hash=createHash('sha256').update(source).digest('hex');
const save=(file,data)=>fs.writeFileSync(path.join(out,file+'.json'),JSON.stringify(data));
function edit(text,original,changed){
  assert.equal(text.split(original).length,2,'Expected one occurrence of '+original);
  return text.replace(original,changed);
}
function variant(tag,code){
  const file=path.join(out,tag+'.cjs');
  fs.writeFileSync(file,code);
  return require(file);
}
const games=[], openings=scenarios.slice(0,4);
const opening=o=>({move:{kind:'deploy',unitType:o.unitType,...coordinate(o.coord)},skill:null});
const action=({move,skill})=>({move,skill:skill||null});
function input(s){return R.decisionSnapshot({...s,roundHistory:[],lastSettlement:null});}
function decide(engine,s,side,options,seed){
  return engine.chooseAiTurn(input(s),side,randomStream(initialSeed(seed)),options);
}
function apply(s,side,turn){
  assert.ok(R.applyTurn(s,side,turn.move,{actionId:side+s.round}).ok);
}
function settle(engine,s,row){
  assert.ok(engine.resolveRound(s,{white:row.white.skill,black:row.black.skill}).ok);
  row.score=[s.morale.white,s.morale.black];
}
function record(s,group,rows,extra){
  const entry={group,id:s.gameId,rounds:rows.length,winner:s.result.winner,
    end:Object.values(s.morale).includes(0)?'zero':Object.values(s.morale).includes(100)?'hundred':'limit',
    score:rows.at(-1).score,...extra};
  games.push(entry);save(group+'-'+s.gameId,{...entry,rows});
}
function gate(scene,n){
  const gameId=scene.id+'-'+n;
  for(const trial of [false,true]){
    const book=J.empty();book.seals[0]=book.seals[1]=1;book.trained=['shield'];
    const s=R.createState({gameId});J.setup(s,book,3,trial);
    const rows=[];
    while(!s.done){
      const row={};
      for(const side of s.order){
        row[side]=side==='white'&&!rows.length?opening(scene.opening.A):action(decide(R,s,side,
          {difficulty:side==='white'&&n%2===0?'novice':'advanced'},gameId+side+s.round));
        apply(s,side,row[side]);
      }
      settle(R,s,row);rows.push(row);
    }
    assert.ok(J.validLoadout(s));
    const gap=rows[15]?.score[0]-rows[15]?.score[1];
    record(s,String(s.campaign.limit),rows,{lateFlip:rows.length>16&&!!s.result.winner&&
      (s.result.winner==='white'?gap<0:gap>0)});
  }
}
function noviceEngines(){
  // Capture the pre-pruning alternatives purely for counterfactual measurement.
  const penalty='choice.value-=Math.max(0,victims.length-1)*18;';
  const start=source.indexOf("if(difficulty==='novice'&&!next.done)");
  const block=source.slice(start,source.indexOf('}else if(!next.done)',start)+1);
  assert.ok(block.includes(penalty));
  const code=edit(source,'    const retained=root.exactFinal?',`
    if(options.study)options.study(root.choices);
    const retained=root.exactFinal?`);
  const early=edit(edit(code,block+'else if(!next.done)',"if(difficulty!=='novice'&&!next.done)"),
    '        choices.push(choice);','        const next=responses[0].state;'+block.replace("difficulty==='novice'","options.difficulty==='novice'")+'\n        choices.push(choice);');
  return {A:variant('A',code),B:variant('B',edit(code,penalty,penalty.replace('*18','*30'))),C:variant('C',early)};
}
const variants=name==='novice'?noviceEngines():null;
const lighter=name==='formation'?variant('one',edit(source,'pressure:3,link:2,rescue:5','pressure:3,link:1,rescue:5')):null;
function assess(engine,s,side,seed){
  let pool;
  const turn=decide(engine,s,side,{difficulty:'novice',study:choices=>{pool=choices;}},seed);
  const weak=s.units.filter(u=>u.owner!==side&&R.onBoard(u)&&u.type!=='general'&&u.hp<=5);
  const next=c=>c._responses[0].state;
  const multi=c=>!next(c).done&&weak.filter(u=>!R.unitById(next(c),u.id).alive).length>=2;
  const chosen=pool.find(c=>JSON.stringify(action(c))===JSON.stringify(action(turn)));
  assert.ok(chosen);
  return {turn:action(turn),avoidable:multi(chosen)&&pool.some(c=>c.immediateRank===chosen.immediateRank&&!next(c).done&&!multi(c)),
    loss:chosen.immediateRank<0&&pool.some(c=>c.immediateRank>=0)};
}
function compareMoves(s,side,choice,other,seed){
  const alternative=action(decide(lighter,s,side,{difficulty:'advanced',roundDepth:1},seed));
  if(JSON.stringify(choice)===JSON.stringify(alternative))return null;
  const evaluate=t=>{
    const v=R.projectMove(s,side,t.move);
    const final=other?v:R.projectMove(v,R.other(side),{kind:'skip'});
    if(!final)return null;
    R.resolveRound(final,{[side]:t.skill});
    const m=final.lastSettlement.morale[side];
    return {link:m.link,rescue:m.rescue,pressure:m.pressure,surround:m.surround,kills:m.kills};
  };
  return {alternative,moved:JSON.stringify(choice.move)!==JSON.stringify(alternative.move),
    originalIncome:evaluate(choice),alternativeIncome:evaluate(alternative)};
}
function paired(scene,n,seat){
  const gameId=[scene.id,n,seat].join('-'),tested=seat?'black':'white';
  const identity=side=>side===tested?'A':'B';
  const dice={A:diceSequence(scene.id,n,'A'),B:diceSequence(scene.id,n,'B')};
  for(const [group,E] of Object.entries(variants||{two:R,one:lighter})){
    const s=R.createState({gameId,profile:'TianShi-D5'}),rows=[];
    const stats={multi:0,pursuit:0,generalDeaths:0,avoidable:0,loss:0,shape:0,kills:0};
    let lastWeak=0;
    while(!s.done){
      const row={faces:{white:dice[identity('white')][rows.length],black:dice[identity('black')][rows.length]}};
      assert.ok(R.setRoundWeather(s,row.faces).ok);
      const initial=input(s);
      for(const side of s.order){
        const actor=identity(side),seed=scene.id+'-'+n+'-'+actor+'-'+s.round;
        if(!rows.length) row[side]=opening(scene.opening[actor]);
        else if(variants&&side===tested){
          const result=assess(E,s,side,seed);
          row[side]=result.turn;stats.avoidable+=+result.avoidable;stats.loss+=+result.loss;
          if(group==='A'){
            row.paired={A:result};
            for(const key of ['B','C'])row.paired[key]=assess(variants[key],s,side,seed);
          }
        }else{
          row[side]=action(decide(variants?R:E,s,side,variants?{difficulty:'novice'}:
            {difficulty:'advanced',roundDepth:1},seed));
          if(group==='two'){
            const diff=compareMoves(s,side,row[side],s.turnIndex===1,seed);
            if(diff)(row.changes||={})[side]=diff;
          }
        }
        apply(s,side,row[side]);
      }
      settle(E,s,row);rows.push(row);
      const h=s.lastSettlement;
      if(!s.done){
        const weak=h.hp.filter(u=>u.owner!==tested&&u.type!=='general'&&u.before<=5&&u.after===0).length;
        stats.multi+=+(weak>=2);stats.pursuit+=+(weak>0&&lastWeak>0);lastWeak=weak;
      }
      stats.generalDeaths+=h.deaths.filter(u=>u.owner===tested&&u.type==='general').length;
      for(const m of Object.values(h.morale)){stats.shape+=m.link+m.rescue+m.pressure+m.surround;stats.kills+=m.kills;}
      for(const [side,diff] of Object.entries(row.changes||{})){
        // Reapply both choices on the same +2 board to isolate the move effect.
        let branch=initial;
        for(const color of initial.order){
          const turn=color===side?diff.alternative:row[color];
          branch=R.projectMove(branch,color,turn.move);
          if(!branch||turn.skill&&!R.canUseSkill(branch,color,turn.skill)){branch=null;break;}
        }
        if(!branch){diff.conflict=true;continue;}
        const opponent=R.other(side);
        assert.ok(R.resolveRound(branch,{[side]:diff.alternative.skill,[opponent]:row[opponent].skill}).ok);
        diff.score=[branch.morale.white,branch.morale.black];
        diff.changedLead=Math.sign(diff.score[0]-diff.score[1])!==Math.sign(row.score[0]-row.score[1]);
        diff.changedEnd=branch.done!==s.done||branch.result?.winner!==s.result?.winner;
      }
    }
    record(s,group,rows,{tested,...stats});
  }
}
const count=name==='novice'?5:10;
save('plan',{hash,name,openings,count,firstSeed:370003});
for(const scene of openings)for(let n=370003;n<370003+count;n++){
  if(name==='gate')gate(scene,n);
  else for(const seat of [0,1])paired(scene,n,seat);
  console.log(name,scene.id,n,games.length);
}
save('report',{name,hash,games});
