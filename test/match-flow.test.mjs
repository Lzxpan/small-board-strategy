import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../match-flow.mjs';
const context={protocol:'fc-rules-6',profile:'A-fix-D5',gameId:'private-test-match'};
const nonce=i=>i.toString(16).padStart(64,'0');
async function prepare(a,b,n=1){
 const state=F.createOpeningState();
 for(const [seat,preference,k]of [['host',a,n],['guest',b,n+1]]){
  assert.ok(F.acceptOpeningCommit(state,seat,await F.openingCommitment(context,seat,preference,nonce(k))));
 }
 for(const [seat,preference,k]of [['host',a,n],['guest',b,n+1]])assert.ok(await F.acceptOpeningReveal(context,state,seat,{preference,nonce:nonce(k)}));
 return state;
}
test('opening complementary preferences assign white to the requester, independent of host',async()=>{
 for(const [a,b,w]of [['first','second','host'],['second','first','guest']]){
  const s=await prepare(a,b),r=await F.openingResult(context,s.reveals);
  assert.equal(r.whiteSeat,w);assert.equal(r.method,'agreement');assert.equal(r.blackSeat,F.otherSeat(w));
 }
});
test('both same preferences use reproducible joint lottery with both winners reachable',async()=>{
 for(const preference of ['first','second']){
  const winners=new Set();
  for(let n=1;n<=20;n++){
   const s=await prepare(preference,preference,n),r=await F.openingResult(context,s.reveals);
   assert.deepEqual(await F.openingResult(context,structuredClone(s.reveals)),r);
   assert.equal(r.method,'draw');winners.add(r.whiteSeat);
  }
  assert.equal(winners.size,2,'reachability, not a claim of measured statistical fairness');
 }
});
test('opening cannot reveal early, change a commitment, or reuse proof across game/profile/protocol/seat',async()=>{
 const s=F.createOpeningState(),c=await F.openingCommitment(context,'host','first',nonce(1));
 assert.ok(F.acceptOpeningCommit(s,'host',c));assert.ok(F.acceptOpeningCommit(s,'host',c));
 assert.equal(F.acceptOpeningCommit(s,'host','a'.repeat(64)),false);
 assert.equal(await F.acceptOpeningReveal(context,s,'host',{preference:'first',nonce:nonce(1)}),false);
 assert.equal(F.publicOpening({...s,own:{preference:'first',nonce:nonce(1)}}).own,undefined);
 assert.deepEqual(F.publicOpening(s).reveals,{host:null,guest:null});
 F.acceptOpeningCommit(s,'guest',await F.openingCommitment(context,'guest','second',nonce(2)));
 for(const change of [{gameId:'old-room'},{protocol:'fc-rules-5'},{profile:'A-fix'}])
  assert.equal(await F.acceptOpeningReveal({...context,...change},s,'host',{preference:'first',nonce:nonce(1)}),false);
 assert.equal(await F.acceptOpeningReveal(context,s,'host',{preference:'second',nonce:nonce(1)}),false);
 assert.equal(await F.acceptOpeningReveal(context,s,'guest',{preference:'first',nonce:nonce(1)}),false);
 assert.ok(await F.acceptOpeningReveal(context,s,'host',{preference:'first',nonce:nonce(1)}));
 assert.ok(await F.acceptOpeningReveal(context,s,'host',{preference:'first',nonce:nonce(1)}));
 assert.equal(await F.openingResult(context,s.reveals),null);
});
test('chat validates sender/game/text, deduplicates before rate limiting, and retains 100',()=>{
 const s=F.createChatState(),options={gameId:'g',seat:'host',now:1000};
 const m={id:'m',gameId:'g',seat:'host',text:'<img onerror=alert(1)>',sentAt:1000};
 assert.ok(F.acceptChat(s,m,options));assert.equal(s.messages[0].text,m.text);
 assert.equal(F.acceptChat(s,m,options),false);
 for(const bad of [{gameId:'old'},{seat:'guest'},{text:' '},{text:'a'.repeat(301)},{sentAt:'1000'}])assert.equal(F.acceptChat(s,{...m,id:JSON.stringify(bad),...bad},options),false);
 assert.ok(F.acceptChat(s,{...m,id:'two'},options));assert.equal(F.acceptChat(s,{...m,id:'three'},options),false);
 for(let n=1;n<=105;n++)assert.ok(F.acceptChat(s,{...m,id:'next-'+n,sentAt:1000+n*1000},{...options,now:1000+n*1000}));
 assert.equal(s.messages.length,100);assert.equal(s.messages.at(-1).id,'next-105');
});
