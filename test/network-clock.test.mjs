import test from 'node:test';
import assert from 'node:assert/strict';
import {createNetworkClock} from '../network-clock.mjs';
test('network time uses the site date and Age, ignoring an 83s device skew and later wall jumps',async()=>{
 const server=Date.parse('2026-12-04T13:10:00Z');let tick=100,device=server+83000,request;
 const clock=await createNetworkClock({url:'https://game.example/board/?room=SECRET',origin:'https://game.example',wall:()=>device,monotonic:()=>tick,
  fetcher:async(url,options)=>{request={url,options};tick=300;return{ok:true,headers:new Headers({Date:new Date(server).toUTCString(),Age:'2'})};}});
 assert.equal(clock.source,'same-origin-http-date');assert.equal(clock.now(),server+2600);assert.equal(clock.offsetMs,-80400);
 tick+=1000;device-=999999;assert.equal(clock.now(),server+3600);
 assert.ok(!request.url.includes('SECRET'));assert.equal(request.options.method,'HEAD');assert.equal(request.options.credentials,'omit');
});
test('unavailable or cross-origin time never trusts peer data or silently reports synchronization',async()=>{
 const missing=await createNetworkClock({wall:()=>42});assert.equal(missing.now(),42);assert.equal(missing.source,'device-fallback');
 const denied=await createNetworkClock({url:'https://other.example/',origin:'https://game.example',fetcher:()=>{throw Error('must not fetch');}});assert.equal(denied.reason,'invalid-time-origin');
 const bad=await createNetworkClock({url:'https://game.example/',origin:'https://game.example',fetcher:async()=>({ok:true,headers:new Headers()})});assert.equal(bad.reason,'invalid-server-date');
});
