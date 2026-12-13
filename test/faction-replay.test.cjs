'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../rules.js');
const Chronicle = require('../chronicle.js');
const {replay} = require('../scripts/fixtures/faction-replay.cjs');

test('v0.1.23 player record matches all 21 rounds of morale, HP and deaths',()=>{
  const rounds = replay(R);
  const end = rounds.at(-1).post;
  assert.equal(rounds.length,21);
  assert.ok(end.done);
  assert.deepEqual(end.morale,{white:0,black:78});
  const enemies = g=>g.units.filter(u=>R.onBoard(u)&&u.owner==='white').flatMap(u=>
    g.units.filter(v=>R.onBoard(v)&&v.owner==='black'&&v.type===u.type&&Math.abs(u.x-v.x)+Math.abs(u.y-v.y)===1));
  assert.deepEqual(['decision','both','post'].map(key=>rounds.filter(r=>enemies(r[key]).length).length),[16,19,14]);
  assert.equal(enemies(rounds.at(-1).both).length,6);
  const before = R.boardUnitAt(rounds[3].post,3,0);
  const after = R.boardUnitAt(rounds[5].decision,3,0);
  assert.equal(before.owner,'white');
  assert.equal(after.owner,'black');
  assert.notEqual(after.id,before.id);
  assert.equal(before.type,after.type);
});

test('formation credit and enemy identity come from the same settlement, even after death or replacement',()=>{
  const end = replay(R).at(-1).post;
  const outcomes = n=>Chronicle.roundEntry(end,end.roundHistory[n-1]).outcomes.join('\n');
  assert.match(outcomes(5),/白方對黑方 B1 槍兵 逼氣 \+3/);
  assert.match(outcomes(5),/白方對黑方 C2 盾兵 逼氣 0（本輪陣亡，只計擊殺）/);
  assert.match(outcomes(12),/黑方對白方 A3 盾兵 逼氣 0/);
  assert.match(outcomes(6),/白方 E2 連氣 \+2/);
  assert.match(outcomes(21),/白方對黑方 A6 槍兵 逼氣 \+3/);
  const row={id:4,owner:'white',type:'general',coord:'F2'};
  assert.equal(Chronicle.formationText({kind:'surround',side:'black',id:4,coord:'F2'},[row]),'黑方對白方 F2 將軍 包圍');
});
