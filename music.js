'use strict';
// Original pentatonic score. An eighth note is one cell, a dot is a rest.
// Four 16-bar strains per mood. Keep the bar when the pace changes.
(function(root, factory) {
  const score = factory();
  if (typeof module !== 'undefined') module.exports = score;
  else root.FangcunScore = score;
})(globalThis, function() {
  const bpm = {calm:100, contact:114, combat:132, danger:148};
  const themes = {
    calm: [
      '5..356.7 8.76..53 6...3.5. 2..10... 3.5.67.8 a..98..7 8.65.32. 3.......',
      '5.7.8..a b...a.8. 7..65.35 6...7.8. 9.87..65 7..532.3 5.3.2..1 0...3.2.',
      '3...5.6. 7..65... 4...3.1. 2....... 3.5...67 8...7.5. 6..53... 5.......',
      'a...9.8. 7..65... 6...7.8. 9...8... 7.6.5.3. 4...6..5 3..21... 0.......',
      '2..35.67 8..a9.87 5...3.56 7..865.. 8..79.a. 9...7..5 6.5.32.3 1...2...',
      '3...68.7 9..a8..7 6.7.5.3. 4..31... 3.5.678. 7...6.5. 3.2.1.21 0.......',
      '5...6..8 9..87... a...9.7. 8....... 7...5.67 8.9...a. 9..87... 6.......',
      '4.6...7. 8..76... 5...3.2. 3...5... 6.5.3.2. 1..23... 2...1... 0.......'
    ],
    contact: [
      '3.535.78 9..78.5. 6.7.56.3 2..13.2. 3.535.78 a..89.ab a.87.65. 7...5.3.',
      '5..78.a. b.98.76. 5.67.89a 8..75... 6.7.8.89 a..765.3 4.65.323 5...3.2.',
      '5..35.67 8...7.5. 6.7.5..3 4...3... 5.676.5. 8.7...6. 5..32.1. 3...0...',
      '3.5.7..8 a...9.8. 7.89a..8 9...7... 6.7.8.6. 5...3.4. 3.25..6. 5.......',
      '8..79.8a b...76.5 3.45.67. 8.7.5..6 8..9ab.a 9.87.65. 6..53.21 3...5...',
      '5.6.8.98 7..689.7 8..76.5. 4.35..67 8.98.7.5 6.543.21 3..521.2 0.......',
      '7.8.9.87 5..67.8. 9...a.8. 7.5...6. 4..56.7. 8.67..5. 3.2.1.2. 3.......',
      'a..98.7. 8.7.5..3 4...6.8. 9.87..6. 5..35.78 9...7.6. 5.3.2.1. 0.......'
    ],
    combat: [
      '5.57.8a8 7.57.653 5.57.8a8 b.98.75. 6.36.789 a.8b.a98 7.65.357 5...33.2',
      '3.55.678 9.78.a.9 8.78.53. 6.57.8a. b.a8.9ab a.87.657 8..76532 3...532.',
      '5.53.567 8.87.65. 3.35.67. 4..34.6. 5.53.567 8.9.a.98 7.65.34. 5...3.2.',
      '3.57.89. a..89.7. 8.79.876 5..35.6. 7..6.589 a.9.8.76 5.32.13. 0...3...',
      '8.878.ab c.ba.879 a.87.685 7.53.21. 5.578.ab c.a9.876 7.65.356 3..21.3.',
      '4.664.8a 9.87.654 3.57.89a b.98.76. a..978.5 6.543.21 3.53.567 5.......',
      '8.78.9a. b..a.98. 9.76.578 7..56.5. 3.34.567 8..79.87 6.57.65. 3..23...',
      '4.6.8.67 9.78.6.5 3.57.89. a.8.7.65 6..79.8. 7.65.32. 1.23.4.6 5.......'
    ],
    danger: [
      '5.557.8a b.9a.875 5.557.8a c.ba.987 6.668.9b a.89.765 7.878.65 3..535.2',
      '3.553.78 a.ba.98. 7.897.65 6.786.53 5.578.9a b.ca.987 a.98.753 5...33.2',
      '5.55.78. a.98.7.5 6.66.8a. b.98.7.. 5.78.9a. c.b.a.98 7.65.34. 5...53.2',
      '3.33.567 8.78.9a. 9.87.6.5 4..64.3. 5.78.9a. b.a.9876 8.76.535 0...3...',
      '8.889.ab c.ca.b98 9.779.8a b.a8.65. 7.557.89 a.b9.a87 8.765.32 3..53.2.',
      '5.5a8.79 b.ba.987 6.68a.bc d.ba.98. 9.78.65. 7.865.32 3.567.89 a...5...',
      'a.aa.89a c.ba.98. b.98.7.6 8.75.6.. 9.99.76. 8.78.9.7 6.53.435 3..23...',
      '5.57.89. a.98.76. 7.79.ab. c..ba.98 9.87.657 8.76.53. 4.6.5.32 5.......'
    ]
  };
  const bars = Object.fromEntries(Object.entries(themes).map(([k,v])=>[k,v.join(' ').split(' ')]));
  const bass = [0,3,4,1,0,2,3,0, 0,4,1,3,2,4,3,0, 2,0,4,3,1,3,4,3, 4,3,0,2,1,4,3,0];
  function frequency(n) {
    const semitones = 12*Math.floor(n/5) + [0,2,4,7,9][(n%5+5)%5];
    return 146.8324 * 2**(semitones/12);
  }
  function stage(state,limit) {
    if (!state || state.done) return 'calm';
    if (Math.min(state.morale.white,state.morale.black)<=15 || state.round >= limit-2) return 'danger';
    const history = state.roundHistory || [];
    const hit = r => r?.hp.some(u=>u.healed>u.after);
    // Leave one quiet round for a reply before dropping the battle rhythm.
    const offset = hit(history.at(-1)) ? -1 : -2;
    const latest = history.at(offset);
    if (!hit(latest)) return 'calm';
    return hit(history.at(offset-1)) || latest.deaths.length || latest.hp.filter(u=>u.healed>u.after).length>=4
      ? 'combat' : 'contact';
  }
  function reversal(r) {
    const {white:w,black:b} = r.morale;
    const before=w.start-b.start, after=w.final-b.final;
    return Math.abs(before)>=5 && before*after<0;
  }

  // Soft pick transients, drifting overtones, breath and bowed vibrato. Generate
  // a small bank per context; no requests, samples or game RNG are involved.
  function instrument(ctx,kind,hz) {
    const rate=24000, drum=kind==='drum', gong=kind==='gong', bow=kind==='erhu';
    const flute=kind==='dizi'||kind==='xiao', pluck=kind==='pipa'||kind==='zheng';
    const length=kind==='ban' ? .19 : drum || kind==='bo' ? .72 : kind==='pipa' ? 1 : 2.6;
    const buffer=ctx.createBuffer(1,Math.round(rate*length),rate);
    const data=buffer.getChannelData(0), pi=2*Math.PI, sin=Math.sin, exp=Math.exp;
    let phase=0, seed=743, air=0;
    for(let i=0;i<data.length;i++) {
      const t=i/rate;
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      const noise=seed/2147483648-1;
      air+=.24*(noise-air);
      const vibrato=sin(pi*5.4*t)*(1-exp(-6*t));
      const pitch=bow?1-.055*exp(-24*t)+.012*vibrato:flute?1+.005*vibrato-.016*exp(-30*t):1;
      phase+=pi*hz*pitch/rate;
      let sample;
      if(drum) {
        const d=phase+2.7*(1-exp(-47*t));
        sample=(sin(d)+.46*sin(1.52*d)*exp(-6*t))*exp(-6*t)+1.7*air*exp(-58*t);
      } else if(gong) {
        const d=phase+2.2*exp(-9*t);
        sample=(.48*sin(d)+.36*sin(d*1.49)+.2*sin(d*2.34)+.19*sin(d*3.36)+.1*sin(d*6.12))*exp(-2.4*t);
      } else if(kind==='ban') {
        sample=(sin(phase)+.5*sin(phase*1.87)+2*noise)*exp(-55*t);
      } else if(kind==='bo') {
        sample=((noise-air)*.65+sin(phase*1.42)*sin(phase*2.51)*.41)*exp(-8*t);
      } else if(kind==='ruan') {
        sample=(sin(phase)+.45*sin(phase*2)*exp(-2*t)+.22*sin(phase*3.01)*exp(-4*t)+
          .4*air*exp(-70*t))*exp(-3*t);
      } else if(kind==='yangqin') {
        sample=(.52*sin(phase)+.4*sin(phase*1.006)+.31*sin(phase*2.008)+
          .37*sin(phase*4.04)*exp(-3*t)+.31*sin(phase*6.11)*exp(-6*t)+noise*exp(-95*t))*exp(-2.9*t);
      } else if(kind==='sheng') {
        sample=(.64*sin(phase)+.35*sin(phase*.996)+.43*sin(phase*2)+.23*sin(phase*3)+
          .14*sin(phase*4)+.08*sin(phase*6))*(1-exp(-18*t))*exp(-.35*t);
      } else if(pluck) {
        const bright=kind==='pipa';
        sample=sin(phase)+.21*sin(phase*1.002)+.38*sin(phase*2.003)*exp(-3*t)+
          (bright ? .5:.25)*sin(phase*3.008)*exp(-5*t)+.22*sin(phase*4.02)*exp(-7*t)+
          (bright ? .3:.09)*sin(phase*6.04)*exp(-16*t)+.38*noise*exp(-115*t);
        sample*=exp(-(bright?5:2.25)*t);
      } else if(flute) {
        sample=(sin(phase)+(kind==='dizi' ? .32:.095)*sin(2*phase)+.075*sin(3*phase)+
          .09*air+.3*air*exp(-15*t))*(1-exp(-32*t))*exp(-.54*t);
      } else {
        sample=(sin(phase)+.43*sin(2*phase)+.22*sin(phase*3)+.12*sin(phase*4)+
          .08*sin(phase*5)+.042*noise)*(1-exp(-19*t))*exp(-.58*t);
      }
      data[i]=sample*Math.min(1,t*800,(length-t)*20)*.58;
    }
    return buffer;
  }

  // Deterministic score shared by the live scheduler and offline audio checks.
  function notes(mood,cell,play) {
    const i=Math.floor(cell/8)%bars[mood].length, tick=cell%8, bar=bars[mood][i];
    const fast=mood==='combat'||mood==='danger', peak=mood==='danger', answer=i%8>=4;
    const beat=30/bpm[mood], root=bass[i%bass.length], digit=bar[tick];
    if (digit!=='.') {
      let length=1;
      while (bar[tick+length]==='.') length++;
      const n=parseInt(digit,16);
      const leads=fast ? ['pipa','erhu','dizi','yangqin','erhu','dizi','yangqin','pipa']
        : [mood==='calm'?'xiao':'dizi','yangqin','erhu','zheng','dizi','pipa','zheng','xiao'];
      const voice=leads[Math.floor(i/4)%leads.length];
      const duration=['zheng','pipa','yangqin'].includes(voice)?1.6:Math.min(1.8,length*beat+.08);
      play(voice,n,duration,voice==='erhu' ? .235:.26,0);
      if (fast && length>1) play(answer?'pipa':'erhu',n-5,Math.min(1.3,length*beat),.145,.012);
      if(fast && length>=2 && tick===0 && !answer)play('pipa',n,.36,.09,beat*.49);
      if (peak && length>=3) {
        for(let t=1;t<5;t++)play('pipa',n,beat,.105,t*beat*.45);
      }
    }
    // Ruan off-beats, a sustained reed fifth and a separate answering line.
    if(tick===0 || tick===4 || fast && tick===3)
      play('ruan',root+(tick===0?-5:tick===4?-2:0),beat*(tick===0?3.4:2),tick===0 ? .29 : .18,0);
    if(tick===0 && (fast || i%2===0)) {
      play('sheng',root,beat*7,.102,0);
      play('sheng',root+3,beat*6,.071,.02);
    }
    if(tick===2 || tick===6)play('zheng',root+(tick===2?3:5),1.25,.135,.012);
    if(i%4===3 || digit==='.' && tick%2 && i%4===1){
      const reply=[5,3,2,0,1,3,5,6];
      play(answer?'pipa':'yangqin',root+reply[tick],.8,.12,tick%2 ? .02 : 0);
    }
    if(mood==='calm') return;
    if(tick===0 || tick===4 || fast && tick===6 || peak && (tick===3||tick===7))
      play('drum',tick===0?0:tick===4?1:2,.65,tick===0 ? .45:tick===4 ? .32:.21,0);
    if(tick===2 || tick===6 || fast && tick===7 && i%2===1)
      play('ban',i%2,.16,.16,0);
    if(fast && ((i%4===0 && tick===0)||(i%4===3 && tick===7)))play('bo',0,.65,.135,0);
    if(fast && tick===0 && i%8===0)play('gong',0,2,.16,0);
    if(fast && tick===7 && i%4===3)play('drum',2,.28,.16,beat*.5);
    if(!fast && tick%2===1 && i%2===0)play('pipa',root+5,.5,.09,0);
  }
  function create(ctx,output) {
    const bank=new Map(), playing=new Set();
    // Keep existing volume settings usable when the full ensemble enters.
    const band=ctx.createGain(),trim=ctx.createGain();
    trim.gain.value=.44;
    const channels={};
    if(ctx.createStereoPanner){
      for(const [kind,pan] of Object.entries({yangqin:.42,zheng:-.45,erhu:.18,pipa:-.22,dizi:.14,bo:.3,ban:-.36})){
        const node=ctx.createStereoPanner();node.pan.value=pan;
        node.connect(band);channels[kind]=node;
      }
    }
    const percussionHz={drum:76,gong:196,ban:810,bo:2510};
    band.connect(trim);trim.connect(output);
    const delay=ctx.createDelay(.3),echo=ctx.createGain();
    delay.delayTime.value=.18;echo.gain.value=.13;
    band.connect(delay);delay.connect(echo);echo.connect(trim);
    let next=0,cell=0,mood='calm',target='calm',timer=null;
    function play(at,kind,n,seconds,volume,lag=0) {
      if (playing.size>=45) return;
      const percussion=Object.hasOwn(percussionHz,kind);
      const base=percussion?0:Math.round(n/4)*4, key=kind+base;
      if (!bank.has(key)) bank.set(key,instrument(ctx,kind,percussionHz[kind]||frequency(base)));
      const src=ctx.createBufferSource(),gain=ctx.createGain();
      src.buffer=bank.get(key);
      src.playbackRate.value=percussion?1+n*.2:frequency(n)/frequency(base);
      const time=at+lag;
      gain.gain.value=volume;
      gain.gain.setValueAtTime(volume,time+seconds*.68);
      gain.gain.linearRampToValueAtTime(0,time+seconds);
      src.connect(gain);gain.connect(channels[kind]||band);
      playing.add(src);
      src.onended=()=>{playing.delete(src);src.disconnect();gain.disconnect();};
      src.start(time);src.stop(time+seconds);
    }
    function pulse() {
      if(next<ctx.currentTime-.1)next=ctx.currentTime+.025;
      while(next<ctx.currentTime+.16) {
        if(cell%8===0)mood=target;
        notes(mood,cell,play.bind(null,next));
        cell=(cell+1)%(bars[mood].length*8);
        next+=30/bpm[mood];
      }
    }
    function start(){
      if(timer!==null)return;
      mood=target;
      next=ctx.currentTime+.06;
      pulse();timer=setInterval(pulse,65);
    }
    function pause(){
      clearInterval(timer);timer=null;
      for(const src of playing)src.stop();
      playing.clear();
      band.gain.cancelScheduledValues(ctx.currentTime);
      band.gain.value=1;
    }
    function duck(){
      const t=ctx.currentTime;
      band.gain.cancelScheduledValues(t);
      band.gain.setTargetAtTime(.5,t,.024);
      band.gain.setTargetAtTime(1,t+.42,.13);
    }
    function cue(kind) {
      if(timer===null)return;
      const t=ctx.currentTime+.05;
      if(kind==='turn'){
        [0,.105,.21].forEach((lag,i)=>play(t,'drum',i,.5,.38,lag));
        [3,5,7,8,10].forEach((n,i)=>play(t,'pipa',n,.8,.29,i*.085));
        play(t,'gong',0,1,.22,.32);
      }else{
        cell=0; mood=target='calm';next=t+3.2;
        const victory=kind==='victory';
        const pitches=victory?[3,5,7,8,10,12,10]:[8,7,5,3,2,1,0];
        pitches.forEach((n,i)=>play(t,victory?'dizi':'erhu',n,i===6?1.3:.46,.32,i*.28));
        [0,.56,1.12,1.68].forEach((lag,i)=>{
          play(t,'zheng',pitches[i*2]-5,1.7,.33,lag);
          if(victory||!i)play(t,'drum',0,.66,.45,lag);
        });
      }
    }
    function setMood(value,reset=false) {
      if(!Object.hasOwn(bpm,value))return;
      target=value;
      if(reset){
        for(const src of playing)src.stop(ctx.currentTime+.03);
        cell=0;mood=target;next=ctx.currentTime+.06;
      }
    }
    return {start,pause,duck,cue,setMood};
  }
  return {bpm,bars,stage,reversal,notes,create};
});
