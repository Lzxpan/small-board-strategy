'use strict';
// Gesture-gated Web Audio. Musical time and volume are completely independent
// of the random stream and simulation. Every sound is generated on this page.
(function(global){
  const key='fangcun.audio.v1',voices=new Set();
  const clamp=(v,init)=>Number.isFinite(v)?Math.min(100,Math.max(0,v)):init;
  let saved={};
  try{saved=JSON.parse(localStorage.getItem(key))||{};}catch{}
  const prefs={on:saved.on===true,sfx:clamp(saved.sfx,66),music:clamp(saved.music,27)};
  let ctx,buses,timer,beat=0,mood='calm';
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
  function effect(name,group='sfx'){
    if(name==='stone'){
      tone(460,.12,.19,'triangle',0,200,group);tone(1490,.052,.08,'sine',.008,810,group);
    }else if(name==='dice'){
      for(const [i,d]of [0,.105,.31,.458,.61,.68,.75].entries())tone(1020-i*43,.075,.11-i*.01,'triangle',d,421,'dice');
    }else if(name==='charge'){
      tone(220,.24,.075,'triangle',0,1810,group);tone(1350,.21,.055,'sine',.08,340,group);
    }else if(name==='guard'){
      for(const f of [357,846,1261,2233])tone(f,.54,.08,'sine',0,f*.99,group);
    }else if(name==='heal'){
      [392,523,784].forEach((f,i)=>string(f,i*.071,.095,group));
    }else if(name==='impact'||name==='flank'){
      tone(176,.38,.36,'sine',0,41,group);tone(990,.13,.12,'triangle',0,163,group);
      if(name==='flank')tone(610,.2,.12,'triangle',.045,170,group);
    }else if(name==='death')tone(174,.58,.16,'triangle',0,48,group);
    else if(name==='promotion'){string(523,0,.13,group);string(784,.095,.14,group);}
    else if(name==='victory'||name==='defeat'){
      (name==='defeat'?[330,294,196]:[294,440,587,880]).forEach((f,i)=>string(f,i*.11,.16,group));
    }else if(name==='morale')string(392,0,.085,group);
  }
  // Sparse pentatonic phrases with a long airy attack on the answering voice.
  const melody=[196,0,294,330,0,392,330,0,294,0,0,220,196,0,0,0,
    147,0,196,220,294,0,440,0,392,330,0,294,0,220,0,0];
  function pulse(){
    if(!prefs.on||document.hidden||!ctx||ctx.state!=='running')return;
    const n=beat++%melody.length,f=melody[n];
    if(f)string(f,0,.15,'music');
    if(n%8===0)tone(n===16?147:98,3.3,.13,'sine',0,n===16?146.8:98,'music',.2);
    if(n%8===4)tone(melody[(n+2)%32]*2||440,2,.065,'sine',0,melody[(n+2)%32]*2.009||442,'music',.23);
    if(mood!=='calm'&&n%(mood==='danger'?2:4)===0)tone(156,.51,.22,'sine',0,44,'music');
    timer=setTimeout(pulse,mood==='danger'?392:mood==='combat'?472:650);
  }
  function pause(){
    clearTimeout(timer);timer=null;stop();if(ctx?.state==='running')ctx.suspend().catch(()=>{});
  }
  async function unlock(){
    if(!prefs.on||document.hidden)return;
    try{
      if(!ctx){
        ctx=new (global.AudioContext||global.webkitAudioContext)();
        const limiter=ctx.createDynamicsCompressor();limiter.connect(ctx.destination);
        buses={music:ctx.createGain(),sfx:ctx.createGain()};
        for(const bus of Object.values(buses)){bus.gain.value=0;bus.connect(limiter);}
      }
      if(ctx.state==='suspended')await ctx.resume();
      if(!prefs.on||document.hidden)return pause();
      mix();if(!timer)pulse();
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
    };
    $('#rollSpeed').onchange=e=>{FangcunDiceView.setFastForward(e.target.value==='skip');FangcunDiceView.setLongRoll(e.target.value==='long');};
    $('#fightSpeed').onchange=e=>FangcunBattleView.setPreference(boardEl,e.target.value);
  });
  global.WarSound={effect,stop,setMood:value=>{mood=value;}};
})(window);
