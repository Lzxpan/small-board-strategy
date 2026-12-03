#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const Rules = require('../rules.js');
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'test/fixtures/tactical-paths-v0.1.4.json'), 'utf8'));

for (const [index, branch] of fixture.branches.entries()) {
  const state = Rules.createState({ profile: fixture.profile, round: fixture.round, first: fixture.first, morale: fixture.morale });
  for (const unit of fixture.units) Rules.addUnit(state, unit.owner, unit.type, unit.x, unit.y, unit);
  for (const side of state.order) {
    const result = Rules.applyTurn(state, side, branch.moves[side], { actionId: `tactical-${index}-${side}`, commitment: `public-${side}` });
    if (!result.ok) throw new Error(`${branch.name}: ${result.reason}`);
  }
  const resolved = Rules.resolveRound(state, {});
  if (!resolved.ok) throw new Error(`${branch.name}: ${resolved.reason}`);
  const target = state.units.find(unit => unit.owner === 'black' && unit.type === 'shield');
  const expected = branch.expected;
  const surroundIncome = Number(state.log.find(line => line.includes('白方包圍得分：'))?.match(/士氣 \+(\d+)/)?.[1] || 0);
  for (const [key, value] of Object.entries({
    winner: state.result?.winner ?? null,
    whiteMorale: state.morale.white,
    blackMorale: state.morale.black,
    targetAlive: target.alive,
    ...(expected.targetHp === undefined ? {} : { targetHp: target.hp }),
    surroundIncome,
  })) {
    if (value !== expected[key]) throw new Error(`${branch.name}: expected ${key}=${expected[key]}, got ${value}`);
  }
  console.log(`${branch.name}: 白 ${state.morale.white}／黑 ${state.morale.black}；目標 ${target.alive ? `${target.hp} HP` : '陣亡'}；包圍 +${surroundIncome}`);
}
