import test from 'node:test';import assert from 'node:assert/strict';
import * as D from '../dice-round.mjs';
const context={protocol:'fc-rules-7',profile:'TianShi-D5',gameId:'private-dice-test',round:1};
const seeds={white:'01'.repeat(32),black:'a3'.repeat(32)};
async function proof(c=context){const e=D.createExchange();for(const s of['white','black'])D.acceptCommit(e,s,await D.commitment(c,s,seeds[s]));for(const s of['white','black'])assert.equal(await D.acceptReveal(c,e,s,seeds[s]),true);return e;}
test('both dice commitments lock before either seed is accepted; duplicates do not change commitments',async()=>{
 const e=D.createExchange();D.acceptCommit(e,'white',await D.commitment(context,'white',seeds.white));assert.equal(await D.acceptReveal(context,e,'white',seeds.white),false);assert.equal(D.publicProof(e),null);
 const h=await D.commitment(context,'black',seeds.black);assert.equal(D.acceptCommit(e,'black',h),true);assert.equal(D.acceptCommit(e,'black',h),true);assert.equal(D.acceptCommit(e,'black','f'.repeat(64)),false);assert.equal(await D.acceptReveal(context,e,'black','b'.repeat(64)),false);
});
test('two clients derive identical separate color streams and cannot change game, round, color, profile or seed',async()=>{
 const p=await proof(),before=JSON.stringify(p),faces=await D.verifiedFaces(context,p);assert.deepEqual(await D.verifiedFaces(context,JSON.parse(before)),faces);assert.equal(JSON.stringify(p),before);
 for(const changes of[{gameId:'other'},{round:2},{profile:'A-fix-D5'},{protocol:'old'}])assert.equal(await D.verifiedFaces({...context,...changes},p),null);
 for(const s of ['white','black']){const tampered=structuredClone(p);tampered.reveals[s]='ff'.repeat(32);assert.equal(await D.verifiedFaces(context,tampered),null);}assert.notDeepEqual(faces.white,faces.black);
});
test('private exchange survives JSON persistence without re-rolling and public proof waits for both reveals',async()=>{
 const p=await proof();const restored=JSON.parse(JSON.stringify(p));assert.deepEqual(await D.verifiedFaces(context,restored),await D.verifiedFaces(context,p));const pending=D.createExchange();pending.commits={...p.commits};pending.reveals.white=seeds.white;assert.equal(D.publicProof(pending),null);
});
test('d6 sampling rejects the modulo-bias tail; secure seeds have the required width',()=>{assert.deepEqual(D.sampleFaces([252,253,254,255,0,251]),[1,6]);assert.match(D.freshSeed(),/^[a-f0-9]{64}$/);});
test('color streams produce all legal sums over deterministic round samples without a common result',async()=>{
 const seen=new Set();let equal=0;for(let i=0;i<48;i++){const c={...context,gameId:'sample-'+i};const p=await proof(c),f=await D.verifiedFaces(c,p);for(const s of['white','black']){assert.equal(f[s].length,2);assert.ok(f[s].every(n=>n>=1&&n<=6));seen.add(f[s][0]+f[s][1]);}if(JSON.stringify(f.white)===JSON.stringify(f.black))equal++;}assert.equal(seen.size,11);assert.ok(equal<24);
});
