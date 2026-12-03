'use strict';
const $=s=>document.querySelector(s), boardEl=$('#board');
const GAME_VERSION='v0.1.1';
const specs={general:{name:'將軍',glyph:'將',atk:[5,5,6],def:2,hp:[16,18,18],loss:14},shield:{name:'盾兵',glyph:'盾',atk:3,def:3,hp:14,loss:5},spear:{name:'槍兵',glyph:'槍',atk:6,def:1,hp:10,loss:6}};
let G,mode='deploy',deployType='shield',deployKind='recruit',deployUnitId=null,selected=null,skillChoice=null,skillActor=null,skillTarget=null,net=null;
const other=p=>p==='white'?'black':'white', label=p=>p==='white'?'白方':'黑方', inside=(x,y)=>x>=0&&x<7&&y>=0&&y<7, key=(x,y)=>`${x},${y}`, unitAt=(x,y)=>G.units.find(u=>u.alive&&u.x===x&&u.y===y), me=()=>G.order[G.placementStep], activePlayer=()=>G.phase==='deploy'?me():G.phase==='skills'?(isOnline()?net?.color||'white':G.order[G.skillStep]):'white';
function isComputer(p){return G?.matchMode==='vs-ai'&&p==='black'}
function playerName(p){return G?.matchMode==='online'?(p===net?.color?`你（${label(p)}）`:`對手（${label(p)}）`):isComputer(p)?'電腦（黑方）':label(p)}
function isOnline(){return G?.matchMode==='online'}
function canAct(p=activePlayer()){return !isOnline()||!!net&&net.stage==='match'&&!!net.partnerId&&p===net.color}
function start(){
 G={matchMode:$('#matchMode')?.value||'local',units:[],morale:{white:50,black:50},reserve:{white:[],black:[]},generalUsed:{white:false,black:false},scored:{white:new Set(),black:new Set()},round:1,first:'white',order:['white','black'],placementStep:0,phase:'deploy',skills:{white:null,black:null},skillStep:0,log:[],done:false,nextId:1};
 mode='deploy';deployType='shield';deployKind='recruit';deployUnitId=null;selected=null;skillChoice=null;skillActor=null;
 render();log('對局開始，白方先手。');render()
}

function log(t){G.log.unshift(`第 ${String(G.round).padStart(2,'0')} 輪 · ${t}`);G.log=G.log.slice(0,30)}
function neighbors(u){return [[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>unitAt(u.x+dx,u.y+dy)).filter(Boolean)}
function group(u){let stack=[u],seen=new Set([u.id]),members=[];while(stack.length){let a=stack.pop();members.push(a);for(const b of neighbors(a))if(b.owner===u.owner&&!seen.has(b.id)){seen.add(b.id);stack.push(b)}}return members}
function liberties(members){let pts=new Set;for(const u of members)for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])if(inside(u.x+dx,u.y+dy)&&!unitAt(u.x+dx,u.y+dy))pts.add(key(u.x+dx,u.y+dy));return pts.size}
function isLegalPlace(p,x,y){if(unitAt(x,y))return false;const probe={id:-1,owner:p,x,y,alive:true};G.units.push(probe);const ok=liberties(group(probe))>0;G.units.pop();return ok}
function reserveUnit(p,id){
 const unit=G.units.find(u=>u.id===Number(id));
 return unit&&unit.owner===p&&unit.inReserve&&G.reserve[p].includes(unit.id)?unit:null
}
function reservedUnits(p,type=null){return G.reserve[p].map(id=>reserveUnit(p,id)).filter(u=>u&&(!type||u.type===type))}
function ownsReserve(p,type,id=null){
 if(id!==null&&id!==undefined){const unit=reserveUnit(p,id);return !!unit&&(!type||unit.type===type)}
 return reservedUnits(p,type).length>0
}
function deploymentSelectionAvailable(p){
 if(deployKind==='reserve')return ownsReserve(p,deployType,deployUnitId);
 if(deployType==='general')return !G.generalUsed[p];
 return deployType==='shield'||deployType==='spear'
}

function deploy(p,type,x,y,unitId=null){
 if(unitId!==null&&unitId!==undefined){
  const unit=reserveUnit(p,unitId);
  if(!unit||unit.type!==type)return false;
  unit.x=x;unit.y=y;unit.alive=true;unit.inReserve=false;
  G.reserve[p]=G.reserve[p].filter(id=>id!==unit.id);
  return true
 }
 if(type==='general'){
  if(G.generalUsed[p])return false;
  G.generalUsed[p]=true
 }else if(type!=='shield'&&type!=='spear')return false;
 G.units.push(makeUnit(p,type,x,y));return true
}

function makeUnit(owner,type,x,y){
 const level=0;
 return{id:G.nextId++,owner,type,x,y,hp:maxHp({type,level}),level,alive:true,inReserve:false,scored:false}
}

function withdraw(u){
 u.alive=false;u.inReserve=true;u.x=-1;u.y=-1;
 if(!G.reserve[u.owner].includes(u.id))G.reserve[u.owner].push(u.id)
}

function placeAction(action,x,y,type=deployType,unitId=deployKind==='reserve'?deployUnitId:null){
 if(G.done||G.phase!=='deploy')return;
 const p=me();
 if(isOnline()&&!net?.processingRemote){
  if(!canAct(p))return;
  if(!net.host){net.send({type:'place',action,x,y,unitType:type,unitId},{target:net.partnerId});mode='waitingOpponent';render();return}
 }
 if(action==='wait')log(`${label(p)}待命。`);
 else if(action==='withdraw'){
  const unit=inside(x,y)?unitAt(x,y):null;
  if(!unit||unit.owner!==p)return;
  withdraw(unit);log(`${label(p)}撤回${specs[unit.type].name}。`)
 }else if(action==='deploy'){
  if(!inside(x,y)||!['general','shield','spear'].includes(type)||!isLegalPlace(p,x,y)||!deploy(p,type,x,y,unitId))return;
  const unit=unitId==null?G.units[G.units.length-1]:G.units.find(u=>u.id===Number(unitId));
  log(`${label(p)}部署${unitId==null?'新募':'備戰'}${specs[type].name}於 ${String.fromCharCode(65+x)}${y+1}。`)
 }else return;
 G.placementStep++;selected=null;deployKind='recruit';deployUnitId=null;
 if(G.placementStep===2)beginSkillPhase();
 else if(isComputer(me())){mode='aiThinking';render();setTimeout(computerDeployment,250)}
 render();if(isOnline()&&net?.host)syncOnlineState()
}

function handoff(p){if(G.phase==='skills'){mode='skillMenu';skillChoice=null;selected=null;skillActor=null}$('#handoffTitle').textContent=`交給${label(p)}`;$('#handoffText').textContent=`請確認另一位玩家看不到螢幕，再由${label(p)}私下選擇技能。`;$('#handoff').showModal()}
function beginSkillPhase(){G.phase='skills';G.skills={white:null,black:null};G.skillStep=0;mode='skillMenu';if(isOnline()){if(net){net.commits={white:null,black:null};net.reveals={white:null,black:null};net.localCommitted=false;net.revealRequested=false}render();return}if(isComputer(G.order[0])){G.skills[G.order[0]]=computerSkill(G.order[0]);G.skillStep=1}let p=G.order[G.skillStep];if(G.matchMode==='local')handoff(p);else render()}
function validSkill(u,skill,target){
 if(!u||!u.alive)return false;
 const adjacent=neighbors(u);
 if(skill==='charge')return u.type==='spear'&&adjacent.some(n=>n.owner!==u.owner)&&G.morale[u.owner]>=6;
 if(skill==='guard')return u.type==='shield'&&adjacent.some(n=>n.owner!==u.owner)&&G.morale[u.owner]>=5;
 if(skill==='heal'){
  if(u.type!=='general'||G.morale[u.owner]<6)return false;
  const healable=adjacent.filter(n=>n.owner===u.owner&&n.hp<maxHp(n));
  if(!target)return healable.length>0;
  return healable.some(n=>n.id===target.id)&&target.alive&&target.owner===u.owner&&target.id!==u.id&&Math.abs(target.x-u.x)+Math.abs(target.y-u.y)===1
 }
 return false
}

function chooseSkill(skill){if(skill==='pass'){lockSkill(null);return}skillChoice=skill;mode='chooseCaster';selected=null;render()}
function lockSkill(data){if(isOnline()){submitOnlineSkill(data);return}let p=G.order[G.skillStep];G.skills[p]=data;$('#handoff').close();let next=G.skillStep+1;if(next>=2){resolve();return}G.skillStep=next;let nextPlayer=G.order[next];if(isComputer(nextPlayer)){G.skills[nextPlayer]=computerSkill(nextPlayer);resolve();return}mode='skillMenu';if(G.matchMode==='local')handoff(nextPlayer);else render()}
function maxHp(u){const s=specs[u.type];return Array.isArray(s.hp)?s.hp[u.level]:s.hp}
function skillCost(s){return s==='charge'?5:s==='guard'?4:s==='heal'?5:0}
function skillName(s){return ({charge:'破陣突刺',guard:'架盾',heal:'整隊救援'})[s]||'待命'}
function resolve(){
 G.phase='resolve';const boosts={},guards={};
 for(const p of ['white','black']){
  const action=G.skills[p];if(!action)continue;
  const actor=G.units.find(u=>u.id===action.actor),target=G.units.find(u=>u.id===action.target);
  if(!actor||actor.owner!==p||!validSkill(actor,action.skill,target)){log(`${label(p)}技能條件不符，技能未發動。`);continue}
  G.morale[p]-=skillCost(action.skill);
  if(action.skill==='charge')boosts[actor.id]=3;
  if(action.skill==='guard')guards[actor.id]=3;
  if(action.skill==='heal')target.hp=Math.min(maxHp(target),target.hp+4);
  log(`${label(p)}發動${skillName(action.skill)}。`)
 }
 const attackMorale={white:G.morale.white,black:G.morale.black},seen=new Set(),award={white:0,black:0};
 for(const unit of G.units.filter(u=>u.alive)){
  if(seen.has(unit.id))continue;
  const members=group(unit);members.forEach(u=>seen.add(u.id));
  if(liberties(members)===0&&members.some(u=>neighbors(u).some(n=>n.owner!==u.owner))){
   const scorer=other(unit.owner);
   for(const member of members)if(!G.scored[member.owner].has(member.id)){G.scored[member.owner].add(member.id);award[scorer]+=10}
  }
 }
 for(const p of ['white','black']){const gained=Math.min(20,award[p]),before=G.morale[p];G.morale[p]=Math.min(100,before+gained);const actual=G.morale[p]-before;if(actual)log(`${label(p)}完成包圍，士氣 +${actual}。`)}
 const damage={};
 for(const unit of G.units.filter(u=>u.alive)){
  const foes=neighbors(unit).filter(n=>n.owner!==unit.owner);if(!foes.length)continue;
  const members=group(unit),air=liberties(members),raw=specs[unit.type].atk;
  let attack=(Array.isArray(raw)?raw[unit.level||0]:raw)+(members.length>=2?1:0)+(air===1?-1:air===0?-2:0)+(boosts[unit.id]||0)+(attackMorale[unit.owner]>=75?1:0);
  attack=Math.max(1,attack);const base=Math.floor(attack/foes.length),remainder=attack%foes.length;
  foes.sort((a,b)=>a.hp-b.hp||a.y-b.y||a.x-b.x);
  foes.forEach((foe,i)=>damage[foe.id]=(damage[foe.id]||0)+base+(i<remainder?1:0))
 }
 const fallen={white:0,black:0};
 for(const unit of G.units.filter(u=>u.alive)){
  const incoming=damage[unit.id]||0;if(!incoming)continue;
  const inflicted=Math.max(1,incoming-(specs[unit.type].def+(guards[unit.id]||0)));
  unit.hp-=inflicted;log(`${label(other(unit.owner))}對${label(unit.owner)}${specs[unit.type].name}造成 ${inflicted} 傷害。`)
 }
 for(const unit of G.units.filter(u=>u.alive&&u.hp<=0)){
  unit.alive=false;unit.inReserve=false;fallen[unit.owner]+=specs[unit.type].loss;log(`${label(unit.owner)}${specs[unit.type].name}陣亡，士氣 -${specs[unit.type].loss}。`)
 }
 for(const p of ['white','black'])G.morale[p]=Math.max(0,Math.min(100,G.morale[p]-fallen[p]));
 const fieldHp=p=>G.units.filter(u=>u.owner===p&&u.alive).reduce((sum,u)=>sum+u.hp,0);
 const totalHp=p=>G.units.filter(u=>u.owner===p&&(u.alive||u.inReserve)).reduce((sum,u)=>sum+u.hp,0);
 log(`本輪結算：白方在場 HP ${fieldHp('white')}、士氣 ${G.morale.white}；黑方在場 HP ${fieldHp('black')}、士氣 ${G.morale.black}。`);
 const white=G.morale.white,black=G.morale.black,whiteEnded=white===0||white===100,blackEnded=black===0||black===100;
 if(whiteEnded&&blackEnded){finish(null,'雙方同時到達士氣終點，判定平手。');return}
 if(white===0){finish('black','白方士氣歸零。');return}
 if(white===100){finish('white','白方士氣達到 100。');return}
 if(black===0){finish('white','黑方士氣歸零。');return}
 if(black===100){finish('black','黑方士氣達到 100。');return}
 if(G.round>=24){
  const whiteHp=totalHp('white'),blackHp=totalHp('black');
  if(white!==black){const winner=white>black?'white':'black';finish(winner,`第 24 輪裁決：白方士氣 ${white}、黑方士氣 ${black}，${label(winner)}士氣較高。`);return}
  if(whiteHp!==blackHp){const winner=whiteHp>blackHp?'white':'black';finish(winner,`第 24 輪裁決：雙方士氣同為 ${white}，白方總 HP ${whiteHp}、黑方總 HP ${blackHp}，${label(winner)}總 HP 較高。`);return}
  finish(null,`第 24 輪裁決：雙方士氣同為 ${white}、總 HP 同為 ${whiteHp}，判定平手。`);return
 }
 G.round++;G.first=other(G.first);G.order=[G.first,other(G.first)];G.placementStep=0;G.phase='deploy';G.skills={white:null,black:null};mode='deploy';
 log(`第 ${G.round} 輪開始，${label(G.first)}先手。`);render();if(isOnline()&&net?.host)syncOnlineState();
 if(isComputer(me())){mode='aiThinking';render();setTimeout(computerDeployment,250)}
}

function computerDeployment(){
 if(G.done||G.phase!=='deploy'||!isComputer(me()))return;
 const p=me(),choices=[{type:'shield'},{type:'spear'}];
 if(!G.generalUsed[p])choices.push({type:'general'});
 for(const unit of reservedUnits(p))choices.push({type:unit.type,unitId:unit.id,level:unit.level,hp:unit.hp});
 let best=null;
 for(const choice of choices)for(let y=0;y<7;y++)for(let x=0;x<7;x++){
  if(!isLegalPlace(p,x,y))continue;
  const enemies=G.units.filter(u=>u.alive&&u.owner!==p),enemyGroups=[],seen=new Set();
  for(const enemy of enemies)if(!seen.has(enemy.id)){const members=group(enemy);members.forEach(u=>seen.add(u.id));enemyGroups.push({members,air:liberties(members)})}
  const probe={id:-1,owner:p,type:choice.type,x,y,hp:choice.hp??maxHp({type:choice.type,level:choice.level||0}),level:choice.level||0,alive:true};
  G.units.push(probe);
  const friends=neighbors(probe).filter(u=>u.owner===p),foes=neighbors(probe).filter(u=>u.owner!==p),air=liberties(group(probe));
  let score=(friends.length?friends.length*2:0)+(foes.length?(choice.type==='spear'?8:choice.type==='shield'?5:3)*foes.length:0)+(air===1?-8:air===2?-2:0)+((x>=2&&x<=4&&y>=2&&y<=4)?1:0);
  if(choice.type==='general'&&!G.units.some(u=>u.owner===p&&u.type==='general'))score+=1;
  if(choice.unitId)score+=3*(probe.hp/maxHp(probe));
  for(const group of enemyGroups){const now=liberties(group.members);if(group.air>0&&now===0)score+=18+group.members.length*3;else if(now<group.air)score+=(group.air-now)*1.5}
  if(choice.type==='general'){const wounded=G.units.filter(u=>u.alive&&u.owner===p&&u.hp<maxHp(u)&&Math.abs(u.x-x)+Math.abs(u.y-y)===1);score+=wounded.length*5}
  score+=Math.random()*.2;G.units.pop();if(!best||score>best.score)best={...choice,x,y,score}
 }
 if(!best){mode='deploy';placeAction('wait');return}
 deployKind=best.unitId?'reserve':'recruit';deployUnitId=best.unitId||null;deployType=best.type;mode='deploy';
 placeAction('deploy',best.x,best.y,best.type,best.unitId??null)
}

function computerSkill(p){let best=null;for(const u of G.units.filter(v=>v.alive&&v.owner===p)){if(validSkill(u,'charge',null)){let foes=neighbors(u).filter(v=>v.owner!==p),air=liberties(group(u)),raw=specs[u.type].atk,atk=(Array.isArray(raw)?raw[u.level||0]:raw)+(group(u).length>=2?1:0)+(air===1?-1:air===0?-2:0)+(G.morale[p]>=75?1:0),n=foes.length,extra=Math.max(0,Math.floor((atk+3)/n)-Math.floor(atk/n))*n;let score=extra*2+foes.length;if(score>0&&(!best||score>best.score))best={skill:'charge',actor:u.id,score}}if(validSkill(u,'guard',null)){let incoming=neighbors(u).filter(v=>v.owner!==p).reduce((sum,e)=>sum+Math.max(0,(Array.isArray(specs[e.type].atk)?specs[e.type].atk[e.level||0]:specs[e.type].atk)-specs[u.type].def),0);let score=incoming>0?Math.min(3,incoming)+2:0;if(score>0&&(!best||score>best.score))best={skill:'guard',actor:u.id,score}}if(u.type==='general'&&G.morale[p]>=6)for(const t of neighbors(u).filter(v=>v.owner===p&&v.hp<maxHp(v))){if(!validSkill(u,'heal',t))continue;let score=Math.min(4,maxHp(t)-t.hp)+(neighbors(t).some(v=>v.owner!==p)?2:0);if(score>0&&(!best||score>best.score))best={skill:'heal',actor:u.id,target:t.id,score}}}if(!best)return null;delete best.score;return best}
function finish(winner,why){
 if(G.done)return;
 G.done=true;G.phase='done';G.result={winner,why};log(winner?`${label(winner)}勝利：${why}`:`平手：${why}`);render();
 $('#resultTitle').textContent=winner?`${label(winner)}獲勝`:'平手';
 $('#resultText').textContent=winner?`${label(winner)}勝利：${why}`:why;
 if(isOnline()&&net?.host)syncOnlineState();
 $('#result').showModal()
}

function skillSelectAction(p){let u=G.units.find(x=>x.id===skillActor);if(skillChoice==='heal'){if(!selected||!validSkill(u,'heal',selected))return;lockSkill({skill:'heal',actor:u.id,target:selected.id});return}if(!validSkill(u,skillChoice,null))return;lockSkill({skill:skillChoice,actor:u.id})}
function renderBoard(){
 const p=activePlayer();boardEl.innerHTML='';
 for(let y=0;y<7;y++)for(let x=0;x<7;x++){
  const cell=document.createElement('button');cell.className='cell';cell.setAttribute('role','gridcell');cell.setAttribute('aria-label',`${String.fromCharCode(65+x)}${y+1}`);
  const unit=unitAt(x,y);
  if(unit){
   if(G.phase==='skills'&&mode==='chooseCaster'&&unit.owner===p&&validSkill(unit,skillChoice,null))cell.classList.add('caster-eligible');
   if(G.phase==='skills'&&mode==='target'&&unit.owner===p&&validSkill(G.units.find(u=>u.id===skillActor),'heal',unit))cell.classList.add('caster-eligible');
   const stone=document.createElement('span');stone.className=`stone ${unit.owner}${selected?.id===unit.id?' selected':''}`;stone.textContent=specs[unit.type].glyph;
   const hp=document.createElement('span');hp.className='hp-tag';hp.textContent=`${unit.hp}/${maxHp(unit)}`;stone.append(hp);cell.append(stone);if(selected?.id===unit.id)cell.classList.add('selected')
  }else if(mode==='deploy'&&G.phase==='deploy'&&G.placementStep<2&&canAct(me())&&deploymentSelectionAvailable(me())&&isLegalPlace(me(),x,y))cell.classList.add('legal');
  cell.onclick=()=>clickCell(x,y);boardEl.append(cell)
 }
}

function clickCell(x,y){
 if(G.done||isOnline()&&!canAct(activePlayer()))return;
 const unit=unitAt(x,y);
 if(G.phase==='deploy'){
  if(mode==='withdraw'){if(unit?.owner===me())placeAction('withdraw',x,y);return}
  if(mode==='deploy'){placeAction('deploy',x,y,deployType,deployKind==='reserve'?deployUnitId:null);return}
 }else if(mode==='chooseCaster'&&skillChoice){
  if(unit?.owner===activePlayer()&&validSkill(unit,skillChoice,null)){skillActor=unit.id;skillTarget=null;selected=unit;mode=skillChoice==='heal'?'target':'ready';render()}
  return
 }else if(mode==='target'){
  if(unit&&unit.owner===activePlayer()&&validSkill(G.units.find(u=>u.id===skillActor),'heal',unit)){skillTarget=unit.id;selected=unit;mode='ready';render()}
  return
 }
}

function render(){
 renderBoard();const p=activePlayer();
 $('#phaseLabel').textContent=G.phase==='deploy'?'公開佈陣':G.phase==='skills'?'暗選技能':G.phase==='resolve'?'共同結算':'對局結束';
 $('#turnTitle').textContent=G.phase==='deploy'?`${G.placementStep+1}/2 · ${playerName(p)}佈陣`:G.phase==='skills'?(isOnline()?'雙方暗選技能':`${G.skillStep+1}/2 · ${playerName(p)}暗選技能`):G.phase==='resolve'?'雙方交戰':G.phase==='done'?'對局結束':'';
 $('#roundNum').textContent=String(G.round).padStart(2,'0');$('#firstPlayer').textContent=label(G.first);
 for(const side of ['white','black']){
  $(`#${side}Morale`).innerHTML=`${G.morale[side]} <small>士氣</small>`;$(`#${side}Meter`).style.width=`${G.morale[side]}%`;
  const general=G.units.find(u=>u.owner===side&&u.type==='general');
  $('#'+side+'Note').textContent=general?`將軍 Lv.${general.level+1} · ${general.alive?'戰場上':general.inReserve?'備戰中':'陣亡'} · HP ${general.hp}/${maxHp(general)}`:'將軍 Lv.1 尚未部署';
  $('#'+side+'Status').textContent=side===G.first?'本輪先手':'本輪後手'
 }
 $('#actorBadge').textContent=playerName(p);$('#actionContent').innerHTML=content(p);
 $('#actionTitle').textContent=G.phase==='deploy'?'選擇佈陣行動':G.phase==='skills'?'選擇本輪技能':G.phase==='resolve'?'戰場結算':'對局結果';
 $('#stepDeploy').classList.toggle('active',G.phase==='deploy');$('#stepSkill').classList.toggle('active',G.phase==='skills');$('#stepBattle').classList.toggle('active',G.phase==='resolve');
 $('#instructionLine').textContent=G.phase==='deploy'?(G.matchMode==='vs-ai'?'你執白方，電腦執黑方；電腦會分析棋形後自動佈陣。':G.matchMode==='online'?`線上對局：你執${label(net?.color||'white')}，棋步由白方主機驗證並同步。`:`${playerName(p)}正在公開佈陣（${G.placementStep+1}/2）；雙方各完成一手後進入暗選技能。`):G.phase==='skills'?(mode==='skillMenu'?`${playerName(p)}選擇技能或跳過；雙方鎖定後才公開並進入戰鬥。`:mode==='chooseCaster'?`請${label(p)}選擇符合條件的施放棋子。`:mode==='target'?`請${label(p)}選擇正交相鄰、受傷的己方目標。`:`${label(p)}確認技能；雙方完成後自動結算。`):G.phase==='resolve'?'正在結算技能、包圍、傷害與士氣。':'對局結束，戰場與戰報已更新。';
 $('#log').innerHTML=G.log.map(line=>`<li>${line}</li>`).join('')
}

function content(p){
 if(G.done)return '';
 if(isOnline()&&!canAct(p))return `<p class="action-help">等待${playerName(p)}完成行動…</p>`;
 if(G.phase==='skills'&&mode==='waitingSkill')return `<p class="action-help">技能已鎖定，等待對手也完成選擇；雙方鎖定後才公開。</p>`;
 if(G.phase==='deploy'&&isComputer(p))return `<p class="action-help">電腦正在分析棋盤與可能行動…</p>`;
 if(G.phase==='deploy'){
  const recruits=['general','shield','spear'].map(type=>{
   const disabled=type==='general'&&G.generalUsed[p];
   const title=type==='general'?(disabled?'將軍已部署，不能新募第二名':'新募將軍 · Lv.1 · HP 16'):`新募${specs[type].name} · HP ${maxHp({type,level:0})}`;
   return `<button class="unit-pick ${deployKind==='recruit'&&deployType===type?'active':''}" data-type="${type}" ${disabled?'disabled':''}><span class="mini-token">${specs[type].glyph}</span><span>${title}</span></button>`
  }).join('');
  const reserve=reservedUnits(p).map(unit=>`<button class="unit-pick reserve-pick ${deployKind==='reserve'&&deployUnitId===unit.id?'active':''}" data-unit-id="${unit.id}"><span class="mini-token">${specs[unit.type].glyph}</span><span>備戰${specs[unit.type].name} · ${unit.hp}/${maxHp(unit)} HP</span></button>`).join('');
  return `<div class="action-grid"><button class="action-btn ${mode==='deploy'?'active':''}" id="deployMode"><b>佈陣</b><small>選棋後點合法空格</small></button><button class="action-btn ${mode==='withdraw'?'active':''}" id="withdrawMode"><b>撤回</b><small>棋子保留 HP 與紀錄</small></button><button class="action-btn" id="waitMove"><b>待命</b><small>跳過本手</small></button></div><div class="deployment-kind"><button class="secondary-button ${deployKind==='recruit'?'active':''}" id="recruitKind">新募</button><button class="secondary-button ${deployKind==='reserve'?'active':''}" id="reserveKind" ${reservedUnits(p).length?'':'disabled'}>備戰棋（${reservedUnits(p).length}）</button></div>${deployKind==='recruit'?`<div class="unit-select">${recruits}</div><p class="action-help">新募小兵以滿 HP 入場；將軍每方僅有一名。</p>`:`<div class="unit-select reserve-picks">${reserve||'<p class="action-help">目前沒有撤回待部署的棋子。</p>'}</div><p class="action-help">備戰棋保留原棋子、HP 與包圍紀錄。</p>`}<button class="primary-button" id="waitBtn">本手待命</button>`
 }
 if(G.phase==='skills'){
  if(mode==='skillMenu')return `<div class="action-grid skill-grid"><button class="skill-btn" data-skill="charge"><b>破陣突刺 · 5</b><small>槍兵接敵，本輪攻擊 +3</small></button><button class="skill-btn" data-skill="guard"><b>架盾 · 4</b><small>盾兵接敵，本輪防禦 +3</small></button><button class="skill-btn" data-skill="heal"><b>整隊救援 · 5</b><small>將軍治療相鄰友軍 4 HP</small></button></div><p class="action-help">先選施放者，再選救援目標；技能在雙方鎖定前不公開。</p><button class="secondary-button" id="passSkill">本輪不放技能</button>`;
  if(mode==='chooseCaster')return `<p class="action-help">已選「${skillName(skillChoice)}」。請點選棋盤上標示的己方施放者。</p><button class="secondary-button" id="cancelSkill">返回技能列表</button>`;
  if(mode==='ready')return `<p class="action-help">已選擇 ${skillName(skillChoice)}。確認後不可更改。</p><div class="actions-inline"><button class="secondary-button" id="cancelSkill">返回</button><button class="primary-button" id="confirmSkill">鎖定技能</button></div>`;
  if(mode==='target')return `<p class="action-help">已選將軍。請點選發光標示的正交相鄰、受傷友軍。</p><button class="secondary-button" id="cancelSkill">返回</button>`;
  return `<p class="action-help">由${label(p)}私下操作。鎖定後等待對方確認。</p>`
 }
 return '<p class="action-help">正在結算雙方技能、包圍與戰鬥。</p>'
}

function isFreshGame(){return !!G&&G.phase==='deploy'&&G.round===1&&G.placementStep===0&&G.units.length===0&&!G.done}
function handleModeChange(){
 const select=$('#matchMode'),requested=select.value,current=G.matchMode,fresh=isFreshGame();
 if(requested===current)return;
 if(requested==='online'){
  if(!fresh&&!window.confirm('切換到網路雙人會重新開始目前對局。要繼續嗎？')){select.value=current;return}
  if(net)leaveOnline(false);select.value='online';if(fresh){G.matchMode='online';render()}else start();$('#onlineLobby').showModal();return
 }
 if(fresh){G.matchMode=requested;render();return}
 if(!window.confirm('切換對戰模式會重新開始目前對局。要繼續嗎？')){select.value=current;return}
 if(net)leaveOnline(false);select.value=requested;start()
}
function bindActions(){
 document.addEventListener('click',event=>{
  const button=event.target.closest('button');if(!button)return;
  if(button.dataset.close){if(button.dataset.close==='onlineLobby'&&(net||G?.matchMode==='online'))leaveOnline(false);$('#'+button.dataset.close).close();return}
  if(button.id==='rulesBtn'){$('#rules').showModal();return}
  if(button.id==='newGame'||button.id==='resultRestart'){
   if($('#result').open)$('#result').close();const selectedMode=$('#matchMode').value;if(net)leaveOnline(false);$('#matchMode').value=selectedMode;start();if(selectedMode==='online')$('#onlineLobby').showModal();return
  }
  if(button.id==='handoffContinue'){if(G.phase==='skills'){mode='skillMenu';skillChoice=null;selected=null;skillActor=null;skillTarget=null}$('#handoff').close();render();return}
  if(button.id==='deployMode'){mode='deploy';render();return}
  if(button.id==='withdrawMode'){mode='withdraw';render();return}
  if(button.id==='waitMove'||button.id==='waitBtn'){placeAction('wait');return}
  if(button.id==='recruitKind'){deployKind='recruit';deployUnitId=null;mode='deploy';render();return}
  if(button.id==='reserveKind'){const units=reservedUnits(me());if(units.length){deployKind='reserve';deployUnitId=units[0].id;deployType=units[0].type;mode='deploy';render()}return}
  if(button.dataset.unitId){const unit=reserveUnit(me(),button.dataset.unitId);if(unit){deployKind='reserve';deployUnitId=unit.id;deployType=unit.type;mode='deploy';render()}return}
  if(button.dataset.type){deployKind='recruit';deployUnitId=null;deployType=button.dataset.type;mode='deploy';render();return}
  if(button.id==='passSkill'){lockSkill(null);return}
  if(button.dataset.skill){chooseSkill(button.dataset.skill);return}
  if(button.id==='confirmSkill'){skillSelectAction();return}
  if(button.id==='cancelSkill'){mode='skillMenu';skillChoice=null;selected=null;skillActor=null;skillTarget=null;render();return}
  if(button.id==='quickMatch'){quickMatch();return}
  if(button.id==='createInvite'){createInvite();return}
  if(button.id==='joinInvite'){joinInvite();return}
  if(button.id==='cancelOnline'){leaveOnline();return}
  if(button.id==='copyInvite'){copyInvite();return}
 });
 $('#onlineLobby').addEventListener('cancel',()=>leaveOnline(false));$('#matchMode').addEventListener('change',handleModeChange)
}

function onlineStatus(text,connected=false){const el=$('#onlineStatus');el.textContent=text;el.classList.toggle('connected',connected);if(G?.matchMode==='online'&&!$('#onlineLobby').open)$('#instructionLine').textContent=text}
async function loadTrystero(){if(!trysteroLoad)trysteroLoad=import(new URL('./vendor/trystero-nostr.js',location.href).href);return trysteroLoad}
function shortPairId(a,b){let v=[a,b].sort().join('|'),h1=0x811c9dc5,h2=0x9e3779b9;for(let i=0;i<v.length;i++){let c=v.charCodeAt(i);h1=Math.imul(h1^c,0x01000193);h2=Math.imul(h2^c,0x85ebca6b)}return `quick-${(h1>>>0).toString(16)}${(h2>>>0).toString(16)}`}
function randomInviteCode(){const chars='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let a=new Uint8Array(8);crypto.getRandomValues(a);return [...a].map(x=>chars[x%chars.length]).join('')}
async function quickMatch(){let queueRoom;try{if(net)leaveOnline(false);onlineStatus('正在連接配對大廳…');const {joinRoom}=await loadTrystero();queueRoom=joinRoom({appId:onlineAppId,maxUsers:64},'public-quick-match-v1');const self=await queueRoom.getSelf();const queue=queueRoom.makeUserState('queue',{status:'waiting',queuedAt:Date.now(),partnerId:null});const ctx={stage:'queue',room:queueRoom,queue,selfId:self.userId,timeout:null,stableKey:null,stableAt:0,tick:null,interval:null};net=ctx;queue.set({status:'waiting',queuedAt:Date.now(),partnerId:null});$('#inviteShare').hidden=true;onlineStatus('搜尋對手中…保持此頁開啟，配對成功會自動開局。');const tick=()=>{if(net!==ctx||ctx.stage!=='queue')return;const all=queue.getAll();const waiting=Object.entries(all).filter(([id,v])=>id===self.userId||v?.status==='waiting'||v?.status==='pairing').filter(([,v])=>v&&Date.now()-(v.queuedAt||Date.now())<120000).sort((a,b)=>(a[1].queuedAt||0)-(b[1].queuedAt||0)||a[0].localeCompare(b[0]));if(waiting.length<2)return;const pair=waiting.slice(0,2);if(!pair.some(([id])=>id===self.userId))return;const partner=pair.find(([id])=>id!==self.userId)?.[0];if(!partner)return;const pairKey=pair.map(([id])=>id).sort().join('|');if(ctx.stableKey!==pairKey){ctx.stableKey=pairKey;ctx.stableAt=Date.now();queue.set({status:'pairing',queuedAt:queue.get()?.queuedAt||Date.now(),partnerId:partner});onlineStatus('找到對手，正在確認連線…');return}const partnerState=all[partner];if(Date.now()-ctx.stableAt<1700)return;if(partnerState?.status==='pairing'&&partnerState.partnerId&&partnerState.partnerId!==self.userId)return;queue.set({status:'matched',queuedAt:queue.get()?.queuedAt||Date.now(),partnerId:partner});clearInterval(ctx.interval);clearTimeout(ctx.timeout);ctx.timeout=null;ctx.stage='matching';const roomId=shortPairId(self.userId,partner);onlineStatus('正在建立私人對局…');connectMatchRoom(roomId,{host:self.userId.localeCompare(partner)<0,color:self.userId.localeCompare(partner)<0?'white':'black',expectedPartner:partner,password:roomId,queueCtx:ctx}).catch(err=>{if(net!==ctx)return;onlineStatus(`配對連線失敗：${err.message}。重新搜尋中…`);queue.set({status:'waiting',queuedAt:Date.now(),partnerId:null});ctx.stage='queue';ctx.stableKey=null;ctx.timeout=setTimeout(()=>{if(net===ctx&&ctx.stage==='queue'){leaveOnline(false);onlineStatus('等候逾時。請再試一次，或建立邀請房。')}},120000);ctx.interval=setInterval(tick,700)})};ctx.tick=tick;ctx.interval=setInterval(tick,700);ctx.timeout=setTimeout(()=>{if(net===ctx&&ctx.stage==='queue'){leaveOnline(false);onlineStatus('等候逾時。請再試一次，或建立邀請房。')}},120000);queue.onChange(tick);tick()}catch(e){try{queueRoom?.leave()}catch{}onlineStatus(`無法連接配對服務：${e.message}`)}}
async function createInvite(){try{if(net)leaveOnline(false);const code=randomInviteCode();$('#inviteCode').value=code;const url=new URL(location.href);url.searchParams.set('room',code);$('#inviteUrl').textContent=url.href;$('#inviteShare').hidden=false;onlineStatus(`邀請房 ${code} 已建立，等待對手加入…`);await connectMatchRoom(`invite-${code}`,{host:true,color:'white',password:code})}catch(e){onlineStatus(`建立邀請房失敗：${e.message}`)}}
async function joinInvite(){const code=$('#inviteCode').value.trim().toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g,'');if(code.length!==8){onlineStatus('邀請碼須為 8 碼英數字。');return}try{if(net)leaveOnline(false);onlineStatus(`正在加入邀請房 ${code}…`);await connectMatchRoom(`invite-${code}`,{host:false,color:'black',password:code})}catch(e){onlineStatus(`加入邀請房失敗：${e.message}`)}}
async function connectMatchRoom(roomName,opts){const {joinRoom}=await loadTrystero();const room=joinRoom({appId:onlineAppId,maxUsers:2,password:opts.password||undefined},roomName);const self=await room.getSelf();const [send,onMessage]=room.makeAction('game-msg');const ctx={stage:'match',room,roomName,userId:self.userId,partnerId:opts.expectedPartner||null,host:!!opts.host,color:opts.color,send,commits:{white:null,black:null},reveals:{white:null,black:null},localCommitted:false,revealRequested:false,expectedPartner:opts.expectedPartner||null,queueCtx:opts.queueCtx||null,processingRemote:false,disconnectedAt:null};net=ctx;onMessage((data,meta)=>receiveOnlineMessage(data,meta?.userId));room.onUserJoin(({userId})=>{if(userId===ctx.userId)return;if(ctx.expectedPartner&&userId!==ctx.expectedPartner){onlineStatus('大廳中出現其他玩家，忽略未配對連線。');return}if(ctx.partnerId&&ctx.partnerId!==userId)return;ctx.partnerId=userId;if(ctx.matchTimeout)clearTimeout(ctx.matchTimeout);ctx.disconnectedAt=null;if($('#onlineLobby').open)$('#onlineLobby').close();onlineStatus('對手已連線。正在準備開局…',true);if(ctx.queueCtx){const q=ctx.queueCtx;clearTimeout(q.timeout);clearInterval(q.interval);q.room.leave();ctx.queueCtx=null}if(ctx.host){if(!G||G.matchMode!=='online'||G.done)startOnlineHostGame();else syncOnlineState()}else ctx.send({type:'ready'},{target:userId})});if(ctx.queueCtx){ctx.matchTimeout=setTimeout(()=>{if(net===ctx&&!ctx.partnerId){try{ctx.room.leave()}catch{}const q=ctx.queueCtx;q.queue.set({status:'waiting',queuedAt:Date.now(),partnerId:null});net=q;q.stage='queue';q.stableKey=null;q.timeout=setTimeout(()=>{if(net===q&&q.stage==='queue'){leaveOnline(false);onlineStatus('等候逾時。請再試一次，或建立邀請房。')}},120000);q.interval=setInterval(q.tick,700);onlineStatus('配對連線超時，正在重新搜尋…')}},15000)}room.onUserLeave(({userId})=>{if(userId!==ctx.partnerId)return;ctx.disconnectedAt=Date.now();onlineStatus('對手斷線，保留 30 秒等待重連…');ctx.disconnectTimer=setTimeout(()=>{if(net===ctx&&ctx.disconnectedAt){if(G&&G.matchMode==='online')finish(ctx.color,'對手離線超過 30 秒。');onlineStatus('對手未能重連，對局結束。')}},30000)});room.onError(err=>onlineStatus(`連線訊息：${err.message||err.code||'發生錯誤'}`));if(ctx.queueCtx)onlineStatus('等待配對房間連線…')}
function startOnlineHostGame(){if(!net?.host)return;$('#matchMode').value='online';start();G.matchMode='online';log('網路對局開始。你執白方，對手執黑方。');render();syncOnlineState()}
function packOnlineState(){return {...G,scored:{white:[...G.scored.white],black:[...G.scored.black]}}}
function syncOnlineState(){if(!net?.host||!net.partnerId||!G)return;net.send({type:'state',state:packOnlineState()},{target:net.partnerId})}
function receiveOnlineState(state){let priorPhase=G?.phase,priorRound=G?.round;G={...state,scored:{white:new Set(state.scored.white||[]),black:new Set(state.scored.black||[])}};if(priorRound!==G.round||priorPhase!=='skills'&&G.phase==='skills'){net.localCommitted=false;net.revealRequested=false;net.commits={white:null,black:null};net.reveals={white:null,black:null}}mode=G.phase==='skills'?(net.localCommitted?'waitingSkill':'skillMenu'):'deploy';render();if(G.done){$('#resultTitle').textContent=G.result?.winner?`${label(G.result.winner)}獲勝`:'平手';$('#resultText').textContent=G.result?.winner?`${label(G.result.winner)}勝利：${G.result.why}`:G.result?.why||'對局已結束。';$('#result').showModal()}}
async function skillDigest(data,salt){let raw=new TextEncoder().encode(JSON.stringify({data,salt}));let digest=await crypto.subtle.digest('SHA-256',raw);return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('')}
async function submitOnlineSkill(data){if(!net||!G||G.phase!=='skills'||net.localCommitted)return;let salt=randomInviteCode()+randomInviteCode();net.pendingSkill=data;net.pendingSalt=salt;net.localCommitted=true;let hash=await skillDigest(data,salt);net.commits[net.color]=hash;if(net.host)await tryRevealOnlineSkills();else net.send({type:'skill-commit',hash},{target:net.partnerId});mode='waitingSkill';onlineStatus('你的技能已鎖定，等待對手鎖定；選擇不會提前公開。',true);render()}
async function tryRevealOnlineSkills(){if(!net?.host||net.revealRequested||!net.commits.white||!net.commits.black)return;net.revealRequested=true;net.send({type:'reveal-request'},{target:net.partnerId});let d=net.pendingSkill,s=net.pendingSalt;if(await skillDigest(d,s)===net.commits.white){net.reveals.white={data:d,salt:s};G.skills.white=d;await finishOnlineRevealIfReady()}}
async function finishOnlineRevealIfReady(){if(!net?.host||!net.reveals.white||!net.reveals.black)return;G.skills={white:net.reveals.white.data,black:net.reveals.black.data};onlineStatus('雙方技能已鎖定，正在結算…',true);resolve()}
async function receiveOnlineMessage(data,sender){if(!net||sender!==net.partnerId||!data)return;if(data.type==='ready'){if(net.host&&(!G||G.matchMode!=='online'||G.done))startOnlineHostGame();else if(net.host)syncOnlineState();return}if(data.type==='state'&&!net.host){receiveOnlineState(data.state);return}if(data.type==='place'&&net.host&&G?.phase==='deploy'&&me()!==net.color){net.processingRemote=true;mode='deploy';try{if(['deploy','withdraw','wait'].includes(data.action))placeAction(data.action,data.x,data.y,data.unitType,data.unitId)}finally{net.processingRemote=false;syncOnlineState()}return}if(data.type==='skill-commit'&&net.host&&G?.phase==='skills'){net.commits[other(net.color)]=data.hash;await tryRevealOnlineSkills();return}if(data.type==='reveal-request'&&!net.host&&net.localCommitted){net.send({type:'skill-reveal',data:net.pendingSkill,salt:net.pendingSalt},{target:net.partnerId});return}if(data.type==='skill-reveal'&&net.host&&net.revealRequested){let side=other(net.color);if(await skillDigest(data.data,data.salt)!==net.commits[side])return;net.reveals[side]={data:data.data,salt:data.salt};G.skills[side]=data.data;await finishOnlineRevealIfReady()}}
function canLocalActOnline(){return !!net&&net.stage==='match'&&!!net.partnerId&&G?.phase==='deploy'&&me()===net.color}
function copyInvite(){let text=$('#inviteUrl').textContent;if(!text)return;navigator.clipboard?.writeText(text).then(()=>onlineStatus('邀請連結已複製。',true)).catch(()=>onlineStatus('請長按邀請連結自行複製。'))}
function leaveOnline(closeDialog=true){const ctx=net;if(ctx?.interval)clearInterval(ctx.interval);if(ctx?.timeout)clearTimeout(ctx.timeout);if(ctx?.matchTimeout)clearTimeout(ctx.matchTimeout);if(ctx?.disconnectTimer)clearTimeout(ctx.disconnectTimer);if(ctx?.queueCtx?.interval)clearInterval(ctx.queueCtx.interval);if(ctx?.queueCtx?.timeout)clearTimeout(ctx.queueCtx.timeout);try{ctx?.room?.leave()}catch{}try{ctx?.queueCtx?.room?.leave()}catch{}net=null;if(closeDialog&&$('#onlineLobby').open)$('#onlineLobby').close();if(G?.matchMode==='online'){G.matchMode='local';$('#matchMode').value='local';start()}onlineStatus('已離開網路對局。')}

$('#appVersion').textContent=GAME_VERSION;bindActions();start();let sharedCode=new URLSearchParams(location.search).get('room');if(sharedCode){$('#matchMode').value='online';G.matchMode='online';render();$('#inviteCode').value=sharedCode.toUpperCase();$('#onlineLobby').showModal()}
