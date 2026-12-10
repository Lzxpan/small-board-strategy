'use strict';
let aiWorker=null,aiRequestId=0;
const aiRequests=new Map();
function cancelAiSearch(){if(aiWorker)aiWorker.terminate();aiWorker=null;for(const request of aiRequests.values())request.resolve(null);aiRequests.clear();}
function requestAiTurn(state,side,difficulty){
 const copy=Rules.publicSnapshot(state);copy.matchMode='vs-ai';copy.roundHistory=[];copy.lastSettlement=null;
 if(!window.Worker)return Promise.resolve(Rules.chooseAiTurn(copy,side,Math.random,{difficulty}));
 if(!aiWorker){const worker=new Worker(new URL(`./ai-worker.js?v=${GAME_VERSION}`,location.href));aiWorker=worker;
  worker.onmessage=({data})=>{if(aiWorker!==worker)return;const request=aiRequests.get(data.id);if(!request)return;aiRequests.delete(data.id);if(data.error)request.reject(new Error(data.error));else request.resolve(data.turn);};
  worker.onerror=event=>{event.preventDefault();if(aiWorker!==worker)return;for(const r of aiRequests.values())r.reject(new Error('背景搜尋失敗'));aiRequests.clear();aiWorker.terminate();aiWorker=null;};}
 return new Promise((resolve,reject)=>{const id=++aiRequestId;aiRequests.set(id,{resolve,reject});aiWorker.postMessage({id,state:copy,side,difficulty});});
}
function setupDifficultyControls(){
 for(const selector of ['#aiDifficulty','#nextAiDifficulty']){const select=$(selector);for(const[id,level]of Object.entries(Rules.AI_LEVELS)){const option=document.createElement('option');option.value=id;option.textContent=level.name+(id==='standard'?'':'（待驗）');select.append(option);}select.value=localStorage.getItem('fangcun.aiDifficulty')||'standard';}
 $('#aiDifficulty').addEventListener('change',()=>{if(hasGameProgress()){$('#aiDifficulty').value=G.aiDifficulty||'standard';return;}G.aiDifficulty=$('#aiDifficulty').value;localStorage.setItem('fangcun.aiDifficulty',G.aiDifficulty);render();});
 $('#nextAiDifficulty').addEventListener('change',()=>{localStorage.setItem('fangcun.aiDifficulty',$('#nextAiDifficulty').value);});
}
function renderDifficulty(){
 const online=isOnline(),current=G.aiDifficulty||'standard';$('#aiDifficultyLabel').hidden=online;$('#aiDifficulty').value=current;$('#aiDifficulty').disabled=!!hasGameProgress();$('#difficultyHelp').hidden=online;
 $('#difficultyHelp').textContent=`${Rules.AI_LEVELS[current].name}：${Rules.AI_LEVELS[current].description} 局中不調整；強弱排序仍須成對驗證。`;
 $('#nextAiDifficultyLabel').hidden=online;
}
document.addEventListener('DOMContentLoaded',setupDifficultyControls);
