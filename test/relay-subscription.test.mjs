import test from 'node:test';
import assert from 'node:assert/strict';
import { createLocalRelay } from '../scripts/fixtures/nostr-relay.mjs';

const until=async(fn,ms=5000)=>{const end=Date.now()+ms;while(!fn()){if(Date.now()>=end)throw Error('condition timeout');await new Promise(r=>setTimeout(r,10));}};
test('a relay CLOSED subscription retries without requiring a socket reconnect',async t=>{
 const relay=await createLocalRelay();relay.closeNextSubscription();
 const a=await import(`../relay-room.mjs?closed-host=${crypto.randomUUID()}`),b=await import(`../relay-room.mjs?closed-guest=${crypto.randomUUID()}`);
 const options={appId:'closed-subscription-regression',password:'private',maxUsers:2,relayUrls:[relay.url]};
 const host=a.joinRoom(options,'private');let guest;
 t.after(async()=>{await host.leave();await guest?.leave();await relay.close();});
 const joined={host:false,guest:false};host.onUserJoin(()=>{joined.host=true;});await until(()=>relay.closedSubscriptions===1);
 guest=b.joinRoom(options,'private');guest.onUserJoin(()=>{joined.guest=true;});
 await until(()=>joined.host&&joined.guest);
 let received=false;host.makeAction('hello').onMessage(()=>{received=true;});
 await guest.makeAction('hello').send({hello:true},{target:(await host.getSelf()).userId});
 assert.equal(received,true);assert.equal(relay.closedSubscriptions,1);
});

test('subscription retries stop on leave and diagnostics do not copy a relay reason or room secret',async t=>{
 const relay=await createLocalRelay();
 const secret='private-invite-and-token-must-not-leak';relay.closeNextSubscription(10,`rate-limited: ${secret}`);
 const adapter=await import(`../relay-room.mjs?cancel=${crypto.randomUUID()}`);
 const room=adapter.joinRoom({appId:'cancel-subscription',password:secret,relayUrls:[relay.url]},secret);
 t.after(async()=>{await room.leave();await relay.close();});
 const events=[];room.onDiagnostic(event=>events.push(event),{replay:true});
 await until(()=>events.some(e=>e.type==='subscription'&&e.decision==='rejected'));
 assert.equal(events.find(e=>e.decision==='rejected').reason,'rate-limited');
 assert.doesNotMatch(JSON.stringify(events),new RegExp(secret));
 assert.doesNotMatch(JSON.stringify(events),/"(body|mac|nonce|pubkey|topic|content|password|peerToken)"/);
 await room.leave();const count=relay.closedSubscriptions;
 await new Promise(r=>setTimeout(r,1200));assert.equal(relay.closedSubscriptions,count);
});
