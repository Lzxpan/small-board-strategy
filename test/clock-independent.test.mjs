import test from 'node:test';
import assert from 'node:assert/strict';
import {createNetworkClock} from '../network-clock.mjs';
import {planQuickMatch} from '../online.mjs';

test('network clock never requests HTTP time and ignores later device clock jumps',async()=>{
 let tick=100,device=1800000000000,requests=0;
 const clock=await createNetworkClock({url:'https://game.example/?room=private',fetcher:()=>{requests++;throw Error('no time service');},wall:()=>device,monotonic:()=>tick});
 assert.equal(requests,0,'network play must not depend on HTTP Date or a UTC endpoint');
 const start=clock.now();device+=140000;tick+=1000;
 assert.equal(clock.now()-start,1000,'local elapsed time must survive device clock adjustment');
 assert.equal(clock.source,'local-monotonic');
});

test('quick matchmaking does not compare timestamps from different devices',()=>{
 const record=queuedAt=>({status:'waiting',partnerId:null,queuedAt,rulesVersion:'current'});
 const records={A:record(140000),B:record(0)};
 for(const localNow of [0,140500,-86400000,86400000]){
  assert.deepEqual(planQuickMatch(records,'A','current',localNow),{kind:'propose',partnerId:'B'});
  assert.deepEqual(planQuickMatch(records,'B','current',localNow),{kind:'propose',partnerId:'A'});
 }
});
