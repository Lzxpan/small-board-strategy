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
      s.round<=c.limit && c.style===stage.style&&typeof c.used==='boolean'&&Object.hasOwn(arts,c.art)&&
      Array.isArray(c.trained)&&c.trained.length<=2&&new Set(c.trained).size===c.trained.length&&
      c.trained.every(t=>Object.hasOwn(R.CONFIG.units,t))&&s.units.every(u=>
        !!u.trained===(u.owner==='white'&&c.trained.includes(u.type))&&u.hp<=R.maxHp(u));
  }
  function goalMet(s){
    const objective=stages[s.campaign.stage-1].objective;
    return s.roundHistory.some(r=>r.morale.white[objective]>0||r.skills.some(k=>k.side==='white'&&k.skill===objective&&k.status==='activated'));
  }
  function award(p,s){
    const index=s.campaign.stage-1;
    if(s.campaign.trial||!validLoadout(s)||index>clears(p)||R.resultPresentation(s)?.winner!=='white')return 0;
    const mask=1|(goalMet(s)?2:0)|(R.generalOf(s,'white')?.alive?4:0);
    p.seals[index]|=mask;return mask;
  }
  const api={chapters,titles,skins,arts,stages,goals,empty,clears,points,stars,parse,load,save,setup,validLoadout,goalMet,award};
  if(typeof module!=='undefined')module.exports=api;
  else root.Jianghu=api;
})(globalThis);
