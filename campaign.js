'use strict';
// Local progression is separate from public match state. Store earned seals,
// derive every unlock from them, and lock the chosen loadout at entry.
(function(root){
  const R=root.FangcunRules||require('./rules.js');
  const key='fangcun.jianghu.v1';
  const chapters=['初入江湖','兵行險著','決戰巔峰'];
  const titles=['無名客','守關人','破陣客','方寸棋聖'];
  const skins=['竹簡','青瓷','丹楓','墨玉'];
  const arts={
    guard:{name:'鐵壁陣',at:0,text:'架盾時，相鄰舊友軍本輪防禦再加 1。'},
    charge:{name:'孤鋒訣',at:3,text:'突刺改為攻擊 +5。結算須恰有一名相鄰敵人，否則取消且免費。'},
    heal:{name:'回春訣',at:6,text:'救援量再加 2，最多補到目前上限。'}
  };
  // Coordinates are public presets, not additional moves in round one.
  const stages=[
    ['學習接氣','novice','rescue','白盾只剩 A2 一氣。接上它，讓兩枚盾撐過交鋒。','盾A1','盾B1'],
    ['盾槍配合','novice','kills','讓盾承傷，從側面補槍。留意敵方的分火。','盾D4 槍C3','槍D5 盾E5'],
    ['鐵壁門主','advanced','link','鐵壁門善守。接上前線，一邊取分一邊尋找破口。','','','shieldDefense'],
    ['救援殘兵','advanced','heal','白將身旁有傷兵。先看天時，再決定是否救援。','將C3 盾C4:6 槍D3','盾C5 槍E4'],
    ['斷氣封鎖','advanced','surround','A1 黑盾只剩一氣。預覽 B1，確認敵棋能活才有分。','盾A2 槍D4','盾A1 盾D5'],
    ['破陣先鋒','standard','guard','敵軍擅長集中突刺。用架盾或分火保護舊棋。','','','spearRush'],
    ['逆風保將','standard','heal','守住受傷的將軍。救援相鄰盾兵，或撤回另闢戰線。','將D4:9 盾C4:9 槍D3','盾C5 槍D5 槍F4'],
    ['兩翼反制','standard','pressure','兩翼都有缺口，試著把敵軍舊棋壓到最後一氣。','盾B3 槍F4 盾G6','盾A1 槍B4 盾F5'],
    ['天下棋聖','hard','charge','留意兩翼集火。看準一輪，以突刺終結殘局。','','','balanced']
  ].map(([name,difficulty,objective,hint,white,black,style='balanced'],i)=>({
    id:i+1,chapter:Math.floor(i/3),name,difficulty,objective,hint,white,black,style,
    limit:i===2?16:[6,8,R.CONFIG.roundLimit][i%3],profile:i<3?R.CONFIG.profileId:R.CONFIG.dice.profileId
  }));
  // These objectives unlock a gate, never points in the duel.
  const defense={rounds:6,morale:20};
  const missions={
    1:'首輪在 A2 下盾，讓 A1、A2 雙盾都活過這一輪，再撐到第 6 輪裁決。',
    3:`撐到第 16 輪裁決，至少 ${defense.rounds} 輪獲得連氣或解圍分，最後保有 ${defense.morale} 士氣。`
  };
  const goals={rescue:'解圍得分',link:'前線連氣得分',kills:'擊倒敵棋',pressure:'逼氣得分',surround:'包圍得分',heal:'發動救援',guard:'發動架盾',charge:'發動突刺'};
  const empty=()=>({version:1,seals:stages.map(()=>0),trained:[],art:'guard',skin:0,title:0});
  const clears=p=>p.seals.filter(Boolean).length;
  const points=p=>Number(clears(p)>=1)+Number(clears(p)>=4);
  const stars=n=>Number(!!(n&1))+Number(!!(n&2))+Number(!!(n&4));
  function parse(raw){
    if(typeof raw!=='string'||raw.length>4096)throw Error('存檔過大或格式錯誤');
    const p=JSON.parse(raw);
    if(p?.version!==1||!Array.isArray(p.seals)||p.seals.length!==stages.length||
        p.seals.some((n,i)=>![0,1,3,5,7].includes(n)||(i>0&&n&&!p.seals[i-1]))||
        !Array.isArray(p.trained)||new Set(p.trained).size!==p.trained.length||p.trained.length>points(p)||
        p.trained.some(t=>typeof t!=='string'||!Object.hasOwn(R.CONFIG.units,t))||
        typeof p.art!=='string'||!Object.hasOwn(arts,p.art)||arts[p.art].at>clears(p)||
        ![p.skin,p.title].every(i=>Number.isInteger(i)&&i>=0&&i<=Math.floor(clears(p)/3)))
      throw Error('關卡、修習或收藏資料不符');
    return {version:1,seals:p.seals,trained:p.trained,art:p.art,skin:p.skin,title:p.title};
  }
  function load(store){
    const raw=store.getItem(key);
    return raw===null?empty():parse(raw);
  }
  function save(store,p){
    const data=parse(JSON.stringify(p));
    store.setItem(key,JSON.stringify(data));return data;
  }
  function setup(s,p,id,trial=false){
    const stage=stages[id-1];
    if(!stage||(trial?id!==3:id>clears(p)+1)||s.matchMode!=='vs-ai'||s.profile!==stage.profile||s.units.length||s.round!==1)throw Error('無法開始此關');
    s.campaign={stage:id,trained:[...p.trained],art:p.art,used:false,limit:trial?24:stage.limit,style:stage.style,...(trial?{trial:true}:{})};
    if(!trial&&missions[id])s.campaign.mission=1;
    s.aiRevision=R.CAMPAIGN_AI_REVISION;
    s.aiDifficulty=stage.difficulty;
    for(const side of R.SIDES)for(const token of stage[side].split(' ').filter(Boolean)){
      const [pos,hp]=token.split(':');
      R.addUnit(s,side,{'盾':'shield','槍':'spear','將':'general'}[pos[0]],pos.charCodeAt(1)-65,Number(pos[2])-1,{enteredRound:0,hp:hp?Number(hp):undefined});
    }
  }
  function validLoadout(s){
    const c=s.campaign;
    if(!c)return s.units.every(u=>u.trained===undefined);
    const stage=stages[c.stage-1];
    return stage&&s.matchMode==='vs-ai'&&stage.id===c.stage&&s.profile===stage.profile&&s.aiDifficulty===stage.difficulty&&
      (c.limit===stage.limit || (c.stage===3 && c.limit===24)) &&
      (c.trial===undefined || (c.trial===true && c.stage===3 && c.limit===24)) &&
      (c.mission===undefined || (c.mission===1 && !!missions[c.stage])) &&
      s.round<=c.limit && c.style===stage.style&&typeof c.used==='boolean'&&Object.hasOwn(arts,c.art)&&
      Array.isArray(c.trained)&&c.trained.length<=2&&new Set(c.trained).size===c.trained.length&&
      c.trained.every(t=>Object.hasOwn(R.CONFIG.units,t))&&s.units.every(u=>
        !!u.trained===(u.owner==='white'&&c.trained.includes(u.type))&&u.hp<=R.maxHp(u));
  }
  function goalMet(s){
    const objective=stages[s.campaign.stage-1].objective;
    return s.roundHistory.some(r=>r.morale.white[objective]>0||r.skills.some(k=>k.side==='white'&&k.skill===objective&&k.status==='activated'));
  }
  function hasMission(s){
    const c=s.campaign;
    return s.matchMode==='vs-ai'&&c?.mission===1&&!c.trial&&!!missions[c.stage]&&c.limit===stages[c.stage-1].limit;
  }
  // Use the original post-deployment occupancy, even if a second-round move
  // has already occupied one of the liberties by the time the UI is read.
  function firstLesson(s){
    const r=s.roundHistory[0],m=r?.moves.white;
    if(s.campaign?.stage!==1||r?.round!==1||m?.kind!=='deploy'||m.unitType!=='shield'||R.coord(m)!=='A2')return null;
    const board={units:r.hp.map(u=>({...u,alive:true,x:u.coord.charCodeAt(0)-65,y:+u.coord[1]-1}))};
    const first=R.boardUnitAt(board,0,0);
    if(first?.owner!=='white'||first.type!=='shield')return null;
    const pair=R.group(board,first);
    const held=pair.some(u=>u.coord==='A2'&&u.type==='shield'&&u.after>0)&&first.after>0;
    const air=[...R.libertyPoints(board,pair)].map(p=>{
      const [x,y]=p.split(',').map(Number);return R.coord({x,y});
    }).sort();
    const enemy=r.moves.black;
    const blocked=enemy.kind==='deploy'&&['B2','A3'].includes(R.coord(enemy));
    return {held,air,rescue:r.morale.white.rescue,blocker:blocked?R.coord(enemy)+' '+R.CONFIG.units[enemy.unitType].glyph:null};
  }
  function linkRounds(s){
    return s.roundHistory.filter(r=>r.morale.white.link>0||r.morale.white.rescue>0).length;
  }
  function missionMet(s){
    if(!hasMission(s)||!s.done||s.round!==s.campaign.limit||R.moraleWinner(s).decided||
       s.roundHistory.length!==s.round||s.roundHistory.some((r,i)=>r.round!==i+1))return false;
    if(s.campaign.stage===1)return !!firstLesson(s)?.held;
    return linkRounds(s)>=defense.rounds&&s.morale.white>=defense.morale;
  }
  function award(p,s){
    const index=s.campaign.stage-1;
    if(s.campaign.trial||!validLoadout(s)||index>clears(p))return 0;
    const result=R.resultPresentation(s);
    if(!result)return 0;
    const won=result.winner==='white';
    if(!won&&!missionMet(s))return 0;
    const mask=won?1|(goalMet(s)?2:0)|(R.generalOf(s,'white')?.alive?4:0):1;
    p.seals[index]|=mask;return mask;
  }
  // Gate 3 starts empty, with no dice. Try one change against the recorded
  // public reply. Never ask the AI for a future move or write into the save.
  function retryTip(s){
    if(!hasMission(s)||s.campaign.stage!==3||!s.done||s.result?.winner==='white')return null;
    const replay=R.createState({profile:s.profile});
    replay.rulesVersion=s.rulesVersion;
    replay.campaign={...s.campaign,used:false};
    let linkTip=null;
    const deploy=(view,moves)=>view.order.every(side=>
      R.applyTurn(view,side,moves[side],{actionId:side+view.round}).ok);
    for(const r of s.roundHistory){
      replay.roundHistory=[];replay.lastSettlement=null;replay.log=[];
      const before=R.copyState(replay);
      if(!deploy(replay,r.moves))return null;
      const intents={};
      for(const k of r.skills.filter(k=>k.status==='activated')){
        const find=pos=>r.hp.find(u=>u.coord===pos)?.id;
        intents[k.side]={skill:k.skill,actorId:find(k.actor),art:!!k.art};
        if(k.target)intents[k.side].targetId=find(k.target);
      }
      const settled=R.copyState(replay);
      if(!R.resolveRound(replay,intents).ok||R.SIDES.some(side=>r.morale[side].final!==replay.morale[side])||
        r.hp.some(u=>R.unitById(replay,u.id)?.hp!==u.after))return null;
      // A cancelled skill has no recorded caster, so don't guess a response.
      if(r.skills.some(k=>k.status!=='activated'))continue;
      const allies=before.units.filter(u=>u.owner==='white'&&R.onBoard(u));
      for(const ally of allies){
        if(ally.type!=='shield'||R.unitById(replay,ally.id).alive||intents.white)continue;
        const guard={skill:'guard',actorId:ally.id};
        const trial=R.copyState(settled);
        if(!R.canUseSkill(trial,'white',guard)||!R.resolveRound(trial,{...intents,white:guard}).ok)continue;
        const saved=R.unitById(trial,ally.id);
        if(saved.alive&&trial.morale.white>=replay.morale.white&&trial.morale.black<=replay.morale.black)
          return {round:r.round,coord:R.coord(ally),text:`佈陣照舊，試讓 ${R.coord(ally)} 盾架盾。扣 ${R.settingsFor(trial).skills.guard.cost} 士氣後，這枚盾能留下 ${saved.hp} HP。`};
      }
      if(linkTip||r.morale.white.link||r.morale.white.rescue||r.moves.white.kind==='withdraw')continue;
      const points=R.libertyPoints(before,allies);
      for(const point of points){
        const [x,y]=point.split(',').map(Number),move={kind:'deploy',unitType:'shield',x,y};
        const trial=R.copyState(before);
        if(!deploy(trial,{...r.moves,white:move})||!R.resolveRound(trial,intents).ok)continue;
        const m=trial.lastSettlement.morale.white;
        if(!(m.link||m.rescue)||trial.morale.white<=replay.morale.white||trial.morale.black>replay.morale.black||
           allies.some(u=>R.unitById(replay,u.id).alive&&!R.unitById(trial,u.id).alive))continue;
        linkTip={round:r.round,coord:R.coord(move),text:`試下 ${R.coord(move)} 盾，技能照舊。可得${m.rescue?'解圍':'連氣'} +${m.rescue||m.link}，這輪白方結算從 ${replay.morale.white} 改為 ${trial.morale.white}。`};
        break;
      }
    }
    return linkTip;
  }
  const api={retryTip,chapters,titles,skins,arts,stages,goals,missions,defense,hasMission,missionMet,firstLesson,linkRounds,empty,clears,points,stars,parse,load,save,setup,validLoadout,goalMet,award};
  if(typeof module!=='undefined')module.exports=api;
  else root.Jianghu=api;
})(globalThis);
