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
  try{const saved=global.localStorage.getItem(preferenceKey);if(['normal','fast','static','direct'].includes(saved))preference=saved;}catch{}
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
  // Warm only the armies on the board. The matching lightweight portrait
  // stays visible until its own atlas is ready, including on a slow network.
  const atlases=new Map();
  const atlasKey=row=>row.owner+'-'+row.type;
  function warmUp(rows){
    if(!global.Image)return;
    for(const row of rows || []){
      const key=atlasKey(row);
      if(atlases.has(key) || !names[row.owner] || !glyphs[row.type])continue;
      const img=new Image();
      img.src='assets/warriors/'+key+'.webp';
      atlases.set(key,img);
    }
  }
  function modeFor(data){return preference==='direct'?'direct':data.flat||preference==='static'||motion?.matches||!threeD()||global.navigator?.deviceMemory<=2?'2d':'3d';}
  function finish(s,reason='finished'){
    const wasPlaying=s.playing;
    const owned=s.overlay?.contains(s.doc.activeElement)||s.doc.activeElement===s.skip;
    if(s.playing&&reason!=='finished')global.WarSound?.stop('battle');
    if(s.raf)global.cancelAnimationFrame(s.raf);s.raf=null;s.playing=false;active.delete(s);s.resize?.disconnect();s.resize=null;
    s.overlay?.remove();s.overlay=null;s.skip.hidden=true;s.board.classList.remove('fc-battle-playing');s.board.dataset.battleState='settled';
    if(s.timing&&!s.timing.completedAt){s.timing.completedAt=global.performance.now();s.timing.elapsedMs=s.timing.completedAt-s.timing.startedAt;s.timing.reason=reason;s.timing.meanFrameGapMs=s.timing.frames?s.timing.frameGapTotalMs/s.timing.frames:0;}
    if(wasPlaying) {
      if(reason!=='destroyed'&&reason!=='superseded')announce(s);
      s.data.onFrame?.();
    }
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
    if(phase==='windup')fire('charge');
    if(phase==='attack'){
      if(s.attacks.length||s.rows.some(u=>u.healed>u.after))fire(s.attacks.some(x=>x.flank)?'flank':'impact');
    }
    if(phase==='casualties'&&r.deaths?.length)fire('death');
    if(phase==='accounts')fire(r.promotions?.length?'promotion':'morale');
  }
  function setPreference(s,value){
    const now=global.performance.now(),progress=s.playing?Math.min(1,(now-s.clockStart)/s.duration):0;
    preference=value;try{global.localStorage.setItem(preferenceKey,value);}catch{}s.select.value=value;
    if(value==='direct'&&s.playing){finish(s,'direct');return;}
    if(s.playing){s.mode=modeFor(s.data);s.duration=durationFor(s);s.clockStart=now-s.duration*progress;s.phase=s.mode==='2d'?'accounts':phaseAt(s.duration*progress,s.duration);s.timing.mode=s.mode;s.timing.requestedMs=s.duration;update(s);}
  }
  function create(board){
    const doc=board.ownerDocument,controls=el(doc,'div','fc-battle-controls'),options=el(doc,'details','fc-battle-options');
    const summary=el(doc,'summary','','交戰演出'),label=el(doc,'label','','演出方式 '),select=el(doc,'select','fc-battle-speed');select.setAttribute('aria-label','交戰演出方式');
    for(const[value,text]of[['normal','正常3D'],['fast','快速演出'],['static','2D簡化'],['direct','直接結算']]){const o=el(doc,'option','',text);o.value=value;select.append(o);}select.value=preference;label.append(select);options.append(summary,label);
    const skip=el(doc,'button','fc-battle-skip','略過動畫');skip.type='button';skip.hidden=true;
    const status=el(doc,'p','fc-battle-live');status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');
    controls.append(options,skip,status);board.insertAdjacentElement('afterend',controls);
    const s={board,doc,controls,options,select,skip,status,overlay:null,key:null,playing:false,raf:null,waiters:new Set(),sequence:++sequence};
    skip.addEventListener('click',()=>finish(s,'skipped'));select.addEventListener('change',()=>setPreference(s,select.value));
    board.classList.add('fc-battle-board');states.set(board,s);return s;
  }
  function announce(s){
    if(s.announced===s.key)return;
    s.announced=s.key;
    const r=s.data.settlement,parts=s.rows.filter(u=>u.before!==u.healed||u.healed!==u.after).map(u=>`${u.coord}${glyphs[u.type]} HP ${u.before}→${u.healed}→${u.after}${u.after===0?'，陣亡':''}`);
    if(s.attacks.length<=12)for(const e of s.attacks)parts.push(`${e.from}→${e.to}攻擊份額${e.share}，實扣HP見目標`);
    else parts.push(`${s.attacks.length}個正值攻擊方向同時交戰，實扣HP依目標顯示`);
    for(const target of new Set(s.attacks.filter(e=>e.flank>0).map(e=>e.to)))parts.push(`${target}有夾擊`);
    for(const k of r.skills||[])parts.push(`${k.actor||names[k.side]||''}${{heal:'救援',guard:'架盾',charge:'突刺'}[k.skill]||'技能'}${k.target?`→${k.target}`:''}${k.status==='activated'?'已發動':'未發動'}，費${k.cost||0}`);
    for(const p of r.promotions||[])parts.push(`${p.coord}將軍升級，${p.hp}/${p.oldMax}→${p.hp}/${p.maxHp}，當前HP不回復`);
    for(const side of ['white','black'])if(r.morale?.[side])parts.push(`${names[side]}士氣${r.morale[side].start}→${r.morale[side].final}`);
    s.status.textContent=`第${r.round}輪已結算。${parts.length?parts.join('；'):'無交戰或技能效果。'}`;
  }
  // For small engagements, stage a face-off. Keep the real coordinates
  // above the fighters. Larger fronts retain their board adjacency.
  function formation(units,attacks){
    const spots=new Map(),teams=['white','black'].map(side=>units.filter(u=>u.owner===side)
      .sort((a,b)=>xy(a.coord).y-xy(b.coord).y||xy(a.coord).x-xy(b.coord).x));
    const size=Math.max(...teams.map(t=>t.length));
    if(size<=3&&teams.every(t=>t.length)){
      // Keep opposing attack pairs on the same row where possible.
      const [white,black]=teams;
      white.forEach((u,i)=>spots.set(u.id,{x:0,y:i+(size-white.length)/2}));
      const lanes=black.map((_,i)=>i+(size-black.length)/2);
      for(const u of black){
        const target=attacks.find(a=>a.sourceId===u.id)?.targetId ??
          attacks.find(a=>a.targetId===u.id)?.sourceId;
        if(target==null)continue;
        const y=spots.get(target).y;
        const best=lanes.reduce((a,b)=>Math.abs(a-y)<=Math.abs(b-y)?a:b);
        spots.set(u.id,{x:1,y:best});
        lanes.splice(lanes.indexOf(best),1);
      }
      for(const u of black)if(!spots.has(u.id))spots.set(u.id,{x:1,y:lanes.shift()});
      return {cols:2,rows:size,spots};
    }
    const axis=k=>[...new Set(units.map(u=>xy(u.coord)[k]))].sort((a,b)=>a-b);
    const xs=axis('x'),ys=axis('y');
    for(const u of units){
      const {x,y}=xy(u.coord);
      spots.set(u.id,{x:xs.indexOf(x),y:ys.indexOf(y)});
    }
    return {cols:xs.length,rows:ys.length,spots};
  }

  // Mirrors the atlas layout in scripts/sculpt-warriors.py. Sample the
  // existing settlement clock, so skipping and speed changes cannot drift.
  const contact=.37;
  const ramp=(t,start,end)=>Math.max(0,Math.min(1,(t-start)/(end-start)));
  function pose(s,t){
    if(s.mode==='2d')return;
    if(t>=.24 && t<contact && !s.heard.has('windup') && s.attacks.some(e=>s.cards.get(e.sourceId).row.type==='spear'))
      playCue(s,'windup');
    const travel=ramp(t,.295,contact)*(1-ramp(t,.432,.56));
    const recoil=Math.sin(Math.PI*ramp(t,.48,.645));
    const cast=1-Math.abs(2*ramp(t,.055,.24)-1);
    for(const unit of s.cards.values()){
      const {row,stone,model,strike,skill}=unit;
      if(!unit.ready && atlases.get(atlasKey(row))?.naturalWidth){
        unit.ready=true;
        model.classList.add('has-poses');
      }
      const hit=row.after<row.healed;
      let frame=Math.floor(t*11)%4;
      if(!row.after && t>=.65)frame=21+Math.round(3*ramp(t,.65,.78));
      else if(hit && t>=.48 && t<.645)frame=17+Math.floor(4*ramp(t,.48,.645));
      else if(strike && t>=.205 && t<.54)
        frame=t<contact?4+Math.floor(6*ramp(t,.205,contact)):10+Math.round(6*ramp(t,.401,.54));
      else if(skill && skill.skill!=='charge' && cast>0)frame=25+Math.round(cast*4);
      if(unit.frame!==frame){
        model.style.backgroundPosition=(frame%5*25)+'% '+(Math.floor(frame/5)*20)+'%';
        unit.frame=frame;
      }
      const push=hit?unit.facing*recoil*.07:0;
      const x=unit.dx*travel-push, y=unit.dy*travel-.035*(hit?recoil:0);
      if(x||y||unit.moving){
        stone.style.transform='translate('+x*100+'%,'+y*100+'%) scale('+(1+travel*(strike ? .08 : 0))+')';
        unit.moving=!!(x||y);
      }
    }
  }
  function build(s){
    const {doc,rows,data}=s,r=data.settlement;
    const ids=new Set(s.attacks.flatMap(e=>[e.sourceId,e.targetId]));
    for(const u of rows)if(u.before!==u.healed||u.healed!==u.after||(r.promotions||[]).some(p=>p.coord===u.coord)||(r.skills||[]).some(k=>k.status==='activated'&&(k.actor===u.coord||k.target===u.coord)))ids.add(u.id);
    s.participants=rows.filter(u=>ids.has(u.id));
    const {spots,cols,rows:height}=s.bounds=formation(s.participants,s.attacks);
    const win=el(doc,'section','fc-battle-overlay fc-battle-window');win.setAttribute('role','dialog');win.setAttribute('aria-modal','false');
    const head=el(doc,'header','fc-battle-window-head'),title=el(doc,'h2','',`第 ${r.round} 輪交戰`);title.id=`fc-battle-title-${s.sequence}`;win.setAttribute('aria-labelledby',title.id);
    const skip=el(doc,'button','fc-battle-window-skip','略過動畫');skip.type='button';skip.addEventListener('click',()=>finish(s,'skipped'));head.append(title,skip);
    const info=el(doc,'p','fc-battle-window-info','交鋒位移僅為演出；雙方同時出手，正式棋子不移格。');s.info=info;
    const field=el(doc,'div','fc-battle-field');field.setAttribute('aria-label','交戰區域與參戰棋子');field.style.setProperty('--cols',s.bounds.cols);field.style.setProperty('--rows',s.bounds.rows);
    field.dataset.dense=String(Math.max(cols,height)>4);
    field.dataset.duel=String(height===1 && cols<=2);
    field.dataset.contact=String(s.attacks.length>0);
    s.cards=new Map();
    for(const row of s.participants){
      const p=spots.get(row.id),card=el(doc,'div',`fc-battle-unit fc-battle-${row.owner}`);card.dataset.unitId=row.id;card.dataset.coord=row.coord;card.dataset.type=row.type;
      card.style.left=p.x*100/cols+'%';
      card.style.top=p.y*100/height+'%';
      const heading=el(doc,'div','fc-battle-unit-heading');
      const loc=el(doc,'b','fc-battle-location',row.coord),hp=el(doc,'span','fc-battle-hp');
      const role=el(doc,'span','fc-battle-role',names[row.owner][0]);
      role.append(el(doc,'span','fc-battle-glyph',glyphs[row.type]));
      heading.append(loc,role,hp);
      const meter=el(doc,'span','fc-battle-meter');meter.setAttribute('aria-hidden','true');meter.append(el(doc,'i',''));
      const stone=el(doc,'span','fc-battle-piece '+row.owner),model=el(doc,'span','fc-warrior');
      const effects=el(doc,'span','fc-battle-effects');
      stone.setAttribute('aria-hidden','true');
      stone.append(model);
      // Each character advances once, even when its attack is split. All
      // other positive directions still receive a trail. Never infer a source.
      const strike=s.attacks.find(e=>e.sourceId===row.id);
      const dest=strike?spots.get(strike.targetId):null;
      const dx=dest?dest.x-p.x:0,dy=dest?dest.y-p.y:0;
      const facing=Math.sign(dx)||(row.owner==='white'?1:-1);
      model.style.transform='scaleX('+facing+')';
      if(strike)card.dataset.strikes=strike.to;
      if(row.healed>row.after){
        const spark=el(doc,'i','fc-impact');
        const mutual=strike&&s.attacks.some(e=>e.sourceId===strike.targetId&&e.targetId===row.id);
        if(mutual&&dy===0)spark.style.left=(facing===1?'100%':'0%');
        else if(strike)spark.style.left=(50+facing*24)+'%';
        effects.append(spark);
      }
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
      card.append(heading,meter,stone,effects);field.append(card);s.cards.set(row.id,{card,hp,meter,stone,model,promotion,row,strike,skill,facing,
        dx,dy:Math.sign(dy)*Math.min(.24,Math.abs(dy)*.34)});
    }
    const traces=svg(doc,'svg',{class:'fc-battle-traces',viewBox:`0 0 ${s.bounds.cols*100} ${s.bounds.rows*100}`,preserveAspectRatio:'none','aria-hidden':'true'});
    for(const e of s.attacks){
      const from=spots.get(e.sourceId),to=spots.get(e.targetId),source=rows.find(u=>u.id===e.sourceId);
      // Opposing strokes bow to opposite sides of the contact line.
      const x=(from.x+.5)*100,y=(from.y+.63)*100;
      const dx=(to.x-from.x)*100,dy=(to.y-from.y)*100;
      const path=`M ${x} ${y} q ${dx*.5+dy*.14} ${dy*.5-dx*.14} ${dx} ${dy}`;
      const trace=svg(doc,'path',{class:`fc-battle-trace fc-battle-trace-${source.type}`,d:path,fill:'none',pathLength:1});
      if(r.skills?.some(k=>k.status==='activated'&&k.skill==='charge'&&k.actor===e.from))trace.classList.add('charge-stroke');
      trace.dataset.sourceId=e.sourceId;trace.dataset.targetId=e.targetId;trace.dataset.share=e.share;
      const title=svg(doc,'title',{});title.textContent=`${e.from}→${e.to} 攻擊份額${e.share}；不是實扣HP`;trace.append(title);traces.append(trace);
    }
    field.append(traces);s.field=field;
    const accounts=el(doc,'div','fc-battle-accounts');
    s.totals=[];
    for(const side of ['white','black'])if(r.morale?.[side]){
      const {start,final}=r.morale[side],node=el(doc,'span','');
      accounts.append(node);
      s.totals.push({node,label:names[side]+'士氣 '+start,final});
    }
    const skills=el(doc,'p','fc-battle-skill-report');
    s.skillText=skills;
    s.skillLines=(r.skills||[]).map(k=>{
      const target=k.skill==='heal'?rows.find(u=>u.coord===k.target):null;
      const name={guard:'架盾',charge:'突刺',heal:'救援'}[k.skill]||'不放技能';
      const active=k.status==='activated';
      const start=`${k.actor||''}${name}${target?' → '+target.coord:''}`;
      const final=`${start}　${active?'發動':'未發動'}，費 ${k.cost||0}`;
      return {start,final:active&&target?final+`　HP ${target.before}→${target.healed}→${target.after}`:final};
    });
    const controls=el(doc,'div','fc-battle-window-controls');for(const[value,text]of[['fast','快速演出'],['static','2D簡化'],['direct','直接結算']]){const b=el(doc,'button','',text);b.type='button';b.dataset.mode=value;b.addEventListener('click',()=>setPreference(s,value));controls.append(b);}
    win.append(head,info,field,accounts,skills,controls);s.overlay=win;doc.body.append(win);
    s.resize=typeof global.ResizeObserver==='function'?new global.ResizeObserver(()=>position(s)):null;s.resize?.observe(field);position(s);update(s);
  }
  function position(s){
    if(!s.field)return;const box=s.field.getBoundingClientRect(),b=s.bounds,w=box.width/b.cols,h=box.height/b.rows;
    const height=Math.max(17,Math.min(h-(w<85?22:37),w*.92));
    for(const u of s.cards.values()){
      if(!u.strike)continue;
      // On shallow rows close the extra space between opposing ranks.
      const inset=(.9-height/w)*.44;
      u.dx=Math.sign(u.dx)*Math.min(.41,(u.row.type==='spear' ? .14 : .245)+inset);
    }
    s.field.style.setProperty('--piece-size',height+'px');
    s.field.dataset.tight=String(w<90 || h<85);
  }
  function update(s){
    if(!s.overlay)return;const {phase,mode}=s;s.overlay.dataset.phase=phase;s.overlay.dataset.mode=mode;s.board.dataset.battleMode=mode;
    s.data.onFrame?.();
    if(phase==='accounts')announce(s);
    playCue(s,phase);
    s.skillText.textContent=s.skillLines.map(k=>phase==='prepare'||phase==='heal'?k.start:k.final).join('　·　');
    for(const {node,label,final} of s.totals)
      node.textContent=label+(phase==='accounts'?' → '+final:'');
    if(mode==='3d')warmUp(s.participants);
    if(mode==='2d')for(const u of s.cards.values()){
      u.stone.style.transform='';u.model.style.backgroundPosition='';u.frame=null;
    }
    s.overlay.style.setProperty('--attack-ms',Math.round(s.duration*.35)+'ms');
    s.info.textContent=mode==='2d'?'2D結算：先救援、再同時交鋒；詳細分火保留於戰報。':({prepare:'列陣　雙方招式揭曉',heal:s.data.settlement.skills?.some(k=>k.skill==='heal'&&k.status==='activated')?'救援　回復後交鋒':'蓄勢　準備交鋒',attack:'交鋒　雙方同時出手',casualties:'戰果　檢視存亡',accounts:'收勢　士氣結算'})[phase];
    for(const b of s.overlay.querySelectorAll('.fc-battle-window-controls button'))b.setAttribute('aria-pressed',String(b.dataset.mode==='static'?mode==='2d':b.dataset.mode==='fast'&&preference==='fast'&&mode!=='2d'));
    for(const row of s.participants){const {card,hp,meter,promotion}=s.cards.get(row.id),final=mode==='2d'||['attack','casualties','accounts'].includes(phase),healed=phase==='heal';const value=final?row.after:healed?row.healed:row.before;
      const max=promotion&&phase!=='accounts'&&mode!=='2d'?promotion.oldMax:row.maxHp;
      const label=mode==='2d'?`${row.after}/${max||'?'}`:`${value}/${max||'?'}${healed&&row.healed>row.before?` +${row.healed-row.before}`:''}`;
      if(hp.textContent!==label)hp.textContent=label;
      const width=Number.isFinite(max)&&max>0?`${Math.max(0,Math.min(100,value/max*100))}%`:'0%';if(meter.firstChild.style.width!==width)meter.firstChild.style.width=width;
      card.dataset.hit=row.healed>row.after?'true':'false';card.dataset.dead=row.after===0?'true':'false';card.setAttribute('aria-label',`${names[row.owner]}${row.coord}${glyphs[row.type]}，HP ${row.before}→${row.healed}→${row.after}，上限${max||'未知'}${row.after===0?'，陣亡':''}`);
    }
  }
  function phaseAt(elapsed,duration){const t=elapsed/duration;return t<.1?'prepare':t<contact?'heal':t<.65?'attack':t<.78?'casualties':'accounts';}
  function frame(s,now){if(!s.playing)return;if(s.lastFrame!=null){const gap=now-s.lastFrame;s.timing.frameGapTotalMs+=gap;s.timing.maxFrameGapMs=Math.max(s.timing.maxFrameGapMs,gap);s.timing.frames++;}s.lastFrame=now;
    const elapsed=now-s.clockStart,next=s.mode==='2d'?'accounts':phaseAt(elapsed,s.duration);if(next!==s.phase){s.phase=next;update(s);}if(elapsed>=s.duration){finish(s);return;}pose(s,elapsed/s.duration);s.raf=global.requestAnimationFrame(t=>frame(s,t));}
  function render(board,data={}){
    if(!board?.ownerDocument)return{played:false};const s=states.get(board)||create(board),r=data.settlement;
    if(data.gameId && modeFor(data)==='3d')warmUp(data.units?.filter(u=>u.alive&&!u.inReserve));
    if(!r||!Number.isInteger(r.round)||!Array.isArray(r.hp)){if(s.playing)finish(s,'no-settlement');return{played:false};}
    const key=JSON.stringify([data.gameId||null,data.profile||null,r.round]);
    if(s.key===key){if(data.animate===false&&s.playing)finish(s,'restored');return{played:false,key};}
    if(s.playing)finish(s,'superseded');s.key=key;s.data=data;s.rows=rowsOf(r);s.attacks=attacksOf(r,s.rows);s.mode=modeFor(data);board.dataset.battleMode=s.mode;
    const seen=shown.includes(key);remember(key);
    const effects=s.attacks.length||s.rows.some(u=>u.before!==u.healed||u.healed!==u.after)||(r.skills||[]).some(k=>k.status==='activated'&&s.rows.some(u=>u.coord===k.actor||u.coord===k.target))||(r.promotions||[]).some(p=>s.rows.some(u=>u.coord===p.coord));
    s.timing={key,mode:s.mode,requestedMs:0,startedAt:global.performance.now(),completedAt:null,elapsedMs:0,frames:0,frameGapTotalMs:0,maxFrameGapMs:0,meanFrameGapMs:0};
    if(data.animate===false||seen||s.doc.hidden||!effects||s.mode==='direct'){
      if(!seen&&data.animate!==false&&!s.doc.hidden&&effects)global.WarSound?.effect('impact','battle');
      announce(s);
      finish(s,!effects?'no-effects':seen?'already-shown':data.animate===false?'restored':s.doc.hidden?'backgrounded':'direct');
      return{played:false,key};
    }
    s.status.textContent='第'+r.round+'輪交戰中';
    s.heard=new Set();s.duration=durationFor(s);s.timing.requestedMs=s.duration;s.playing=true;s.phase=s.mode==='2d'?'accounts':'prepare';s.lastFrame=null;s.opener=s.doc.activeElement;
    s.clockStart=s.timing.startedAt;active.add(s);board.classList.add('fc-battle-playing');board.dataset.battleState='playing';build(s);s.raf=global.requestAnimationFrame(t=>frame(s,t));return{played:true,key};
  }
  function currentFrame(board,gameId){
    const s=states.get(board);
    if(!s?.playing||s.data.gameId!==gameId)return null;
    const r=s.data.settlement,key=s.phase==='accounts'?'final':'start';
    return {round:r.round,morale:{white:r.morale.white[key],black:r.morale.black[key]}};
  }
  function whenIdle(board){const s=states.get(board);return s?.playing?new Promise(resolve=>s.waiters.add(resolve)):Promise.resolve();}
  function skip(board){const s=states.get(board);if(s)finish(s,'skipped');}
  function destroy(board){const s=states.get(board);if(!s)return;finish(s,'destroyed');s.controls.remove();board.classList.remove('fc-battle-board','fc-battle-flat');delete board.dataset.battleState;delete board.dataset.battleMode;states.delete(board);}
  function getTiming(board){const s=states.get(board);return s?.timing?{...s.timing,playing:s.playing}:null;}
  motion?.addEventListener?.('change',e=>{if(e.matches)for(const s of active){s.mode='2d';s.phase='accounts';update(s);}});
  global.document?.addEventListener('visibilitychange',()=>{if(global.document.hidden)for(const s of active)finish(s,'backgrounded');});
  global.document?.addEventListener('keydown',e=>{if(e.key==='Escape'&&active.size){e.preventDefault();for(const s of active)finish(s,'keyboard-skip');}});
  global.FangcunBattleView=Object.freeze({render,skip,destroy,getTiming,whenIdle,currentFrame,
    getPreference:()=>preference,
    setPreference(board,value){
      if(!['normal','fast','static','direct'].includes(value))return;
      const state=states.get(board);
      if(state)setPreference(state,value);
      else{preference=value;try{global.localStorage.setItem(preferenceKey,value);}catch{}}
    }
  });
})(typeof window==='undefined'?globalThis:window);
