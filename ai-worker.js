'use strict';
importScripts('./rules.js?v=0.1.17');
self.onmessage=event=>{const {id,state,side,difficulty}=event.data;try{const start=performance.now(),turn=FangcunRules.chooseAiTurn(state,side,Math.random,{difficulty});self.postMessage({id,turn,elapsedMs:performance.now()-start});}catch(error){self.postMessage({id,error:String(error.message)});}};
