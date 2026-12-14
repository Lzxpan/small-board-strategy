'use strict';
// Player's v0.1.23 game. Each line lists both deployments, the final
// morale pair and every changed HP (including removed units at zero).
const assert = require('node:assert/strict');
const rounds = `66 D3盾 15 A1將 50/50
15 D2盾 44 B1槍 50/50
14 D1盾 44 C1盾 52/52 D1:13 C1:13
15 C3盾 51 C2盾 54/54 D2:13 D1:11 C1:12 C2:6 C3:13
12 B2槍 36 E1槍 53/55 B1:9 D2:12 D1:0 C1:11 C2:0 C3:12 B2:0 E1:9
51 E2盾 44 D1盾 55/57 D2:10 E1:6 D1:12 E2:10
35 B2盾 41 A2盾 50/57 B1:8 D2:8 E1:3 D1:10 E2:6 B2:0 A2:13
26 B2槍 25 F2槍 40/63 B1:6 D2:6 E1:2 D1:8 E2:0 A2:12 F2:9 B2:0
65 E2盾 64 C2盾 33/61 B1:10 D2:0 C3:11 E1:0 D1:7 F2:7 E2:0 C2:4
25 A3盾 11 B3槍 33/61 C3:9 A2:11 C2:3 B3:6 A3:13
54 B4槍 45 B5槍 31/59 C3:3 A2:10 C2:2 B3:0 A3:7 B4:0 B5:8
24 B4槍 55 B3槍 16/68 C3:0 A2:9 C2:1 A3:0 B5:6 B3:2 B4:0
42 B4槍 65 C3槍 14/68 D3:6 B5:4 B3:0 B4:0 C3:8
25 B3盾 33 D2盾 9/73 D3:0 C3:2 D2:13 B3:13
55 C4盾 21 B2盾 12/70 C3:0 B3:8 C4:13 B2:13
24 C5盾 21 A3盾 14/72 B5:1 B3:4 B2:12 A3:13 C5:13
12 B6槍 25 A6槍 7/73 B5:0 B3:0 B2:11 C5:12 B6:0 A6:9
42 D3盾 46 C3盾 7/75 D2:12 C4:12 C3:10 D3:5
45 B4盾 16 B3盾 4/75 A2:13 D2:11 C4:11 C3:3 D3:0 B4:12 B3:12
14 A5盾 45 A4盾 4/77 C4:7 A6:8 C3:1 B4:3 B3:11 A4:12 A5:4
15 B6盾 36 C6盾 0/78 C4:3 C5:11 A6:4 C3:0 B4:0 B3:10 A4:10 A5:0 B6:10 C6:10`.split('\n');

function replay(R) {
  const g = R.createState({profile:'TianShi-D5', gameId:'replay23'});
  // Archived score sheet predates the same-chain rule.
  g.rulesVersion='fc-rules-8';delete g.linkAnchor;
  const move = x => ({
    kind:'deploy', unitType:{盾:'shield', 將:'general', 槍:'spear'}[x[2]],
    x:x.charCodeAt(0)-65, y:Number(x[1])-1
  });
  const unit = c => g.units.find(u=>u.alive && R.coord(u)===c).id;
  const check = a => assert.ok(a.ok, g.round+' '+a.reason);
  return rounds.map(entry=>{
    const [wd,w,bd,b,morale,...hp] = entry.split(' '), n = g.round;
    check(R.setRoundWeather(g,{white:wd.split('').map(Number),black:bd.split('').map(Number)}));
    const pre = structuredClone(g);
    let decision;
    for (const side of g.order) {
      if (side==='white') decision = structuredClone(g);
      check(R.applyTurn(g,side,move(side==='white'?w:b),{actionId:n+side}));
    }
    const both = structuredClone(g);
    let black = null;
    if (n===7) black = {skill:'charge',actorId:unit('B1')};
    if ([9,19].includes(n)) black = {skill:'heal',actorId:unit('A1'),targetId:unit(n===9?'B1':'A2')};
    check(R.resolveRound(g,{black}));
    assert.equal(g.morale.white+'/'+g.morale.black,morale,'morale R'+n);
    const results = g.lastSettlement.hp.filter(u=>u.before!==u.healed || u.healed!==u.after);
    assert.deepEqual(results.map(u=>u.coord+':'+u.after).sort(),hp.sort(),'HP R'+n);
    assert.deepEqual(g.lastSettlement.deaths.map(u=>u.coord).sort(),hp.filter(p=>p.endsWith(':0')).map(p=>p.slice(0,2)),'deaths R'+n);
    return {n,pre,decision,both,post:structuredClone(g)};
  });
}
module.exports = {replay};
