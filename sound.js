'use strict';
// Gesture-gated Web Audio. Musical time and volume are completely independent
// of the random stream and simulation. Every sound is generated on this page.
(function(global){
  const key='fangcun.audio.v1',voices=new Set();
  const clamp=(v,init)=>Number.isFinite(v)?Math.min(100,Math.max(0,v)):init;
  let saved={};
  try{saved=JSON.parse(localStorage.getItem(key))||{};}catch{}
  const prefs={on:saved.on===true,sfx:clamp(saved.sfx,66),music:clamp(saved.music,27)};
  let ctx,buses,score,mood='calm';
  function mix(){
    if(!ctx)return;
    for(const channel of ['music','sfx'])
      buses[channel].gain.setTargetAtTime(prefs.on&&!document.hidden?prefs[channel]/100:0,ctx.currentTime,.012);
  }
  function stop(group){
    for(const v of voices)if(!group||v.group===group){
      const at=ctx.currentTime;v.env.gain.cancelScheduledValues(at);
      v.env.gain.setTargetAtTime(0,at,.008);v.osc.stop(at+.04);
      voices.delete(v);
    }
  }
  function tone(freq,seconds,gain,wave='sine',delay=0,end=freq,group='sfx',attack=.006){
    if(!ctx||!prefs.on||document.hidden||voices.size>52)return;
    const channel=group==='music'?'music':'sfx';if(!prefs[channel])return;
    const t=ctx.currentTime+delay,osc=ctx.createOscillator(),env=ctx.createGain();
    osc.type=wave;osc.frequency.setValueAtTime(freq,t);
    osc.frequency.exponentialRampToValueAtTime(end,t+seconds*.68);
    env.gain.setValueAtTime(.00001,t);env.gain.exponentialRampToValueAtTime(gain,t+attack);
    env.gain.exponentialRampToValueAtTime(.00001,t+seconds);
    osc.connect(env).connect(buses[channel]);
    const v={osc,env,group};voices.add(v);
    osc.onended=()=>{osc.disconnect();env.disconnect();voices.delete(v);};
    osc.start(t);osc.stop(t+seconds+.01);
  }
  function string(f,lag=0,level=.13,group='sfx'){
    tone(f,1.55,level,'sine',lag,f*.999,group);
    tone(f*2.006,.62,level*.44,'triangle',lag,f*2,group);
    tone(f*3.018,.31,level*.18,'sine',lag,f*3,group);
  }
  // Strike a cluster of inharmonic modes. The short scrape, broad contact
  // transient and detuned resonances decay independently. No game RNG.
  const metalBank=new Map();
  let strike=0;
  function metalBuffer(kind){
    if(metalBank.has(kind))return metalBank.get(kind);
    const rate=32000,air=kind==='charge',block=kind==='guard';
    const buffer=ctx.createBuffer(1,Math.round(rate*(air ? .32:block ? .65:1.04)),rate);
    const out=buffer.getChannelData(0),tau=2*Math.PI;
    const modes=block?[278,438,764,1193,1997,2756,3480,5809]:[494,968,1560,2292,3149,4160,5362,7864];
    const levels=block?[.29,.22,.17,.11,.08,.05,.04,.03]:[.095,.12,.151,.117,.101,.078,.054,.039];
    let seed=121,lp=0,hp=0;
    for(let i=0;i<out.length;i++){
      const t=i/rate;
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const n=seed/2147483648-1;
      lp+=.19*(n-lp);hp+=.75*(n-hp);
      if(air){
        const swell=Math.sin(Math.PI*t/.32)**3;
        out[i]=swell*(.27*lp+.105*(hp-lp)+.056*Math.sin(tau*(190+1380*t)*t));
        continue;
      }
      let v=(hp-lp)*(.86*Math.exp(-156*t)+.29*Math.exp(-29*t));
      v+=.29*Math.sin(tau*156*t+3.5*(1-Math.exp(-96*t)))*Math.exp(-32*t);
      for(let j=0;j<modes.length;j++){
        const a=tau*modes[j]*t;
        const decay=(block?11:4.9)+Math.abs(j-3)*1.7+j*j*.24;
        v+=levels[j]*(Math.sin(a)+.47*Math.sin(a*1.0046))*Math.exp(-decay*t);
      }
      out[i]=Math.tanh(v)*Math.min(1,i/15,(out.length-i)/320);
    }
    metalBank.set(kind,buffer);
    return buffer;
  }
  function clash(kind,group){
    if(!prefs.sfx||voices.size>50)return;
    const pitch=[1,.943,1.074,.978][strike++%4];
    const buffer=metalBuffer(kind==='flank'?'impact':kind);
    for(const lag of kind==='flank'?[0,.089]:[0]){
      const osc=ctx.createBufferSource(),env=ctx.createGain();
      osc.buffer=buffer;osc.playbackRate.value=pitch*(lag?1.19:1);
      env.gain.value=lag ? .48:kind==='charge'?1:.72;
      osc.connect(env).connect(buses.sfx);
      const voice={osc,env,group};voices.add(voice);
      osc.onended=()=>{osc.disconnect();env.disconnect();voices.delete(voice);};
      osc.start(ctx.currentTime+lag);
    }
  }
  function effect(name,group='sfx'){
    if(!prefs.on||document.hidden||!ctx||ctx.state!=='running')return;
    if(prefs.sfx&&['charge','guard','heal','impact','flank','death','promotion'].includes(name))score.duck();
    if(name==='victory'||name==='defeat')score.cue(name);
    if(name==='stone'){
      tone(460,.12,.19,'triangle',0,200,group);tone(1490,.052,.08,'sine',.008,810,group);
    }else if(name==='dice'){
      for(const [i,d]of [0,.105,.31,.458,.61,.68,.75].entries())tone(1020-i*43,.075,.11-i*.01,'triangle',d,421,'dice');
    }else if(['charge','guard','impact','flank'].includes(name)){
      clash(name,group);
    }else if(name==='heal'){
      [392,523,784].forEach((f,i)=>string(f,i*.071,.095,group));
    }else if(name==='death')tone(174,.58,.16,'triangle',0,48,group);
    else if(name==='promotion'){string(523,0,.13,group);string(784,.095,.14,group);}
    else if(name==='victory'||name==='defeat'){
      (name==='defeat'?[330,294,196]:[294,440,587,880]).forEach((f,i)=>string(f,i*.11,.16,group));
    }else if(name==='morale')string(392,0,.085,group);
  }
  function setMood(value,reset=false){
    mood=value;
    score?.setMood(value,reset);
  }
  function pause(){
    score?.pause();stop();if(ctx?.state==='running')ctx.suspend().catch(()=>{});
  }
  async function unlock(){
    if(!prefs.on||document.hidden)return;
    try{
      if(!ctx){
        ctx=new (global.AudioContext||global.webkitAudioContext)();
        const limiter=ctx.createDynamicsCompressor();limiter.connect(ctx.destination);
        buses={music:ctx.createGain(),sfx:ctx.createGain()};
        for(const bus of Object.values(buses)){bus.gain.value=0;bus.connect(limiter);}
        score=global.FangcunScore.create(ctx,buses.music);
        score.setMood(mood);
      }
      if(ctx.state==='suspended')await ctx.resume();
      if(!prefs.on||document.hidden)return pause();
      mix();if(prefs.music)score.start();
    }catch{prefs.on=false;renderSound();$('#audioEnabled').disabled=true;}
  }
  function renderSound(){
    $('#audioEnabled').checked=prefs.on;$('#sfxVolume').value=prefs.sfx;$('#musicVolume').value=prefs.music;
    for(const b of document.querySelectorAll('[data-sound]')){
      b.innerHTML='<svg aria-hidden="true"><use href="#ic-'+(prefs.on?'sound':'mute')+'"/></svg>';
      b.setAttribute('aria-label',prefs.on?'關閉聲音':'開啟聲音');b.title=b.getAttribute('aria-label');b.setAttribute('aria-pressed',String(prefs.on));
    }
    try{localStorage.setItem(key,JSON.stringify(prefs));}catch{}
  }
  function toggle(on){
    prefs.on=on;renderSound();if(on)unlock().then(()=>effect('stone'));else pause();
  }
  function onGesture(){if(prefs.on&&(!ctx||ctx.state!=='running'))unlock();}
  document.addEventListener('pointerdown',onGesture);document.addEventListener('keydown',onGesture);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();else if(ctx)unlock();});
  document.addEventListener('DOMContentLoaded',()=>{
    renderSound();
    document.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b)return;
      if(b.hasAttribute('data-sound'))toggle(!prefs.on);
      if(b.hasAttribute('data-preferences')){
        $('#rollSpeed').value=FangcunDiceView.getFastForward()?'skip':FangcunDiceView.getLongRoll()?'long':'quick';
        $('#fightSpeed').value=FangcunBattleView.getPreference();$('#preferences').showModal();
      }
    });
    $('#audioEnabled').onchange=e=>toggle(e.target.checked);
    for(const key of ['sfx','music'])$('#'+key+'Volume').oninput=e=>{
      prefs[key]=Number(e.target.value);mix();renderSound();
      if(key==='music'&&score&&prefs.on&&!document.hidden) {
        if(prefs.music)score.start();else score.pause();
      }
    };
    $('#rollSpeed').onchange=e=>{FangcunDiceView.setFastForward(e.target.value==='skip');FangcunDiceView.setLongRoll(e.target.value==='long');};
    $('#fightSpeed').onchange=e=>FangcunBattleView.setPreference(boardEl,e.target.value);
  });
  global.WarSound={effect,stop,setMood,turn:()=>score?.cue('turn')};
})(window);
