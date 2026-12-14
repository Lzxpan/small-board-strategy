'use strict';
// A v0.1.25 save had no aiRevision. The archived moves assume that policy.
const R=require('../../rules'),J=require('../../campaign');
const lines=require('../../test/fixtures/gates-v0.1.21.json');
function oldGate(book,name){
 const stage=Number(name[0]);
 const state=R.createState({gameId:lines[name].gameId});
 J.setup(state,book,stage,name==='3-24');
 state.rulesVersion='fc-rules-8';
 delete state.linkAnchor;
 delete state.aiRevision;
 return {rulesVersion:state.rulesVersion,profile:state.profile,state,roundSecrets:{white:null,black:null}};
}
module.exports={oldGate};
