import test from 'node:test';
import assert from 'node:assert/strict';
import {createLocalRelay} from '../scripts/fixtures/nostr-relay.mjs';
import {generateSecretKey,getPublicKey,finalizeEvent} from '../vendor/nostr-crypto.mjs';

const until=async(fn,ms=8000)=>{const end=performance.now()+ms;while(!fn()){if(performance.now()>end)throw Error('live proof timeout');await new Promise(r=>setTimeout(r,10));}};
const client=()=>import(`../relay-room.mjs?live-test=${crypto.randomUUID()}`);
const options=relay=>({appId:'live-proof-tests',password:'private',relayUrls:[relay.url],maxUsers:2});

test('recorded presence cannot claim a seat without answering this room challenge',async t=>{
 const relay=await createLocalRelay(),a=await client(),b=await client();
 let old=a.joinRoom(options(relay),'room'),host,renewed;
 t.after(async()=>{await old.leave();await host?.leave();await renewed?.leave();await relay.close();});
 const oldId=(await old.getSelf()).userId;
 await until(()=>relay.published.some(e=>e.kind===20014&&e.pubkey===oldId));
 const recording=relay.published.find(e=>e.kind===20014&&e.pubkey===oldId);
 await old.leave();host=b.joinRoom(options(relay),'room');await host.getSelf();
 const hostId=(await host.getSelf()).userId;
 await until(()=>relay.published.some(e=>e.kind===20014&&e.pubkey===hostId));
 let joins=0;host.onUserJoin(()=>joins++);const diagnostics=[];host.onDiagnostic(e=>diagnostics.push(e),{replay:true});
 relay.broadcast(recording);
 await until(()=>diagnostics.some(e=>e.type==='live-proof'&&e.decision==='requested'));
 await new Promise(r=>setTimeout(r,150));assert.equal(joins,0,'a replay cannot occupy the room');
 renewed=a.joinRoom(options(relay),'room');let renewedLive=false;
 renewed.onUserJoin(()=>renewedLive=true,{replay:true});await until(()=>joins===1&&renewedLive);
 const messages=[];host.makeAction('turn').onMessage(v=>messages.push(v));
 await renewed.makeAction('turn').send({actionId:'new-room'},{target:(await host.getSelf()).userId});
 relay.broadcast(recording);await new Promise(r=>setTimeout(r,100));
 assert.equal(joins,1);assert.deepEqual(messages,[{actionId:'new-room'}]);
});

test('a lost live-proof response can be retransmitted without relying on UTC',async t=>{
 let dropped=false;
 const relay=await createLocalRelay(e=>{
  if(e.kind===20014&&!dropped&&JSON.parse(JSON.parse(e.content).body).proof){dropped=true;return[];}
  return[e];
 });
 const a=await client(),b=await client(),left=a.joinRoom(options(relay),'room'),right=b.joinRoom(options(relay),'room');
 t.after(async()=>{await left.leave();await right.leave();await relay.close();});
 let l=false,r=false;left.onUserJoin(()=>l=true,{replay:true});right.onUserJoin(()=>r=true,{replay:true});
 await until(()=>l&&r);assert.ok(dropped);
});

test('new room epochs reject recorded DATA and leave packets after reconnect',async t=>{
 const relay=await createLocalRelay(),a=await client(),b=await client();
 const left=a.joinRoom(options(relay),'room'),right=b.joinRoom(options(relay),'room');let renewed;
 t.after(async()=>{await left.leave();await right.leave();await renewed?.leave();await relay.close();});
 let l=false,r=false;left.onUserJoin(()=>l=true);right.onUserJoin(()=>r=true);await until(()=>l&&r);
 const ids=await Promise.all([left.getSelf(),right.getSelf()]),received=[];right.makeAction('turn').onMessage(v=>received.push(v));
 await left.makeAction('turn').send({actionId:'before'},{target:ids[1].userId});
 const oldData=relay.published.find(e=>e.kind===20015&&e.pubkey===ids[0].userId);
 await left.leave();const oldLeave=relay.published.filter(e=>e.kind===20014&&e.pubkey===ids[0].userId).at(-1);
 renewed=a.joinRoom(options(relay),'room');let rejoined=false;renewed.onUserJoin(()=>rejoined=true);await until(()=>rejoined);
 await renewed.makeAction('turn').send({actionId:'after'},{target:ids[1].userId});
 relay.broadcast(oldData);relay.broadcast(oldLeave);
 await renewed.makeAction('turn').send({actionId:'barrier'},{target:ids[1].userId});
 assert.deepEqual(received,[{actionId:'before'},{actionId:'after'},{actionId:'barrier'}]);
});

test('an authenticated old room protocol is diagnosed rather than called a clock failure',async t=>{
 const relay=await createLocalRelay(),a=await client(),host=a.joinRoom(options(relay),'room');
 t.after(async()=>{await host.leave();await relay.close();});
 const self=(await host.getSelf()).userId;await until(()=>relay.published.some(e=>e.pubkey===self));
 const tags=relay.published.find(e=>e.pubkey===self).tags;
 const key=generateSecretKey(),pub=getPublicKey(key),encoder=new TextEncoder();
 const body=JSON.stringify({version:1,nonce:'old',startedAt:1,revision:1,states:{}});
 const scope=JSON.stringify(['live-proof-tests','room','private']);
 const auth=await crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',encoder.encode(`fangcun-auth-v1:${scope}`)),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const mac=Buffer.from(await crypto.subtle.sign('HMAC',auth,encoder.encode(`${pub}\n${body}`))).toString('hex');
 let reason;host.onError(e=>reason=e.code);
 relay.broadcast(finalizeEvent({kind:20014,created_at:1,tags,content:JSON.stringify({body,mac})},key));
 await until(()=>reason==='room-version-mismatch');
});
