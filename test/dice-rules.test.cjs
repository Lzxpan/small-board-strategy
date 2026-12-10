'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),R=require('../rules.js');
const dice=options=>R.createState({profile:'TianShi-D5',gameId:'dice-test',...options});
const lock=(s,w=[3,4],b=[3,4])=>{assert.equal(R.setRoundWeather(s,{white:w,black:b}).ok,true);return s;};
const turn=(s,side,move={kind:'skip'})=>{assert.equal(R.applyTurn(s,side,move,{actionId:`${s.round}-${side}`}).ok,true);};
const resolve=(s,skills={})=>{for(const side of s.order)turn(s,side);assert.equal(R.resolveRound(s,skills).ok,true);};
test('two-dice sum table exactly implements 2..12 with unchanged 5..8',()=>{
 assert.deepEqual(Array.from({length:11},(_,i)=>R.diceModifier(i+2)),[-3,-2,-1,0,0,0,0,1,2,3,4]);
 for(const x of[1,13,NaN,'12',2.2,null])assert.equal(R.diceModifier(x),null);
 const bins={negative:0,neutral:0,positive:0};for(let a=1;a<=6;a++)for(let b=1;b<=6;b++){const d=R.diceModifier(a+b);bins[d<0?'negative':d>0?'positive':'neutral']++;}assert.deepEqual(bins,{negative:6,neutral:20,positive:10});
});
test('classic remains unchanged and dice profile requires a locked round before any move',()=>{
 const classic=R.createState();assert.equal(R.weatherEnabled(classic),false);assert.equal(R.weatherReady(classic),true);
 const s=dice();const before=JSON.stringify(s);assert.equal(R.weatherEnabled(s),true);assert.equal(R.weatherReady(s),false);assert.equal(R.applyTurn(s,'white',{kind:'skip'},{actionId:'early'}).ok,false);assert.equal(JSON.stringify(s),before);
 lock(s,[6,6],[1,1]);assert.equal(R.weatherModifier(s,'white'),4);assert.equal(R.weatherModifier(s,'black'),-3);assert.equal(R.weatherReady(s),true);
 const rev=s.revision;assert.equal(R.setRoundWeather(s,{white:[6,6],black:[1,1]}).duplicate,true);assert.equal(s.revision,rev);assert.equal(R.setRoundWeather(s,{white:[1,1],black:[6,6]}).ok,false);
});
test('invalid faces and a different round or tampered modifier cannot become accepted weather',()=>{
 for(const faces of[[0,1],[7,1],[1],[1,'6'],[1,2,3]]){const s=dice(),before=JSON.stringify(s);assert.equal(R.setRoundWeather(s,{white:faces,black:[3,4]}).ok,false);assert.equal(JSON.stringify(s),before);}
 const s=lock(dice());s.weather.rolls.white.modifier=4;assert.equal(R.weatherReady(s),false);assert.equal(R.applyTurn(s,'white',{kind:'skip'},{actionId:'tampered'}).ok,false);
 const old=lock(dice());old.weather.round=2;assert.equal(R.weatherReady(old),false);
});
test('neutral rolls preserve white D4 spear / black D5 shield at 8/11 and 50/50',()=>{
 const s=lock(dice());turn(s,'white',{kind:'deploy',unitType:'spear',x:3,y:3});turn(s,'black',{kind:'deploy',unitType:'shield',x:3,y:4});assert.equal(R.resolveRound(s).ok,true);
 assert.deepEqual(s.units.map(u=>u.hp),[8,11]);assert.deepEqual(s.morale,{white:50,black:50});assert.deepEqual(s.lastSettlement.weather.rolls.white.faces,[3,4]);assert.equal(s.round,2);assert.equal(R.weatherReady(s),false);
});
test('independent modifiers apply only to own attack, including new pieces, and clamp after all bonuses',()=>{
 const s=lock(dice(),[6,6],[1,1]);turn(s,'white',{kind:'deploy',unitType:'spear',x:3,y:3});turn(s,'black',{kind:'deploy',unitType:'shield',x:3,y:4});R.resolveRound(s);
 assert.deepEqual(s.units.map(u=>u.hp),[9,7]);assert.equal(s.units[0].level,0);assert.equal(R.defense(s.units[0]),1);assert.equal(R.maxHp(s.units[1]),14);
 const t=lock(dice({round:4}),[1,1],[3,4]);const w=R.addUnit(t,'white','shield',3,3);R.addUnit(t,'white','shield',2,3);R.addUnit(t,'white','shield',3,2);const enemy=R.addUnit(t,'black','shield',3,4);const c=R.combatSnapshot(t);assert.equal(c.attackShares.get(enemy.id).get(w.id),2,'3-3+2 support, clamp only once');
});
test('general level, reserve identity/HP/experience, fees and new-entrant skill restrictions stay unchanged',()=>{
 const s=lock(dice({round:6}),[6,6],[1,1]);const g=R.addUnit(s,'white','general',3,3,{hp:7,level:1,experience:2,killIds:[99],scoredBy:{black:true}});const p=R.addUnit(s,'white','spear',3,2,{hp:5});
 assert.equal(R.attackWithWeather(s,g),9);assert.equal(R.configuredHeal(g),5);assert.equal(R.canUseSkill(s,'white',{skill:'heal',actorId:g.id,targetId:p.id}),true);
 turn(s,'white',{kind:'withdraw',unitId:g.id});turn(s,'black');R.resolveRound(s);assert.equal(s.morale.white,45);assert.equal(s.morale.black,50);lock(s);turn(s,'black');turn(s,'white',{kind:'deploy',unitType:'general',unitId:g.id,x:4,y:3});
 assert.equal(R.canUseSkill(s,'white',{skill:'heal',actorId:g.id,targetId:p.id}),false);assert.equal(g.hp,7);assert.equal(g.level,1);assert.equal(g.experience,2);assert.deepEqual(g.killIds,[99]);assert.equal(g.scoredBy.black,true);
});
test('preview, AI and settlement reuse current visible weather without mutating it or generating future rolls',()=>{
 const s=lock(dice({round:6}),[1,1],[6,6]);R.addUnit(s,'white','spear',3,3,{hp:7});R.addUnit(s,'black','shield',3,4,{hp:11});const before=JSON.stringify(s);
 const preview=R.analyzeTurnPreview(s,'white',{kind:'skip'});const ai=R.chooseAiTurn(s,'white',()=>0.5,{moveLimit:3,replyLimit:2,skillLimit:2,replySkillLimit:1});assert.ok(ai);assert.equal(JSON.stringify(s),before);assert.equal(preview.weather.rolls.white.modifier,-3);
 const predicted=preview.units.map(u=>[u.id,u.expectedHp]);resolve(s);for(const[id,hp]of predicted)assert.equal(R.unitById(s,id).hp,hp);assert.equal(R.weatherReady(s),false);assert.equal(R.chooseAiTurn(s,'black'),null);
});
test('24th round terminal retains final weather and combat report, never rolls a 25th round',()=>{
 const s=lock(dice({round:24}));resolve(s);assert.equal(s.done,true);assert.equal(s.round,24);assert.equal(R.weatherReady(s),true);assert.equal(s.lastSettlement.weather.round,24);assert.equal(R.setRoundWeather(s,{white:[6,6],black:[1,1]}).ok,false);
});
test('all local entry assets use the application cache version and load weather before the game',()=>{
 const fs=require('node:fs'),path=require('node:path'),html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const urls=[...html.matchAll(/(?:src|href)="([^"\s]+\.(?:js|css)\?v=[^"]+)"/g)].map(x=>x[1]);assert.ok(urls.some(x=>x.startsWith('dice-view.js')));assert.ok(urls.some(x=>x.startsWith('weather-flow.js')));assert.ok(urls.every(x=>x.endsWith('?v='+R.CONFIG.gameVersion.slice(1))));assert.ok(html.indexOf('weather-flow.js')<html.indexOf('src="game.js'));
});
