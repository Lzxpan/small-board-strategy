'use strict';
// Test all voices with the same Web Audio code as the game. Each cue goes
// through both gain controls and the output compressor with music muted.
const {startHarness}=require('./fixtures/browser-harness.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const out=process.argv[2]||'/tmp/fangcun-sound';
(async()=>{
 const h=await startHarness(out);
 try{
  const c=await h.context();await c.addInitScript(()=>{
   const Native=window.AudioContext;
   window.AudioContext=class extends Native{
    constructor(){super({sampleRate:48000});window.audio=this;}
    createDynamicsCompressor(){
     const limiter=super.createDynamicsCompressor();
     window.meter=this.createAnalyser();meter.fftSize=4096;meter.smoothingTimeConstant=0;limiter.connect(meter);
     return limiter;
    }
   };
  });
  const p=await c.newPage();await p.goto(h.base+'/?home=1');
  await p.locator('#homeScreen [data-preferences]').click();
  await p.locator('#musicVolume').focus();await p.keyboard.press('Home');
  await p.locator('#audioEnabled').check();
  await p.waitForFunction(()=>window.audio?.state==='running');
  const data=await p.evaluate(async()=>{
   const results={},buffer=new Float32Array(meter.fftSize);
   const spectrum=new Float32Array(meter.frequencyBinCount);
   const band=(lo,hi)=>Math.max(...spectrum.slice(Math.ceil(lo*meter.fftSize/audio.sampleRate),Math.floor(hi*meter.fftSize/audio.sampleRate)));
   const delay=n=>new Promise(resolve=>setTimeout(resolve,n));
   await delay(300);
   const sample=()=>{meter.getFloatTimeDomainData(buffer);return Math.max(...buffer.map(Math.abs));};
   results.silence=sample();
   for(const name of ['stone','dice','charge','guard','heal','impact','flank','death','promotion','morale','victory','defeat']){
    WarSound.effect(name);let peak=0;
    for(let i=0;i<15;i++){await delay(18);peak=Math.max(peak,sample());}
    results[name]=peak;
    if(name==='impact'){
      // Metallic partials still ring after the transient has faded.
      meter.getFloatFrequencyData(spectrum);
      results.ringDb=[band(700,1200),band(1250,1950),band(1960,3500)];
    }
    WarSound.stop();await delay(190);
   }
   results.stopped=sample();
   return results;
  });
  await p.locator('#sfxVolume').focus();await p.keyboard.press('Home');
  const muted=await p.evaluate(async()=>{
   WarSound.effect('flank');await new Promise(resolve=>setTimeout(resolve,90));
   const a=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(a);return Math.max(...a.map(Math.abs));
  });
  fs.writeFileSync(path.join(out,'levels.json'),JSON.stringify({...data,muted},null,2));
  assert.ok(muted<0.0001);
  for(const [key,value] of Object.entries(data)){
   if(key==='ringDb')assert.ok(value.every(db=>db>-70),JSON.stringify(value));
   else if(['silence','stopped'].includes(key))assert.ok(value<0.0001,key);
   else assert.ok(value>0.001&&value<1,key);
  }
  await p.locator('#audioEnabled').uncheck();await p.waitForFunction(()=>audio.state==='suspended');
  assert.deepEqual(h.errors,[]);console.log('PASS Web Audio output for 12 cues, silence, stop, muted effects, master suspended');
 }finally{await h.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
