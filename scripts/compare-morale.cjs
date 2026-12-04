#!/usr/bin/env node
'use strict';

// Deterministic engine comparison only. This is not a browser-play or human-play report.
const fs = require('node:fs');
const path = require('node:path');
const Rules = require('../rules.js');

const styles = ['spearRush', 'shieldDefense', 'surround', 'rescueCounter', 'conserveSkills'];
const seeds = [104729, 130363, 155921, 196613];
const profiles = ['A', 'B', 'C'];
const search = { moveLimit: 4, skillLimit: 2, replyLimit: 2, replySkillLimit: 2 };
const openings = {
  spearRush: { white: { kind: 'deploy', unitType: 'spear', x: 3, y: 3 }, black: { kind: 'deploy', unitType: 'spear', x: 3, y: 4 } },
  shieldDefense: { white: { kind: 'deploy', unitType: 'shield', x: 3, y: 3 }, black: { kind: 'deploy', unitType: 'shield', x: 3, y: 4 } },
  surround: { white: { kind: 'deploy', unitType: 'shield', x: 2, y: 3 }, black: { kind: 'deploy', unitType: 'shield', x: 4, y: 3 } },
  rescueCounter: { white: { kind: 'deploy', unitType: 'general', x: 2, y: 3 }, black: { kind: 'deploy', unitType: 'shield', x: 3, y: 3 } },
  conserveSkills: { white: { kind: 'deploy', unitType: 'general', x: 1, y: 1 }, black: { kind: 'deploy', unitType: 'general', x: 5, y: 5 } },
};

function rng(seed) {
  let value = seed >>> 0;
  return () => ((value = (Math.imul(value, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function boardHasContact(state) {
  return state.units.some(unit => Rules.onBoard(unit)
    && Rules.neighbors(state, unit).some(adjacent => adjacent.owner !== unit.owner));
}

function commonNewEvents(previousLog, currentLog) {
  if (!previousLog.length) return [...currentLog];
  // Round labels make the prior head unique in ordinary play; the suffix fallback
  // also handles duplicate-looking log lines safely.
  const at = currentLog.indexOf(previousLog[0]);
  if (at >= 0) return currentLog.slice(0, at);
  let overlap = Math.min(previousLog.length, currentLog.length);
  while (overlap && !previousLog.slice(-overlap).every((line, i) => line === currentLog[i])) overlap--;
  return currentLog.slice(0, currentLog.length - overlap);
}

function play(style, seed, profile) {
  const state = Rules.createState({ profile, first: 'white', mode: 'vs-ai' });
  const opening = openings[style];
  const openingPlayed = { white: false, black: false };
  const random = { white: rng(seed ^ 0x51ed270b), black: rng(seed ^ 0xa3c59ac3) };
  const metrics = Object.fromEntries(Rules.SIDES.map(side => [side, {
    closures: 0, rescues: 0, surroundIncome: 0, killIncome: 0, skillsUsed: 0,
  }]));
  const history = [];
  let firstContactRound = null;
  let whiteEverBehind = false, blackEverBehind = false;

  while (!state.done) {
    const side = state.order[state.turnIndex];
    const choice = state.round === 1 && !openingPlayed[side]
      ? { move: opening[side], skill: null }
      : Rules.chooseAiTurn(state, side, random[side], { ...search, style });
    if (!choice) throw new Error(`AI returned no move for ${profile}/${style}/${seed}/${side}`);
    const preview = Rules.analyzeMovePreview(state, side, choice.move);
    for (const chain of preview?.changedChains || []) {
      if (chain.owner !== side && chain.closesLastAir) metrics[side].closures++;
      if (chain.owner === side && Math.max(...chain.afterAir, 0) > chain.beforeAir) metrics[side].rescues++;
    }
    if (state.round === 1 && !openingPlayed[side]) openingPlayed[side] = true;
    history.push({ round: state.round, side, move: choice.move, skill: choice.skill || null });
    const applied = Rules.applyTurn(state, side, choice.move, {
      actionId: `sim-${profile}-${style}-${seed}-${history.length}`,
      commitment: `sim-commit-${history.length}`,
    });
    if (!applied.ok) throw new Error(`Illegal simulated move: ${applied.reason}`);
    if (choice.skill) state._simIntents = { ...(state._simIntents || {}), [side]: choice.skill };
    if (state.phase !== 'reveal') continue;

    const previousLog = [...state.log];
    const intents = state._simIntents || {};
    delete state._simIntents;
    const result = Rules.resolveRound(state, intents);
    if (!result.ok) throw new Error(`Resolution failed: ${result.reason}`);
    if (firstContactRound == null && boardHasContact(state)) firstContactRound = state.round;
    const newEvents = commonNewEvents(previousLog, state.log);
    for (const line of newEvents) {
      if (line.includes('包圍得分：')) {
        const sideWon = line.includes('白方包圍得分：') ? 'white' : 'black';
        metrics[sideWon].surroundIncome += Number(line.match(/士氣 \+(\d+)/)?.[1] || 0);
      }
      if (line.includes('擊倒')) {
        const killer = line.includes('白方擊倒') ? 'white' : line.includes('黑方擊倒') ? 'black' : null;
        if (killer) metrics[killer].killIncome += Number(line.match(/己方士氣 \+(\d+)/)?.[1] || 0);
      }
      if (/白方(?:破陣突刺|架盾|將軍 .*施放整隊救援)|黑方(?:破陣突刺|架盾|將軍 .*施放整隊救援)/.test(line)) {
        const caster = line.includes('白方') ? 'white' : 'black';
        metrics[caster].skillsUsed++;
      }
    }
    if (state.morale.white < state.morale.black) whiteEverBehind = true;
    if (state.morale.black < state.morale.white) blackEverBehind = true;
  }

  const winner = state.result?.winner || null;
  const comeback = winner === 'white' ? whiteEverBehind : winner === 'black' ? blackEverBehind : false;
  const reason = state.result?.reason || '';
  const ending = reason.includes('第 24 輪裁決') ? 'round24'
    : reason.includes('達到 100') ? '100'
      : reason.includes('歸零') ? 'zero' : 'other';
  const selectedSkills = Object.fromEntries(Rules.SIDES.map(side => [side, { charge: 0, guard: 0, heal: 0 }]));
  for (const action of history) if (action.skill) selectedSkills[action.side][action.skill.skill]++;
  return {
    profile, style, seed, rounds: state.round, winner, ending,
    whiteMorale: state.morale.white, blackMorale: state.morale.black,
    firstContactRound, comeback, resultReason: reason,
    white: metrics.white, black: metrics.black, selectedSkills, history,
  };
}

function mean(rows, select) {
  return rows.reduce((sum, row) => sum + select(row), 0) / Math.max(1, rows.length);
}

const rows = [];
for (const style of styles) {
  for (const seed of seeds) {
    for (const profile of profiles) {
      const row = play(style, seed, profile);
      rows.push(row);
      if (rows.length % 15 === 0) process.stdout.write(`completed ${rows.length}/60 deterministic engine games\n`);
    }
  }
}

const summary = profiles.map(profile => {
  const matches = rows.filter(row => row.profile === profile);
  return {
    profile,
    games: matches.length,
    endings: Object.fromEntries(['100', 'zero', 'round24', 'other'].map(kind => [kind, matches.filter(row => row.ending === kind).length])),
    averageRounds: Number(mean(matches, row => row.rounds).toFixed(2)),
    averageFirstContactRound: Number(mean(matches.filter(row => row.firstContactRound !== null), row => row.firstContactRound).toFixed(2)),
    wins: { white: matches.filter(row => row.winner === 'white').length, black: matches.filter(row => row.winner === 'black').length, draw: matches.filter(row => !row.winner).length },
    white: {
      closures: matches.reduce((sum, row) => sum + row.white.closures, 0),
      rescues: matches.reduce((sum, row) => sum + row.white.rescues, 0),
      surroundIncome: matches.reduce((sum, row) => sum + row.white.surroundIncome, 0),
      killIncome: matches.reduce((sum, row) => sum + row.white.killIncome, 0),
      skillsUsed: matches.reduce((sum, row) => sum + row.white.skillsUsed, 0),
      skillSelections: Object.fromEntries(['charge', 'guard', 'heal'].map(skill => [skill, matches.reduce((sum, row) => sum + row.selectedSkills.white[skill], 0)])),
      comebacks: matches.filter(row => row.winner === 'white' && row.comeback).length,
    },
    black: {
      closures: matches.reduce((sum, row) => sum + row.black.closures, 0),
      rescues: matches.reduce((sum, row) => sum + row.black.rescues, 0),
      surroundIncome: matches.reduce((sum, row) => sum + row.black.surroundIncome, 0),
      killIncome: matches.reduce((sum, row) => sum + row.black.killIncome, 0),
      skillsUsed: matches.reduce((sum, row) => sum + row.black.skillsUsed, 0),
      skillSelections: Object.fromEntries(['charge', 'guard', 'heal'].map(skill => [skill, matches.reduce((sum, row) => sum + row.selectedSkills.black[skill], 0)])),
      comebacks: matches.filter(row => row.winner === 'black' && row.comeback).length,
    },
  };
});

const output = { kind: 'deterministic rules-engine simulation; not browser play', search, styles, seeds, openings, rows, summary };
// Never overwrite the immutable report from a previous engine version.
output.rulesVersion = Rules.CONFIG.networkVersion;
output.gameVersion = Rules.CONFIG.gameVersion;
const outPath = process.argv[2] || '/tmp/fangcun-legacy-ab-c-current-engine.json';
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, `${JSON.stringify(output, null, 2)}\n`);
console.log(JSON.stringify({ games: rows.length, output: outPath, summary }, null, 2));
