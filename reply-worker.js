'use strict';
importScripts('./rules.js?v=0.1.27');

// The UI receives only friendly IDs and a simultaneous count. No opponent move
// or hypothetical skill is either returned or persisted.
self.onmessage=({data:{id,state,side,move,ownSkill}})=>{
  try {
    const result=FangcunRules.lethalReplies(state,side,move,ownSkill);
    self.postMessage({id,result});
  } catch {
    self.postMessage({id,result:null});
  }
};
