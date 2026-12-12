'use strict';

// A presentation-only view of already verified public dice. This module never
// rolls, changes game state, or advances the round when an animation finishes.
(function (global) {
  const roots = new WeakMap();
  const active = new Set();
  const storageKey = 'fangcun.dice-view.shown.v1';
  const duration = 1100;
  const turnStorageKey = 'fangcun.dice-turn.shown.v1';
  const fastStorageKey = 'fangcun.dice.fast-forward.v1';
  let longRoll=false;
  try{longRoll=global.localStorage.getItem('fangcun.roll.long')==='1';}catch{}
  function setLongRoll(on){longRoll=!!on;try{global.localStorage.setItem('fangcun.roll.long',on?'1':'0');}catch{}}
  const pips = { 1:[5], 2:[1,9], 3:[1,5,9], 4:[1,3,7,9], 5:[1,3,5,7,9], 6:[1,3,4,6,7,9] };
  const orientation = { 1:[0,0], 2:[-90,0], 3:[0,-90], 4:[0,90], 5:[90,0], 6:[0,180] };
  const names = { white:'白方', black:'黑方' };
  let sequence = 0;
  let shown = [];
  let turnShown = [], fastForward = false, turnActive = null, turnContext = null;
  const turnQueue = [], turnRequests = new Map(), idleWaiters = new Set();
  try {
    const value = JSON.parse(global.sessionStorage.getItem(storageKey) || '[]');
    if (Array.isArray(value)) shown = value.filter(key => typeof key === 'string').slice(-96);
  } catch { /* Storage may be disabled; current-document deduplication remains. */ }
  try {
    const value = JSON.parse(global.sessionStorage.getItem(turnStorageKey) || '[]');
    if (Array.isArray(value)) turnShown = value.filter(key => typeof key === 'string').slice(-192);
  } catch { /* The in-memory turn list remains available. */ }
  try { fastForward = global.localStorage.getItem(fastStorageKey) === '1'; } catch { /* Preference is still usable for this document. */ }
  const motion = typeof global.matchMedia === 'function' ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function remember(key) {
    if (shown.includes(key)) return;
    shown.push(key);
    shown = shown.slice(-96);
    try { global.sessionStorage.setItem(storageKey, JSON.stringify(shown)); } catch { /* No game state is stored here. */ }
  }

  function rememberTurn(key) {
    if (turnShown.includes(key)) return;
    turnShown.push(key);
    turnShown = turnShown.slice(-192);
    try { global.sessionStorage.setItem(turnStorageKey, JSON.stringify(turnShown)); } catch { /* Rendering remains deterministic without storage. */ }
  }

  function setFastForward(enabled, persist = true) {
    fastForward = !!enabled;
    if (persist) try { global.localStorage.setItem(fastStorageKey, fastForward ? '1' : '0'); } catch { /* Use document preference. */ }
    global.document?.querySelectorAll('[data-fc-dice-fast-forward]').forEach(input => { input.checked = fastForward; });
    if (fastForward) {
      [...active].forEach(settle);
      cancelPresentation('fast-forward');
    }
  }

  function fastForwardControl(document) {
    const label = element(document, 'label', 'fc-dice-fast-setting');
    const input = element(document, 'input');
    input.type = 'checkbox'; input.checked = fastForward;
    input.dataset.fcDiceFastForward = '';
    input.addEventListener('change', () => setFastForward(input.checked));
    label.append(input, element(document, 'span', '', '快轉：之後直接顯示結果'));
    return label;
  }

  function element(document, tag, className, text) {
    const result = document.createElement(tag);
    if (className) result.className = className;
    if (text !== undefined) result.textContent = text;
    return result;
  }

  function readableModifier(value) { return value === 0 ? '攻擊不變' : `攻擊${value > 0 ? '＋' : '−'}${Math.abs(value)}`; }
  function compactModifier(value) { return value === 0 ? '攻±0' : `攻${value > 0 ? '＋' : '−'}${Math.abs(value)}`; }

  function checkedRoll(value) {
    if (!value || !Array.isArray(value.faces) || value.faces.length !== 2
      || value.faces.some(face => !Number.isInteger(face) || face < 1 || face > 6)
      || value.total !== value.faces[0] + value.faces[1]
      || !Number.isInteger(value.modifier) || value.modifier < -3 || value.modifier > 4
      || typeof value.id !== 'string' || !value.id || value.id.length > 256) return null;
    // Rules validates the total-to-modifier mapping. The view deliberately does
    // not maintain a second copy of that rule table.
    return value;
  }

  function supports3d() {
    return !!global.CSS?.supports?.('transform-style', 'preserve-3d') && !!global.CSS?.supports?.('perspective', '500px');
  }

  function die(document, owner, value, index, threeD) {
    const holder = element(document, 'span', 'fc-die');
    holder.setAttribute('role', 'img');
    holder.setAttribute('aria-label', `${names[owner]}第${index === 0 ? '一' : '二'}顆骰子：${value}點`);
    holder.dataset.face = String(value);
    holder.dataset.owner = owner;
    holder.style.setProperty('--die-delay', `${(owner === 'white' ? index : index + 2) * 35}ms`);
    const camera = element(document, 'span', 'fc-die-camera');
    camera.setAttribute('aria-hidden', 'true');
    const cube = element(document, 'span', 'fc-die-cube');
    const [x,y] = orientation[value];
    cube.style.setProperty('--face-x', `${x}deg`);
    cube.style.setProperty('--face-y', `${y}deg`);
    for (let face = 1; face <= 6; face++) {
      const side = element(document, 'span', `fc-die-face fc-die-face-${face}`);
      side.dataset.value = String(face);
      for (const position of pips[face]) {
        const pip = element(document, 'i', 'fc-die-pip');
        pip.style.gridArea = `${Math.floor((position - 1) / 3) + 1} / ${(position - 1) % 3 + 1}`;
        side.append(pip);
      }
      cube.append(side);
    }
    camera.append(cube);
    const flat = element(document, 'span', 'fc-die-flat', String(value));
    flat.setAttribute('aria-hidden', 'true');
    camera.hidden = !threeD;
    flat.hidden = threeD;
    holder.append(camera, flat);
    return holder;
  }

  function settle(state) {
    if (state.timer) global.clearTimeout(state.timer);
    state.timer = null;
    active.delete(state);
    if (state.pending) return;
    state.root.classList.remove('fc-dice-rolling');
    state.root.dataset.diceState = 'settled';
    state.stage.hidden = !state.expanded;
    const wasFocused = state.root.isConnected && state.document.activeElement === state.skip;
    state.skip.hidden = true;
    state.toggle.hidden = false;
    state.toggle.setAttribute('aria-expanded', String(state.expanded));
    state.toggle.setAttribute('aria-label',state.expanded?'收合本輪骰面與天時說明':'查看本輪骰面與天時說明');
    // Only move focus if its own focused control is being removed.
    if (wasFocused) state.toggle.focus({preventScroll:true});
  }

  function create(root) {
    const document = root.ownerDocument;
    const header = element(document, 'div', 'fc-dice-header');
    const title = element(document, 'h3', 'fc-dice-title', '天時');
    const summary = element(document, 'div', 'fc-dice-summary');
    const controls = element(document, 'div', 'fc-dice-controls');
    const toggle = element(document, 'button', 'fc-dice-toggle', '骰面');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', '查看本輪骰面與天時說明');
    const skip = element(document, 'button', 'fc-dice-skip', '略過動畫');
    skip.type = 'button'; skip.hidden = true;
    const stage = element(document, 'div', 'fc-dice-stage');
    stage.id = `fc-dice-stage-${++sequence}`;
    stage.hidden = true;
    toggle.setAttribute('aria-controls', stage.id);
    const status = element(document, 'p', 'fc-dice-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.setAttribute('aria-atomic', 'true');
    controls.append(skip, toggle);
    header.append(title, summary, controls);
    root.classList.add('fc-dice-weather');
    root.setAttribute('role', 'region');
    root.replaceChildren(header, stage, status);
    const state = { root, document, title, summary, toggle, skip, stage, status, key:null, timer:null, expanded:false, pending:true };
    toggle.addEventListener('click', () => {
      state.expanded = !state.expanded;
      stage.hidden = !state.expanded;
      toggle.setAttribute('aria-expanded', String(state.expanded));
      toggle.setAttribute('aria-label',state.expanded?'收合本輪骰面與天時說明':'查看本輪骰面與天時說明');
      toggle.textContent = state.expanded ? '收合' : '骰面';
    });
    skip.addEventListener('click', () => settle(state));
    roots.set(root, state);
    return state;
  }

  function render(root, data = {}) {
    if (!root || !root.ownerDocument) return;
    const state = roots.get(root) || create(root);
    const white = checkedRoll(data.rolls?.white), black = checkedRoll(data.rolls?.black);
    const round = Number.isInteger(data.round) && data.round > 0 ? data.round : null;
    const pending = !!data.pending || !white || !black || !round;
    const key = JSON.stringify([data.gameId || null, data.profile || null, round, pending ? 'pending' : white.id, pending ? null : black.id]);
    if (state.key === key) {
      if (data.animate === false && state.timer) settle(state);
      return;
    }
    const heldFocus=[state.toggle,state.skip,root].includes(state.document.activeElement);
    root.tabIndex=-1;
    if (state.timer) global.clearTimeout(state.timer);
    active.delete(state);
    state.timer = null;
    state.key = key;
    state.pending = pending;
    state.expanded = false;
    root.dataset.diceKey = key;
    root.dataset.round = round === null ? '' : String(round);
    root.setAttribute('aria-label', `${round === null ? '' : `第${round}輪`}天時`);
    root.classList.remove('fc-dice-rolling');
    state.title.textContent = round ? `天時 · ${round}` : '天時';
    state.summary.replaceChildren();
    state.stage.replaceChildren();
    state.stage.hidden = true;
    state.toggle.setAttribute('aria-expanded', 'false');
    state.toggle.setAttribute('aria-label','查看本輪骰面與天時說明');
    state.toggle.textContent = '骰面';
    state.skip.hidden = true;
    state.toggle.hidden = pending;
    root.dataset.diceState = pending ? 'pending' : 'settled';
    if (pending) {
      state.summary.append(element(state.document, 'span', 'fc-dice-pending', '正在核對本輪天時…'));
      state.status.textContent = '正在核對本輪天時，點數尚未公開。';
      if(heldFocus)root.focus({preventScroll:true});
      return;
    }
    const threeD = supports3d();
    root.dataset.renderMode = threeD ? '3d' : '2d';
    const announcements = [];
    for (const owner of ['white', 'black']) {
      const roll = owner === 'white' ? white : black;
      const tone = roll.modifier > 0 ? 'positive' : roll.modifier < 0 ? 'negative' : 'neutral';
      const summary = element(state.document, 'span', `fc-dice-result fc-dice-${owner} fc-dice-${tone}`);
      summary.title = `${names[owner]}：${roll.faces[0]}＋${roll.faces[1]}＝${roll.total}；${readableModifier(roll.modifier)}`;
      summary.append(element(state.document, 'b', '', owner === 'white' ? '白' : '黑'), element(state.document, 'span', '', String(roll.total)), element(state.document, 'strong', '', compactModifier(roll.modifier)));
      state.summary.append(summary);
      const group = element(state.document, 'section', `fc-dice-player fc-dice-${owner}`);
      group.setAttribute('aria-label', `${names[owner]}骰面`);
      const label = element(state.document, 'p', 'fc-dice-player-label', names[owner]);
      label.setAttribute('aria-hidden', 'true');
      const tray = element(state.document, 'div', 'fc-dice-tray');
      tray.append(die(state.document, owner, roll.faces[0], 0, threeD), die(state.document, owner, roll.faces[1], 1, threeD));
      const result = element(state.document, 'p', 'fc-dice-equation', `${roll.faces[0]}＋${roll.faces[1]}＝${roll.total} · ${readableModifier(roll.modifier)}`);
      group.append(label, tray, result);
      state.stage.append(group);
      announcements.push(`${names[owner]}${roll.faces[0]}加${roll.faces[1]}共${roll.total}點，${readableModifier(roll.modifier)}`);
    }
    const explanation = element(state.document, 'p', 'fc-dice-explanation', '只影響各自本輪全軍攻擊；下輪重擲、不累積。攻擊加總後最低為1；HP、技能費及士氣不變。');
    state.stage.append(explanation, fastForwardControl(state.document));
    state.status.textContent = `第${round}輪天時已確定。${announcements.join('；')}。`;
    const shouldAnimate = data.animate !== false && !shown.includes(key) && threeD && !motion?.matches && !state.document.hidden && !fastForward && !turnActive;
    remember(key);
    if (shouldAnimate) {
      root.dataset.diceState = 'rolling';
      state.stage.hidden = false;
      state.toggle.hidden = true;
      state.skip.hidden = false;
      root.classList.add('fc-dice-rolling');
      active.add(state);
      state.timer = global.setTimeout(() => { if (state.key === key) settle(state); }, duration);
    }
    if(heldFocus)(state.skip.hidden?state.toggle:state.skip).focus({preventScroll:true});
  }

  function skip(root) { const state = roots.get(root); if (state) settle(state); }
  function destroy(root) {
    const state = roots.get(root);
    if (!state) return;
    if (state.timer) global.clearTimeout(state.timer);
    active.delete(state);
    roots.delete(root);
    root.replaceChildren();
    root.classList.remove('fc-dice-weather', 'fc-dice-rolling');
    root.removeAttribute('role');
    root.removeAttribute('aria-label');
    for (const name of ['diceKey','round','diceState','renderMode']) delete root.dataset[name];
  }

  // Board-anchored, transparent one-actor presentation. Its promises describe rendering
  // only: callers must never use their outcomes as dice or network authority.
  function isPresenting() { return !!turnActive || turnQueue.length > 0; }
  function whenIdle() { return isPresenting() ? new Promise(resolve => idleWaiters.add(resolve)) : Promise.resolve(); }
  function notifyIdle() {
    if (isPresenting()) return;
    for (const resolve of idleWaiters) resolve();
    idleWaiters.clear();
  }
  function announceTurn(text) {
    const document = global.document;
    if (!document?.body) return;
    let live = document.querySelector('#fc-turn-dice-announcer');
    if (!live) {
      live = element(document, 'p', 'fc-turn-dice-announcer');
      live.id = 'fc-turn-dice-announcer';
      live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); live.setAttribute('aria-atomic', 'true');
      document.body.append(live);
    }
    live.textContent = text;
  }
  function resultAnnouncement(entry) {
    const {roll,label,round} = entry.data;
    return `第${round}輪，${label}：${roll.faces[0]}加${roll.faces[1]}共${roll.total}點，${readableModifier(roll.modifier)}。`;
  }
  function presentationResult(entry, status, reason) {
    return {status,reason,key:entry.key,gameId:entry.data.gameId,profile:entry.data.profile,round:entry.data.round,actor:entry.data.actor,
      elapsedMs:entry.startedAt === undefined ? 0 : Math.round(global.performance.now() - entry.startedAt)};
  }
  function canRestoreFocus(node) {
    return !!node?.isConnected && !node.disabled && !node.closest?.('[hidden],[inert]') && node.getClientRects().length > 0;
  }
  function restoreTurnFocus(entry, previous) {
    const document = global.document;
    if (!document) return;
    // The overlay never moves focus on entry. Restore only its own controls,
    // or body focus produced by removing/clicking those controls.
    if (previous && previous !== document.body && previous !== document.documentElement && !entry.overlay?.contains(previous)) return;
    const fallback = document.querySelector('#confirmTurn:not(:disabled)')
      || document.querySelector('#diceWeather .fc-dice-toggle:not([hidden])')
      || document.querySelector('#board .cell[tabindex="0"]');
    const target = canRestoreFocus(entry.opener) ? entry.opener : canRestoreFocus(fallback) ? fallback : null;
    target?.focus({preventScroll:true});
  }
  function scheduleTurn(entry, callback, ms) {
    const timer = global.setTimeout(() => {
      entry.timers.delete(timer);
      if (turnActive === entry && !entry.finished) callback();
    }, ms);
    entry.timers.add(timer);
    return timer;
  }
  function finishTurn(entry, status = 'completed', reason = 'duration', drain = true) {
    if (!entry || entry.finished) return;
    entry.finished = true;
    if(entry===turnActive&&status!=='completed')global.WarSound?.stop('dice');
    for (const timer of entry.timers) global.clearTimeout(timer);
    entry.timers.clear();
    const wasActive = turnActive === entry;
    if (wasActive) {
      const focused = global.document.activeElement;
      if (status !== 'completed' && entry.phase === 'rolling') announceTurn(`演出已略過。${resultAnnouncement(entry)}`);
      turnActive = null;
      entry.resize?.disconnect();
      if(entry.trackFrame)global.cancelAnimationFrame(entry.trackFrame);
      global.removeEventListener?.('resize',entry.track);
      global.removeEventListener?.('scroll',entry.track,true);
      entry.overlay?.remove();
      restoreTurnFocus(entry, focused);
    }
    turnRequests.delete(entry.key);
    entry.resolve(presentationResult(entry, status, reason));
    if (drain) startNextTurn();
    notifyIdle();
  }
  function cancelPresentation(reason = 'cancelled') {
    const pending = turnQueue.splice(0);
    const count = pending.length + (turnActive ? 1 : 0);
    const status = reason === 'fast-forward' ? 'skipped' : 'cancelled';
    if (turnActive) finishTurn(turnActive, status, reason, false);
    for (const entry of pending) finishTurn(entry, status, reason, false);
    notifyIdle();
    return count;
  }
  function revealTurnResult(entry) {
    if (turnActive !== entry || entry.finished || entry.phase === 'result') return;
    if (entry.rollTimer) {
      global.clearTimeout(entry.rollTimer); entry.timers.delete(entry.rollTimer); entry.rollTimer = null;
    }
    entry.phase = 'result';
    entry.overlay.dataset.phase = 'result';
    entry.overlay.classList.remove('fc-turn-is-rolling');
    entry.overlay.classList.add('fc-turn-is-result');
    entry.result.hidden = false;
    entry.subtitle.textContent = '天時已落定';
    announceTurn(resultAnnouncement(entry));
    scheduleTurn(entry, () => finishTurn(entry), entry.long?800:600);
  }
  function startNextTurn() {
    if (turnActive || !turnQueue.length) { notifyIdle(); return; }
    const entry = turnQueue.shift();
    const document = global.document;
    if (!document?.body || document.hidden || document.querySelector('dialog[open]')) {
      finishTurn(entry, 'skipped', document?.hidden ? 'background' : 'dialog-open');
      return;
    }
    if (fastForward) { finishTurn(entry, 'skipped', 'fast-forward'); return; }
    const anchor=entry.anchor?.isConnected?entry.anchor:document.querySelector('#board');
    if(!anchor){finishTurn(entry,'skipped','no-board');return;}
    entry.anchor=anchor;
    turnActive = entry;
    entry.startedAt = global.performance.now();
    entry.opener = document.activeElement;
    const {actor,label,round,roll} = entry.data;
    const threeD = supports3d();
    const animate = entry.data.animate !== false && threeD && !motion?.matches;
    const overlay = element(document, 'div', `fc-turn-dice-overlay fc-dice-${actor}${animate ? ' fc-turn-is-rolling' : ''}`);
    entry.long=longRoll;
    if(animate)global.WarSound?.effect('dice');
    overlay.style.setProperty('--roll-ms',longRoll?'1800ms':'1100ms');
    overlay.dataset.phase = animate ? 'rolling' : 'result';
    overlay.dataset.actor = actor; overlay.dataset.round = String(round); overlay.dataset.turnKey = entry.key;
    overlay.dataset.renderMode = threeD ? '3d' : '2d';
    overlay.setAttribute('role', 'region');
    const panel = element(document, 'section', 'fc-turn-dice-panel');
    const header = element(document, 'header', 'fc-turn-dice-heading');
    const headingCopy = element(document, 'div', 'fc-turn-dice-heading-copy');
    const eyebrow = element(document, 'p', 'fc-turn-dice-round', `第 ${round} 輪 · 天時`);
    const title = element(document, 'h2', 'fc-turn-dice-title', `${label}擲骰`);
    title.id = `fc-turn-dice-title-${++sequence}`;
    overlay.setAttribute('aria-labelledby', title.id);
    const subtitle = element(document, 'p', 'fc-turn-dice-subtitle', animate ? '兩顆點數，決定本輪天時' : '天時已落定');
    headingCopy.append(eyebrow,title,subtitle);
    const skipButton = element(document, 'button', 'fc-turn-dice-skip', '立即略過');
    skipButton.type = 'button'; skipButton.dataset.fcTurnSkip = '';
    skipButton.addEventListener('click', () => finishTurn(entry, 'skipped', 'skip'));
    header.append(headingCopy,skipButton);
    const scene = element(document, 'div', `fc-turn-dice-scene fc-dice-${actor}`);
    const tray = element(document, 'div', 'fc-turn-dice-tray');
    for (let index = 0; index < 2; index++) {
      const cube = die(document,actor,roll.faces[index],index,threeD);
      cube.style.setProperty('--die-delay', `${index * 100}ms`);
      tray.append(cube);
    }
    scene.append(tray);
    const result = element(document, 'div', 'fc-turn-dice-result');
    result.hidden = animate;
    result.append(element(document, 'p', 'fc-turn-dice-equation', `${roll.faces[0]} ＋ ${roll.faces[1]} ＝ ${roll.total}`),
      element(document, 'p', `fc-turn-dice-effect ${roll.modifier > 0 ? 'fc-turn-positive' : roll.modifier < 0 ? 'fc-turn-negative' : 'fc-turn-neutral'}`, `攻擊${roll.modifier>=0?'＋':'−'}${Math.abs(roll.modifier)}`));
    const footer = element(document, 'footer', 'fc-turn-dice-footer');
    const instructions = element(document, 'p', 'fc-turn-dice-instructions', '可操作棋盤；Esc 略過演出。');
    instructions.id = `fc-turn-dice-instructions-${sequence}`;
    overlay.setAttribute('aria-describedby', instructions.id);
    footer.append(fastForwardControl(document),instructions);
    panel.append(header,scene,result,footer);
    overlay.append(panel);
    entry.overlay = overlay; entry.result = result; entry.subtitle = subtitle; entry.phase = animate ? 'rolling' : 'initial';
    document.body.append(overlay);
    entry.track=()=>{const r=entry.anchor.getBoundingClientRect();overlay.style.left=`${r.left}px`;overlay.style.top=`${r.top}px`;overlay.style.width=`${r.width}px`;overlay.style.height=`${r.height}px`;};
    entry.track();global.addEventListener?.('resize',entry.track);global.addEventListener?.('scroll',entry.track,true);
    entry.resize=typeof global.ResizeObserver==='function'?new global.ResizeObserver(entry.track):null;entry.resize?.observe(entry.anchor);
    const follow=()=>{if(turnActive!==entry||entry.finished)return;entry.track();entry.trackFrame=global.requestAnimationFrame(follow);};follow();
    // No focus() or modal dialog here: an arriving network presentation must
    // not steal board focus, trap Tab, or consume legal board activation.
    if (animate) {
      announceTurn(`第${round}輪，${label}擲骰。按 Esc 可略過，也可直接操作棋盤。`);
      entry.rollTimer = scheduleTurn(entry, () => revealTurnResult(entry), entry.long?1900:1200);
    } else revealTurnResult(entry);
  }
  function presentTurn(data = {}) {
    if (data.enabled !== true) {
      cancelPresentation('disabled'); turnContext = null;
      return Promise.resolve({status:'skipped',reason:'disabled'});
    }
    const actor = data.actor;
    if (typeof data.gameId !== 'string' || !data.gameId || data.gameId.length > 256
      || typeof data.profile !== 'string' || !data.profile || data.profile.length > 128
      || !Number.isSafeInteger(data.round) || data.round < 1 || !names[actor]) return Promise.resolve({status:'skipped',reason:'invalid-context'});
    const context = {gameId:data.gameId,profile:data.profile,round:data.round};
    if (turnContext && turnContext.gameId === context.gameId && turnContext.profile === context.profile && context.round < turnContext.round) return Promise.resolve({status:'skipped',reason:'stale-round'});
    if (turnContext && (turnContext.gameId !== context.gameId || turnContext.profile !== context.profile || turnContext.round !== context.round)) cancelPresentation('superseded');
    turnContext = context;
    const checked = data.roll && checkedRoll({...data.roll,id:data.roll.id || 'presentation-only'});
    if (!checked) return Promise.resolve({status:'skipped',reason:'unavailable-roll'});
    const key = JSON.stringify([context.gameId,context.profile,context.round,actor]);
    // The new sequence replaces decorative compact-row tumbling, but leaves
    // its four authoritative dice and numbers intact.
    [...active].forEach(settle);
    if (turnRequests.has(key)) return turnRequests.get(key).promise;
    if (turnShown.includes(key)) return Promise.resolve({status:'skipped',reason:'duplicate',key});
    rememberTurn(key);
    if (fastForward) return Promise.resolve({status:'skipped',reason:'fast-forward',key});
    const entry = {key,anchor:data.board,data:{...context,actor,label:typeof data.label === 'string' && data.label.trim() ? data.label.trim().slice(0,80) : names[actor],
      animate:data.animate,roll:{faces:[...checked.faces],total:checked.total,modifier:checked.modifier}},timers:new Set(),finished:false};
    entry.promise = new Promise(resolve => { entry.resolve = resolve; });
    turnRequests.set(key,entry); turnQueue.push(entry); startNextTurn();
    return entry.promise;
  }
  global.document?.addEventListener('keydown', event => {
    const entry = turnActive;
    if (!entry?.overlay) return;
    if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();finishTurn(entry,'skipped','keyboard-skip');}
  },true);
  motion?.addEventListener?.('change', event => {
    if (event.matches) { [...active].forEach(settle); if (turnActive) revealTurnResult(turnActive); }
  });
  global.document?.addEventListener('visibilitychange', () => {
    if (global.document.hidden) { [...active].forEach(settle); cancelPresentation('background'); }
  });
  global.addEventListener?.('storage', event => { if (event.key === fastStorageKey) setFastForward(event.newValue === '1',false); });
  global.FangcunDiceView = Object.freeze({render,skip,destroy,presentTurn,isPresenting,whenIdle,cancelPresentation,
    getLongRoll:()=>longRoll,setLongRoll,setFastForward:enabled => setFastForward(enabled),getFastForward:() => fastForward});
})(typeof window === 'undefined' ? globalThis : window);
