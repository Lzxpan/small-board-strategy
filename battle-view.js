'use strict';

// Read-only cinema for an already resolved round. Animation never resolves a
// round, allocates damage, changes HP, or gates a remote player's actions.
(function (global) {
  const states=new WeakMap(),active=new Set();
  const storageKey='fangcun.battle-view.shown.v1',preferenceKey='fangcun.battle-view.preference.v1';
  const glyphs={general:'將',shield:'盾',spear:'槍'},names={white:'白方',black:'黑方'};
  const motion=global.matchMedia?.('(prefers-reduced-motion: reduce)');
  let shown=[],preference='normal',sequence=0;
  try{const saved=JSON.parse(global.sessionStorage.getItem(storageKey)||'[]');if(Array.isArray(saved))shown=saved.filter(k=>typeof k==='string').slice(-128);}catch{}
  try{const saved=global.localStorage.getItem(preferenceKey);if(['normal','fast','static'].includes(saved))preference=saved;}catch{}
  function el(doc,tag,cls,text){const n=doc.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}
  function svg(doc,tag,attrs){const n=doc.createElementNS('http://www.w3.org/2000/svg',tag);for(const[k,v]of Object.entries(attrs))n.setAttribute(k,String(v));return n;}
  function coord(c){return typeof c==='string'&&/^[A-G][1-7]$/.test(c);}
  function xy(c){return{x:c.charCodeAt(0)-65,y:Number(c[1])-1};}
  function rowsOf(s){return(s?.hp||[]).filter(r=>Number.isInteger(r.id)&&coord(r.coord)&&glyphs[r.type]&&names[r.owner]&&['before','healed','after'].every(k=>Number.isInteger(r[k])&&r[k]>=0));}
  function attacksOf(s,rows){
    // A flank bit is target metadata, never an attack share. A zero-share
    // source must not lunge, draw an arrow, or be announced as an attacker.
    return(s.attackEvents||[]).filter(e=>Number.isFinite(e.share)&&e.share>0&&coord(e.from)&&coord(e.to)
      &&rows.some(r=>r.id===e.sourceId&&r.coord===e.from&&r.owner===e.side)
      &&rows.some(r=>r.id===e.targetId&&r.coord===e.to&&r.owner!==e.side));
  }
  function remember(key){if(shown.includes(key))return;shown.push(key);shown=shown.slice(-128);try{global.sessionStorage.setItem(storageKey,JSON.stringify(shown));}catch{}}
  function threeD(){return!!global.CSS?.supports?.('transform-style','preserve-3d')&&!!global.CSS?.supports?.('perspective','500px');}
  function modeFor(data){return data.flat||preference==='static'||motion?.matches||!threeD()||global.navigator?.deviceMemory<=2?'2d':'3d';}
  function finish(s,reason='finished'){
    const owned=s.overlay?.contains(s.doc.activeElement)||s.doc.activeElement===s.skip;
    if(s.playing&&reason!=='finished')global.WarSound?.stop('battle');
    if(s.raf)global.cancelAnimationFrame(s.raf);s.raf=null;s.playing=false;active.delete(s);s.resize?.disconnect();s.resize=null;
    s.overlay?.remove();s.overlay=null;s.skip.hidden=true;s.board.classList.remove('fc-battle-playing');s.board.dataset.battleState='settled';
    if(s.timing&&!s.timing.completedAt){s.timing.completedAt=global.performance.now();s.timing.elapsedMs=s.timing.completedAt-s.timing.startedAt;s.timing.reason=reason;s.timing.meanFrameGapMs=s.timing.frames?s.timing.frameGapTotalMs/s.timing.frames:0;}
    for(const resolve of s.waiters)resolve();s.waiters.clear();
    if(owned){const target=s.opener?.isConnected&&s.opener!==s.doc.body&&s.opener!==s.doc.documentElement&&!s.opener.disabled&&!s.opener.closest('[hidden],[inert]')&&s.opener.getClientRects().length?s.opener:s.options.querySelector('summary');target?.focus({preventScroll:true});}
  }
  function durationFor(s){
    if(preference==='fast')return 500;
    if(s.mode==='2d')return 900;
    const r=s.data.settlement,m=r.morale;
    const turn=m?.white&&m.black&&(m.white.start-m.black.start)*(m.white.final-m.black.final)<0;
    return turn||s.data.terminal||r.deaths?.some(u=>u.type==='general')?2400:1600;
  }
  function playCue(s,phase){
    if(s.heard.has(phase))return;
    s.heard.add(phase);
    const r=s.data.settlement,fire=name=>global.WarSound?.effect(name,'battle');
    const skills=new Set(r.skills?.filter(k=>k.status==='activated').map(k=>k.skill));
    // Reduced motion jumps directly to the final frame. Give that frame one
    // audible cue as well, without replaying an interrupted 3D sequence.
    if(s.mode==='2d'&&phase==='accounts'&&s.heard.size===1){
      fire(skills.values().next().value||(r.promotions?.length?'promotion':s.attacks.length?'impact':'morale'));
      return;
    }
    if(phase==='heal'){
      if(skills.has('heal'))fire('heal');
      if(skills.has('guard'))fire('guard');
    }
    if(phase==='attack'){
      if(skills.has('charge'))fire('charge');
      if(s.attacks.length||s.rows.some(u=>u.healed>u.after))fire(s.attacks.some(x=>x.flank)?'flank':'impact');
    }
    if(phase==='casualties'&&r.deaths?.length)fire('death');
    if(phase==='accounts')fire(r.promotions?.length?'promotion':'morale');
  }
  function setPreference(s,value){
    const now=global.performance.now(),progress=s.playing?Math.min(1,(now-s.clockStart)/s.duration):0;
    preference=value;try{global.localStorage.setItem(preferenceKey,value);}catch{}s.select.value=value;
    if(s.playing){s.mode=modeFor(s.data);s.duration=durationFor(s);s.clockStart=now-s.duration*progress;s.phase=s.mode==='2d'?'accounts':phaseAt(s.duration*progress,s.duration);s.timing.mode=s.mode;s.timing.requestedMs=s.duration;update(s);}
  }
  function create(board){
    const doc=board.ownerDocument,controls=el(doc,'div','fc-battle-controls'),options=el(doc,'details','fc-battle-options');
    const summary=el(doc,'summary','','交戰演出'),label=el(doc,'label','','演出方式 '),select=el(doc,'select','fc-battle-speed');select.setAttribute('aria-label','交戰演出方式');
    for(const[value,text]of[['normal','正常3D'],['fast','快速演出'],['static','2D簡化']]){const o=el(doc,'option','',text);o.value=value;select.append(o);}select.value=preference;label.append(select);options.append(summary,label);
    const skip=el(doc,'button','fc-battle-skip','略過動畫');skip.type='button';skip.hidden=true;
    const status=el(doc,'p','fc-battle-live');status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');
    controls.append(options,skip,status);board.insertAdjacentElement('afterend',controls);
    const s={board,doc,controls,options,select,skip,status,overlay:null,key:null,playing:false,raf:null,waiters:new Set(),sequence:++sequence};
    skip.addEventListener('click',()=>finish(s,'skipped'));select.addEventListener('change',()=>setPreference(s,select.value));
    board.classList.add('fc-battle-board');states.set(board,s);return s;
  }
  function announce(s){
    const r=s.data.settlement,parts=s.rows.filter(u=>u.before!==u.healed||u.healed!==u.after).map(u=>`${u.coord}${glyphs[u.type]} HP ${u.before}→${u.healed}→${u.after}${u.after===0?'，陣亡':''}`);
    if(s.attacks.length<=12)for(const e of s.attacks)parts.push(`${e.from}→${e.to}攻擊份額${e.share}，實扣HP見目標`);
    else parts.push(`${s.attacks.length}個正值攻擊方向同時交戰，實扣HP依目標顯示`);
    for(const target of new Set(s.attacks.filter(e=>e.flank>0).map(e=>e.to)))parts.push(`${target}有夾擊`);
    for(const k of r.skills||[])parts.push(`${k.actor||names[k.side]||''}${{heal:'救援',guard:'架盾',charge:'突刺'}[k.skill]||'技能'}${k.target?`→${k.target}`:''}${k.status==='activated'?'已發動':'未發動'}，費${k.cost||0}`);
    for(const p of r.promotions||[])parts.push(`${p.coord}將軍升級，${p.hp}/${p.oldMax}→${p.hp}/${p.maxHp}，當前HP不回復`);
    for(const side of ['white','black'])if(r.morale?.[side])parts.push(`${names[side]}士氣${r.morale[side].start}→${r.morale[side].final}`);
    s.status.textContent=`第${r.round}輪已結算。${parts.length?parts.join('；'):'無交戰或技能效果。'}`;
  }
  function piece(doc,row,cls='fc-battle-piece'){return el(doc,'span',`${cls} ${row.owner}`,glyphs[row.type]);}
  function build(s){
    const {doc,rows,data}=s,r=data.settlement;
    const ids=new Set(s.attacks.flatMap(e=>[e.sourceId,e.targetId]));
    for(const u of rows)if(u.before!==u.healed||u.healed!==u.after||(r.promotions||[]).some(p=>p.coord===u.coord)||(r.skills||[]).some(k=>k.status==='activated'&&(k.actor===u.coord||k.target===u.coord)))ids.add(u.id);
    s.participants=rows.filter(u=>ids.has(u.id));
    const points=s.participants.map(u=>xy(u.coord));let minX=Math.min(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y)),maxX=Math.max(...points.map(p=>p.x)),maxY=Math.max(...points.map(p=>p.y));
    if(maxX===minX){if(maxX<6)maxX++;else minX--;}if(maxY===minY){if(maxY<6)maxY++;else minY--;}
    s.bounds={minX,minY,cols:maxX-minX+1,rows:maxY-minY+1};
    const win=el(doc,'section','fc-battle-overlay fc-battle-window');win.setAttribute('role','dialog');win.setAttribute('aria-modal','false');
    const head=el(doc,'header','fc-battle-window-head'),title=el(doc,'h2','',`第 ${r.round} 輪交戰`);title.id=`fc-battle-title-${s.sequence}`;win.setAttribute('aria-labelledby',title.id);
    const skip=el(doc,'button','fc-battle-window-skip','略過動畫');skip.type='button';skip.addEventListener('click',()=>finish(s,'skipped'));head.append(title,skip);
    const info=el(doc,'p','fc-battle-window-info','交鋒位移僅為演出；雙方同時出手，正式棋子不移格。');s.info=info;
    const field=el(doc,'div','fc-battle-field');field.setAttribute('aria-label','交戰區域與參戰棋子');field.style.setProperty('--cols',s.bounds.cols);field.style.setProperty('--rows',s.bounds.rows);
    for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){const cell=el(doc,'span','fc-battle-field-cell');cell.style.gridArea=`${y-minY+1} / ${x-minX+1}`;cell.setAttribute('aria-hidden','true');field.append(cell);}
    s.cards=new Map();
    for(const row of s.participants){
      const p=xy(row.coord),card=el(doc,'div',`fc-battle-unit fc-battle-${row.owner}`);card.dataset.unitId=row.id;card.dataset.coord=row.coord;card.dataset.type=row.type;card.style.gridArea=`${p.y-minY+1} / ${p.x-minX+1}`;
      const heading=el(doc,'div','fc-battle-unit-heading'),loc=el(doc,'b','fc-battle-location',row.coord),hp=el(doc,'span','fc-battle-hp');heading.append(loc,hp);
      const meter=el(doc,'span','fc-battle-meter');meter.setAttribute('aria-hidden','true');meter.append(el(doc,'i',''));
      const stone=piece(doc,row),effects=el(doc,'span','fc-battle-effects');
      if(row.healed>row.before)effects.append(el(doc,'span','fc-battle-heal-ring'));
      const skill=(r.skills||[]).find(k=>k.actor===row.coord&&k.status==='activated');
      if(skill)card.dataset.skill=skill.skill;
      if(row.healed>row.after)effects.append(el(doc,'span','impact-ink','−'+(row.healed-row.after)));
      if(skill?.skill==='charge')effects.append(el(doc,'span','thrust-seal',skill.art?'孤鋒':'突刺'));
      if(skill?.skill==='guard')effects.append(el(doc,'span','fc-battle-shield',skill.art?'鐵壁':'守'));
      if(skill?.skill==='heal')effects.append(el(doc,'span','fc-battle-command-ring'));
      if(row.after===0)effects.append(el(doc,'span','fc-battle-death',row.type==='general'?'將軍陣亡':'陣亡'));
      const promotion=(r.promotions||[]).find(p=>p.coord===row.coord);if(promotion)effects.append(el(doc,'span','fc-battle-promotion',`Lv.${promotion.level} · HP不回復`));
      if(s.attacks.some(e=>e.targetId===row.id&&e.flank>0))effects.append(el(doc,'span','fc-battle-flank','有夾擊'));
      card.append(heading,meter,stone,effects);field.append(card);s.cards.set(row.id,{card,hp,meter,stone,promotion});
    }
    const traces=svg(doc,'svg',{class:'fc-battle-traces',viewBox:`0 0 ${s.bounds.cols*100} ${s.bounds.rows*100}`,preserveAspectRatio:'none','aria-hidden':'true'});
    s.strikers=[];
    for(const e of s.attacks){
      const from=xy(e.from),to=xy(e.to),source=rows.find(u=>u.id===e.sourceId);
      const trace=svg(doc,'line',{class:`fc-battle-trace fc-battle-trace-${source.type}`,x1:(from.x-minX+.5)*100,y1:(from.y-minY+.65)*100,x2:(to.x-minX+.5)*100,y2:(to.y-minY+.65)*100});
      if(r.skills?.some(k=>k.status==='activated'&&k.skill==='charge'&&k.actor===e.from))trace.classList.add('charge-stroke');
      trace.dataset.sourceId=e.sourceId;trace.dataset.targetId=e.targetId;trace.dataset.share=e.share;
      const title=svg(doc,'title',{});title.textContent=`${e.from}→${e.to} 攻擊份額${e.share}；不是實扣HP`;trace.append(title);traces.append(trace);
      const striker=piece(doc,source,`fc-battle-striker fc-battle-striker-${source.type}`);striker.setAttribute('aria-hidden','true');striker.dataset.sourceId=e.sourceId;striker.dataset.targetId=e.targetId;field.append(striker);s.strikers.push({node:striker,from,to});
    }
    field.append(traces);s.field=field;
    const accounts=el(doc,'div','fc-battle-accounts');for(const side of ['white','black'])if(r.morale?.[side]){const m=r.morale[side];accounts.append(el(doc,'span','',`${names[side]}士氣 ${m.start}→${m.final}`));}
    const skills=el(doc,'p','fc-battle-skill-report',(r.skills||[]).map(k=>{const target=k.skill==='heal'?rows.find(u=>u.coord===k.target):null;return `${k.actor||''}${{guard:'架盾',charge:'突刺',heal:'救援'}[k.skill]||'不放技能'}：${k.status==='activated'?'發動':'未發動'}，費 ${k.cost||0}${target?`；${target.coord} HP ${target.before}→${target.healed}→${target.after}`:''}`;}).join('；'));
    const controls=el(doc,'div','fc-battle-window-controls');for(const[value,text]of[['fast','快速演出'],['static','2D簡化']]){const b=el(doc,'button','',text);b.type='button';b.dataset.mode=value;b.addEventListener('click',()=>setPreference(s,value));controls.append(b);}
    win.append(head,info,field,accounts,skills,controls);s.overlay=win;doc.body.append(win);
    s.resize=typeof global.ResizeObserver==='function'?new global.ResizeObserver(()=>position(s)):null;s.resize?.observe(field);position(s);update(s);
  }
  function position(s){
    if(!s.field)return;const box=s.field.getBoundingClientRect(),b=s.bounds,w=box.width/b.cols,h=box.height/b.rows;
    s.field.style.setProperty('--piece-size',`${Math.max(22,Math.min(58,Math.min(w,h)*.55))}px`);
    for(const {node,from,to}of s.strikers){node.style.left=`${(from.x-b.minX+.5)*w}px`;node.style.top=`${(from.y-b.minY+.65)*h}px`;node.style.setProperty('--attack-angle',`${Math.atan2((to.y-from.y)*h,(to.x-from.x)*w)*180/Math.PI}deg`);node.style.setProperty('--strike-x',`${(to.x-from.x)*w*.31}px`);node.style.setProperty('--strike-y',`${(to.y-from.y)*h*.31}px`);}
  }
  function update(s){
    if(!s.overlay)return;const {phase,mode}=s;s.overlay.dataset.phase=phase;s.overlay.dataset.mode=mode;s.board.dataset.battleMode=mode;
    playCue(s,phase);
    s.overlay.style.setProperty('--attack-ms',Math.round(s.duration*.35)+'ms');
    s.info.textContent=mode==='2d'?'2D結算：先救援、再同時交鋒；詳細分火保留於戰報。':({prepare:'列陣　雙方招式揭曉',heal:'運氣　先救援，再交鋒',attack:'交鋒　雙方同時出手',casualties:'戰果　檢視存亡',accounts:'收勢　士氣結算'})[phase];
    for(const b of s.overlay.querySelectorAll('.fc-battle-window-controls button'))b.setAttribute('aria-pressed',String(b.dataset.mode==='static'?mode==='2d':preference==='fast'&&mode!=='2d'));
    for(const row of s.participants){const {card,hp,meter,promotion}=s.cards.get(row.id),final=mode==='2d'||['attack','casualties','accounts'].includes(phase),healed=phase==='heal';const value=final?row.after:healed?row.healed:row.before;
      const max=promotion&&phase!=='accounts'&&mode!=='2d'?promotion.oldMax:row.maxHp;
      const label=mode==='2d'?`${row.after}/${max||'?'}`:`${value}/${max||'?'}${healed&&row.healed>row.before?` +${row.healed-row.before}`:''}`;
      if(hp.textContent!==label)hp.textContent=label;
      const width=Number.isFinite(max)&&max>0?`${Math.max(0,Math.min(100,value/max*100))}%`:'0%';if(meter.firstChild.style.width!==width)meter.firstChild.style.width=width;
      card.dataset.hit=row.healed>row.after?'true':'false';card.dataset.dead=row.after===0?'true':'false';card.setAttribute('aria-label',`${names[row.owner]}${row.coord}${glyphs[row.type]}，HP ${row.before}→${row.healed}→${row.after}，上限${max||'未知'}${row.after===0?'，陣亡':''}`);
    }
  }
  function phaseAt(elapsed,duration){const t=elapsed/duration;return t<.1?'prepare':t<.3?'heal':t<.65?'attack':t<.78?'casualties':'accounts';}
  function frame(s,now){if(!s.playing)return;if(s.lastFrame!=null){const gap=now-s.lastFrame;s.timing.frameGapTotalMs+=gap;s.timing.maxFrameGapMs=Math.max(s.timing.maxFrameGapMs,gap);s.timing.frames++;}s.lastFrame=now;
    const elapsed=now-s.clockStart,next=s.mode==='2d'?'accounts':phaseAt(elapsed,s.duration);if(next!==s.phase){s.phase=next;update(s);}if(elapsed>=s.duration){finish(s);return;}s.raf=global.requestAnimationFrame(t=>frame(s,t));}
  function render(board,data={}){
    if(!board?.ownerDocument)return{played:false};const s=states.get(board)||create(board),r=data.settlement;
    if(!r||!Number.isInteger(r.round)||!Array.isArray(r.hp)){if(s.playing)finish(s,'no-settlement');return{played:false};}
    const key=JSON.stringify([data.gameId||null,data.profile||null,r.round]);
    if(s.key===key){if(data.animate===false&&s.playing)finish(s,'restored');return{played:false,key};}
    if(s.playing)finish(s,'superseded');s.key=key;s.data=data;s.rows=rowsOf(r);s.attacks=attacksOf(r,s.rows);s.mode=modeFor(data);board.dataset.battleMode=s.mode;announce(s);
    const seen=shown.includes(key);remember(key);
    const effects=s.attacks.length||s.rows.some(u=>u.before!==u.healed||u.healed!==u.after)||(r.skills||[]).some(k=>k.status==='activated'&&s.rows.some(u=>u.coord===k.actor||u.coord===k.target))||(r.promotions||[]).some(p=>s.rows.some(u=>u.coord===p.coord));
    s.timing={key,mode:s.mode,requestedMs:0,startedAt:global.performance.now(),completedAt:null,elapsedMs:0,frames:0,frameGapTotalMs:0,maxFrameGapMs:0,meanFrameGapMs:0};
    if(data.animate===false||seen||s.doc.hidden||!effects){finish(s,!effects?'no-effects':seen?'already-shown':data.animate===false?'restored':'backgrounded');return{played:false,key};}
    s.heard=new Set();s.duration=durationFor(s);s.timing.requestedMs=s.duration;s.playing=true;s.phase=s.mode==='2d'?'accounts':'prepare';s.lastFrame=null;s.opener=s.doc.activeElement;
    s.clockStart=s.timing.startedAt;active.add(s);board.classList.add('fc-battle-playing');board.dataset.battleState='playing';build(s);s.raf=global.requestAnimationFrame(t=>frame(s,t));return{played:true,key};
  }
  function whenIdle(board){const s=states.get(board);return s?.playing?new Promise(resolve=>s.waiters.add(resolve)):Promise.resolve();}
  function skip(board){const s=states.get(board);if(s)finish(s,'skipped');}
  function destroy(board){const s=states.get(board);if(!s)return;finish(s,'destroyed');s.controls.remove();board.classList.remove('fc-battle-board','fc-battle-flat');delete board.dataset.battleState;delete board.dataset.battleMode;states.delete(board);}
  function getTiming(board){const s=states.get(board);return s?.timing?{...s.timing,playing:s.playing}:null;}
  motion?.addEventListener?.('change',e=>{if(e.matches)for(const s of active){s.mode='2d';s.phase='accounts';update(s);}});
  global.document?.addEventListener('visibilitychange',()=>{if(global.document.hidden)for(const s of active)finish(s,'backgrounded');});
  global.document?.addEventListener('keydown',e=>{if(e.key==='Escape'&&active.size){e.preventDefault();for(const s of active)finish(s,'keyboard-skip');}});
  global.FangcunBattleView=Object.freeze({render,skip,destroy,getTiming,whenIdle,
    getPreference:()=>preference,
    setPreference(board,value){
      if(!['normal','fast','static'].includes(value))return;
      const state=states.get(board);
      if(state)setPreference(state,value);
      else{preference=value;try{global.localStorage.setItem(preferenceKey,value);}catch{}}
    }
  });
})(typeof window==='undefined'?globalThis:window);
