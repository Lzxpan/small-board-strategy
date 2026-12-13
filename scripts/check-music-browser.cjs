'use strict';
// Record the output of the Web Audio master, never microphone or system audio.
// Optional --ab uses the packaged v0.1.22 score for a matched listening sample.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {startHarness}=require('./fixtures/browser-harness.cjs');
const out=process.argv[2]||'/tmp/fangcun-music',ab=process.argv.includes('--ab');
async function probe(h,old){
 const c=await h.context();
 if(old)for(const file of ['music.js','sound.js'])await c.route('**/'+file+'*',r=>r.fulfill({contentType:'text/javascript',body:
   execFileSync('git',['show','e607835d27d0ead51c1f94f8cd0f3e779b39db1d:'+file],{cwd:h.root})}));
 await c.addInitScript(()=>{
   if(location.protocol!=='http:')return;
   localStorage.setItem('fangcun.audio.v1',JSON.stringify({on:false,music:55,sfx:0}));
   const Native=window.AudioContext;
   window.AudioContext=class extends Native{
     constructor(){super({sampleRate:48000});window.ac=this;}
     createDynamicsCompressor(){
       const bus=super.createDynamicsCompressor();
       window.analyser=this.createAnalyser();analyser.fftSize=4096;bus.connect(analyser);
       window.recording=this.createMediaStreamDestination();bus.connect(recording);
       return bus;
     }
   };
 });
 const p=await c.newPage();
 await p.goto(h.base+'/?home=1');
 await p.click('.home-tools [data-sound]');
 await p.waitForFunction(()=>window.ac?.state==='running');
 const info=await p.evaluate(async({ab})=>{
   const recorder=new MediaRecorder(recording.stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:128000});
   const chunks=[];
   recorder.ondataavailable=e=>chunks.push(e.data);
   const end=new Promise(resolve=>recorder.onstop=resolve);
   const buffer=new Float32Array(analyser.fftSize),levels={};
   const wait=m=>new Promise(resolve=>setTimeout(resolve,m));
   const sleep=async(key,ms)=>{
     const until=performance.now()+ms;
     let peak=0,energy=0,n=0;
     while(performance.now()<until){
       analyser.getFloatTimeDomainData(buffer);
       for(const x of buffer){peak=Math.max(peak,Math.abs(x));energy+=x*x;n++;}
       await wait(45);
     }
     levels[key]={peak,rms:Math.sqrt(energy/n)};
   };
   recorder.start();
   for(const mood of ['calm','contact','combat','danger']){
     WarSound.setMood(mood);
     await sleep(mood,ab?8000:3300);
   }
   WarSound.turn?.();await sleep('reversal',1300);
   WarSound.effect('victory');await sleep('victory',3400);
   recorder.stop();await end;
   const bytes=await new Blob(chunks).arrayBuffer();
   const base64=await new Promise(resolve=>{
     const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.readAsDataURL(new Blob([bytes]));
   });
   const music=document.querySelector('#musicVolume');music.value=0;music.dispatchEvent(new Event('input'));
   await wait(650);await sleep('muted',300);
   music.value=55;music.dispatchEvent(new Event('input'));
   await sleep('resumed',1300);
   return {base64,levels};
 },{ab});
 const title=old?'old':'new';
 fs.writeFileSync(path.join(out,title+'.webm'),Buffer.from(info.base64,'base64'));
 fs.writeFileSync(path.join(out,title+'.json'),JSON.stringify(info.levels,null,2));
 for(const [k,{peak,rms}] of Object.entries(info.levels)){
   if(k==='muted')assert.ok(peak<.0001,k);
   else assert.ok(peak>.001&&peak<1&&rms>.0001,k+' '+peak);
 }
 if(!old){
   // Repeated renders, a restored game and final settlement must not replay turns.
   const triggered=await p.evaluate(()=>{
     let turns=0;
     const real=WarSound.turn;WarSound.turn=()=>turns++;
     const make=(id,round)=>{
       const s=Rules.createState({round,first:'black',gameId:id,morale:{white:34,black:39}});
       Rules.addUnit(s,'black','shield',1,1,{hp:1,enteredRound:1});
       Rules.addUnit(s,'white','spear',1,0,{enteredRound:1});
       for(const side of s.order)Rules.applyTurn(s,side,{kind:'skip'},{actionId:side});
       Rules.resolveRound(s);return s;
     };
     G=Rules.createState({gameId:'a'});renderBattlePresentation();
     G=make('a',4);renderBattlePresentation();renderBattlePresentation();
     cancelPresentations();renderBattlePresentation();
     G=make('b',4);renderBattlePresentation();
     G=make('b',24);renderBattlePresentation();
     WarSound.turn=real;
     return turns;
   });
   assert.equal(triggered,1);
 }
 await c.close();console.log('PASS',title,'recorded four moods, peak, mute and resume');
}
(async()=>{
 const h=await startHarness(out);
 try{
  await Promise.all((ab?[true,false]:[false]).map(old=>probe(h,old)));
  assert.deepEqual(h.errors,[]);
 } finally {await h.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
