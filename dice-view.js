'use strict';

// A presentation-only view of already verified public dice. This module never
// rolls, changes game state, or advances the round when an animation finishes.
(function (global) {
  const roots = new WeakMap();
  const active = new Set();
  const storageKey = 'fangcun.dice-view.shown.v1';
  const duration = 1100;
  const pips = { 1:[5], 2:[1,9], 3:[1,5,9], 4:[1,3,7,9], 5:[1,3,5,7,9], 6:[1,3,4,6,7,9] };
  const orientation = { 1:[0,0], 2:[-90,0], 3:[0,-90], 4:[0,90], 5:[90,0], 6:[0,180] };
  const names = { white:'白方', black:'黑方' };
  let sequence = 0;
  let shown = [];
  try {
    const value = JSON.parse(global.sessionStorage.getItem(storageKey) || '[]');
    if (Array.isArray(value)) shown = value.filter(key => typeof key === 'string').slice(-96);
  } catch { /* Storage may be disabled; current-document deduplication remains. */ }
  const motion = typeof global.matchMedia === 'function' ? global.matchMedia('(prefers-reduced-motion: reduce)') : null;

  function remember(key) {
    if (shown.includes(key)) return;
    shown.push(key);
    shown = shown.slice(-96);
    try { global.sessionStorage.setItem(storageKey, JSON.stringify(shown)); } catch { /* No game state is stored here. */ }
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
    state.stage.append(explanation);
    state.status.textContent = `第${round}輪天時已確定。${announcements.join('；')}。`;
    const shouldAnimate = data.animate !== false && !shown.includes(key) && threeD && !motion?.matches && !state.document.hidden;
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
  motion?.addEventListener?.('change', event => { if (event.matches) [...active].forEach(settle); });
  global.document?.addEventListener('visibilitychange', () => { if (global.document.hidden) [...active].forEach(settle); });
  global.FangcunDiceView = Object.freeze({ render, skip, destroy });
})(typeof window === 'undefined' ? globalThis : window);
