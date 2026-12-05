'use strict';
module.exports=function fixtures(R){
 const make=(options={})=>R.createState({mode:'online',gameId:'constructed-preview',round:6,first:'white',...options});
 const add=(s,owner,type,x,y,options={})=>R.addUnit(s,owner,type,x,y,{enteredRound:1,...options});
 const basic=()=>{const state=make();add(state,'black','shield',3,4);return{state,side:'white',move:{kind:'deploy',unitType:'spear',x:3,y:3}};};
 const split=()=>{const state=make();const target=add(state,'white','shield',0,0);add(state,'black','spear',1,0);return{state,side:'white',targetId:target.id,move:{kind:'deploy',unitType:'shield',x:2,y:0}};};
 const focus=()=>{const state=make();const target=add(state,'white','shield',3,3,{hp:8});add(state,'black','spear',2,3);add(state,'black','spear',3,4);return{state,side:'white',targetId:target.id,move:{kind:'skip'}};};
 const corner=(hp=14,scored=false)=>{const state=make();const target=add(state,'black','shield',0,0,{hp,scoredBy:{white:scored}});add(state,'white','shield',0,1);return{state,side:'white',targetId:target.id,move:{kind:'deploy',unitType:'shield',x:1,y:0}};};
 const heal=()=>{const state=make(),actor=add(state,'white','general',1,3),target=add(state,'white','spear',2,3,{hp:1});add(state,'white','spear',4,3,{hp:3});add(state,'black','spear',3,3);add(state,'black','shield',3,2);return{state,side:'white',targetId:target.id,move:{kind:'skip'},skill:{skill:'heal',actorId:actor.id,targetId:target.id}};};
 const guard=(morale=75)=>{const state=make({morale:{white:morale,black:50}}),actor=add(state,'white','shield',3,3);add(state,'black','spear',3,4);return{state,side:'white',move:{kind:'skip'},skill:{skill:'guard',actorId:actor.id},targetId:actor.id};};
 const cap=()=>{const state=make();for(const [x,y,white]of [[0,0,[[1,0],[0,1]]],[6,0,[[5,0],[6,1]]],[3,6,[[2,6],[4,6],[3,5]]]]){add(state,'black','shield',x,y);for(const [a,b]of white)add(state,'white','shield',a,b);}return{state,side:'white',move:{kind:'skip'}};};
 return{basic,split,focus,corner,heal,guard,cap};
};
