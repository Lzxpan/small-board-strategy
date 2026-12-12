'use strict';
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const R=require('../rules.js');
(async()=>{const {validPublicState}=await import('../online.mjs');const fixture=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname,'../test/fixtures/v0.1.16-browser-games.json.gz'))));let rounds=0,maxBytes=0;
for(const game of fixture.games){const old=game.state,s=R.createState({gameId:old.gameId,profile:game.profile==='TianShi-D5'?'legacy-weather':'A'});let action=0;
 for(const record of old.roundHistory){if(R.weatherEnabled(s))assert.equal(R.setRoundWeather(s,{white:record.weather.rolls.white.faces,black:record.weather.rolls.black.faces},{proof:record.weather.proof}).ok,true);
  for(const side of s.order)assert.equal(R.applyTurn(s,side,record.moves[side],{actionId:old.actionIds[action++],commitment:'recorded-public-action'}).ok,true);
  const intents={};for(const skill of record.skills.filter(k=>k.status==='activated')){const actor=s.units.find(u=>R.onBoard(u)&&R.coord(u)===skill.actor);assert.ok(actor);intents[skill.side]={skill:skill.skill,actorId:actor.id};if(skill.target)intents[skill.side].targetId=s.units.find(u=>R.onBoard(u)&&R.coord(u)===skill.target).id;}
  assert.equal(R.resolveRound(s,intents).ok,true);assert.deepEqual(s.morale,{white:record.morale.white.final,black:record.morale.black.final});assert.deepEqual(s.lastSettlement.hp,record.hp);assert.deepEqual(s.lastSettlement.deaths,record.deaths);assert.deepEqual(s.lastSettlement.promotions,record.promotions);rounds++;
  const publicState=R.publicSnapshot(s),bytes=Buffer.byteLength(JSON.stringify(publicState));maxBytes=Math.max(maxBytes,bytes);assert.ok(bytes<131072,`relay payload ${bytes} exceeds existing limit`);assert.equal(validPublicState(publicState,{...R.settingsFor(s),networkVersion:R.CONFIG.networkVersion}),true);
 }
 const actual=R.publicSnapshot(s);for(const key of ['units','morale','result','round','weather'])assert.deepEqual(actual[key],old[key],`${game.profile} pair ${game.pair} final ${key}`);
}
console.log(JSON.stringify({passed:true,games:fixture.games.length,rounds,maxPublicSnapshotBytes:maxBytes,transportLimitBytes:131072,kind:'Fixed-intent engine replay of original v0.1.16 browser evidence; not new browser or human play'}));})().catch(e=>{console.error(e);process.exitCode=1});
