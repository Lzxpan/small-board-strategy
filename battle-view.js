'use strict';

// Presentation of an already resolved round. Nothing here rolls dice, resolves
// combat, mutates authoritative state, or signals that a player may act.
(function (global) {
  const states = new WeakMap(), active = new Set();
  const storageKey = 'fangcun.battle-view.shown.v1';
  const preferenceKey = 'fangcun.battle-view.preference.v1';
  const glyphs = { general:'將', shield:'盾', spear:'槍' };
  const names = { white:'白方', black:'黑方' };
  const motion = global.matchMedia?.('(prefers-reduced-motion: reduce)');
  const ns = 'http://www.w3.org/2000/svg';
  let shown = [], preference = 'normal', sequence=0;
  try { const saved=JSON.parse(global.sessionStorage.getItem(storageKey)||'[]');if(Array.isArray(saved))shown=saved.filter(k=>typeof k==='string').slice(-128); } catch { /* Document-level dedup remains available. */ }
  try { const saved=global.localStorage.getItem(preferenceKey);if(['normal','fast','static'].includes(saved))preference=saved; } catch { /* Preference is optional. */ }

  function el(document,tag,className,text) { const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node; }
  function svg(document,tag,attributes) { const node=document.createElementNS(ns,tag);for(const [key,value]of Object.entries(attributes))node.setAttribute(key,String(value));return node; }
  function remember(key) { if(shown.includes(key))return;shown.push(key);shown=shown.slice(-128);try{global.sessionStorage.setItem(storageKey,JSON.stringify(shown));}catch{} }
  function validCoord(value) { return typeof value==='string'&&/^[A-G][1-7]$/.test(value); }
  function hpRows(settlement) { return (settlement?.hp||[]).filter(row=>Number.isInteger(row.id)&&validCoord(row.coord)&&glyphs[row.type]&&names[row.owner]&&['before','healed','after'].every(k=>Number.isInteger(row[k])&&row[k]>=0)); }
  function point(board,coord) {
    if(!validCoord(coord))return null;const cell=board.querySelector(`.cell[data-x="${coord.charCodeAt(0)-65}"][data-y="${Number(coord[1])-1}"]`);if(!cell)return null;
    const b=board.getBoundingClientRect(),r=cell.getBoundingClientRect();return{cell,x:r.x+r.width/2-b.x-board.clientLeft,y:r.y+r.height/2-b.y-board.clientTop,size:Math.min(r.width,r.height)};
  }
  function threeD() { return !!global.CSS?.supports?.('transform-style','preserve-3d')&&!!global.CSS?.supports?.('perspective','500px'); }
  function modeFor(data) { return data.flat||preference==='static'||motion?.matches||!threeD()||global.navigator?.deviceMemory<=2?'2d':'3d'; }
  function clearMarks(state) {
    for(const cell of state.marked){cell.classList.remove('fc-battle-affected','fc-battle-source','fc-battle-heal','fc-battle-guard','fc-battle-charge');for(const bar of cell.querySelectorAll('.unit-hp-bar'))bar.style.removeProperty('--display-hp-percent');}
    state.marked.clear();
  }
  function finish(state,reason='finished') {
    const ownedFocus=state.document.activeElement===state.skip;
    if(state.raf)global.cancelAnimationFrame(state.raf);state.raf=null;state.playing=false;active.delete(state);if(state.waiters){for(const resolve of state.waiters)resolve();state.waiters.clear();}
    state.board.classList.remove('fc-battle-playing');state.board.dataset.battleState='settled';state.skip.hidden=true;
    state.overlay?.remove();state.overlay=null;clearMarks(state);
    if(state.timing&&!state.timing.completedAt){state.timing.completedAt=global.performance.now();state.timing.elapsedMs=state.timing.completedAt-state.timing.startedAt;state.timing.reason=reason;state.timing.meanFrameGapMs=state.timing.frames?state.timing.frameGapTotalMs/state.timing.frames:0;}
    if(ownedFocus)state.options.querySelector('summary').focus({preventScroll:true});
  }
  function create(board) {
    const document=board.ownerDocument,controls=el(document,'div','fc-battle-controls'),options=el(document,'details','fc-battle-options');
    const summary=el(document,'summary','', '交戰演出'),label=el(document,'label','', '演出方式 '),select=el(document,'select','fc-battle-speed');
    select.setAttribute('aria-label','交戰演出方式');for(const [value,text]of [['normal','正常3D'],['fast','快速3D'],['static','2D靜態']]){const option=el(document,'option','',text);option.value=value;select.append(option);}select.value=preference;label.append(select);options.append(summary,label);
    const skip=el(document,'button','fc-battle-skip','略過交戰動畫');skip.type='button';skip.hidden=true;
    const status=el(document,'p','fc-battle-live');status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');
    controls.append(options,skip,status);board.insertAdjacentElement('afterend',controls);
    const state={board,document,controls,options,select,skip,status,overlay:null,key:null,rows:[],data:null,marked:new Set(),playing:false,raf:null,phase:null,timing:null,lastFrame:null,sequence:++sequence};
    skip.addEventListener('click',()=>finish(state,'skipped'));
    select.addEventListener('change',()=>{preference=select.value;try{global.localStorage.setItem(preferenceKey,preference);}catch{}if(state.playing)finish(state,'preference-changed');});
    state.resize=typeof global.ResizeObserver==='function'?new global.ResizeObserver(()=>{if(state.playing)draw(state);}):null;state.resize?.observe(board);
    board.classList.add('fc-battle-board');states.set(board,state);return state;
  }
  function labelFor(row) { return `${row.coord}${glyphs[row.type]} HP ${row.before}→${row.healed}→${row.after}${row.after===0?'，陣亡':''}`; }
  function announce(state) {
    const s=state.data.settlement,parts=state.rows.filter(r=>r.before!==r.healed||r.healed!==r.after).map(labelFor);
    const attacks=(s.attackEvents||[]).filter(event=>validCoord(event.from)&&validCoord(event.to)&&Number.isFinite(event.share));
    if(attacks.length<=12)for(const event of attacks)parts.push(`${event.from}→${event.to}攻擊份額${event.share}${event.flank?`、夾擊${event.flank}`:''}，實扣HP見目標`);else parts.push(`${attacks.length}個攻擊方向同時交戰，實扣HP依各目標顯示`);
    for(const skill of s.skills||[])parts.push(`${skill.actor||names[skill.side]||''}${skill.skill==='guard'?'架盾':skill.skill==='charge'?'突刺':skill.skill==='heal'?'救援':'技能'}${skill.target?`→${skill.target}`:''}${skill.status==='activated'?'已發動':'未發動'}，費${skill.cost||0}`);
    for(const side of ['white','black'])if(s.morale?.[side]){const m=s.morale[side];parts.push(`${names[side]}士氣${m.start}→${m.final}`);}
    for(const promotion of s.promotions||[])parts.push(`${promotion.coord}將軍升級，${promotion.hp}/${promotion.oldMax}→${promotion.hp}/${promotion.maxHp}，當前HP不回復`);
    state.status.textContent=`第${s.round}輪已結算。${parts.length?parts.join('；'):'無傷亡。'}`;
  }
  function draw(state) {
    const {board,document,data}=state,s=data.settlement,mode=state.mode;state.boundCell=board.querySelector('.cell');
    if(!state.overlay){state.overlay=el(document,'div','fc-battle-overlay');state.overlay.setAttribute('aria-hidden','true');board.append(state.overlay);}
    state.overlay.dataset.phase=state.phase;state.overlay.dataset.mode=mode;state.overlay.replaceChildren();clearMarks(state);
    const edges=svg(document,'svg',{class:'fc-battle-traces',width:'100%',height:'100%','aria-hidden':'true'}),defs=svg(document,'defs',{});
    for(const side of ['white','black']){const marker=svg(document,'marker',{id:`fc-battle-arrow-${state.sequence}-${side}`,viewBox:'0 0 6 6',refX:5,refY:3,markerWidth:4,markerHeight:4,orient:'auto'});marker.append(svg(document,'path',{d:'M0 0 L6 3 L0 6 Z',fill:side==='white'?'#fff9bf':'#872bdb'}));defs.append(marker);}edges.append(defs);
    for(const event of s.attackEvents||[]){
      const from=point(board,event.from),to=point(board,event.to);if(!from||!to||!Number.isFinite(event.share)||event.share+(event.flank||0)<=0)continue;
      const source=state.rows.find(row=>row.id===event.sourceId)||data.units?.find(u=>u.id===event.sourceId);const type=source?.type||'spear';
      // Parallel tangent lanes stay within the two original cells and remain
      // visible beside the round stone and HP text; stones never move squares.
      const dx=to.x-from.x,dy=to.y-from.y,len=Math.hypot(dx,dy)||1,offset=from.size*.37,end=from.size*.12,px=-dy/len*offset,py=dx/len*offset;
      const path=svg(document,'line',{x1:from.x+dx/len*end+px,y1:from.y+dy/len*end+py,x2:to.x-dx/len*end+px,y2:to.y-dy/len*end+py,'marker-end':`url(#fc-battle-arrow-${state.sequence}-${event.side==='black'?'black':'white'})`,class:`fc-battle-trace fc-battle-trace-${type} fc-battle-trace-${event.side==='black'?'black':'white'}`});
      const title=svg(document,'title',{});title.textContent=`${event.from}→${event.to} 攻擊份額${event.share}${event.flank?`＋夾擊${event.flank}`:''}；不是實扣HP`;path.append(title);edges.append(path);from.cell.classList.add('fc-battle-source');state.marked.add(from.cell);
    }
    state.overlay.append(edges);
    for(const row of state.rows){
      const p=point(board,row.coord);if(!p)continue;const promoted=(s.promotions||[]).find(x=>x.coord===row.coord),skill=(s.skills||[]).find(x=>x.status==='activated'&&x.actor===row.coord);
      if(row.before===row.healed&&row.healed===row.after&&!promoted&&!skill)continue;
      p.cell.classList.add('fc-battle-affected');state.marked.add(p.cell);
      if(row.healed>row.before)p.cell.classList.add('fc-battle-heal');if(skill?.skill==='guard')p.cell.classList.add('fc-battle-guard');if(skill?.skill==='charge')p.cell.classList.add('fc-battle-charge');
      const hp=state.phase==='heal'?row.healed:row.after;
      // The engine supplies maxHp. Do not reproduce level or unit statistics here.
      const maxHp=promoted&&state.phase!=='accounts'?promoted.oldMax:row.maxHp;
      if(Number.isFinite(maxHp)&&maxHp>0)for(const bar of p.cell.querySelectorAll('.unit-hp-bar'))bar.style.setProperty('--display-hp-percent',`${Math.max(0,Math.min(100,hp/maxHp*100))}%`);
      const item=el(document,'div',`fc-battle-unit fc-battle-${row.owner}`);item.style.left=`${p.x}px`;item.style.top=`${p.y}px`;item.style.setProperty('--cell-size',`${p.size}px`);item.dataset.unitId=String(row.id);item.dataset.coord=row.coord;
      if(row.after===0){const ghost=el(document,'span',`fc-battle-ghost ${row.owner}`,glyphs[row.type]);if(Number.isFinite(row.maxHp)&&row.maxHp>0){const bar=el(document,'i','fc-battle-ghost-hp');bar.style.setProperty('--ghost-hp-percent',`${Math.max(0,Math.min(100,hp/row.maxHp*100))}%`);ghost.append(bar);}item.append(ghost);}
      const amount=el(document,'span','fc-battle-hp');amount.textContent=mode==='2d'&&row.healed>row.before?`${row.before}→${row.healed}→${row.after}HP`:state.phase==='heal'&&row.healed>row.before?`＋${row.healed-row.before} · ${row.healed}HP`:row.healed>row.after?`−${row.healed-row.after} · ${row.after}HP`:`${row.after}HP`;item.append(amount);
      if(row.healed>row.before){const ring=el(document,'span','fc-battle-heal-ring');item.append(ring);}
      if(skill?.skill==='guard')item.append(el(document,'span','fc-battle-shield','盾'));
      if(skill?.skill==='charge')item.append(el(document,'span','fc-battle-thrust'));
      if(skill?.skill==='heal')item.append(el(document,'span','fc-battle-command-ring'));
      if(promoted)item.append(el(document,'span','fc-battle-promotion',`Lv.${promoted.level} · HP不回復`));
      if(row.after===0)item.append(el(document,'span','fc-battle-death',row.type==='general'?'將軍陣亡':'陣亡'));
      state.overlay.append(item);
    }
    const accounts=el(document,'div','fc-battle-accounts');for(const side of ['white','black'])if(s.morale?.[side]){const m=s.morale[side];accounts.append(el(document,'span','',`${names[side]} ${m.start}→${m.final}`));}state.overlay.append(accounts);
  }
  function phaseAt(elapsed,duration) { const ratio=elapsed/duration;return ratio<.2?'heal':ratio<.64?'attack':ratio<.84?'casualties':'accounts'; }
  function animateFrame(state,now) {
    if(!state.playing)return;if(state.lastFrame!==null){const gap=now-state.lastFrame;state.timing.frameGapTotalMs+=gap;state.timing.maxFrameGapMs=Math.max(state.timing.maxFrameGapMs,gap);state.timing.frames++;}state.lastFrame=now;
    const elapsed=now-state.timing.startedAt,next=phaseAt(elapsed,state.duration);if(next!==state.phase){state.phase=next;draw(state);}
    if(elapsed>=state.duration){finish(state,'finished');return;}state.raf=global.requestAnimationFrame(t=>animateFrame(state,t));
  }
  function render(board,data={}) {
    if(!board?.ownerDocument)return {played:false};const state=states.get(board)||create(board),s=data.settlement;
    if(!s||!Number.isInteger(s.round)||!Array.isArray(s.hp)){if(state.playing)finish(state,'no-settlement');return {played:false};}
    const key=JSON.stringify([data.gameId||null,data.profile||null,s.round]);
    if(state.key===key){if(data.animate===false&&state.playing)finish(state,'restored');else if(state.playing&&(!state.overlay?.isConnected||state.boundCell!==board.querySelector('.cell'))){if(!state.overlay?.isConnected)state.overlay=null;draw(state);}return {played:false,key};}
    if(state.playing)finish(state,'superseded');state.key=key;state.data=data;state.rows=hpRows(s);state.mode=modeFor(data);board.dataset.battleMode=state.mode;board.classList.toggle('fc-battle-flat',state.mode==='2d');announce(state);
    const seen=shown.includes(key);remember(key);const shouldPlay=data.animate!==false&&!seen&&!state.document.hidden;
    state.timing={key,mode:state.mode,requestedMs:0,startedAt:global.performance.now(),completedAt:null,elapsedMs:0,frames:0,frameGapTotalMs:0,maxFrameGapMs:0,meanFrameGapMs:0,reason:seen?'already-shown':data.animate===false?'restored':'pending'};
    if(!shouldPlay){finish(state,state.timing.reason);return {played:false,key};}
    state.duration=state.mode==='2d'?700:preference==='fast'?240:1200;state.timing.requestedMs=state.duration;state.playing=true;state.phase=state.mode==='2d'?'accounts':'heal';state.lastFrame=null;active.add(state);board.classList.add('fc-battle-playing');board.dataset.battleState='playing';state.skip.hidden=false;draw(state);state.raf=global.requestAnimationFrame(t=>animateFrame(state,t));return {played:true,key};
  }
  function whenIdle(board){const s=states.get(board);if(!s?.playing)return Promise.resolve();s.waiters ||=new Set();return new Promise(resolve=>s.waiters.add(resolve));}
  function skip(board) { const state=states.get(board);if(state)finish(state,'skipped'); }
  function destroy(board) { const state=states.get(board);if(!state)return;finish(state,'destroyed');state.resize?.disconnect();state.controls.remove();board.classList.remove('fc-battle-board','fc-battle-flat');delete board.dataset.battleState;delete board.dataset.battleMode;states.delete(board); }
  function getTiming(board) { const state=states.get(board);return state?.timing?{...state.timing,playing:state.playing}:null; }
  motion?.addEventListener?.('change',event=>{if(event.matches)for(const state of active)finish(state,'reduced-motion');});
  global.document?.addEventListener('visibilitychange',()=>{if(global.document.hidden)for(const state of active)finish(state,'backgrounded');});
  global.FangcunBattleView=Object.freeze({render,skip,destroy,getTiming,whenIdle});
})(typeof window==='undefined'?globalThis:window);
