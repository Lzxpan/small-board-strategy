'use strict';
// Native UI orchestration only. Rules owns attack values; dice-round owns the
// commitment transcript; dice-view only renders already established results.
let weatherModulePromise=null, localWeatherTask=null;
const weatherModule=()=>weatherModulePromise ||= import(new URL(`./dice-round.mjs?v=${GAME_VERSION}`,location.href).href);
const weatherContext=(state=G)=>({protocol:state.rulesVersion,profile:state.profile,gameId:state.gameId,round:state.round});
const publicStateConfig=()=>({...Rules.settingsFor({profile:NETWORK_PROFILE}),networkVersion:RULES_VERSION});
const rulesProfileName=p=>p===Rules.CONFIG.dice.profileId?'天時骰子（試玩）':'經典無骰';
function weatherCurrent(ctx,round,gameId){return net===ctx&&!ctx.failed&&ctx.ready&&playingMatch(ctx)&&G?.round===round&&G.gameId===gameId&&!G.done;}
function weatherFailure(ctx,message){if(net!==ctx)return;ctx.weatherError=message;recordConnectionEvent(ctx,{layer:'game',direction:'receive',type:'weather',decision:'rejected',reason:'weather-transcript-invalid'});render();}
function ensureWeather(){
 if(!G||G.done||!Rules.weatherEnabled(G)||Rules.weatherReady(G))return Promise.resolve();
 if(isOnline())return net?.ready&&playingMatch(net)?advanceWeather(net):Promise.resolve();
 const game=G,round=G.round,key=`${G.gameId}:${round}`;if(localWeatherTask?.key===key)return localWeatherTask.promise;
 const promise=(async()=>{const D=await weatherModule(),c=weatherContext(game),e=D.createExchange(),seeds={white:D.freshSeed(),black:D.freshSeed()};
  for(const s of Rules.SIDES)D.acceptCommit(e,s,await D.commitment(c,s,seeds[s]));
  for(const s of Rules.SIDES)await D.acceptReveal(c,e,s,seeds[s]);
  const proof=D.publicProof(e),faces=await D.verifiedFaces(c,proof);
  if(G!==game||G.round!==round||G.done)return;const result=Rules.setRoundWeather(G,faces,{proof});if(!result.ok)throw new Error(result.reason);
  render();if(isComputer(currentSide()))scheduleAiTurn();
 })().catch(error=>{if(G===game){skillNotice=`本輪天時未完成：${error.message}`;render();}});
 localWeatherTask={key,promise};return promise;
}
async function prepareWeather(ctx){
 if(ctx.weatherPreparing)return ctx.weatherPreparing;
 const round=G.round,gameId=G.gameId,c=weatherContext();
 ctx.weatherPreparing=(async()=>{const D=await weatherModule();if(!weatherCurrent(ctx,round,gameId))return;
  if(ctx.weatherExchange?.round!==round)ctx.weatherExchange={round,ownSeed:D.freshSeed(),...D.createExchange()};
  const e=ctx.weatherExchange;if(!e.ownSeed&&e.commits?.[ctx.color])throw new Error('找不到已鎖定的本輪骰子資料；不會另擲替代。');
  e.ownSeed ||=D.freshSeed();e.commits ||= {white:null,black:null};e.reveals ||= {white:null,black:null};
  const hash=await D.commitment(c,ctx.color,e.ownSeed);if(!weatherCurrent(ctx,round,gameId))return;
  if(!D.acceptCommit(e,ctx.color,hash))throw new Error('本輪骰子承諾不一致，未重擲。');
  if(ctx.weatherSent?.round!==round)ctx.weatherSent={round,commit:false,reveal:false};persistSession();
 })().finally(()=>{ctx.weatherPreparing=null;});return ctx.weatherPreparing;
}
async function advanceWeather(ctx){
 if(!G||!Rules.weatherEnabled(G)||Rules.weatherReady(G)||!weatherCurrent(ctx,G.round,G.gameId))return;
 if(ctx.weatherAdvancing)return ctx.weatherAdvancing;
 const round=G.round,gameId=G.gameId,c=weatherContext();
 ctx.weatherAdvancing=(async()=>{const D=await weatherModule();await prepareWeather(ctx);if(!weatherCurrent(ctx,round,gameId)||!ctx.weatherExchange)return;
  const e=ctx.weatherExchange,s=ctx.color;if(!ctx.weatherSent.commit){ctx.weatherSent.commit=true;ctx.send({type:'weather-commit',gameId,round,actor:s,commitment:e.commits[s]},{target:ctx.partnerId}).catch(()=>{});}
  if(!Rules.SIDES.every(side=>e.commits[side]))return;
  if(!await D.acceptReveal(c,e,s,e.ownSeed))throw new Error('本輪天時承諾核對失敗。');
  if(!weatherCurrent(ctx,round,gameId))return;persistSession();
  if(!ctx.weatherSent.reveal){ctx.weatherSent.reveal=true;ctx.send({type:'weather-reveal',gameId,round,actor:s,seed:e.ownSeed},{target:ctx.partnerId}).catch(()=>{});}
  const proof=D.publicProof(e);if(!proof||!ctx.host)return;const faces=await D.verifiedFaces(c,proof);if(!weatherCurrent(ctx,round,gameId))return;
  if(!faces)throw new Error('本輪天時結果無法驗證。');const result=Rules.setRoundWeather(G,faces,{proof});if(!result.ok)throw new Error(result.reason);
  ctx.weatherError=null;recordConnectionEvent(ctx,{layer:'game',direction:'local',type:'weather',decision:'accepted',reason:'both-commits-verified'});persistSession();sendState();render();
 })().catch(error=>{if(weatherCurrent(ctx,round,gameId))weatherFailure(ctx,error.message);}).finally(()=>{ctx.weatherAdvancing=null;});return ctx.weatherAdvancing;
}
async function receiveWeatherMessage(message,sender){
 const ctx=net;if(!ctx||sender!==ctx.partnerId||!Rules.weatherEnabled(G)||G.done||message.gameId!==G.gameId||message.round!==G.round||message.actor!==other(ctx.color)||Rules.weatherReady(G))return;
 const round=G.round,gameId=G.gameId;await prepareWeather(ctx);if(!weatherCurrent(ctx,round,gameId))return;
 const D=await weatherModule(),e=ctx.weatherExchange;let accepted=false;
 if(message.type==='weather-commit')accepted=D.acceptCommit(e,message.actor,message.commitment);
 else if(message.type==='weather-reveal')accepted=await D.acceptReveal(weatherContext(),e,message.actor,message.seed);
 if(!weatherCurrent(ctx,round,gameId))return;if(!accepted){weatherFailure(ctx,'本輪天時資料不一致，已保留原承諾；請保留本頁或回大廳。');return;}
 ctx.weatherError=null;persistSession();await advanceWeather(ctx);render();
}
async function verifyWeatherSnapshot(state,ctx=net){
 if(!Rules.weatherEnabled(state))return true;
 if(G?.gameId===state.gameId){
  if(G.round===state.round&&G.weather?.status==='ready'&&JSON.stringify(G.weather)!==JSON.stringify(state.weather))return false;
  for(const record of G.roundHistory||[]){if(record.weather&&JSON.stringify(record.weather)!==JSON.stringify(state.roundHistory?.find(r=>r.round===record.round)?.weather))return false;}
  if(state.round>G.round&&G.weather?.status==='ready'&&JSON.stringify(G.weather)!==JSON.stringify(state.roundHistory?.find(r=>r.round===G.round)?.weather))return false;
 }
 const D=await weatherModule(),c={protocol:state.rulesVersion,profile:state.profile,gameId:state.gameId};
 const records=[...(state.roundHistory||[]).map(r=>r.weather),state.weather].filter(w=>w?.status==='ready');
 for(const w of records){
  if(!w.proof)return false;
  const old=G?.gameId===state.gameId?(G.weather?.round===w.round&&G.weather.status==='ready'?G.weather:(G.roundHistory||[]).find(r=>r.round===w.round)?.weather):null;
  if(old&&JSON.stringify(old)!==JSON.stringify(w))return false;
  const own=ctx?.weatherExchange?.round===w.round?ctx.weatherExchange.commits?.[ctx.color]:old?.proof?.commits?.[ctx?.color];
  if(w.round===state.round&&ctx?.color&&!own)return false;
  if(own&&w.proof.commits[ctx.color]!==own)return false;
  ctx.weatherVerified ||= new Set();const key=`${state.gameId}:${JSON.stringify(w)}`;if(ctx.weatherVerified.has(key))continue;
  const faces=await D.verifiedFaces({...c,round:w.round},w.proof);if(!faces||!Rules.SIDES.every(s=>JSON.stringify(faces[s])===JSON.stringify(w.rolls[s].faces)))return false;
  ctx.weatherVerified.add(key);if(ctx.weatherVerified.size>64)ctx.weatherVerified.delete(ctx.weatherVerified.values().next().value);
 }
 return true;
}
function renderWeather(){
 const table=$('#diceRuleTable');if(table)table.textContent=Object.entries(Rules.CONFIG.dice.modifiers).map(([total,modifier])=>`${total}→${modifier>0?'+':''}${modifier}`).join('、');
 const root=$('#diceWeather');if(!root)return;const enabled=Rules.weatherEnabled(G);root.hidden=!enabled;
 document.body.classList.toggle('has-weather',enabled);$('#ruleVariant').value=NETWORK_PROFILE;
 if(enabled)window.FangcunDiceView?.render(root,{gameId:G.gameId,round:G.round,profile:G.profile,rolls:G.weather?.rolls,pending:!Rules.weatherReady(G),animate:false});
 ensureTurnPresentation();
}
function handleRuleVariantChange(){
 const select=$('#ruleVariant'),next=select.value;if(!Rules.CONFIG.onlineProfiles.includes(next)||next===NETWORK_PROFILE)return;
 const active=G&&(G.round>1||G.units.length||G.confirmations.white||G.confirmations.black||net?.outbox||net?.partnerId);
 if(active&&!window.confirm('切換規則會重開本局，放棄本頁已確認棋步與草稿。要繼續嗎？')){select.value=NETWORK_PROFILE;return;}
 const mode=G?.matchMode||'vs-ai';if(net)cleanupOnline();NETWORK_PROFILE=next;MATCH_VERSION=`${RULES_VERSION}/${NETWORK_PROFILE}/room-${ROOM_PROTOCOL}`;
 localStorage.setItem('fangcun.rulesProfile',next);const url=new URL(location.href);url.searchParams.set('profile',next);url.searchParams.delete('room');history.replaceState(null,'',url);
 $('#rules').close();startGame(mode,mode==='online'?randomId():null);if(mode==='online')openOnlineLobby(false);
}

function soloSaveKey(trial) {
 return trial ? 'fangcun.trial-gate3.v1' : 'fangcun.local-game.v1';
}
function saveLocalGame(){
 if(!G||isOnline()||!G.gameId)return;
 try{sessionStorage.setItem(soloSaveKey(G.campaign?.trial),JSON.stringify({rulesVersion:G.rulesVersion,profile:G.profile,state:Rules.copyState(G),draft,roundSecrets}));}catch{/* Do not substitute a new roll if storage is unavailable. */}
}
async function restoreLocalGame(trial=false){
 let saved;try{saved=JSON.parse(sessionStorage.getItem(soloSaveKey(trial))||'null');}catch{return false;}
 if(!saved||!!saved.state?.campaign?.trial!==trial||saved.rulesVersion!==saved.state?.rulesVersion||(saved.rulesVersion!==RULES_VERSION&&!Rules.previousSolo(saved.state))||(!saved.state?.campaign&&saved.profile!==NETWORK_PROFILE)||saved.state?.matchMode!=='vs-ai')return false;
 try{
  const helpers=await import(new URL(`./online.mjs?v=${GAME_VERSION}`,location.href).href);
  if(!Jianghu.validLoadout(saved.state)||saved.profile!==saved.state.profile)return false;
  if(G)return true;const shape=Rules.publicSnapshot(saved.state),config={...Rules.settingsFor(saved.state)};
  if(saved.state.campaign)config.soloTraining=saved.state.campaign.trained;
  // Solo actions keep null commitments; adapt only this validation copy to
  // the network shape. The saved game and its private local skill stay intact.
  for(const side of Rules.SIDES)if(shape.confirmations[side]?.commitment===null)shape.confirmations[side].commitment='';
  if(!helpers.validPublicState(shape,config))return false;
  if(Rules.weatherEnabled(saved.state)){
   const D=await weatherModule();for(const w of [...(shape.roundHistory||[]).map(r=>r.weather),shape.weather].filter(w=>w?.status==='ready')){
    const faces=await D.verifiedFaces({...weatherContext(shape),round:w.round},w.proof);if(!faces||!Rules.SIDES.every(s=>JSON.stringify(faces[s])===JSON.stringify(w.rolls[s].faces)))return false;
   }
  }
  if(G)return true;if(!saved.state.campaign&&saved.profile!==NETWORK_PROFILE)return false;
  // Resolution clears the secrets but keeps both final confirmations for review.
  // Unresolved turns still require the matching private action to resume.
  if(saved.state.done){
    if(!Rules.resultPresentation(saved.state))return false;
  }else{
    for(const side of Rules.SIDES)if(shape.confirmations[side]&&saved.roundSecrets?.[side]?.actionId!==shape.confirmations[side].actionId)return false;
  }
  // Saves predating explicit policy revisions must finish with their original AI.
  saved.state.aiRevision??=Rules.LEGACY_AI_REVISION;
  if(![Rules.LEGACY_AI_REVISION,Rules.CAMPAIGN_AI_REVISION,Rules.AI_REVISION].includes(saved.state.aiRevision))return false;
  if(saved.state.campaign)setGameProfile(saved.profile);
  G=Rules.copyState(saved.state);net=null;roundSecrets=saved.roundSecrets||{white:null,black:null};draft=emptyDraft();busy=false;resolving=false;resultDismissed=false;
  const d=saved.draft,view=d?.move?Rules.projectMove(G,currentSide(),d.move):null;
  if(view&&!G.confirmations.white){draft.move=Rules.normalizeMove?Rules.normalizeMove(d.move):{...d.move};draft.selection=d.move.kind==='deploy'?'deploy':d.move.kind;draft.unitType=d.move.unitType||'shield';draft.unitId=d.move.unitId??null;if(d.skill&&Rules.canUseSkill(view,currentSide(),d.skill))draft.skill={...d.skill};}
  lastSubmitted=G.confirmations.white?{round:G.round,text:turnSummary(G.confirmations.white.move,roundSecrets.white?.skill)}:null;
  roundFlow=[];const last=G.lastSettlement;if(last)roundFlow=[{settledRound:last.round,white:last.morale.white,black:last.morale.black,nextRound:G.done?null:G.round,nextSide:G.done?null:currentSide(),aiMove:null}];
  $('#matchMode').value='vs-ai';render();if(G.phase==='reveal')resolveLocalIfReady();else if(isComputer(currentSide())&&Rules.weatherReady(G))scheduleAiTurn();return true;
 }catch{return false;}
}
