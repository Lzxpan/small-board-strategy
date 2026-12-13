'use strict';
let turnPresentation=null;
let lastPresentedGame,seenActionCount=0,lastResultSound;
let lastBattleKey=null, lastMusicKey=null;
function cancelPresentations(){turnPresentation=null;lastBattleKey=null;window.FangcunDiceView?.cancelPresentation('leave');window.FangcunBattleView?.destroy(boardEl);}
// Only repaint the labels. A local animation must never schedule a turn,
// save another result, or pause an incoming network message.
function playingFrame(){
  return window.FangcunBattleView?.currentFrame?.(boardEl,G?.gameId);
}
function refreshBattleLabels(){
  if(!G)return;
  renderRoundHeader();
  renderTurnDock();
}
function renderBattlePresentation(){
 const s=G.lastSettlement,initial=lastPresentedGame!==G.gameId;
 const count=G.actionIds.length;
 if(!initial&&count>seenActionCount&&G.confirmations[G.order[G.turnIndex-1]]?.move.kind==='deploy')WarSound.effect('stone');
 lastPresentedGame=G.gameId;seenActionCount=count;
 WarSound.setMood(FangcunScore.stage(G,Rules.settingsFor(G).roundLimit),initial);
 if(initial&&G.done)lastResultSound=G.gameId;
 const battleKey=s?`${G.gameId}:${s.round}`:null;
 if(battleKey&&lastBattleKey!==battleKey){
   // Visual teardown (e.g. reconnect) must not replay the musical accent.
   if(!initial&&!G.done&&lastMusicKey!==battleKey&&FangcunScore.reversal(s))WarSound.turn();
   lastMusicKey=battleKey;
   window.FangcunDiceView?.cancelPresentation('settlement');lastBattleKey=battleKey;
 }
 const visual=s?.visual;
 const enriched=s?{...s,hp:s.hp.map(row=>({...row,maxHp:Rules.maxHp(Rules.unitById(G,row.id))})),attackEvents:(visual?.attacks||[]).filter(([, ,share])=>share>0).flatMap(([sourceId,targetId,share,flank])=>{const a=Rules.unitById(G,sourceId),b=Rules.unitById(G,targetId);return a&&b?[{sourceId,targetId,share,flank,from:Rules.coord(a),to:Rules.coord(b),side:a.owner}]:[];})}:null;
 const meaningful=s&&(s.hp.some(u=>u.before!==u.healed||u.healed!==u.after)||s.skills.some(k=>k.status==='activated')||s.promotions.length||enriched.attackEvents.length);
 window.FangcunBattleView?.render(boardEl,{onFrame:refreshBattleLabels,gameId:G.gameId,profile:G.profile,settlement:enriched,terminal:G.done,units:G.units,animate:!initial&&!!meaningful});
}
function ensureTurnPresentation(){
 if(!Rules.weatherEnabled(G)||G.done||G.phase!=='turn'||!Rules.weatherReady(G)||isOnline()&&(!net?.ready||!playingMatch(net)))return Promise.resolve();
 const gameId=G.gameId,side=currentSide(),key=`${G.gameId}:${G.round}:${side}`;if(turnPresentation?.key===key)return turnPresentation.promise;
 const round=G.round;
 const promise=(async()=>{await window.FangcunBattleView?.whenIdle(boardEl);if(G.gameId!==gameId||G.round!==round||currentSide()!==side||G.done)return;
  await window.FangcunDiceView?.presentTurn({gameId:G.gameId,round,actor:side,profile:G.profile,roll:G.weather.rolls[side],label:isComputer(side)?'黑方（電腦）':sideName(side),board:boardEl,enabled:true,animate:true});})();
 turnPresentation={key,promise};return promise;
}
function currentTurnPresentation(){return ensureTurnPresentation();}
function showResultAfterPresentation(){if($('#result').open||!Rules.resultPresentation(G)||!window.FangcunBattleView?.getTiming(boardEl)?.playing){showResult();return;}const game=G,round=G.round;Promise.resolve(window.FangcunBattleView?.whenIdle(boardEl)).then(()=>{if(G===game&&G.round===round&&G.done&&!resultDismissed)showResult();});}
