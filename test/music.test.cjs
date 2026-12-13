'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const M=require('../music');
const quiet={hp:[],deaths:[]}, hit={hp:[{healed:9,after:6}],deaths:[]};
const mood=(roundHistory,round=5,limit=24,black=35)=>M.stage({round,roundHistory,morale:{white:40,black}},limit);
test('Music develops from revealed damage and relaxes after two quiet rounds',()=>{
  assert.equal(mood([]),'calm');
  assert.equal(mood([hit]),'contact');
  assert.equal(mood([hit,hit]),'combat');
  assert.equal(mood([hit,hit,quiet]),'combat');
  assert.equal(mood([hit,hit,quiet,quiet]),'calm');
  assert.equal(mood([{...hit,deaths:[{}]}]),'combat');
  assert.equal(mood([],10,24,15),'danger');
  for(const limit of [6,8,16,24]){
    assert.equal(mood([],limit-3,limit),'calm');
    assert.equal(mood([],limit-2,limit),'danger');
  }
});
test('Reversal only on a change of leader from at least five behind',()=>{
  const flip=(a,b,c,d)=>M.reversal({morale:{white:{start:a,final:c},black:{start:b,final:d}}});
  assert.ok(flip(34,39,39,36));
  assert.ok(flip(39,34,36,39));
  assert.ok(!flip(34,38,39,36));
  assert.ok(!flip(34,39,39,39));
  assert.ok(!flip(40,39,39,36));
});
test('4 original 64-bar scores, contrasting strains, no game RNG',()=>{
  const all=new Set();
  const random=Math.random;
  Math.random=()=>{throw Error('Music consumed game random stream');};
  try {
    for(const [m,bars] of Object.entries(M.bars)){
      assert.equal(bars.length,64);
      assert.ok(M.bpm[m] > {calm:84,contact:96,combat:108,danger:128}[m]);
      assert.ok(bars.every(b=>b.length===8));
      assert.equal(new Set([0,16,32,48].map(i=>bars.slice(i,i+16).join(' '))).size,4);
      const lead=new Set();
      for(let i=0;i<bars.length*8;i++)M.notes(m,i,(kind,...params)=>{
        lead.add(kind);all.add(kind);assert.ok(params.every(Number.isFinite));
      });
      assert.equal(lead.has('drum'),m!=='calm');
    }
  } finally {Math.random=random;}
  assert.deepEqual([...all].sort(),['ban','bo','dizi','drum','erhu','gong','pipa','ruan','sheng','xiao','yangqin','zheng']);
});
