'use strict';
// The menu never starts a game, a network search or a dice roll until entry.
let book=Jianghu.empty(), bookError='', selectedStage=1;
function readBook(){
  try{book=Jianghu.load(localStorage);bookError='';}
  catch{bookError='本機進度無法讀取，原檔已保留。可在藏經閣匯入備份。';}
}
function writeBook(){
  if(!bookError)try{book=Jianghu.save(localStorage,book);}
  catch{bookError='進度僅保留在此頁。請到藏經閣匯出存檔。';}
}
readBook();
// Never overwrite newly earned seals with a stale book from another tab.
// Loadouts in a match remain fixed. Only the menu follows a storage change.
window.addEventListener('storage',event=>{
  if(event.key!==Jianghu.key||$('#homeScreen').hidden||bookError)return;
  readBook();refreshHome();
  if($('#journey').open){
    if($('#journeyBody [data-art]'))showLibrary();
    else if($('#journeyBody [data-stage]'))showStages(Math.min(selectedStage,Jianghu.clears(book)+1));
  }
});
function refreshHome(){
  const n=Jianghu.clears(book),count=book.seals.reduce((a,b)=>a+Jianghu.stars(b),0);
  $('#resumeLabel').textContent=n===9?'九關已通 · 再攀巔峰':('第 '+(n+1)+' 關 · '+Jianghu.stages[n].name);
  $('#homeRank').textContent=Jianghu.titles[book.title]+'　·　戰印 '+count+' / 27';
  $('#saveStatus').textContent=bookError;
}
function showHome(){
  $('.app-shell').hidden=true;$('#homeScreen').hidden=false;
  refreshHome();document.title='方寸兵略 · 江湖';
}
function enterBattle(){
  $('#journey').close();$('#homeScreen').hidden=true;$('.app-shell').hidden=false;
  document.title='方寸兵略';window.scrollTo(0,0);
}
function setGameProfile(profile){
  NETWORK_PROFILE=profile;
  MATCH_VERSION=RULES_VERSION+'/'+profile+'/room-'+ROOM_PROTOCOL;
}
function launchStage(id,trial=false){
  const stage=Jianghu.stages[id-1];
  if(!stage||(trial?id!==3:id>Jianghu.clears(book)+1))return;
  enterBattle();$('#result').close();setGameProfile(stage.profile);
  startGame('vs-ai',null,stage.difficulty,id,trial);
}
function homeExit(){
  if(G&&!G.done&&(hasGameProgress()||net)&&!confirm('返回主選單會結束本局，未完成的棋步將無法恢復。確定返回？'))return;
  if(net)cleanupOnline(true);
  if(!G?.campaign?.trial)clearSavedSession();
  sessionStorage.removeItem(soloSaveKey(G?.campaign?.trial));
  // A full exit also discards delayed workers, connection callbacks and rolls.
  location.replace(location.pathname+'?home=1');
}
function setSheet(title,html){
  $('#journeyTitle').textContent=title;$('#journeyBody').innerHTML=html;
  $('#journeyStatus').textContent=bookError;
  if(!$('#journey').open)$('#journey').showModal();
}
function passOptions(stage,mission){
  const goal=Jianghu.goals[stage.objective];
  const alternative=mission?`<p class="lesson-option"><b>任務通關 · 1 枚戰印</b><br>${Jianghu.missions[stage.id]}</p>`:'';
  return `<p><b>過關條件</b>　贏得對戰即可通關。</p>${alternative}<p><b>額外戰印</b>　勝出時，${goal}、部署將軍並存活各加 1 枚戰印。</p>`;
}
function showStages(id){
  const J=Jianghu,stage=J.stages[id-1],n=J.clears(book);
  selectedStage=id;
  const map=J.chapters.map((name,i)=>`<section class="chapter"><h3>${['壹','貳','參'][i]}　${name}</h3>
    ${J.stages.filter(s=>s.chapter===i).map(s=>`<button data-stage="${s.id}" aria-pressed="${id===s.id}" ${s.id>n+1?'disabled':''}>${s.name}<small>${s.id>n+1?'未開放':book.seals[s.id-1]?'◆'.repeat(J.stars(book.seals[s.id-1])):s.limit+' 輪'}</small></button>`).join('')}</section>`).join('');
  setSheet('江湖闖關',`<div class="chapter-map">${map}</div>
    <div class="mission"><h3>第 ${id} 關　${stage.name}</h3>
    <b>${stage.limit} 輪 · ${Rules.AI_LEVELS[stage.difficulty].name} · ${rulesProfileName(stage.profile)}</b>
    <p>${stage.hint}</p>
    ${passOptions(stage,J.missions[id])}
    <p>首次通關　${({1:'修習點 +1',3:'孤鋒訣、青瓷棋盤與守關人',4:'修習點 +1',6:'回春訣、丹楓棋盤與破陣客',9:'墨玉棋盤與方寸棋聖'})[id]||'開啟下一關'}</p>
    </div><button class="equip-link" data-route="library">武學　${J.arts[book.art].name}　·　修習 ${book.trained.length}/${J.points(book)}　調整 ›</button>
    <button class="ink-action" data-start-stage="${id}">進入第 ${id} 關</button>`);
}
function showLibrary(){
  const J=Jianghu,n=J.clears(book),points=J.points(book);
  const select=(arr,key)=>`<select data-equip="${key}">${arr.map((x,i)=>`<option value="${i}" ${book[key]===i?'selected':''} ${n<i*3?'disabled':''}>${x}${n<i*3?' · 第 '+i*3+' 關':''}</option>`).join('')}</select>`;
  setSheet('藏經閣',`<p>已通過 ${n} / 9 關。修習與武學只適用江湖闖關。</p>
    <h3>修習　可分配 ${points-book.trained.length} 點</h3>
    <p>第 1、4 關首次通關各得 1 點。每個兵種最多 +1 HP，再按一次取回。</p>
    <div class="study-grid">${Object.entries(Rules.CONFIG.units).map(([t,v])=>{
      const trained=book.trained.includes(t);
      return `<button data-train="${t}" aria-pressed="${trained}" ${!trained&&points===book.trained.length?'disabled':''}>${v.name}　${Rules.maxHp({type:t,level:0,trained})} HP</button>`;}).join('')}</div>
    <h3>武學　擇一攜帶</h3>
    <p>每局可強化一次對應技能，沿用技能費。未發動不消耗次數。</p>
    ${Object.entries(J.arts).map(([t,a])=>`<button class="art-line" data-art="${t}" aria-pressed="${t===book.art}" ${n<a.at?'disabled':''}><b>${a.name}　${n<a.at?'第 '+a.at+' 關解鎖':t===book.art?'已裝備':'裝備'}</b><small>${a.text}</small></button>`).join('')}
    <label>棋盤${select(J.skins,'skin')}</label><label>稱號${select(J.titles,'title')}</label>
    <details><summary>本機存檔與備份</summary><p>此瀏覽器只保留關卡和收藏。更換裝置前請匯出進度。</p>
    <button id="exportBook">匯出 JSON</button> <button id="importBook">匯入存檔</button><input type="file" hidden id="bookFile" accept=".json,application/json"></details>
    <button class="ink-action" data-road-back>返回闖關</button>`);
}
function showMode(online){
  const level=normalizeAiDifficulty(localStorage.getItem('fangcun.aiDifficulty'));
  setSheet(online?'網路雙人':'自由對戰',`
    <label>規則<select id="menuProfile">${Rules.CONFIG.onlineProfiles.map(p=>`<option value="${p}" ${NETWORK_PROFILE===p?'selected':''}>${rulesProfileName(p)}</option>`).join('')}</select></label>
    ${online?'<p>雙方須選擇相同規則。可以快速配對，或建立邀請房與朋友切磋。</p>':
      `<label>對手<select id="menuLevel">${Object.entries(Rules.AI_LEVELS).map(([l,v])=>`<option value="${l}" ${l===level?'selected':''}>${v.name}</option>`).join('')}</select></label><p id="levelNote">${Rules.AI_LEVELS[level].description}</p>`}
    <p>每輪佈陣一手，暗選技能後一起交戰。士氣先到 100 或讓對方歸零即可獲勝。第 24 輪先比士氣，再比存活棋總 HP。</p>
    <p>對戰不套用闖關修習與武學。</p>
    <button class="ink-action" id="startMode">${online?'進入網路大廳':'開始對戰'}</button>`);
}
function lessonLines(){
  const c=G.campaign;
  if(!Jianghu.hasMission(G))return [];
  if(c.stage===3){
    const {rounds,morale}=Jianghu.defense;
    const n=Jianghu.linkRounds(G),need=Math.max(0,rounds-n),left=c.limit-G.roundHistory.length;
    return [`連氣或解圍 ${n}/${rounds} 輪　·　終局守住 ${morale} 士氣`,
      ...(!need&&left>0?[`得分輪數已達標，還剩 ${left} 輪。守住士氣，輪滿才判定任務。`]:[]),
      ...(need>left?['得分輪數已不足，贏下對戰仍可通關。']:[])];
  }
  if(G.round===1&&!G.done)return ['下 A2 盾接上 A1，讓雙盾活過首輪。'];
  const first=Jianghu.firstLesson(G);
  if(!first?.held)return ['首輪雙盾未守住，贏下對戰仍可通關。'];
  if(G.round!==2)return [G.done?'首輪雙盾已守住':'首輪雙盾已守住　·　撐到第 6 輪裁決即可通關'];
  const score=first.rescue?`解圍 +${first.rescue}，雙方佈陣後有 ${first.air.join('、')} 兩氣。`:
    first.blocker?`未得解圍分，黑方 ${first.blocker} 壓到只剩 ${first.air.join('、')} 一氣。`:'未得解圍分。';
  const last=first.air[0];
  const extend=first.air.length===1&&canAct()&&!draft.move&&Rules.isLegalPlacement(G,'white',last.charCodeAt(0)-65,+last[1]-1);
  return ['首輪 A1、A2 兩枚盾兵都存活。',score+(extend?`試在 ${last} 接盾，看看能否留兩氣。`:'')];
}
function campaignBar(){
  const c=G.campaign,stage=c&&Jianghu.stages[c.stage-1];
  document.body.dataset.skin=book.skin;
  $('#stageInfo').hidden=!c;
  const lesson=$('#missionNote'),lines=lessonLines();
  lesson.classList.toggle('show-task',!!(draft.skillStage||skillNotice));
  lesson.hidden=!lines.length;
  lesson.replaceChildren(...lines.map((text,i)=>{
    const el=document.createElement(i?'span':'b');el.textContent=text;return el;
  }));
  $('.mode-picker').hidden=!!c;$('#ruleVariant').disabled=!!c;
  $('.round-pill i').textContent='/ '+Rules.settingsFor(G).roundLimit;
  if(c){
    $('#aiDifficultyLabel').hidden=$('#nextAiDifficultyLabel').hidden=true;
    $('#difficultyHelp').textContent=stage.hint+(c.trial?'　對照局不計進度':'　戰印 · '+Jianghu.goals[stage.objective]+(Jianghu.goalMet(G)?' ✓':''));
  }
}
function campaignResult(presentation){
  const c=G.campaign;
  $('#nextStage').hidden=$('#stageRewards').hidden=true;
  $('#resultLobby').hidden=!isOnline();
  $('#result').classList.toggle('stage-result',!!c);
  if(!c||!presentation)return;
  if(c.trial){
    $('#resultRestart').textContent='再試 24 輪';
    $('#stageRewards').hidden=false;
    $('#stageRewards').textContent='對照試玩結束，不計戰印或通關進度。';
    return;
  }
  if(!G.reward){
    if(!bookError)readBook();
    const first=!book.seals[c.stage-1],earned=Jianghu.award(book,G);
    G.reward={first:!!earned&&first,earned};
    if(earned)writeBook();
    saveLocalGame();
  }
  const {first,earned}=G.reward;
  $('#resultRestart').textContent='再戰本關';
  $('#nextStage').hidden=!earned||c.stage===9;
  const box=$('#stageRewards');box.hidden=false;
  const stage=Jianghu.stages[c.stage-1];
  const seals=['勝出通關',Jianghu.goals[stage.objective],'將軍存活'];
  $('#nextStage').textContent='下一關 · '+(Jianghu.stages[c.stage]?.name||'');
  box.replaceChildren();
  function line(label,kind){
    const node=document.createElement('span');node.className=kind;
    node.textContent=label;box.append(node);
  }
  if(earned){
    if(presentation.winner!=='white')line('◆ 任務通關 · 1 枚戰印。再戰取勝可挑戰額外戰印。','reward');
    else seals.forEach((v,i)=>line((earned&(1<<i)?'◆ ':'◇ ')+v,'seal'));
    if(first)line(({1:'獲得 1 修習點，可到藏經閣加強兵種',3:'習得孤鋒訣 · 獲得青瓷棋盤',4:'獲得 1 修習點，可到藏經閣加強兵種',6:'習得回春訣 · 獲得丹楓棋盤',9:'九關全通 · 獲得墨玉棋盤與方寸棋聖稱號'}[c.stage]||'下一關已開啟'),'reward');
  }else if(!Jianghu.hasMission(G))line(stage.hint,'reward');
  if(Jianghu.hasMission(G)&&presentation.winner!=='white'){
    if(c.stage===1){
      line(earned?'首輪雙盾都存活，已撐到第 6 輪裁決。':Jianghu.firstLesson(G)?.held?'首輪守住雙盾。下次要撐到第 6 輪裁決。':'再試一次，首輪下 A2 盾接上 A1，兩枚盾都要活過首輪。','reward');
    }else{
      const d=Jianghu.defense;
      line(`連氣或解圍 ${Jianghu.linkRounds(G)}/${d.rounds} 輪 · 終局士氣 ${G.morale.white}（需 ${d.morale}）`,'reward');
      const tip=Jianghu.retryTip(G);
      if(tip){
        const review=document.createElement('button');
        review.className='retry-tip';review.dataset.reviewRound=tip.round;review.dataset.coord=tip.coord;
        review.textContent=`回看第 ${tip.round} 輪 › 假設黑方出招不變，${tip.text}`;
        box.append(review);
      }else line('下次先讓盾接上前線友軍，留至少兩氣。新舊兩棋都活下來才有分。','reward');
    }
  }
  if(bookError)line(bookError,'reward');
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const d=b.dataset;
  if('home'in d)return homeExit();
  if(d.close==='journey'||d.close==='preferences')$('#'+d.close).close();
  if(d.route==='road')showStages(Math.min(9,Jianghu.clears(book)+1));
  if(d.stage){showStages(+d.stage);$('[data-stage="'+d.stage+'"]').focus({preventScroll:true});}
  if(d.startStage)launchStage(+d.startStage);
  if('roadBack'in d)showStages(selectedStage);
  if(d.route==='library')showLibrary();
  if(d.route==='free'||d.route==='versus')showMode(d.route==='versus');
  if(b.id==='startMode'){
    const level=$('#menuLevel')?.value;setGameProfile($('#menuProfile').value);
    enterBattle();if(level)startGame('vs-ai',null,level);else openOnlineLobby(false);
  }
  if(b.id==='nextStage'&&G?.reward?.earned)launchStage(G.campaign.stage+1);
  if(b.id==='stageInfo'&&G.campaign){
    const c=G.campaign,s=Jianghu.stages[c.stage-1];
    const opening=c.stage===1&&G.roundHistory.length?Jianghu.firstLesson(G):null;
    const summary=opening?.held?`<p>首輪雙盾存活，佈陣後共用氣位為 ${opening.air.join('、')}。解圍實收 +${opening.rescue}，至少需要兩氣。</p>`:'';
    setSheet(s.name,`<p>${s.hint}</p>${summary}${c.trial?'<p>對照局不計戰印或通關進度。</p>':passOptions(s,Jianghu.hasMission(G))}<p>${Jianghu.arts[c.art].name} · ${c.used?'已施放':'未使用'}　${Jianghu.arts[c.art].text}</p><p>修習　${c.trained.map(unitTypeName).join('、')||'無'}</p><button class="ink-action" data-close="journey">回到戰局</button>`);
  }
  if(d.train||d.art){
    if(d.train){if(book.trained.includes(d.train))book.trained=book.trained.filter(t=>t!==d.train);
      else if(book.trained.length<Jianghu.points(book))book.trained.push(d.train);}
    if(d.art)book.art=d.art;
    writeBook();showLibrary();refreshHome();
    $(d.train?'[data-train="'+d.train+'"]':'[data-art="'+d.art+'"]').focus({preventScroll:true});
  }
  if(b.id==='exportBook'){
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(book)],{type:'application/json'}));
    a.download='方寸兵略-江湖存檔.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
  }
  if(b.id==='importBook')$('#bookFile').click();
});
document.addEventListener('change',async e=>{
  const t=e.target;
  if(t.id==='menuLevel')$('#levelNote').textContent=Rules.AI_LEVELS[t.value].description;
  if(['skin','title'].includes(t.dataset.equip)){book[t.dataset.equip]=+t.value;writeBook();refreshHome();}
  if(t.id==='bookFile'&&t.files[0]){
    try{
      if(t.files[0].size>4096)throw Error('size');
      const p=Jianghu.parse(await t.files[0].text());
      if(!confirm('將以已通過 '+Jianghu.clears(p)+' 關的存檔取代目前進度。確定匯入？'))return;
      book=Jianghu.save(localStorage,p);bookError='';selectedStage=1;refreshHome();showLibrary();$('#journeyStatus').textContent='進度已匯入。';
    }catch{$('#journeyStatus').textContent='無法匯入。請檢查存檔版本、內容或儲存權限。原進度保留。';}
    finally{t.value='';}
  }
});
