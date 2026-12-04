'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const Legacy = require('./fixtures/v0.1.8/rules.cjs');
const R = require('../rules.js');
const folder = path.join(__dirname, 'fixtures/v0.1.8');
const frames = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(folder, 'recorded-rounds.json.gz'))));
const manifest = require('./fixtures/v0.1.8/manifest.json');
const summarize = s => ({ morale: s.morale, units: s.units, result: s.result });
function adapt(s, profile = 'A-fix') {
  const copy = R.copyState(s);
  copy.rulesVersion = R.CONFIG.networkVersion; copy.profile = profile;
  copy.matchMode = 'vs-ai'; // Historical profiles are explicitly offline under fc-rules-6.
  return copy; // Explicit offline replay adaptation only. Never used by live saves.
}

test('immutable v0.1.8 source and historical evidence hashes; 102 online + 55 PC rounds', () => {
  for (const [name, hash] of [['rules.cjs', manifest.rulesSha256], ['recorded-rounds.json.gz', manifest.roundsSha256]]) {
    assert.equal(createHash('sha256').update(fs.readFileSync(path.join(folder, name))).digest('hex'), hash);
  }
  assert.equal(Object.keys(frames.online).length, 102); assert.equal(Object.keys(frames.pc).length, 55);
  for (const all of Object.values(frames)) for (const f of Object.values(all)) {
    const original = Legacy.copyState(f.post); assert.ok(Legacy.resolveRound(original, f.intents).ok);
    assert.deepEqual(summarize(original), summarize(f.after));
  }
  const endings = [[8,51,0],[9,45,0],[14,0,10],[9,51,0],[19,21,0],[8,60,0],[8,49,0],[9,46,0],[9,46,0],[9,36,0]];
  endings.forEach(([round,w,b], i) => assert.deepEqual(frames.online[(i+1)+':'+round].after.morale, { white:w, black:b }));
  [[18,19],[14,35],[23,15]].forEach(([round,black], i) => assert.deepEqual(frames.pc['AI-'+(i+1)+':'+round].after.morale, { white:0, black }));
});

test('isolated historical rounds fixed-intent A-fix comparison preserves old outputs and names the one changed round', () => {
  const changed = [];
  for (const [kind, all] of Object.entries(frames)) for (const [key, f] of Object.entries(all)) {
    const fixed = adapt(f.post); assert.ok(R.resolveRound(fixed, f.intents).ok);
    if (JSON.stringify(summarize(fixed)) !== JSON.stringify(summarize(f.after))) changed.push(kind+':'+key);
  }
  assert.deepEqual(changed, ['online:1:4']);
  const f = frames.online['1:4'], s = adapt(f.post); R.resolveRound(s, f.intents);
  assert.equal(R.boardUnitAt(s,3,3).hp, 6);
  assert.equal(Legacy.boardUnitAt(f.after,3,3).hp, 5);
  assert.deepEqual(s.morale, { white:48, black:32 });
});

test('S-stack historical 8:8 is 50:2; never confuse it with the old 47:2 alternative', () => {
  const f = frames.online['8:8'], s = adapt(f.post, 'S-stack');
  const out = R.resolveRound(s, f.intents);
  assert.deepEqual(f.after.morale, { white:45, black:2 });
  assert.deepEqual(s.morale, { white:50, black:2 });
  const board = state => state.units.filter(R.onBoard).map(u => ({id:u.id,x:u.x,y:u.y,hp:u.hp,type:u.type}));
  assert.deepEqual(board(s), board(f.after));
  assert.equal(out.moraleBreakdown.white.surround, 5);
});

test('A-fix historical guard saves C3, wasteful guard still dies, withdrawn target cancels charge', () => {
  const save = frames.online['1:6'];
  const withGuard = adapt(save.post), without = adapt(save.post);
  R.resolveRound(withGuard, save.intents); R.resolveRound(without, { ...save.intents, white:null });
  assert.equal(R.boardUnitAt(withGuard,2,2).hp, 1); assert.equal(R.boardUnitAt(without,2,2), null);
  const waste = frames.online['3:7']; const a = adapt(waste.post), b = adapt(waste.post);
  R.resolveRound(a, waste.intents); R.resolveRound(b, { ...waste.intents, white:null });
  assert.equal(R.boardUnitAt(a,4,4), null); assert.equal(R.boardUnitAt(b,4,4), null);
  assert.equal(b.morale.white-a.morale.white, 4);
  const dodge = frames.online['2:4'], s = adapt(dodge.post), actor = R.boardUnitAt(s,3,4);
  const result = R.resolveRound(s, { ...dodge.intents, black: { skill:'charge', actorId:actor.id } });
  assert.equal(result.moraleBreakdown.black.skill, 0);
  assert.match(s.log.join('\n'), /無接敵/);
});

test('AI-1:18 equal winning outcomes prefer no skill over the redundant A3 guard', () => {
  const f=frames.pc['AI-1:18'],s=adapt(f.before);
  const choice=R.chooseAiTurn(s,'black',()=>0.5);
  assert.ok(R.validateMove(s,'black',choice.move).ok);
  assert.equal(choice.skill,null);
  assert.ok(R.applyTurn(s,'black',choice.move,{actionId:'new-counterplay'}).ok);
  assert.ok(R.applyTurn(s,'white',f.moves.white,{actionId:'historical-white-response'}).ok);
  assert.ok(R.resolveRound(s,{...f.intents,black:choice.skill}).ok);
  assert.equal(s.result.winner,'black','new candidate coverage may find a different winning deployment');
  assert.equal(s.lastSettlement.morale.black.skill,0);
  const result=adapt(f.post);R.resolveRound(result,{...f.intents,black:null});
  assert.equal(result.morale.black,23);assert.equal(f.after.morale.black,19);
  assert.deepEqual(result.units,f.after.units);
});

test('AI-1:7 recent 3HP general withdrawal considers next pressure rather than changing a fixed HP cutoff', () => {
  const f=frames.pc['AI-1:7'],s=adapt(f.before);
  assert.ok(R.applyTurn(s,'white',f.moves.white,{actionId:'historical-white-7'}).ok);
  const choice=R.chooseAiTurn(s,'black',()=>0.5);
  assert.notDeepEqual(choice.move,{kind:'deploy',unitId:2,unitType:'general',x:3,y:1},'do not repeat the exposed D2 deploy/withdraw cycle');
  assert.equal(R.validateMove(s,'black',{kind:'deploy',unitId:2,unitType:'general',x:3,y:1}).ok,true,'this stays a legal player action');
});

module.exports = { frames, adapt };
