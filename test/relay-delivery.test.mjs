import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalRelay} from '../scripts/fixtures/nostr-relay.mjs';

const timeout=p=>Promise.race([p,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('delivery timeout under relay event-ID deduplication')),5000);timer.unref();})]);
const joined=room=>timeout(new Promise(resolve=>room.onUserJoin(resolve,{replay:true})));
async function setup(t,transform){
 const relay=await createLocalRelay(transform);
 const a=await import(`../relay-room.mjs?delivery-left=${crypto.randomUUID()}`),b=await import(`../relay-room.mjs?delivery-right=${crypto.randomUUID()}`);
 const options={appId:'deduplicating-relay-regression',password:'private',maxUsers:2,relayUrls:[relay.url]};
 const left=a.joinRoom(options,'private'),right=b.joinRoom(options,'private');
 t.after(async()=>{await left.leave();await right.leave();await relay.close();});
 await Promise.all([joined(left),joined(right)]);
 return{relay,left,right,ids:await Promise.all([left.getSelf(),right.getSelf()])};
}

test('missing first DATA recovers despite relay deduplicating signed event IDs, preserving logical order',async t=>{
 let dropped=false;
 const s=await setup(t,event=>{if(event.kind===20015&&!dropped){dropped=true;return [];}return[event];});
 const received=[];s.right.makeAction('game').onMessage(value=>received.push(value));
 await timeout(Promise.all([s.left.makeAction('game').send({order:1},{target:s.ids[1].userId}),s.left.makeAction('game').send({order:2},{target:s.ids[1].userId})]));
 assert.ok(dropped);assert.deepEqual(received,[{order:1},{order:2}]);
 assert.ok(s.relay.published.filter(e=>e.kind===20015&&e.pubkey===s.ids[0].userId).length>=3,'retry must reach the relay as a fresh event');
});

test('lost ACK recovers through a fresh envelope without delivering the logical action twice',async t=>{
 let receiverId,ackDropped=false;
 const s=await setup(t,event=>{if(event.kind===20015&&event.pubkey===receiverId&&!ackDropped){ackDropped=true;return [];}return[event];});
 receiverId=s.ids[1].userId;
 const received=[];s.right.makeAction('turn').onMessage(value=>received.push(value));
 await timeout(s.left.makeAction('turn').send({actionId:'one-logical-turn'},{target:receiverId}));
 assert.ok(ackDropped);assert.deepEqual(received,[{actionId:'one-logical-turn'}]);
 assert.ok(s.relay.published.filter(e=>e.kind===20015&&e.pubkey===s.ids[0].userId).length>=2);
});

test('a delivery waiting over 30 seconds retains its sequence and resumes exactly once',async t=>{
 let blocked=true;
 const s=await setup(t,event=>event.kind===20015&&blocked?[]:[event]);
 const received=[],notices=[],failures=[];
 s.left.onError(error=>{if(error.code==='delivery-timeout')notices.push(error);});
 s.right.makeAction('game').onMessage(value=>received.push(value));
 const sending=[1,2].map(order=>s.left.makeAction('game').send({order},{target:s.ids[1].userId}));
 for(const promise of sending)promise.catch(error=>failures.push(error));
 // Keep real timers and heartbeat traffic running: the old sender discarded
 // these sequences after 30s although the room and peer were still alive.
 await new Promise(resolve=>setTimeout(resolve,31200));
 assert.equal(failures.length,0,'a waiting notice must not discard an undelivered sequence');
 assert.equal(notices.length,2,'each logical message warns once');
 assert.deepEqual(received,[]);
 blocked=false;
 await timeout(Promise.all(sending));
 assert.deepEqual(received,[{order:1},{order:2}]);
});
