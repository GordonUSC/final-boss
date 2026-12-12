const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
global.window=global;global.addEventListener=global.removeEventListener=global.dispatchEvent=()=>{};
global.location={href:'http://localhost/play/',search:''};
class El{
 constructor(){this.style={};this.children=[];this.classList={add(){},toggle(){},remove(){},contains(){return false}}}
 setAttribute(){}focus(){}blur(){}append(){}addEventListener(){}removeEventListener(){}
 appendChild(e){this.children.push(e);return e} replaceChildren(){this.children=[]}
 getContext(){return new Proxy({},{get(){return ()=>{}}})}
}
global.document={createElement:()=>new El(),currentScript:{src:'http://localhost/game/game.bundle.js'},baseURI:location.href};
const raw=fs.readFileSync('game/game.bundle.js','utf8');
vm.runInThisContext(raw.replace('const API = {','window.limb=()=>{let l=[];P(l,hifiGeos().cap1,{scl:[.11,.16,.11],key:"skin"});return mergeParts(l,[0,0])};window.real={THREE,Athlete,ROSTER,GEO};window.GameClass=Game;const API = {'),{filename:'bundle.js'});
require('./game/captains-court.js');
const g=Object.create(GameClass.prototype);
const stub=()=>{};const make=(team,n)=>({team,oob:0,role:'in',name:'Player '+n,key:'p'+n,num:''+n,h:0,x:team?4:-4,z:n%4-2,active:true,state:'idle',st:0,yaw:0,scale:1,vx:0,vz:0,ai:{},locked:()=>false,set(s){this.state=s},facingVec(){return {x:1,z:0}}});
let teams=[[0,1,2].map(i=>make(0,i)),[3,4,5].map(i=>make(1,i))];
Object.assign(g,{teams,all:teams.flat(),user:teams[0][0],root:new El(),$:{canvas:{offsetTop:0,offsetLeft:0}},touch:{btn:{}},opp:{name:'GLITCHES',id:'glitches'},frame:0,wf:0,points:[0,0],phase:'play',balls:[],W:960,H:540,ftueOn:()=>false,sfx:new Proxy({},{get:()=>stub}),qaLog:stub,mlog:[],mseq:0,stats:{blocks:0},keys:{},edge:{},aiIntent:()=>({}),tick(){this.frame++;this.wf++},render:stub,toScreen:()=>({x:1,y:1}),pop:stub,noticeThrow:stub,haptic:stub,crowdReact:stub,addScore:stub,spark:stub,endMatch(){this.over=true;this.phase='handshake'},blend(a){return a.tgt},doCatch:stub,applyHit:stub});
let wc=false;
let pr=1;g.renderer={getPixelRatio:()=>pr,setPixelRatio:r=>pr=r,setSize:stub,capabilities:{getMaxAnisotropy:()=>8}};
Object.assign(g,{visible:true,applyTier:stub,renderFrame:stub,sizePost:stub,crowdTick:stub});
for(const a of g.all){
 const m=a.mats={limb:{}},geo=limb(),mesh=a.mesh={geometry:geo,isMesh:true,material:m.limb,castShadow:true};
 a.root={visible:true};a.body={traverse:fn=>fn(mesh)};a.original=geo
}
CaptainsCourt({...FBGame,_game:()=>g,wc:()=>({on:wc,fmt:'foam'})});
const c=g.courtPlus;
g.renderFrame();g.renderFrame();assert(c.display.cut>0);assert.equal(g.user.mesh.geometry,g.user.original);
assert.equal(teams[1][1].mesh.geometry.attributes.color,teams[1][1].original.attributes.color);
console.log('Dropped',c.display.cut,'of',c.display.total,'triangles on a six-limb fixture');
c.select(teams[1][1]);g.renderFrame();assert.equal(teams[1][1].mesh.geometry,teams[1][1].original);
for(let n=0;n<180;n++)g.autoQuality(.030);assert.equal(c.display.level,1);assert(!g.useRefl);
for(let n=0;n<540;n++)g.autoQuality(.0167);assert.equal(c.display.level,2);assert(g.useRefl);
g.opts={};g.toScreen=(x,y)=>({x,y:y*180});g.renderFrame();assert.equal(c.display.cut,0);
g.toScreen=()=>({x:1,y:1});g.visible=true;
for(const page of ['Captain','Career','Film','Nina','Access','Private']){c.open(page);const n=g.frame;g.tick();assert.equal(g.frame,n);c.close()}
for(let i=0;i<500;i++)g.tick();
assert.equal(c.summary().frames,130);c.cycle();assert.equal(g.pickTarget(g.user,null).key,c.summary().lock);g.render();
let u=g.user;u.tgt={lean:0,kn:[0,0],hp:[0,0],side:0};u.state='release';u.st=2;g.blend(u);assert(u.tgt.lean>0);u.state='idle';
for(const a of teams[0])a.held={cleared:true};
c.order('Follow');for(let i=0;i<24;i++)g.tick();
assert.equal(g.aiIntent(teams[0][1]).throw,true);assert.equal(g.aiIntent(teams[0][2]).throw,false);
for(let i=0;i<36;i++)g.tick();assert.equal(g.aiIntent(teams[0][2]).throw,true);
g.mev('save',u,{you:true});assert.match(c.summary().highlight,/Rescue/);
c.open('Film');c.close();
u.vz=4;const b={team:1,hitSet:new Set(),vx:-17,vz:0,x:0,z:0,h:1};g.ruleRandom=()=>.5;
const ball={cleared:true};Object.assign(u,{held:ball,throwType:'normal',throwTarget:g.pickTarget(u,null),side:-1,wantPower:false});
c.height();g.release(u);assert.equal(ball.state,'flight');assert.equal(ball.brShot,ball.target);
let eta=(ball.target.x-ball.x)/ball.vx;assert(Math.abs(ball.h+eta*ball.vh-.5*ball.grav*eta*eta-.39)<.001);
const dead={cleared:false};u.held=dead;g.ref=stub;g.release(u);assert.equal(dead.state,'loose');assert.equal(dead.brShot,null);
g.ftueOn=()=>true;g.ftueTarget=()=>teams[1][0];c.select(teams[1][1]);assert.equal(g.pickTarget(u,null),teams[1][0]);g.ftueOn=()=>false;
g.opts={};g.user.state='catchready';g.user.catchF=g.wf;g.doCatch(u,{thrower:teams[1][0]},true);assert.equal(c.summary().caught,1);
g.block(u,b,true);assert.ok(b.live&&b.vz>0);
teams[0][1].role=teams[0][2].role='outline';g.tick();assert.equal(c.summary().clutch,3);
wc=true;c.open('Captain');c.close();g.endMatch({win:true});assert.equal(c.career.wins,1);g.endMatch({win:true});assert.equal(c.career.wins,1);
console.log('Passed: screens, pause, replay, target selection, pose, follow timing, events, block, clutch, career');
const html=fs.readFileSync('unity/index.html','utf8');
for(const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(m[1]);
const scale=vm.runInThisContext('('+html.match(/function pcScale[\s\S]*?\n      }/)[0].replace('const preset=','const pcModes='+html.match(/const pcModes = (.*);/)[1]+'; const preset=')+')');
assert.equal(scale('High',3840,2160,1),1);
assert.equal(scale('Performance',3840,2160,1),.5);
assert.equal(scale('Ultra',1920,1080,1),1.5);
assert(scale('Auto',390,844,3)<=1.5);
console.log('Passed: Unity launch pixel budgets for 4K, 1080p and mobile');
// Optional full mesh run with @napi-rs/canvas installed.
if(!process.env.BR_FULL_MESH)process.exit(0);
const {THREE,Athlete,ROSTER,GEO}=real;
const {createCanvas}=require('@napi-rs/canvas');document.createElement=tag=>tag==='canvas'?createCanvas(10,10):new El();
Object.assign(g,{scene:new THREE.Scene(),limbMat:new THREE.MeshStandardMaterial(),limbMat1:new THREE.MeshStandardMaterial(),shadowMat:new THREE.MeshBasicMaterial()});
GEO.plane=new THREE.PlaneGeometry(1,1);
const list=Array.from({length:16},(_,i)=>new Athlete(g,ROSTER[i%ROSTER.length],i<8?0:1));
Object.assign(g,{all:list,user:list[0],teams:[list.slice(0,8),list.slice(8)],phase:'play'});
for(const a of list){a.active=true;a.role='in';a.root.visible=true;a.h=0}
for(let i=0;i<100;i++)g.renderFrame();
console.log('16 active athletes, full limb triangles',c.display.total,'removed at distance',c.display.cut);
assert(c.display.cut>0);g.toScreen=(x,y)=>({x,y:y*180});g.renderFrame();assert.equal(c.display.cut,0);
const cam=g.camera=new THREE.PerspectiveCamera(21,16/9,.1,120);
cam.position.set(0,13.5,26.5);cam.lookAt(0,0,0);cam.updateMatrixWorld(true);
g.toScreen=GameClass.prototype.toScreen.bind(g);
list.forEach((a,i)=>{a.x=i<8?-4:4;a.z=-4.5+i%8*9/7});
list[2].held={};list[9].boss=true;g.balls=[{state:'flight',target:list[12]}];c.select(list[13]);
for(const h of [720,1080,1440,2160]){
 g.H=h;g.W=h*16/9;g.applyTier(true);for(let i=0;i<90;i++)g.renderFrame();
 for(const i of [0,2,9,12,13])list[i].body.traverse(o=>{if(o.isMesh&&o.material===list[i].mats.limb)assert(list[i].geos.includes(o.geometry))});
 console.log(h,c.display.cut,'limb triangles removed of',c.display.total)
}
