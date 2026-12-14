'use strict';
// Test-only variants. Never loaded by the app, a save file or a URL.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const sha=s=>createHash('sha256').update(s).digest('hex');
function original(){
  const text=execFileSync('git',['show','6401a809ff3ab754a097c0cf82ed01e7d068b59a:rules.js'],{cwd:root,encoding:'utf8'});
  assert.equal(sha(text),'8b8c55ab92cb0c3bf777429143589c53c5e5e27a4443ca7bfbf1586b93650baa');
  return text;
}
function edit(text,from,to){
  assert.equal(text.split(from).length,2,from);
  return text.replace(from,()=>to);
}
function repeatLink(text){
  text=edit(text,'shape: {pressure:3,link:2,rescue:5}', 'shape: {pressure:3,link:2,rescue:5,repeat:1}');
  text=edit(text,"add('link',placed,rules.shape.link);",`{
            const repeat=group(state,placed,index).some(u=>u.id===state.linkAnchor[side]);
            add('link',placed,repeat?rules.shape.repeat:rules.shape.link);
            if(repeat)candidates.at(-1).repeat=true;
          }`);
  text=edit(text,'      actionIds: [],','      linkAnchor:{white:null,black:null},\n      actionIds: [],');
  text=edit(text,'    for (const row of plan.rows) {',`    state.linkAnchor={white:null,black:null};
    for (const row of plan.rows) {
      if(row.kind==='link'&&row.award>0)state.linkAnchor[row.side]=row.id;`);
  text=edit(text,'      rulesVersion: state.rulesVersion, profile:', '      linkAnchor:{...state.linkAnchor}, rulesVersion: state.rulesVersion, profile:');
  return edit(text,'[s.profile,s.campaign,s.round,','[s.profile,s.campaign,s.linkAnchor,s.round,');
}
function pressureLimit(text){
  text=edit(text,'      let remaining = rules.surroundMoraleCap;\n      const priority','      let pressureLeft=3;\n      let remaining = rules.surroundMoraleCap;\n      const priority');
  return edit(text,'row.award = row.reason ? 0 : Math.min(remaining,row.value);',`row.award = row.reason ? 0 : Math.min(remaining,row.value,row.kind==='pressure'?pressureLeft:Infinity);
        if(row.kind==='pressure')pressureLeft-=row.award;`);
}
function ratesOnly(text){
  text=edit(text,'mistakeRate:.60,mistakeMaxLoss:45','mistakeRate:.75,mistakeMaxLoss:45');
  text=edit(text,"strategy:'novice',","strategy:'novice',mistakeRate:.50,");
  return edit(text,"strategy:'advanced',","strategy:'advanced',mistakeRate:.25,");
}
module.exports={original,repeatLink,pressureLimit,ratesOnly,sha};
