'use strict';
importScripts('./rules.js?v=0.1.20');
self.onmessage=event=>{const {id,state,side,difficulty}=event.data;try{const start=performance.now(),turn=FangcunRules.chooseAiTurn(state,side,FangcunRules.aiRandom(state,side),{difficulty});self.postMessage({id,turn,elapsedMs:performance.now()-start});}catch(error){self.postMessage({id,error:String(error.message)});}};
