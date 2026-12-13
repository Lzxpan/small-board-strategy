'use strict';
// Public-position explanations only. All HP and costs come from Rules previews.
const hasGameProgress=()=>!!G&&(G.round>1||G.units.length||G.confirmations.white||G.confirmations.black);
let reviewOpener=null;
// Keep one worker warm. A different draft cancels the computation, not just its display.
let replyWorker=null, replyJob=null, replySequence=0;
function cancelReplyCheck(){
  if(replyJob?.pending||isOnline()){
    clearTimeout(replyJob?.timer);
    replyWorker?.terminate();
    replyWorker=null;
  }
  replyJob=null;
}
function renderReplyRisk(note,preview){
  if(isOnline()||!draft.skillChosen||draft.skillStage){
    cancelReplyCheck();
    note.hidden=true;
    return;
  }
  const key=JSON.stringify([G.gameId,G.round,G.revision,G.units,G.morale,G.weather,G.campaign,draft.move,draft.skill]);
  if(replyJob?.key!==key){
    cancelReplyCheck();
    const job=replyJob={id:++replySequence,key,pending:true};
    function finish(result){
      if(replyJob!==job||!job.pending)return;
      clearTimeout(job.timer);
      job.pending=false;
      job.result=result;
      if(!result){replyWorker?.terminate();replyWorker=null;}
      job.draw?.();
    }
    try{
      replyWorker ||= new Worker(new URL(`./reply-worker.js?v=${GAME_VERSION}`,location.href));
      replyWorker.onmessage=({data})=>{if(data.id===job.id)finish(data.result);};
      replyWorker.onmessageerror=replyWorker.onerror=()=>finish(null);
      job.timer=setTimeout(()=>finish(null),5000);
      const state=Rules.decisionSnapshot({...G,roundHistory:[],lastSettlement:null,log:[]});
      replyWorker.postMessage({id:job.id,state,side:preview.side,move:draft.move,ownSkill:draft.skill});
    }catch{finish(null);}
  }
  const job=replyJob;
  job.draw=()=>{
    note.dataset.check=job.pending?'pending':job.result?'done':'unavailable';
    if(job.pending||!job.result){
      note.textContent=job.pending?'檢查反制中…':'未能檢查反制，僅列目前盤面估算。';
      return;
    }
    const {ids,together}=job.result;
    if(!ids.length){note.textContent='';note.hidden=true;return;}
    const risks=preview.units.filter(u=>u.owner===preview.side&&ids.includes(u.id)).sort(generalFirst);
    const more=risks.length>3?`等 ${risks.length} 枚`:'';
    const outcome=ids.length===1?'可能陣亡':together===ids.length?'可能同時陣亡':`各有風險，單手最多倒 ${together} 枚`;
    note.className='decision-danger counter-risk';
    note.textContent=`⚠ 有致命反制 · ${risks.slice(0,3).map(unitLabel).join('、')}${more}${outcome}`;
  };
  job.draw();
}
function generalFirst(a,b){
  return Number(b.type==='general')-Number(a.type==='general')||a.y-b.y||a.x-b.x;
}
function unitLabel(u){return u.coord+unitTypeName(u.type);}
function renderFieldStatus(waiting){
  const action=G.done?'已結束':resolving?'結算中':waiting?.label||(
    busy?'送出中':!Rules.weatherReady(G)?'核對天時中':G.phase==='reveal'?'結算中':
    isComputer(currentSide())?'等電腦':canAct()?'你行動':'等對手');
  $('#fieldRound').textContent=`第 ${G.round}/${Rules.settingsFor(G).roundLimit} 輪`;
  $('#fieldAction').textContent=action;
  $('#fieldWhite').textContent=`白 ${G.morale.white}`;
  $('#fieldBlack').textContent=`黑 ${G.morale.black}`;
  syncFieldStatus();
}
function syncFieldStatus(){
  const bar=$('#fieldStatus');
  const anchor=$('.match-head').getBoundingClientRect();
  bar.hidden=!anchor.height||anchor.top>=0;
}
window.addEventListener('scroll',syncFieldStatus,{passive:true});
window.addEventListener('resize',syncFieldStatus);

function fitDraftBoard(){
  if(!G||!canAct()||!draft.move||document.querySelector('dialog[open]')||!matchMedia('(max-width:900px)').matches)return;
  const portrait=matchMedia('(min-height:501px)').matches;
  const top=Math.max(40,$('#fieldStatus').offsetHeight+4)+(portrait?($('.deployment-controls')?.offsetHeight||0):0);
  const bottom=portrait?$('#turnDock').getBoundingClientRect().top-6:innerHeight-6;
  const board=boardEl.getBoundingClientRect();
  if(board.height>bottom-top||!board.height)return;
  const shift=Math.min(board.top-top,Math.max(0,board.bottom-bottom));
  if(shift)window.scrollBy({top:shift,behavior:'instant'});
}

function renderBattleDecision(){
 const last=G.lastSettlement;
 for(const side of Rules.SIDES){const box=$('#'+side+'Ledger');if(last){const m=last.morale[side],parts=[['kills','擊殺'],['losses','陣亡'],['skill','技能'],...Object.entries(Rules.formationNames),['withdrawal','撤回']].filter(([k])=>m[k]).map(([k,label])=>`${m[k]>0?'+':''}${m[k]} ${label}`);box.textContent=parts.join('／');}else box.textContent='';}
 const transition=$('#roundTransition');transition.hidden=!last; if(last)transition.textContent=`第 ${last.round} 輪已結算${G.done?' → 本局結束':` → 第 ${G.round} 輪・${isComputer(G.first)?'電腦':sideName(G.first)}先下`}${recentAiPlacement?.round===G.round?`，最新落子 ${recentAiPlacement.coordinate}`:''}${last.weather?`；上輪天時 白${last.weather.rolls.white.total}／黑${last.weather.rolls.black.total}`:''}`;
 const root=$('#battlePreview');root.replaceChildren();root.classList.toggle('preview-idle',!turnPreview&&!G.done);
 const add=(tag,text,cls)=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;root.append(e);return e;};
 if(!canAct()||!turnPreview){
   cancelReplyCheck();
   add('b','戰鬥預覽');
   add('p',G.done?'結算已完成，可回看轉折。':'選佈陣後查看新棋與舊棋死活、目標及費用。');
   return;
 }
 const p=turnPreview,side=p.side;
 const title=add('b','戰鬥預覽');
 const condition=document.createElement('span');
 condition.textContent=(p.opponentConfirmed?'已納入對手佈陣':'對手尚未佈陣')+' · 假設對手不放技能';
 if(!p.opponentConfirmed)condition.title='不含對手後續佈陣';
 title.append(condition);
 const deployed=p.units.find(u=>u.id===p.deployedId);
 const lost=p.units.filter(u=>u.owner===side&&u.expectedHp===0&&u.id!==p.deployedId).sort(generalFirst);
 const fresh=deployed?`新棋 ${unitLabel(deployed)} ${deployed.expectedHp} HP${deployed.expectedHp?'':' 陣亡'}`:draft.move.kind==='withdraw'?'撤回將軍':'略過佈陣';
 const old=lost.length?`${lost.slice(0,3).map(unitLabel).join('、')}${lost.length>3?'等 '+lost.length+' 枚':''}陣亡`:'未見陣亡';
 add('p',`${fresh} ｜ 舊棋 ${old}`,lost.length||deployed?.expectedHp===0?'decision-danger':'decision-hp');
 const note=add('p','','counter-check');
 note.id='lethalNote';
 renderReplyRisk(note,p);
 const targets=p.units.filter(u=>u.owner!==side&&u.sources.some(s=>s.owner===side&&s.share>0)).sort((a,b)=>b.damage-a.damage||a.y-b.y||a.x-b.x);
 const target=targets[0];
 if(target)add('p',`主要目標 ${unitLabel(target)} · 傷 ${target.damage}，預估剩 ${target.expectedHp} HP`);
 const fee=draft.skill?Rules.settingsFor(G).skills[draft.skill.skill].cost:0;
 const income=Object.entries(p.formation?.[side]||{}).filter(([,n])=>n>0).map(([k,n])=>Rules.formationNames[k]+' +'+n);
 const cost=draft.skill?`${coordForId(projectedState(),draft.skill.actorId)} ${draft.skill.art?Jianghu.arts[draft.skill.skill].name:Rules.settingsFor(G).skills[draft.skill.skill].name} −${fee}${draft.skill.skill==='heal'?'':'（無接敵不收）'}`:draft.skillStage?'選技能中':'不放技能';
 add('p',`${income.join('、')||'棋形預估 +0'} · ${cost}`);
 if(draft.skill){const base=Rules.analyzeTurnPreview(G,side,draft.move,null);const changed=p.units.filter(u=>u.expectedHp!==base?.units.find(v=>v.id===u.id)?.expectedHp);const chosen=p.units.find(u=>u.id===(draft.skill.targetId||draft.skill.actorId));const rows=changed.length?changed:chosen?[chosen]:[];
  add('p',`不放／施放：${rows.slice(0,3).map(u=>`${u.coord}${unitTypeName(u.type)} ${base.units.find(v=>v.id===u.id)?.expectedHp??u.expectedHp}→${u.expectedHp} HP${u.expectedHp===0?'（仍會倒）':''}`).join('；')||'HP不變'}。`,'decision-skill');}

}
function renderDecisionTurningPoints(){
 const root=$('#resultTurningPoints');root.replaceChildren();const history=G?.roundHistory||[];
 const rounds=Rules.reviewRoundChoices?Rules.reviewRoundChoices(history):history.slice(-1).map(r=>r.round);
 for(const round of rounds){const r=history.find(x=>x.round===round);if(!r)continue;const b=document.createElement('button');b.className='secondary-button';b.dataset.reviewRound=round;b.textContent=`回看第 ${round} 輪：白 ${r.morale.white.start}→${r.morale.white.final}／黑 ${r.morale.black.start}→${r.morale.black.final}`;root.append(b);}
 const p=document.createElement('p');p.textContent='回看包含領先交換、將軍陣亡或士氣波動；不代表唯一敗因。下一局想改哪一格或技能？';root.append(p);
}
function reviewGrid(title,rows,morale,reserveKnown=true){
 const wrap=document.createElement('section'),h=document.createElement('h3');h.textContent=title;wrap.append(h);
 const p=document.createElement('p');p.textContent=`白 ${morale.white}／黑 ${morale.black} 士氣`;wrap.append(p);
 const board=document.createElement('div');board.className='review-grid';board.setAttribute('role','img');board.setAttribute('aria-label',title+'，公開盤面');
 for(let y=0;y<7;y++)for(let x=0;x<7;x++){const cell=document.createElement('span'),u=rows.find(u=>u.x===x&&u.y===y&&!u.inReserve&&u.hp>0);cell.className='review-cell';cell.textContent=`${String.fromCharCode(65+x)}${y+1}`;if(u){const token=document.createElement('b');token.className='review-token '+u.owner;token.textContent=Rules.CONFIG.units[u.type].glyph;const hp=document.createElement('small');hp.textContent=String(u.hp);token.append(hp);cell.append(token);cell.title=`${u.owner==='white'?'白':'黑'}${unitTypeName(u.type)} ${u.hp}/${u.maxHp} HP`;}board.append(cell);}wrap.append(board);
 const reserve=document.createElement('p');reserve.textContent='備戰：'+(!reserveKnown?'舊紀錄未保留':(rows.filter(u=>u.inReserve&&u.hp>0).map(u=>`${sideName(u.owner)}將 ${u.hp}/${u.maxHp}`).join('、')||'無'));wrap.append(reserve);return wrap;
}
function openRoundReview(round,opener){
 const r=G.roundHistory.find(x=>x.round===round);if(!r)return;reviewOpener=opener;const root=$('#reviewBoards');root.replaceChildren();
 const decode=t=>({id:t[0],owner:t[1]?'black':'white',type:['general','shield','spear'][t[2]],x:t[3],y:t[4],hp:t[5],maxHp:t[6],inReserve:!!t[7]});
 const historicalMax=(u,before)=>{if(u.type!=='general')return Rules.CONFIG.units[u.type].maxHp;const promos=G.roundHistory.filter(h=>h.round<(before?r.round:r.round+1)).flatMap(h=>h.promotions||[]).filter(p=>p.owner===u.owner);const level=(promos.at(-1)?.level||1)-1;return Rules.CONFIG.units.general.levels[level].maxHp;};
 const before=r.visual?.before?.map(decode),fallback=r.hp.map(u=>({...u,x:u.coord.charCodeAt(0)-65,y:Number(u.coord[1])-1,hp:u.before,maxHp:historicalMax(u,true)}));
 const after=r.hp.filter(u=>u.after>0).map(u=>({...u,x:u.coord.charCodeAt(0)-65,y:Number(u.coord[1])-1,hp:u.after,maxHp:r.promotions.find(v=>v.coord===u.coord)?.maxHp||before?.find(v=>v.id===u.id)?.maxHp||historicalMax(u,false)}));
 after.push(...(r.visual?.reserve||[]).map(decode));
 root.append(reviewGrid(before?'落子前':'佈陣後、交戰前',before||fallback,{white:r.morale.white.start,black:r.morale.black.start},!!before),reviewGrid('結算後',after,{white:r.morale.white.final,black:r.morale.black.final},!!r.visual));
 $('#reviewTitle').textContent=`第 ${round} 輪公開回看`;
 $('#reviewExplanation').textContent='只還原公開資料，不可在原局改手或重擲。'+(before?'':'此舊紀錄沒有落子前盤面，以下明確顯示佈陣後盤面。');
 $('#reviewEvents').textContent=Rules.SIDES.map(s=>`${sideName(s)} ${moveWithCoordinate(r.moves[s])}；${r.skills.filter(k=>k.side===s).map(k=>`${k.actor||''}${Rules.settingsFor(G).skills[k.skill]?.name||'技能'}${k.target?'→'+k.target:''}：${k.status==='activated'?'實扣'+k.cost:'未觸發／費0'}`).join('、')||'不放技能'}`).join('；')+'。HP：'+r.hp.filter(u=>u.before!==u.after||u.healed!==u.before).map(u=>`${u.coord} ${u.before}→補後${u.healed}→${u.after}`).join('；');
 $('#roundReview').showModal();$('#reviewTitle').focus({preventScroll:true});
}
function renderSurroundDiagrams(){const root=$('#surroundDiagrams');if(!root||root.children.length)return;
 for(const [title,hp,caption]of [['封最後一氣，敵棋存活',4,'兩枚白棋封住角落黑棋最後一氣；戰後仍存活且未計分，每枚 +'],['同輪陣亡只計擊殺',0,'同一盤面黑棋被擊倒：只算擊殺，包圍 +0；已計分 ID 重派也不能重領。']]){
 const f=document.createElement('figure'),h=document.createElement('b');h.textContent=title;f.append(h);const diagram=document.createElement('pre');diagram.textContent=`  A B\n1 黑 白\n2 白 ·\n黑棋戰後 HP ${hp}`;f.append(diagram);const c=document.createElement('figcaption');c.textContent=caption+(hp?Rules.settingsFor(G).surroundMoralePerUnit+'，每輪上限 +'+Rules.settingsFor(G).surroundMoraleCap+'。':'');f.append(c);root.append(f);}
}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(b?.dataset.reviewRound)openRoundReview(Number(b.dataset.reviewRound),b);if(b?.id==='closeReview')$('#roundReview').close();});
document.addEventListener('DOMContentLoaded',()=>{$('#roundReview').addEventListener('close',()=>{(reviewOpener?.isConnected?reviewOpener:$('#resultRestart')).focus({preventScroll:true});});renderSurroundDiagrams();const observer=new ResizeObserver(entries=>{document.documentElement.style.setProperty('--dock-height',Math.ceil(entries[0].target.getBoundingClientRect().height)+'px');});observer.observe($('#turnDock'));const gridObserver=new ResizeObserver(()=>{
 if(document.activeElement?.closest('#board,[data-choice-panel="skill"],#useArt'))fitDraftBoard();
});gridObserver.observe($('#turnDock')); });
