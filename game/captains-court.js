/* Captain's Court • optional extension for FBGame 2, installed per mount. */
(function (global) {
'use strict';
const limit=(x,l,h)=>Math.min(h,Math.max(l,x));
const read=(key,def)=>{try{return JSON.parse(localStorage.getItem('br26.'+key))??def}catch{return def}};
const save=(key,obj)=>{try{localStorage.setItem('br26.'+key,JSON.stringify(obj));return true}catch{return false}};
const styles=[
 ['Cannon','Draw out the fast ball, then move across its path.'],
 ['Magician','Wait for the ball to leave the hand before committing.'],
 ['Wall','Use a follow-up to beat the catch.'],
 ['Ghost','Lead the moving target.'],
 ['General','Cut off the supporting thrower.'],
 ['Acrobat','Watch for the jumping release.'],
 ['Closer','Keep a ball in reserve for the endgame.'],
 ['Captain','Mix targets and change your timing.']
];
const drills={
 Hands:['Catch 10','Secure ten opponent throws.',10],
 Feet:['Stay in','Survive 30 seconds on court without going out.',30],
 Aim:['Pick your spot','Record three hits on your selected opponent.',3],
 Cover:['Save a teammate','Catch a live pop-up that rescues a teammate.',1],
 Team:['Double act','Get two teammates to release a called attack.',2]
};
function install(api){
 const g=api._game(); if(!g||!g.all||!g.balls||g.courtPlus)return;
 const w=()=>!!api.wc().on, active=()=>g.phase==='play'&&!g.paused;
 const opts=Object.assign({film:false,contrast:false,left:false,slow:false,quiet:false,assist:true,adaptive:true,scale:1},read('options',{}));
 const career=read('career',{matches:0,wins:0,catches:0,gg:0,history:[],badges:{}});
 const hook=(name,fn)=>{const old=g[name].bind(g);g[name]=(...args)=>fn(old,...args)};
 const create=(name,cls,parent)=>{const el=document.createElement(name);el.className=cls;parent.appendChild(el);return el};
 const sheet=create('style','',g.root);
 sheet.textContent=`
 .br-bar,.br-panel,.br-note,.br-hud{font:600 14px/1.38 system-ui,sans-serif;color:white;text-align:left;letter-spacing:normal;text-transform:none}
 .br-bar,.br-note,.br-hud,.br-ink{position:absolute;z-index:310;pointer-events:none}
 .br-bar{display:flex;gap:4px;right:max(10px,env(safe-area-inset-right));top:calc(12% + 10px);flex-direction:column;align-items:end}
 .br-left .br-bar{right:auto;left:max(10px,env(safe-area-inset-left));align-items:start}
 .br-bar button,.br-panel button,.br-panel select{cursor:pointer;font:bold 13px system-ui;background:#171c32;color:#fff;min-height:39px;border:1px solid #526083;border-radius:9px;padding:8px 12px;pointer-events:auto;touch-action:manipulation}
 .br-bar button{font-size:11px;padding:6px 9px;min-width:46px;opacity:.91}
 .br-bar button:first-child,.br-panel .hot,.br-panel button:hover{background:#ffda59;color:#101632;border-color:#ffda59}
 .br-panel button:focus-visible,.br-bar button:focus-visible{outline:3px solid #74eef3}
 .br-panel{position:absolute;inset:0;z-index:550;background:#06091eea;overflow:auto;padding:clamp(12px,4vw,42px);overscroll-behavior:contain;touch-action:pan-y;box-sizing:border-box}
 .br-panel article{max-width:810px;margin:auto;padding-bottom:50px}
 .br-panel h2{font:bold italic clamp(23px,5vw,43px)/1 system-ui;margin:12px 0;color:white}
 .br-panel h3{color:#ffda59;font:800 14px system-ui;letter-spacing:.08em;margin:20px 0 8px}
 .br-panel p{color:#d1d9ee;margin:8px 0 13px}
 .br-panel nav{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0}
 .br-panel section{border:1px solid #36415d;border-radius:13px;padding:14px;background:#111831;margin:10px 0}
 .br-panel canvas{display:block;max-width:100%;max-height:52vh;margin:auto;aspect-ratio:auto}
 .br-panel textarea{width:98%;background:#070c20;color:white;user-select:text;touch-action:auto}
 .br-panel table{border-collapse:collapse;width:100%;font-size:12px}.br-panel td,.br-panel th{padding:5px;border-bottom:1px solid #303852}
 .br-panel label{display:inline-flex;align-items:center;gap:6px;padding:9px}
 .br-note,.br-hud{max-width:70%;left:50%;transform:translateX(-50%);background:#07102bf2;padding:5px 12px;border-radius:8px;text-align:center;font-size:12px}
 .br-note{top:22%;border-bottom:3px solid #ffda59}.br-hud{bottom:max(8px,env(safe-area-inset-bottom));color:#fff}
 .br-ink{inset:0;width:100%;height:100%;z-index:100}
 .br-panel[hidden],.br-bar [hidden],.br-hud:empty,.br-note:empty{display:none!important}
 .br-big .fbg-tbtns .fbg-tb{scale:1.1}
 @media(max-height:480px){.br-bar{flex-direction:row;top:15%}.br-bar button{min-height:32px}.br-hud{font-size:10px;max-width:42%}}
 `;
 const layer=create('canvas','br-ink',g.$.stage||g.root),ctx=layer.getContext('2d');
 const bar=create('div','br-bar',g.root),hud=create('div','br-hud',g.root),note=create('div','br-note',g.root);
 note.setAttribute('role','status');
 const panel=create('div','br-panel',g.root);panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Captain’s Court');
 const btn=(parent,label,action,hot=false)=>{const el=create('button',hot?'hot':'',parent);el.type='button';el.textContent=label;el.onclick=e=>{e.preventDefault();e.stopPropagation();el.blur();action()};return el};
 const txt=(el,s)=>{if(el.textContent!==s)el.textContent=s};
 const title=(parent,tag,s)=>{const el=create(tag,'',parent);txt(el,s);return el};
 const apply=()=>{g.root.classList.toggle('br-left',opts.left);g.root.classList.toggle('br-big',opts.scale>1);g.rm=originalRM||opts.quiet};
 const originalRM=g.rm;apply();
 let ring=[],best=null,lock=null,low=false,until=0,clutch=0,stress=0,drill=null,drillN=0,drillActor=null;
 let serial=0,gg=false,miss=0,caught=0,thrown=0,focus=0,lastKey='',profile=0,plays=0,pace=0,peer=null,guest=null,remote=null,prevPad=[],highlightTimer,rec=null;
 const online=()=>peer?.readyState==='open';
 const say=(s,d=110)=>{txt(note,s);until=g.frame+d};
 const rivals=()=>g.inPlayers(1).filter(a=>!a.oob);
 function select(a){
   lock=a||null;
   if(g.user&&['windup','pwind'].includes(g.user.state)&&!g.user.passing)g.user.throwTarget=lock||g.pickTarget(g.user,null);
   say(lock?'Target  •  '+lock.name+'  #'+lock.num:'Assisted targeting',65)
 }
 function cycle(dir=1){let a=rivals().sort((x,y)=>x.z-y.z);if(a.length)select(a[(a.indexOf(lock)+(lock?dir:0)+a.length+(lock?0:1))%a.length])}
 function height(){low=!low;say(low?'Low throw  •  shins':'Standard throw  •  hips',70)}
 function progress(key,n=1){
   if(key!==drill)return;drillN+=n;
   if(drillN>=drills[key][2]){
     career.badges[key]=true;save('career',career);say('NINA   /   '+drills[key][0]+' complete!  ✓',165);drill=null
   }
 }
 function order(kind){
   const a=g.user;if(!a||a.role!=='in'||g.phase!=='play')return say('Call a play while on court.');
   const friends=g.inPlayers(0).filter(f=>f!==a&&f!==guest&&f.held?.cleared&&!f.locked());
   const foes=rivals(),t=lock||g.pickTarget(a,null);
   if(kind==='Cover'){g.tac2DoCall(0,'cover',a);return}
   if(g.ftueOn())return say('Finish training before calling attacks.');
   if(!t||friends.length<(kind==='Focus'?1:2))return say('Need '+(kind==='Focus'?'one':'two')+' ready teammates with cleared balls.');
   if(kind==='Wide X'&&foes.length<2)return say('Wide X needs two opponents.');
   const id=++serial;
   friends.sort((a,b)=>a.z-b.z); foes.sort((a,b)=>a.z-b.z);
   [friends[0],friends.at(-1)].slice(0,Math.min(2,friends.length)).forEach((f,i)=>{
     const target=kind==='Wide X'?(i?foes[0]:foes.at(-1)):t;
     f.brPlan={id,kind,target,side:i?1:-1,ball:f.held,at:g.frame+24+(kind==='Follow'?36*i:0)};
     g.pop(f,i&&kind==='Follow'?'I FOLLOW!':'READY!','small gold');
   });say(kind+'  /  '+(kind==='Wide X'?'Cross lanes':t.name))
 }
 let shot=null,shotAt=-1;
 const reset=()=>{
   shot=null;shotAt=-1;
   ring=[];best=lock=null;clutch=stress=miss=caught=thrown=focus=plays=drillN=0;gg=false;lastKey='';drillActor=null;
   profile=Array.from(g.opp?.id||'glitches').reduce((n,c)=>(n*31+c.charCodeAt(0))%8,0);
   guest=null;for(const a of g.all){delete a.brPlan;delete a.brRelease;delete a.brImpact;delete a.brBait}
   for(const b of g.balls){delete b.brShot;delete b.brHit}
   txt(note,'');txt(hud,'')
 };
 hook('resetMatch',old=>{const v=old();reset();return v});reset();
 hook('pickTarget',(old,a,it)=>a===g.user&&!g.ftueOn()&&lock&&rivals().includes(lock)?lock:old(a,it));
 const human=a=>a===g.user||a===guest;
 const boss=a=>!w()&&!g.ftueOn()&&a.team===1&&a.boss;
 hook('beginThrow',(old,a,it)=>{
   if(boss(a)&&!it.pass&&!a.syncTarget&&profile===4&&g.user?.role==='in')a.syncTarget=g.user;
   const r=old(a,it);
   if(a===g.user&&!g.ftueOn()&&!it.pass&&lock&&rivals().includes(lock))a.throwTarget=lock;
   return r
 });
 const sequences=new Map();
 // Evaluate AI reads only after the final flight vector is known.
 let defer=null;
 hook('noticeThrow',(old,b)=>{if(defer?.ball===b)defer.notice=()=>old(b);else return old(b)});
 function withTrajectory(old,a,b,adjust){
   const before=defer,task=defer={ball:b};
   try{const result=old(a);adjust();task.notice?.();return result}finally{defer=before}
 }
 hook('release',(old,a)=>{
   const b=a.held,p=a.brRelease;a.brRelease=null;
   return withTrajectory(old,a,b,()=>{
   if(!b)return;
   b.brShot=null;
   if(b.state!=='flight'||b.type==='pass')return;
   if(a===g.user){
     thrown++;focus=b.target?.key===lastKey?focus+1:1;lastKey=b.target?.key;
     if(lock===b.target&&lock)b.brShot=lock;
   }
   if(p&&p.ball===b&&b.target===p.target){
     if(sequences.has(p.id)){progress('Team');sequences.delete(p.id)}else sequences.set(p.id,g.frame);
     if(sequences.size>10)sequences.delete(sequences.keys().next().value)
   }
   if(!g.ftueOn()&&!b.forceHead&&b.target&&['normal','dash','jump'].includes(b.type)){
     const t=b.target,sp=Math.hypot(b.vx,b.vz)||1,eta=Math.max(.05,Math.hypot(t.x-b.x,t.z-b.z)/sp);
     const speed=boss(a)&&(profile===0||profile===6&&g.liveCount(1)<=2)?1.09:1;
     if(speed!==1||a===g.user&&(low||lock)||p?.kind==='Small X'){
       const time=eta/speed,lead=lock&&a===g.user ? .85 : .6;
       b.vx=(t.x-b.x)/time+lead*t.vx;b.vz=(t.z-b.z+(p?.kind==='Small X'?p.side*.29:0))/time+lead*t.vz;
       b.vh=(((a===g.user&&low) ? .39 : .89)*t.scale-b.h)/time+.5*b.grav*time;
     }
   }
   })
 });
 hook('aiIntent',(old,a)=>{
   if(a===guest&&online()&&remote&&performance.now()-remote.time<360){
     const it={...remote.it};for(const k of ['throw','catch','jump','fake','pass'])remote.it[k]=false;return it
   }
   const it={...old(a)},p=a.brPlan;
   if(p){
     if(a.role!=='in'||p.ball!==a.held||p.target.role!=='in'||g.frame>p.at+24||a.ai.react?.B?.state==='flight'){a.brPlan=null}
     else{
       it.pass=it.fake=it.throw=false;
       if(g.frame>=p.at&&!a.locked()){a.brRelease=p;a.syncTarget=p.target;a.brPlan=null;it.throw=true}
     }
   }
   if(a.role!=='in'||g.ftueOn()||w()||online())return it;
   if(a.team===0&&a!==g.user&&a.held&&!p&&!a.ai.react&&g.user?.role==='in'&&!g.user.held&&g.frame%90===0){
     const danger=g.balls.some(b=>b.state==='flight'&&b.target===g.user);
     if(danger&&!g.tac2State().cover)g.tac2DoCall(0,'cover',g.user)
   }
   if(a.team===1&&opts.adaptive&&focus>=3&&a.key===lastKey&&!a.held&&!a.ai.react&&!a.locked()&&Math.abs(a.z)<3.7){
      it.mz=Math.sin(g.frame/24)>.0 ? .65 : -.65
   }
   if(boss(a)){
     if(it.throw&&a.held&&!a.syncTarget&&!a.locked()){
       if((profile===1||profile===7&&caught>miss)&&g.frame-(a.brBait||-500)>180){it.throw=false;it.fake=true;a.brBait=g.frame}
       if(profile===5&&a.h===0&&g.frame-(a.brBait||-500)>130){it.throw=false;it.jump=true;a.brBait=g.frame}
     }
     if(profile===3&&!a.held&&!a.ai.react&&Math.abs(a.z)<4)it.mz=Math.sin(g.frame/18);
     if(profile===2&&!a.held&&a.ai.react?.aware&&a.ai.react.B?.state==='flight'){
       const b=a.ai.react.B;if(Math.hypot(a.x-b.x,a.z-b.z)<1.45)it.catch=true
     }
   }
   return it
 });
// Body mechanics sit upstream of the game's pose blending and hit detection.
 hook('blend',(old,a,k)=>{
   const p=a.tgt;
   if(p&&!g.rm){
     const impact=Math.max(0,1-(g.frame-(a.brImpact??-99))/14);
     if(a.state==='windup'||a.state==='pwind'){
       const weight=Math.min(1,a.st/6);p.hipY-=.045*weight;p.kn[1]+=.18*weight;p.twist-=.14*weight
     }else if(a.state==='release'||a.state==='prel'){
       const drive=Math.sin(Math.min(1,(a.st+1)/7)*Math.PI);
       p.hp[1]+=.29*drive;p.kn[0]+=.26*drive;p.lean+=.19*drive;p.side+=.09*drive
     }else if(a.state==='run'||a.state==='walk'){
       const turn=limit((a.vz-(a.brVz||0))*.08,-.18,.18);
       p.side+=turn;p.lean+=Math.min(.15,Math.abs(a.vx)*.018);a.brVz=a.vz
     }
     if(impact&&['block','catch','bobble'].includes(a.state)){
       p.lean-=.32*impact;p.hipY-=.12*impact;p.kn[0]+=.3*impact;p.kn[1]+=.22*impact;p.el[0]-=.24*impact;p.el[1]-=.24*impact
     }
     if(g.phase==='handshake'&&a.greetT>0){p.lean+=.18*Math.sin(Math.PI*a.greetT/(w()?22:14));if(gg){p.sh[2]-=.3;p.el[1]-=.3}}
   }return old(a,k)
 });
 const recoil=(f,b)=>{f.brImpact=b.brHit=g.frame};
 hook('block',(old,f,b,timed)=>{
   const sideways=human(f)&&timed?limit(f.vz/5,-1,1):0;
   return withTrajectory(()=>old(f,b,timed),f,b,()=>{recoil(f,b);
   if(sideways){
     const speed=Math.hypot(b.vx,b.vz),theta=Math.atan2(b.vz,Math.abs(b.vx));
     const angle=limit(theta*.65+sideways*.55,-1.25,1.25);
     b.vx=Math.sign(b.vx||-f.side)*speed*Math.cos(angle);b.vz=speed*Math.sin(angle);

   }
   if(f===g.user){say(timed?'TIMED BLOCK  /  Ball still live':'Deflected  /  Track the rebound',63);g.haptic(18);mark('Block',f,2)}
   })
 });
 hook('doCatch',(old,f,b,clean)=>{
   const mine=f===g.user&&b.thrower?.team===1,perfect=mine&&clean&&f.state==='catchready'&&g.wf-f.catchF<=3;
   const v=old(f,b,clean);recoil(f,b);
   if(mine){caught++;if(perfect){say('PERFECT  /  Quick release ready',65);f.catchCool=0;mark('Perfect catch',f,7)}progress('Hands')}
   return v
 });
 hook('applyHit',(old,f,b)=>{
   const us=f===g.user,hit=b.brShot===f&&b.byUser;
   const v=old(f,b);recoil(f,b);
   if(hit)progress('Aim');
   if(us){miss++;if(!f.pendingOut)say(f.held?'Block missed  /  Face the throw':'Watch the release, then tap catch',75)}
   return v
 });
 hook('mev',(old,kind,a,x)=>{
    const e=old(kind,a,x);
    if(e&&a){mark(({save:'Rescue',double:'Double out',catch:'Catch',out:'Out'})[kind]||kind,a,({save:10,double:9,catch:5,out:3})[kind]||1);
      if(kind==='save'&&x?.you)progress('Cover')
    }return e
 });
 hook('placeBallMesh',(old,b)=>{
   const v=old(b),m=b.mesh;
   if(m&&!g.rm&&b.state==='flight'){
     m.rotation.z=(b.age||0)*.17*Math.sign(b.vx);
     m.rotation.x=(b.age||0)*.08;
   }
   if(m){
     if(!g.rm&&g.frame-b.brHit<5){const s=(5-g.frame+b.brHit)*.032;m.scale.x*=1-s;m.scale.y*=1+s}
   }return v
 });
 function salute(){
   if(gg||g.phase!=='handshake')return;gg=true;career.gg++;save('career',career);
   say('GOOD GAME  /  Both teams salute',120);
   for(const a of g.all)if(a.active)a.greetT=14;
   g.crowdReact('plus')
 }
 hook('endMatch',(old,result)=>{
   if(g.over)return old(result);
   const line=(result.win?'W':'L')+'  ·  '+g.opp.name+'  '+g.points.join('–');
   const v=old(result);
   career.matches++;career.wins+=+!!result.win;career.catches+=caught;
   career.history.unshift(line);career.history.length=Math.min(10,career.history.length);
   save('career',career);say('Press J or tap GG to salute the other team',160);return v
 });
 // A short, bounded replay of real positions. No game state rewinds.
 hook('renderFrame',old=>{
   const r=old();
   if(active()&&opts.film&&!online()&&(shotAt>g.frame||g.frame-shotAt>=6||!shot)){
     const src=g.$.canvas,cv=document.createElement('canvas'),ratio=Math.min(1,400/Math.max(src.width,src.height));
     cv.width=Math.max(1,Math.round(src.width*ratio));cv.height=Math.max(1,Math.round(src.height*ratio));
     cv.getContext('2d').drawImage(src,0,0,cv.width,cv.height);
     const ball=g.balls.find(b=>b.state==='flight')||g.user;
     const center=ball?g.toScreen(ball.x,ball.h,ball.z):{x:g.W/2,y:g.H/2};
     shot={cv,x:limit(center.x/g.W,0,1),y:limit(center.y/g.H,0,1)};shotAt=g.frame
   }
   return r
 });
 function frame(){
   return {p:g.all.filter(a=>a.active&&a.role==='in').map(a=>[a.x,a.z,a.team,String(a.num),a===g.user,a===guest,!!a.held]),
     b:g.balls.filter(b=>b.state==='flight'||b.state==='loose').map(b=>[b.x,b.z,b.h,b.state==='flight']),
     pts:g.points.join(' – '),op:g.opp.name,city:w()?'BANGKOK':'SIN CITY'}
 }
 function mark(label,a,value){
   const score=value+(a===g.user?1:0)+(clutch?3:0);
   if(best&&score<best.score)return;
   best={score,label:label+'   /   '+a.name,frames:ring.slice(-112),until:g.frame+45};
 }
 function paint(canvas,s,label,trace=[],zoom=false){
   if(!s)return;const c=canvas.getContext('2d'),W=canvas.width,H=canvas.height;
   c.save();c.fillStyle='#080f24';c.fillRect(0,0,W,H);
   const wide=W>H,unit=Math.min(W/21,H/14.4),{HX,HZ}=api.court;
   c.translate(W/2,H/2);
   const target=s.b.find(b=>b[3]);
   if(zoom&&target){c.scale(1.38,1.38);c.translate(-target[0]*unit*.32,-target[1]*unit*.3)}
   c.scale(unit,unit);c.fillStyle='#21396b';c.fillRect(-HX,-HZ,HX*2,HZ*2);
   c.fillStyle='#392957';c.fillRect(0,-HZ,HX,HZ*2);
   c.lineWidth=.055;c.strokeStyle='#a3c5df';c.strokeRect(-HX,-HZ,HX*2,HZ*2);
   for(const x of [-api.court.ATK,0,api.court.ATK]){c.beginPath();c.moveTo(x,-HZ);c.lineTo(x,HZ);c.stroke()}
   const dot=(x,y,r,color)=>{c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=color;c.fill()};
   trace.forEach((f,i)=>f.b.forEach(([x,y,h,live])=>{if(live)dot(x,y,.045+i*.009,'#ffe07799')}));
   for(const [x,y,team,num,user,visitor,ball] of s.p){
     if(user||visitor)dot(x,y,.51,visitor?'#ffda59':'white');
     dot(x,y,.4,team?'#ff708b':'#61ede0');c.fillStyle='#0c1425';c.font='bold .38px sans-serif';c.textAlign='center';c.fillText(num,x,y+.13);
     if(ball)dot(x+.34,y-.3,.14,'#ffda59')
   }
   s.b.forEach(([x,z,h,live])=>{dot(x,z,.2,'#0e1029');dot(x,z-.1*h,.16,live?'#ffe168':'#b6bed4')});
   c.restore();c.fillStyle='#080f24';c.fillRect(0,0,W,H*.1);c.fillRect(0,H*.9,W,H*.1);
   c.font='bold '+Math.round(Math.min(W/29,H/20))+'px system-ui';c.fillStyle='#ffda59';c.textAlign='center';
   c.fillText('BOSS RUSH   /   '+s.city+'     '+s.pts,W*.5,H*.07,W*.94);
   c.fillStyle='#fff';c.fillText(label+'   ·   vs '+s.op,W*.5,H*.965,W*.92)
 }
 function replay(parent){
   const clip=best?.frames.length?best.frames:ring,label=best?.frames.length?best.label:'Last possession';
   if(!clip.length){title(parent,'p','Play a rally to record a clip.');return}
   const cv=create('canvas','',parent);cv.width=960;cv.height=540;
   let film=clip.some(f=>f.shot);
   function draw(i){
     const f=clip[i];paint(cv,f,label,clip.slice(Math.max(0,i-9),i),zoom);
     if(!film||!f.shot)return;
     const {cv:source,x,y}=f.shot,c=cv.getContext('2d'),W=cv.width,H=cv.height*.8;
     const scale=(zoom?1.45:1)*Math.min(W/source.width,H/source.height);
     const dw=source.width*scale,dh=source.height*scale;
     c.save();c.translate(0,cv.height*.1);c.beginPath();c.rect(0,0,W,H);c.clip();
     c.fillStyle='#101933';c.fillRect(0,0,W,H);
     c.drawImage(source,dw>W?limit(W/2-dw*x,W-dw,0):(W-dw)/2,dh>H?limit(H/2-dh*y,H-dh,0):(H-dh)/2,dw,dh);c.restore()
   }
   let zoom=false,playing=true,i=0;
   const nav=create('nav','',parent);
   if(film)btn(nav,'3D / tactical',()=>{film=!film;draw(i)});
   btn(nav,'Pause / play',()=>playing=!playing);
   btn(nav,'Close / wide',()=>{zoom=!zoom;draw(i)});
   btn(nav,'Portrait / wide',()=>{if(!rec){[cv.width,cv.height]=[cv.height,cv.width];draw(i)}});
   const seek=create('input','',parent);seek.type='range';seek.min=0;seek.max=clip.length-1;seek.style.width='100%';seek.setAttribute('aria-label','Replay position');seek.oninput=()=>{playing=false;i=+seek.value;draw(i)};
   const info=title(parent,'p','Half-speed replay  ·  '+label);
   draw(0);highlightTimer=setInterval(()=>{if(playing){i=(i+1)%clip.length;seek.value=i;draw(i)}},100);
   if(cv.captureStream&&global.MediaRecorder)btn(nav,'Save clip',()=>{
     if(rec)return;
     const stream=cv.captureStream(25),chunks=[];
     try{rec=new MediaRecorder(stream)}catch{stream.getTracks().forEach(t=>t.stop());txt(info,'Video recording unavailable');return}
     const r=rec;r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
     r.onstop=()=>{stream.getTracks().forEach(t=>t.stop());rec=null;if(!chunks.length)return;
       const url=URL.createObjectURL(new Blob(chunks,{type:r.mimeType})),a=document.createElement('a');a.href=url;a.download='Boss-Rush.'+(r.mimeType.includes('mp4')?'mp4':'webm');a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);txt(info,'Clip ready')};
     i=0;playing=true;draw(0);r.start();txt(info,'Recording tactical replay…');setTimeout(()=>{if(r.state==='recording')r.stop()},clip.length*100)
   },true);
   btn(nav,'Save still',()=>{const a=document.createElement('a');a.href=cv.toDataURL();a.download='Boss-Rush.png';a.click()})
 }
// Direct peer mode. No relay, matchmaking service, microphone or camera.
 let pc=null,isHost=false,pump=null,latest=null,guestKeys={},status='Offline',guestCanvas=null;
 function disconnect(){
   clearInterval(pump);const prior=pc;pc=null;peer=null;guest=remote=latest=null;guestKeys={};prior?.close();status='Offline'
 }
 function channel(ch){
   peer=ch;
   ch.onopen=()=>{status='Connected';if(isHost)closePanel();else openPanel('Private')};
   ch.onclose=()=>{if(ch===peer){disconnect();say('Guest left  /  CPU resumed');if(!panel.hidden)openPanel('Private')}};
   ch.onmessage=e=>{
     if(ch!==peer||typeof e.data!=='string'||e.data.length>8000)return;
     try{
       const x=JSON.parse(e.data);
       if(isHost){
         if(!Array.isArray(x)||x.length!==10)return;
         const k=x.map(Boolean),last=remote?.k||[],it={mx:+k[1]-k[0],mz:+k[3]-k[2],holdRun:k[0]||k[1],dash:0,catchHeld:k[5]};
         ['throw','catch','jump','pass','fake'].forEach((name,i)=>it[name]=!!remote?.it[name]||k[i+4]&&!last[i+4]);
         if(k[9]&&!last[9]){const a=g.inPlayers(1);guest=a[(a.indexOf(guest)+1)%a.length]}
         remote={k,it,time:performance.now()}
       }else if(guestCanvas&&Array.isArray(x.p)&&Array.isArray(x.b)){latest=x;paint(guestCanvas,x,'Guest  /  gold ring')}
     }catch{}
   };
   if(!isHost)pump=setInterval(()=>{if(online()&&ch.bufferedAmount<4000)ch.send(JSON.stringify(['a','d','w','s','j','k','l','e','g','q'].map(k=>!!guestKeys[k])))},38)
 }
 function room(p){
   title(p,'h3','PRIVATE MATCH   /   '+status);
   if(online()){
     if(!isHost){guestCanvas=create('canvas','',p);guestCanvas.width=900;guestCanvas.height=510;title(p,'p','Gold ring is you. WASD moves, J throws, K catches, L jumps, E passes, G fakes, Q switches. Host starts the game.')}
     btn(p,'Disconnect',()=>{disconnect();openPanel('Private')});return
   }
   title(p,'p','Experimental two-player Sin City. Use two computers on the same network. The host runs the match and the guest controls a rival on the tactical view. Exchange codes only with someone you trust. Codes include connection details.');
   const box=create('textarea','',p);box.rows=3;box.setAttribute('aria-label','Private connection code');box.placeholder='Paste the other player’s code here';
   const nav=create('nav','',p),msg=title(p,'p','Host creates an invite. Guest pastes it and creates an answer. Host pastes the answer and connects.');
   async function signal(mode){
     try{
       if(mode===2){if(!pc||!isHost)throw Error('Create an invite first');const data=JSON.parse(box.value);if(data.type!=='answer')throw Error('Paste the answer');await pc.setRemoteDescription(data);txt(msg,'Connecting…');return}
       disconnect();isHost=mode===0;
       const conn=pc=new RTCPeerConnection({iceServers:[]});
       conn.onconnectionstatechange=()=>{if(conn===pc&&conn.connectionState==='failed'){disconnect();txt(msg,'Unable to connect. Try the same local network.')}};
       if(isHost)channel(conn.createDataChannel('court'));
       else{conn.ondatachannel=e=>channel(e.channel);const data=JSON.parse(box.value);if(data.type!=='offer')throw Error('Paste a fresh invite');await conn.setRemoteDescription(data)}
       txt(msg,'Preparing code…');await conn.setLocalDescription(isHost?await conn.createOffer():await conn.createAnswer());
       if(conn.iceGatheringState!=='complete')await new Promise(resolve=>{conn.onicegatheringstatechange=()=>{if(conn.iceGatheringState==='complete')resolve()};setTimeout(resolve,4000)});
       if(pc!==conn)return;box.value=JSON.stringify(conn.localDescription);box.select();txt(msg,isHost?'Copy this invite to your guest. Keep this screen open.':'Send this answer to the host and stay here.')
     }catch(e){txt(msg,'Connection failed. '+e.message)}
   }
   ;['Create invite','Create answer','Connect'].forEach((s,i)=>btn(nav,s,()=>signal(i)))
 }
 function clearView(){
   clearInterval(highlightTimer);if(rec?.state==='recording')rec.stop();guestCanvas=null;panel.replaceChildren()
 }
 function closePanel(){
   if(online()&&!isHost)disconnect();
   if(!online()&&pc)disconnect();
   clearView();panel.hidden=true;g.keys={};g.edge={};g.touch.mx=g.touch.mz=0;g.touch.btn={};g.last=performance.now()
 }
 function openPanel(page='Captain'){
   clearView();panel.hidden=false;g.keys={};g.edge={};
   const a=create('article','',panel),top=create('nav','',a);
   const back=btn(top,online()&&!isHost?'Leave match':'Return  ×',closePanel,true);back.focus();
   if(isHost||!online())for(const s of ['Captain','Film','Nina','Career','Access',...(!w()||online()?['Private']:[])])btn(top,s,()=>openPanel(s),s===page);
   title(a,'h2',({Captain:'CAPTAIN’S COURT',Film:'PLAY OF THE MATCH',Nina:'COACH NINA',Career:'YOUR SEASON',Access:'CONTROLS',Private:'PRIVATE COURT'})[page]);
   const card=create('section','',a);
   if(page==='Captain'){
     title(card,'h3',w()?'BANGKOK   /   '+api.wc().fmt.toUpperCase():'SIN CITY   /   '+styles[profile][0].toUpperCase());
     title(card,'p',w()?'Read the opposition. Check their strengths before the next set.':styles[profile][1]+(g.ftueOn()?' Boss modifiers begin after training.':''));
     if(active()){
       title(card,'h3','PICK A TARGET');const choices=create('nav','',card);
       btn(choices,'Auto',()=>{select(null);closePanel()},!lock);
       for(const f of rivals())btn(choices,'#'+f.num+' '+f.name,()=>{select(f);closePanel()},f===lock);
       title(card,'h3','CALL A PLAY');const row=create('nav','',card);
       for(const call of ['Focus','Small X','Wide X','Follow','Cover'])btn(row,call,()=>{closePanel();order(call)});
       title(card,'p','Small X splits one target. Wide X crosses lanes. Follow delays the second throw. Defenders can break off to save themselves.')
     }
     title(card,'p','T cycles targets. Y changes throw height. R reviews the rally. B opens this screen. Move sideways as you block to steer the rebound.');
     for(const [i,team] of g.teams.entries()){
       title(a,'h3',i?g.opp.name:'YOUR LINEUP');
       const table=create('table','',a);
       const row=(cells,tag)=>{const tr=create('tr','',table);cells.forEach(x=>title(tr,tag,x))};
       row(['Player','Arm','Aim','Hands','Feet','Read','Poise'],'th');
       for(const f of team.filter(x=>x.active))row(['#'+f.num+' '+f.name,...['power','acc','catch','foot','aware','comp'].map(k=>f.rt?.[k]!=null?Math.round(f.rt[k]*100):'–')],'td')
     }
   }else if(page==='Film')replay(card);
   else if(page==='Private')room(card);
   else if(page==='Nina'){
     const pick=miss>caught?'Hands':focus>2?'Team':thrown?'Cover':'Aim';
     title(card,'p','You’ve made '+caught+' catches on '+thrown+' throws of your own this match. '+(miss>caught?'Watch the hand, then commit.':focus>2?'Try a second angle against that defender.':'Bring a teammate into the next play.'));
     title(card,'p','Choose a live match challenge. Your target stays active until you finish or switch.'); 
     for(const [key,[label,desc]] of Object.entries(drills)){
       const row=create('section','',card);btn(row,(career.badges[key]?'✓  ':'')+label+(pick===key?'  /  Nina’s pick':''),()=>{drill=key;drillN=0;drillActor=g.user;closePanel();say(desc,155)},key===drill);
       title(row,'p',desc)
     }if(drill)btn(card,'End challenge',()=>{drill=null;closePanel()})
   }else if(page==='Career'){
     const tiers=['Rookie','Starter','Captain','All-Star','Legend'],level=Math.min(4,Math.floor(career.wins/3));
     title(card,'h3',tiers[level].toUpperCase()+'   /   '+career.wins+' WINS   ·   '+career.matches+' MATCHES');
     title(card,'p',career.catches+' individual catches   ·   '+career.gg+' salutes   ·   '+Object.keys(career.badges).length+' training badges');
     title(card,'p',level===4?'Top tier reached.':((level+1)*3-career.wins)+' wins until '+tiers[level+1]+'. Progress is local to this browser.');
     career.history.forEach(s=>title(card,'p',s));
   }else{
     if(desktop)settings(card);
     for(const [key,label] of Object.entries({film:'Record 3D replay frames (uses extra memory)',contrast:'Outline balls and mark teams by shape',quiet:'Reduce movement',left:'Captain controls on left',slow:'75% speed in solo play',assist:'Show incoming ball warning',adaptive:'Rivals learn repeat targets in Sin City',scale:'Larger action buttons'})){
       const l=create('label','',card),cb=create('input','',l);cb.type='checkbox';cb.checked=key==='scale'?opts.scale>1:opts[key];l.append(label);
       cb.onchange=()=>{opts[key]=key==='scale'?(cb.checked?1.1:1):cb.checked;apply();resolution();save('options',opts)}
     }
     title(card,'p','Gamepad   /   Left stick moves. A throws, B catches, X passes, Y jumps. LB switches, RB fakes, LT selects the next rival, RT changes throw height.');
     title(card,'p','Keyboard   /   WASD to move, J to throw or salute, K to catch, L to jump. Click or tap a rival to lock on. Tap the same player to release.')
   }
   panel.scrollTop=0
 }
 const menu=btn(bar,'CAPTAIN',()=>openPanel(g.phase==='result'?'Film':'Captain')),target=btn(bar,'AIM',()=>cycle()),level=btn(bar,'HIP',height),ggBtn=btn(bar,'GG',salute);
 target.hidden=level.hidden=ggBtn.hidden=true;
 const keyDown=e=>{
   if(g.dead||e.altKey||e.metaKey||e.ctrlKey)return;
   const k=e.key.toLowerCase();
   if(!panel.hidden){
     if(e.key==='Tab'){const items=[...panel.querySelectorAll('button,input,textarea')];const i=items.indexOf(document.activeElement);e.preventDefault();items[(i+(e.shiftKey?-1:1)+items.length)%items.length]?.focus()}
     e.stopImmediatePropagation();
     if(k==='escape')closePanel();
     if(online()&&!isHost)guestKeys[k]=true;
     return
   }
   if(e.target?.closest?.('input,textarea,select')||e.repeat)return;
   if(g.phase==='handshake'&&(k==='j'||k===' ')){e.preventDefault();e.stopImmediatePropagation();salute();return}
   if(k==='b'||k==='r'||active()&&['t','y'].includes(k)){
     e.preventDefault();e.stopImmediatePropagation();
     if(k==='b'||k==='r')openPanel(k==='r'?'Film':'Captain');else if(k==='y')height();else cycle()
   }
 };
 const keyUp=e=>{guestKeys[e.key.toLowerCase()]=false};
 const resetKeys=()=>guestKeys={};
 const tap=e=>{
   if(!active()||!panel.hidden||e.target.closest('button,.fbg-stickzone,.br-bar,.br-panel'))return;
   const r=g.$.canvas.getBoundingClientRect();if(!r.width||!r.height)return;
   const x=(e.clientX-r.left)*g.W/r.width,y=(e.clientY-r.top)*g.H/r.height;
   let f=null,d=36;
   for(const a of rivals()){const p=g.toScreen(a.x,a.h+1,a.z),dist=Math.hypot(p.x-x,p.y-y);if(dist<d){f=a;d=dist}}
   if(f)select(f===lock?null:f)
 };
 global.addEventListener('keydown',keyDown,true);global.addEventListener('keyup',keyUp,true);global.addEventListener('blur',resetKeys);g.root.addEventListener('pointerdown',tap,true);
 hook('userIntent',old=>{
    const it={...old()};let pad;try{pad=navigator.getGamepads?.()?.[0]}catch{return it}if(!pad||!active())return it;
    const down=pad.buttons.map(b=>b.pressed),edge=i=>down[i]&&!prevPad[i];
    if(Math.hypot(...pad.axes.slice(0,2))>.2){it.mx=pad.axes[0];it.mz=pad.axes[1];it.holdRun=true}
    ;['throw','catch','pass','jump','sw','fake'].forEach((s,i)=>it[s]||=edge(i));
    it.catchHeld||=down[1];if(edge(6))cycle();if(edge(7))height();prevPad=down;return it
 });
 // Desktop LOD. Keep the original vertex attributes (including mutable kit
 // colours). Reduce only indices within each solid-colour limb submesh.
 const desktop=!g.mobile&&!!g.renderer;
 const levels=['Performance','Balanced','High','Ultra'];
 const budgets=[2073600,3686400,8294400,14745600];
 const display={mode:read('pcMode','Auto'),level:2,ms:0,samples:[],good:0,bad:0,cut:0,total:0};
 const actors=new WeakMap();
 if(!levels.includes(display.mode))display.mode='Auto';
 if(display.mode!=='Auto')display.level=levels.indexOf(display.mode);
 function simplify(geo,cell){
   const pos=geo.attributes.position.array,idx=geo.index.array;
   const remap=new Uint32Array(pos.length/3),out=[];
   for(const r of geo.userData.ranges){
     const cells=new Map();
     for(let i=r.start;i<r.start+r.count;i++){
       const x=Math.round(pos[3*i]/cell),y=Math.round(pos[3*i+1]/cell),z=Math.round(pos[3*i+2]/cell);
       const key=x+512*y+262144*z;
       if(!cells.has(key))cells.set(key,i);
       remap[i]=cells.get(key)
     }
   }
   for(let i=0;i<idx.length;i+=3){
     const a=remap[idx[i]],b=remap[idx[i+1]],c=remap[idx[i+2]];
     if(a!==b&&b!==c&&c!==a)out.push(a,b,c)
   }
   if(!out.length||out.length>idx.length*.96)return geo;
   const mesh=new geo.constructor();
   for(const [key,attr] of Object.entries(geo.attributes))mesh.setAttribute(key,attr);
   mesh.setIndex(out);mesh.boundingSphere=geo.boundingSphere;
   geo.addEventListener('dispose',()=>mesh.dispose());
   return mesh
 }
 function lod(){
   let total=0,cut=0,allowance=3;
   for(const a of g.all){
     if(!a.active||!a.root.visible)continue;
     let data=actors.get(a);
     if(!data){
       data={detail:0,parts:[]};actors.set(a,data);
       a.body.traverse(o=>{
         if(o.isMesh&&o.material===a.mats.limb&&o.geometry.userData.ranges&&o.geometry.index){
           data.parts.push({o,shadow:o.castShadow,versions:[o.geometry]})
         }
       });
       for(const map of [a.jerseyTex,a.faceTex])if(map){
         map.anisotropy=Math.min(8,g.renderer.capabilities.getMaxAnisotropy());map.needsUpdate=true
       }
     }
     const top=g.toScreen(a.x,a.h+2*a.scale,a.z),base=g.toScreen(a.x,a.h,a.z);
     const height=Math.hypot(top.x-base.x,top.y-base.y)*g.renderer.getPixelRatio();
     const bias=[1.35,1.1,.84,.6][display.level];
     const protectedActor=a===g.user||a===guest||a===lock||a.held||a.boss||g.phase!=='play'||g.balls.some(b=>b.state==='flight'&&b.target===a);
     const small=90*bias+(data.detail===2?8:-8),medium=164*bias+(data.detail?12:-12);
     data.detail=protectedActor?0:height<small?2:height<medium?1:0;
     for(const {o,shadow,versions} of data.parts){
       const d=data.detail;
       if(!versions[d]&&allowance>0){versions[d]=simplify(versions[0],d===1?.026:.043);allowance--}
       o.geometry=versions[d]||versions[0];o.castShadow=shadow&&(d<2||display.level>=2);
       total+=versions[0].index.count;cut+=versions[0].index.count-o.geometry.index.count
     }
   }
   display.total=total/3;display.cut=cut/3
 }
 function resolution(){
   if(!desktop||!g.W||!g.H)return;
   const i=display.level,R=g.renderer;
   const ratio=Math.min(Math.max(global.devicePixelRatio||1,i===3?1.5:1),Math.sqrt(budgets[i]/(g.W*g.H)),2.5);
   if(Math.abs(ratio-R.getPixelRatio())>.001){R.setPixelRatio(ratio);R.setSize(g.W,g.H,false)}
   g.useBloom=i>=2&&!g.rm;g.useRefl=i>=2;
   if(g.glossMesh)g.glossMesh.visible=g.useRefl;
   g.sizePost()
 }
 function setDetail(i){
   display.level=limit(i,0,3);display.good=display.bad=0;display.samples.length=0;
   g.tier=['low','med','high','high'][display.level];g.qMode=display.mode==='Auto'?'auto':g.tier;g.rs=1;g.applyTier(false)
 }
 if(desktop){
   hook('applyTier',(old,r)=>{old(r);resolution()});
   hook('setQuality',(_old,q)=>{
     display.mode=({auto:'Auto',low:'Performance',med:'Balanced',high:'High',ultra:'Ultra'})[q]||'Auto';
     save('pcMode',display.mode);setDetail(display.mode==='Auto'?2:levels.indexOf(display.mode))
   });
   hook('autoQuality',(old,dt)=>{
     if(!active()||!panel.hidden||!g.visible||document.hidden||dt<=0)return;
     const a=display.samples;a.push(dt*1000);if(a.length<90)return;
     a.sort((x,y)=>x-y);display.ms=a[45];const p90=a[80];a.length=0;
     if(display.mode!=='Auto')return;
     display.bad=display.ms>19||p90>26?display.bad+1:0;
     display.good=display.ms<17.6&&p90<19?display.good+1:0;
     if(display.bad>=2&&display.level>0)setDetail(display.level-1);
     else if(display.good>=6&&display.level<2)setDetail(display.level+1)
   });
   hook('renderFrame',old=>{lod();return old()});
   hook('crowdTick',old=>{if(display.level>1||g.frame%2===0||g.phase!=='play')return old()});
   setDetail(display.level)
 }
 function settings(card){
   title(card,'h3','PC GRAPHICS   /   '+levels[display.level].toUpperCase());
   const nav=create('nav','',card);
   for(const mode of ['Auto',...levels])btn(nav,mode,()=>{
     display.mode=mode;save('pcMode',mode);setDetail(mode==='Auto'?2:levels.indexOf(mode));openPanel('Access')
   },mode===display.mode);
   title(card,'p',g.$.canvas.width+' × '+g.$.canvas.height+'  ·  '+(display.ms?display.ms.toFixed(1)+' ms median':'Measuring in play')+'  ·  '+display.cut.toLocaleString()+' limb triangles saved in the last frame.');
   title(card,'p','Auto targets 60 fps. Ultra supersamples where the display budget allows. The controlled player, ball carriers, bosses and targeted athletes keep full geometry.')
 }
function overlay(){
   const live=active();target.hidden=level.hidden=!live;ggBtn.hidden=g.phase!=='handshake'||gg;
   txt(menu,g.phase==='result'?'FILM + STATS':'CAPTAIN');
   txt(level,low?'LOW':'HIP');txt(target,lock?'#'+lock.num:'AIM');
   if(g.frame>until||g.phase==="title")txt(note,'');
   if(layer.width!==g.W||layer.height!==g.H){layer.width=g.W;layer.height=g.H}
   ctx.clearRect(0,0,layer.width,layer.height);
   if(!live){txt(hud,'');return}
   const point=(o,h)=>{const p=g.toScreen(o.x,h,o.z),box=g.$.canvas;return [p.x+box.offsetLeft,p.y+box.offsetTop]};
   function ringAt(o,h,r,col,square=false){
     const [x,y]=point(o,h);
     ctx.beginPath();if(square)ctx.rect(x-r,y-r,2*r,2*r);else ctx.arc(x,y,r,0,Math.PI*2);
     ctx.lineWidth=5;ctx.strokeStyle='#090d25';ctx.stroke();ctx.lineWidth=2.5;ctx.strokeStyle=col;ctx.stroke()
   }
   if(opts.contrast)for(const a of g.all)if(a.active&&a.role==='in')ringAt(a,.1,7,a.team?'#ff97bb':'#00f5ee',!!a.team);
   if(lock)ringAt(lock,lock.h+(low ? .39 : .9)*lock.scale,14,'#ffda59');
   for(const b of g.balls)if(b.state==='flight'){
     if(opts.contrast)ringAt(b,b.h,9,b.live?'#ffec58':'#fff',!b.live);
     if(opts.assist&&b.team===1&&b.target===g.user&&b.type!=='pass'&&g.user){
       const d=Math.hypot(b.x-g.user.x,b.z-g.user.z),v=Math.hypot(b.vx,b.vz);
       if(d<.65*v)ringAt(b,b.h,10+Math.min(14,d),d<v*.23?'#ffcc4a':'#fff')
     }
   }
   const lines=[];
   if(clutch)lines.push('LAST IN  •  1 v '+g.liveCount(1));
   if(drill)lines.push(drills[drill][0]+'  '+Math.floor(drillN)+' / '+drills[drill][2]);
   if(lock)lines.push(lock.name+' · '+(low?'low':'hip'));
   if(!lines.length&&!g.ftueOn()&&g.W>680)lines.push((w()?'BANGKOK':'SIN CITY')+'    /    '+g.liveCount(0)+' – '+g.liveCount(1)+' IN    •    '+caught+' CAUGHT');
   txt(hud,lines.join('   |   '))
 }
 hook('render',old=>{if(!panel.hidden&&(!online()||!isHost))return;const r=old();overlay();return r});
 hook('tick',old=>{
   if(!panel.hidden&&(!online()||!isHost))return;
   if(active()&&opts.slow&&!online()&&++pace%4===0)return;
   if(w()&&online())disconnect();
   if(active()&&isHost&&online()&&(!guest||guest.role!=='in'||!g.inPlayers(1).includes(guest)))guest=g.inPlayers(1)[0];
   const v=old();
   if(!active())return v;
   if(lock&&!rivals().includes(lock))lock=null;
   if(g.frame%3===0){
     const f=frame();if(opts.film&&!online()&&shot&&shotAt<=g.frame&&g.frame-shotAt<12)f.shot=shot;ring.push(f);if(ring.length>130)ring.shift();
     if(best&&g.frame<=best.until)best.frames.push(f);
     if(online()&&isHost&&peer.bufferedAmount<12000)peer.send(JSON.stringify({...f,shot:undefined}))
   }
   if(drill==='Feet'){
     if(g.user!==drillActor||g.user?.role!=='in'){drillN=0;drillActor=g.user}
     else if(!g.hitstop)progress('Feet',1/60)
   }
   const last=g.liveCount(0)===1&&g.liveCount(1)>0;
   if(last&&!clutch){
     clutch=g.liveCount(1);say('LAST IN  /  One catch can turn it around');g.crowdReact('clutch');
     for(const a of g.teams[0])if(a.role==='outline')a.cheerT=75
   }
   if(!last&&clutch){if(g.liveCount(0)>1){say('BACK IN  /  From 1 v '+clutch);g.crowdReact('tide')}clutch=0}
   if(!g.rm&&g.signs&&g.frame%12===0){
     stress=stress*.85+Math.min(1,(clutch ? .6 : 0)+.16*g.balls.filter(b=>b.state==='flight').length)*.15;
     if(stress>.24){g.exc=Math.max(g.exc,stress);const s=g.signs[Math.floor(g.frame/12)%g.signs.length];if(s)s.wig=stress}
   }
   return v
 });
 hook('destroy',old=>{
   clearView();disconnect();global.removeEventListener('keydown',keyDown,true);global.removeEventListener('keyup',keyUp,true);global.removeEventListener('blur',resetKeys);g.root.removeEventListener('pointerdown',tap,true);return old()
 });
 g.courtPlus={display,open:openPanel,close:closePanel,order,cycle,select,height,career,opts,summary:()=>({lock:lock?.key,frames:ring.length,highlight:best?.label,clutch,caught,profile,drill,drillN})};
}
global.CaptainsCourt=install;
})(window);
