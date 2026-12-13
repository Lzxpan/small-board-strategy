'use strict';

const BattleReports = (() => {
  const find = q => document.querySelector(q);
  const maxReports = 20;
  const archive = find('#archive'), list = find('#archiveList'), saved = find('#archiveReport');
  const log = find('#log');
  let generation = 0, currentKey, lastGame, lastError = '';
  let saving = Promise.resolve();

  function node(tag, text, css) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (css) el.className = css;
    return el;
  }
  function button(text, run) {
    const el = node('button',text,'secondary-button');
    el.type = 'button';
    el.addEventListener('click',run);
    return el;
  }
  function transaction(store, write, work) {
    return new Promise((resolve,reject) => {
      const request = indexedDB.open('fangcun.chronicle',1);
      request.onupgradeneeded = () => {
        for (const key of ['matches','trials']) {
          request.result.createObjectStore(key,{keyPath:'key'}).createIndex('finished','finished');
        }
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction(store, write ? 'readwrite' : 'readonly');
        const result = work(tx.objectStore(store));
        tx.oncomplete = () => resolve(result?.result);
        tx.onabort = () => reject(tx.error);
        db.close();
      };
    });
  }
  async function save(id, report) {
    // Quick matches can use the room ID as the shared password. Keep only a digest.
    const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(id));
    const key = [...new Uint8Array(digest)].map(v => v.toString(16).padStart(2,'0')).join('');
    const marker = 'fangcun.last-archived.' + (report.trial ? 'trial' : 'regular');
    try { if (sessionStorage.getItem(marker) === key) return; } catch {}
    await transaction(report.trial ? 'trials' : 'matches',true,store => {
      const exists = store.getKey(key);
      exists.onsuccess = () => {
        if (exists.result) return;
        store.add({key,finished:Date.now(),report});
        const keys = store.index('finished').getAllKeys();
        keys.onsuccess = () => keys.result.slice(0,-maxReports).forEach(k => store.delete(k));
      };
    });
    try { sessionStorage.setItem(marker,key); } catch {}
  }
  function showRound(r, latest) {
    const item = node('details',null,'chronicle-round');
    item.open = latest;
    const summary = node('summary');
    summary.append(node('strong','第 '+r.round+' 輪'),node('span',r.lead.label));
    if (r.lead.flip) summary.firstChild.after(node('b','逆轉','lead-change'));
    item.append(summary);
    const end = r.ledger.at(-1);
    const section = node('div',null,'chronicle-body');
    const top = node('div',null,'chronicle-top');
    const review = button('回看盤面',()=>openRoundReview(r.round,review,r));
    top.append(node('strong','白 '+end[1]+' ／ 黑 '+end[2]),review);
    section.append(top);
    for (const text of r.outcomes) section.append(node('p',text,'chronicle-event'));
    const table = node('table',null,'morale-ledger');
    table.setAttribute('aria-label','第 '+r.round+' 輪士氣收支');
    for (const [i,row] of [['士氣','白方','黑方'],...r.ledger].entries()) {
      const tr = table.insertRow();
      for (const [j,value] of row.entries()) tr.append(node(i && j ? 'td' : 'th',value));
    }
    section.append(table);
    const detail = node('details',null,'chronicle-detail');
    detail.append(node('summary','佈陣、技能與交戰明細'));
    for (const line of [...r.actions,...r.hits]) detail.append(node('p',line));
    if (!r.hits.length) detail.append(node('p','本輪無 HP 變化'));
    section.append(detail);
    item.append(section);
    return item;
  }
  function display(root, report) {
    root.replaceChildren();
    const {rounds,live,result} = report;
    const head = node('div',null,'chronicle-head');
    head.append(node('strong',report.mode),node('span','已結算 '+rounds.length+' 輪'));
    root.append(head);
    if (result) root.append(node('p',result.title+' · '+result.reason,'chronicle-result'));
    const tools = node('div',null,'chronicle-tools');
    const status = node('p',null,'chronicle-status');
    status.setAttribute('role','status');
    if (result && root === log) {
      tools.append(button('返回結算',()=>{
        find('#battleDrawer').close();
        resultDismissed = false;
        showResult();
      }));
    }
    const copy = button('複製全文',async () => {
      const text = Chronicle.plain(report);
      try {
        await navigator.clipboard.writeText(text);
        status.textContent = '已依回合順序複製戰報。';
      } catch {
        status.textContent = '瀏覽器無法自動複製，請複製下列文字。';
        const area = node('textarea');
        area.readOnly = true;
        area.value = text;
        area.setAttribute('aria-label','完整戰報');
        status.append(area);
        area.select();
      }
    });
    tools.append(copy,button('下載文字檔',() => {
      const link = node('a');
      link.download = '方寸兵略-'+report.mode+'-'+rounds.length+'輪.txt';
      link.href = URL.createObjectURL(new Blob(['\ufeff',Chronicle.plain(report)],{type:'text/plain;charset=utf-8'}));
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),10000);
    }));
    root.append(tools,status);
    if (live) {
      const pending = node('div',null,'chronicle-live');
      pending.append(node('strong','第 '+live.round+' 輪 · 尚未結算'));
      live.actions.forEach(line=>pending.append(node('p',line)));
      root.append(pending);
    }
    if (!rounds.length) return;
    const items = rounds.map(r=>showRound(r,r===rounds.at(-1)));
    const nav = node('nav',null,'chronicle-tools round-jump');
    nav.setAttribute('aria-label','戰報回合');
    const select = node('select');
    select.setAttribute('aria-label','跳至指定回合');
    rounds.forEach((r,i)=>select.add(new Option('第 '+r.round+' 輪',i)));
    select.selectedIndex = rounds.length-1;
    function jump(index) {
      const item = items[index];
      item.open = true;
      select.selectedIndex = index;
      item.querySelector('summary').focus({preventScroll:true});
      item.scrollIntoView({block:'start'});
    }
    select.addEventListener('change',()=>jump(select.selectedIndex));
    nav.append(button('首輪',()=>jump(0)),select,button('末輪',()=>jump(items.length-1)));
    root.append(nav,...items.slice().reverse());
  }
  function showCurrent(state) {
    const key = [state.gameId,state.revision,state.round,state.turnIndex,state.weather?.status,state.done].join('/');
    if (key === currentKey) return;
    currentKey = key;
    display(log,Chronicle.build(state));
    if (lastError) log.prepend(node('p',lastError,'chronicle-error'));
  }
  function update(state) {
    if (state.done && state.gameId && lastGame !== state.gameId && FangcunRules.resultPresentation(state)) {
      const id = lastGame = state.gameId;
      lastError = '';
      const report = Chronicle.build(state);
      saving = save(id,report).catch(()=>{
        if (lastGame !== id) return;
        lastError = '無法儲存本機歷史，仍可複製或下載本局戰報。';
        currentKey = null;
        if (find('#battleDrawer').open && G?.gameId === id) showCurrent(G);
      });
    }
    if (find('#battleDrawer').open && !log.closest('[data-battle-pane]').hidden) showCurrent(state);
  }
  async function browse(type) {
    const request = ++generation;
    if (!archive.open) archive.showModal();
    archive.scrollTop = 0;
    saved.hidden = true;
    list.hidden = false;
    list.textContent = '讀取中…';
    archive.querySelectorAll('[data-archive-type]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.archiveType===type)));
    try {
      await saving;
      const entries = await transaction(type,false,store=>store.index('finished').getAll());
      if (request !== generation) return;
      list.textContent = entries.length ? '' : '還沒有完賽戰報。';
      for (const {key,finished,report} of entries.reverse()) {
        const row = node('div',null,'archive-row');
        const {title,white,black} = report.result;
        const open = button(report.mode,()=>{
          list.hidden=true;
          saved.hidden=false;
          display(saved,report);
          const back=button('返回對局列表',()=>{
            saved.hidden=true; list.hidden=false; open.focus();
          });
          saved.prepend(back);
          archive.scrollTop=0;
          back.focus({preventScroll:true});
        });
        open.append(node('span',title+' · 白 '+white+'／黑 '+black+' · '+report.rounds.length+' 輪'),
          node('small',new Date(finished).toLocaleString('zh-TW')+' · '+report.version));
        row.append(open,button('刪除',async()=>{
          if (!confirm('刪除這場戰報？刪除後無法復原，闖關進度不受影響。')) return;
          try {
            await transaction(type,true,store=>store.delete(key));
            if (request === generation) { browse(type); find('#archiveTitle').focus(); }
          } catch { row.append(node('p','刪除失敗，請再試一次。')); }
        }));
        list.append(row);
      }
    } catch { list.textContent = '瀏覽器無法使用本機戰報。仍可在對局內複製或下載。'; }
  }
  document.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if (!b) return;
    if (b.hasAttribute('data-archive')) browse(b.closest('#battleDrawer') && G?.campaign?.trial ? 'trials' : 'matches');
    if (b.dataset.archiveType) browse(b.dataset.archiveType);
    if (b.id === 'archiveClose') archive.close();
  });
  archive.addEventListener('close',()=>{generation++; list.replaceChildren(); saved.replaceChildren();});
  return {update, showCurrent};
})();
