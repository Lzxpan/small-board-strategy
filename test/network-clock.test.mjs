import test from 'node:test';
import assert from 'node:assert/strict';
import {createNetworkClock} from '../network-clock.mjs';

test('different local transport timestamps require neither HTTP calibration nor a fallback',async()=>{
 let requests=0;
 const options={url:'https://other.example/?room=private',fetcher:()=>{requests++;throw Error('no network');},monotonic:()=>100};
 const a=await createNetworkClock({...options,wall:()=>1800000000000});
 const b=await createNetworkClock({...options,wall:()=>1800000140000});
 assert.equal(b.now()-a.now(),140000,'transport metadata may retain the device time difference');
 assert.equal(requests,0);
 for(const clock of [a,b]){
  assert.equal(clock.source,'local-monotonic');
  assert.equal(clock.reason,'clock-synchronization-not-required');
  assert.equal(clock.offsetMs,undefined,'no offset should imply that UTC was verified');
 }
});
