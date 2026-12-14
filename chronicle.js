'use strict';

// The live event log is a small transport buffer. Reports are a projection of
// confirmed public settlements. Never persist a game/session, chat or proof.
(function (root, factory) {
  const api = factory(root.FangcunRules || require('./rules'), root.Jianghu || require('./campaign'));
  if (typeof module !== 'undefined') module.exports = api;
  else root.Chronicle = api;
})(globalThis, function (R, J) {
  const side = s => s === 'white' ? '白方' : '黑方';
  const signed = n => n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0';
  const name = type => R.CONFIG.units[type]?.name || '棋子';
  const margin = n => !n ? '雙方平手' : '白方' + (n > 0 ? '領先 ' : '落後 ') + Math.abs(n);
  function lead(m) {
    const start = m.white.start - m.black.start, end = m.white.final - m.black.final;
    return {flip:start * end < 0, delta:end-start, label:margin(start) + ' → ' + margin(end)};
  }
  function opening(state, round, rolls, moves, before) {
    const first = (state.round - round) % 2 ? R.other(state.first) : state.first;
    const lines = [];
    for (const s of [first, R.other(first)]) {
      const roll = rolls?.[s], move = moves[s];
      if (roll) lines.push(side(s) + '天時 ' + roll.faces.join('＋') + '＝' + roll.total + '，攻擊 ' + signed(roll.modifier));
      if (!move) continue;
      let label = '略過佈陣';
      if (move.kind === 'withdraw') {
        const u = before?.find(t => t[0] === move.unitId);
        const last = state.roundHistory.find(h=>h.round===round-1)?.hp.find(h=>h.id===move.unitId && h.after>0);
        const from = u ? R.coord({x:u[3], y:u[4]}) : last?.coord;
        label = '撤回將軍' + (from ? ' ' + from : '');
      }
      if (move.kind === 'deploy') label = (move.unitId ? '重派' : '部署') + name(move.unitType) + '至 ' + R.coord(move);
      lines.push(side(s) + (s === 'black' && state.matchMode === 'vs-ai' ? '（電腦）' : '') + label);
    }
    return lines;
  }
  function boards(r, state) {
    const decode = t => ({owner:t[1] ? 'black' : 'white', type:['general','shield','spear'][t[2]],
      x:t[3], y:t[4], hp:t[5], maxHp:t[6], inReserve:!!t[7]});
    const before = r.visual?.before?.map(decode);
    const earlier = state.roundHistory.filter(h=>h.round < r.round).flatMap(h=>h.promotions);
    const later = earlier.concat(r.promotions);
    function unit(u, after) {
      const level = u.type==='general' ? (after ? later : earlier).findLast(p=>p.owner===u.owner)?.level || 1 : 1;
      const trained = u.owner === 'white' && !!state.campaign?.trained?.includes(u.type);
      return {owner:u.owner, type:u.type, x:u.coord.charCodeAt(0)-65, y:Number(u.coord[1])-1,
        hp:after ? u.after : u.before, maxHp:R.maxHp({type:u.type, level:level-1, trained})};
    }
    return {before:before || r.hp.map(u => unit(u,false)), preMove:!!before,
      after:r.hp.filter(u => u.after).map(u => unit(u,true)).concat((r.visual?.reserve || []).map(decode)),
      reserveKnown:Array.isArray(r.visual?.reserve)};
  }
  function formationText(event, hp) {
    const label = R.formationNames[event.kind] || '包圍';
    if (event.kind === 'link' || event.kind === 'rescue') return side(event.side)+' '+event.coord+' '+label;
    // This coordinate belongs to the affected enemy, even if it died.
    const target = hp.find(u => u.id === event.id);
    return side(event.side)+'對'+side(target?.owner || R.other(event.side))+' '+event.coord+
      (target ? ' '+name(target.type) : '')+' '+label;
  }
  function skillName(k,rules) {
    return (k?.art ? J.arts[k.skill]?.name : rules.skills[k?.skill]?.name) || '技能';
  }
  function formationCause(event) {
    if(event.kind==='link')return event.repeat?'接續上輪已得分的同串':'新舊友棋相連，至少一枚接敵，共兩氣以上且兩枚都存活';
    if(event.kind==='rescue')return '接回一氣的接敵友軍，救至至少兩氣並存活';
    if(event.kind==='pressure')return '敵軍只剩一氣且存活';
    return '敵軍零氣且存活，已領逼氣只補差額';
  }
  function roundEntry(state, r) {
    const rules = R.settingsFor(state);
    const actions = opening(state, r.round, r.weather?.rolls, r.moves, r.visual?.before);
    for (const s of R.SIDES) {
      const k = r.skills.find(k => k.side === s);
      if (!k) { actions.push(side(s) + '不放技能'); continue; }
      const skill = skillName(k,rules);
      const text = [side(s), k.actor, skill].filter(Boolean).join(' ');
      actions.push(k.status === 'activated'
        ? text + (k.target ? ' → ' + k.target + ' 實補 ' + k.amount + ' HP' : '') + '，實扣 ' + k.cost + ' 士氣'
        : text + '未發動，費 0（' + k.reason + '）');
    }
    const hits = r.hp.filter(u => u.before !== u.healed || u.healed !== u.after).map(u => {
      const restored = u.before === u.healed ? '' : ' → 補後 ' + u.healed;
      const loss = u.healed - u.after;
      const damage = u.damage > loss ? '，傷害 ' + u.damage + '，實扣 ' + loss : loss ? '，實扣 ' + loss : '';
      return side(u.owner) + ' ' + u.coord + ' ' + name(u.type) + '　' + u.before + restored + ' → ' + u.after + ' HP' + damage;
    });
    const outcomes = r.deaths.map(u => {
      const stats = rules.units[u.type];
      return u.coord + ' ' + side(u.owner) + name(u.type) + '陣亡，' + side(u.owner) + ' −' + stats.moraleOnDeath +
        '，' + side(R.other(u.owner)) + ' +' + (stats.moraleOnKill ?? 8);
    });
    for (const p of r.promotions) outcomes.push(side(p.owner) + ' ' + p.coord + ' 將軍升 Lv.' + p.level +
      '，' + p.hp + '/' + p.oldMax + ' → ' + p.hp + '/' + p.maxHp + ' HP，救援 ' + p.oldHeal + ' → ' + p.heal);
    for (const s of r.surrounds) {
      const label = R.formationNames[s.kind] || '包圍';
      outcomes.push(formationText(s, r.hp) + ' ' + signed(s.award) +
        (s.award>0 && (s.kind==='link'||s.kind==='rescue') ? '（'+formationCause(s)+'）' : s.reason === label+'得分' ? '' : '（' + s.reason + '）'));
    }
    const {white:w, black:b} = r.morale;
    const ledger = [['起始',w.start,b.start]];
    const labels = {withdrawal:'撤回', skill:'技能', ...R.formationNames, kills:'擊殺', losses:'陣亡'};
    for (const [key,label] of Object.entries(labels)) {
      if (!w[key] && !b[key]) continue;
      const value = s => {
        const amount = signed(r.morale[s][key]);
        if(key!=='skill'||!r.morale[s].skill)return amount;
        return skillName(r.skills.find(k=>k.side===s),rules)+' '+amount;
      };
      ledger.push([label,value('white'),value('black')]);
    }
    if (w.unclamped !== w.final || b.unclamped !== b.final) ledger.push(['限制前',w.unclamped,b.unclamped]);
    ledger.push(['最終',w.final,b.final]);
    return {round:r.round, lead:lead(r.morale), actions, hits, outcomes, ledger, boards:boards(r,state)};
  }
  function build(state) {
    const result = R.resultPresentation(state);
    const campaign = state.campaign;
    const mode = state.matchMode === 'online' ? '網路雙人' : campaign
      ? J.stages[campaign.stage-1].name + (campaign.trial ? '（對照）' : '')
      : '自由對戰 · ' + (R.AI_LEVELS[state.aiDifficulty || 'standard']?.name || '電腦');
    const rounds = (state.roundHistory || []).map(r => roundEntry(state,r));
    let live = null;
    if (!state.done && rounds.at(-1)?.round !== state.round) {
      const confirmed = Object.fromEntries(R.SIDES.map(s => [s,state.confirmations[s]?.move]));
      live = {round:state.round, actions:opening(state,state.round,state.weather?.rolls,confirmed,state.roundStart)};
    }
    return {version:R.CONFIG.gameVersion, profile:state.profile, rules:state.rulesVersion, mode,
      limit:R.settingsFor(state).roundLimit, trial:!!campaign?.trial, rounds, live,
      result:result ? {title:result.title,reason:result.reason,white:result.morale.white,black:result.morale.black} : null};
  }
  function plain(report) {
    const {version,profile,rules,mode,limit,rounds,live,result} = report;
    const lines = ['方寸兵略　'+version+'／'+rules+'／'+profile, mode+'　上限 '+limit+' 輪'];
    for (const r of rounds) {
      lines.push('', '第 '+r.round+' 輪　'+r.lead.label, ...r.actions, ...r.hits, ...r.outcomes, '士氣　白方／黑方');
      for (const [key,w,b] of r.ledger) lines.push(key+'　'+w+'／'+b);
    }
    if (live) lines.push('', '第 '+live.round+' 輪（尚未結算）', ...live.actions);
    if (result) lines.push('', result.title+'　白 '+result.white+'／黑 '+result.black, result.reason);
    return lines.join('\n');
  }
  return {build,plain,lead,roundEntry,formationText,formationCause,skillName};
});
