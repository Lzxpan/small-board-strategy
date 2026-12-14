'use strict';
let aiWorker=null,aiRequestId=0,aiDifficultyGameId=null,aiDifficultyForGame=null;
const normalizeAiDifficulty=value=>Object.hasOwn(Rules.AI_LEVELS,value)?value:'novice';
const aiRequests=new Map();
function cancelAiSearch(){if(aiWorker)aiWorker.terminate();aiWorker=null;for(const request of aiRequests.values())request.resolve(null);aiRequests.clear();}
function requestAiTurn(state,side,difficulty){
 const copy=Rules.decisionSnapshot(state);copy.matchMode='vs-ai';copy.roundHistory=[];copy.lastSettlement=null;
 if(!window.Worker)return Promise.resolve(Rules.chooseAiTurn(copy,side,Rules.aiRandom(copy,side),{difficulty}));
 if(!aiWorker){const worker=new Worker(new URL(`./ai-worker.js?v=${GAME_VERSION}`,location.href));aiWorker=worker;
  worker.onmessage=({data})=>{if(aiWorker!==worker)return;const request=aiRequests.get(data.id);if(!request)return;aiRequests.delete(data.id);if(data.error)request.reject(new Error(data.error));else request.resolve(data.turn);};
  worker.onerror=event=>{event.preventDefault();if(aiWorker!==worker)return;for(const r of aiRequests.values())r.reject(new Error('背景搜尋失敗'));aiRequests.clear();aiWorker.terminate();aiWorker=null;};}
 return new Promise((resolve,reject)=>{const id=++aiRequestId;aiRequests.set(id,{resolve,reject});aiWorker.postMessage({id,state:copy,side,difficulty});});
}
function setupDifficultyControls(){
 for(const selector of ['#aiDifficulty','#nextAiDifficulty']){const select=$(selector);for(const[id,level]of Object.entries(Rules.AI_LEVELS)){const option=document.createElement('option');option.value=id;option.textContent=level.name;select.append(option);}select.value=normalizeAiDifficulty(G?.aiDifficulty||localStorage.getItem('fangcun.aiDifficulty'));}
 $('#aiDifficulty').addEventListener('change',()=>{if(hasGameProgress()){$('#aiDifficulty').value=G.aiDifficulty||'standard';return;}G.aiDifficulty=$('#aiDifficulty').value;localStorage.setItem('fangcun.aiDifficulty',G.aiDifficulty);render();});
 // A pending rematch choice belongs to this page. Persist it only when used.
}
function renderDifficulty(){
 const online=isOnline(),current=normalizeAiDifficulty(G.aiDifficulty);
 if(aiDifficultyGameId!==G.gameId||aiDifficultyForGame!==current){aiDifficultyGameId=G.gameId;aiDifficultyForGame=current;$('#nextAiDifficulty').value=current;}$('#aiDifficultyLabel').hidden=online;$('#aiDifficulty').value=current;$('#aiDifficulty').disabled=!!hasGameProgress();$('#difficultyHelp').hidden=online;
 const level=Rules.aiLevelsFor(G)[current];
 const legacy=!G.campaign&&G.aiRevision!==Rules.AI_REVISION?'（舊局）':'';
 const forecast=current==='hard'?'關鍵局面另按骰率評估風險。':level.roundDepth>1?'未來天時以中性預估。':'';
 $('#difficultyHelp').textContent=`${level.name}${legacy}　${level.description}${forecast}`;
 $('#nextAiDifficultyLabel').hidden=online;
}
document.addEventListener('DOMContentLoaded',setupDifficultyControls);
