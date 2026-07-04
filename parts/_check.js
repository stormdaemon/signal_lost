
"use strict";
/* ================================================================
   SIGNAL LOST — moteur complet en un fichier
   ================================================================ */
const $=id=>document.getElementById(id);
const clamp=(v,a,b)=>v<a?a:(v>b?b:v);
const lerp=(a,b,t)=>a+(b-a)*t;
const rand=(a,b)=>a+Math.random()*(b-a);
const TAU=Math.PI*2;
const SAVE_KEY="signal_lost_save_v1";
const isTouch=("ontouchstart" in window)||(navigator.maxTouchPoints>0&&matchMedia("(pointer:coarse)").matches);

/* ---------------- état global ---------------- */
function freshState(){
  return {
    mode:"menu", paused:false, overlay:false, ending:0,
    obj:0, exposure:0, freeze:false, checkpoint:[0,44,0],
    inv:{fusible:false,modules:[],carteB:false,carteN:false,outil:false,notes:[]},
    flags:{sasOpen:false,inside:false,genOn:false,code:false,comm:false,aligned:false,secret:false},
    digits:[false,false,false,false],
    slots:[null,null,null],
    rings:[150,40,260], ringT:[40,160,300],
    taken:{}, doors:{},
    lamp:true, crouch:false, runHold:false, audio:true
  };
}
let G=freshState();

/* ---------------- audio — synthèse Web Audio ---------------- */
const Snd={
  ctx:null,master:null,noiseBuf:null,
  hum:null,humG:null,wind:null,windG:null,windF:null,rum:null,rumG:null,rumF:null,
  ready:false,
  init(){
    if(this.ready)return;
    try{
      const C=new (window.AudioContext||window.webkitAudioContext)();
      this.ctx=C;
      this.master=C.createGain();this.master.gain.value=G.audio?0.9:0;this.master.connect(C.destination);
      const len=C.sampleRate*2, buf=C.createBuffer(1,len,C.sampleRate), d=buf.getChannelData(0);
      for(let i=0;i<len;i++)d[i]=Math.random()*2-1;
      this.noiseBuf=buf;
      // bourdonnement électrique
      this.hum=C.createOscillator();this.hum.type="sawtooth";this.hum.frequency.value=50;
      const hf=C.createBiquadFilter();hf.type="lowpass";hf.frequency.value=140;
      this.humG=C.createGain();this.humG.gain.value=0.012;
      this.hum.connect(hf);hf.connect(this.humG);this.humG.connect(this.master);this.hum.start();
      // vent extérieur
      this.wind=C.createBufferSource();this.wind.buffer=buf;this.wind.loop=true;
      this.windF=C.createBiquadFilter();this.windF.type="bandpass";this.windF.frequency.value=420;this.windF.Q.value=0.6;
      this.windG=C.createGain();this.windG.gain.value=0;
      this.wind.connect(this.windF);this.windF.connect(this.windG);this.windG.connect(this.master);this.wind.start();
      // grondement de l'Écho
      this.rum=C.createBufferSource();this.rum.buffer=buf;this.rum.loop=true;this.rum.playbackRate.value=0.18;
      this.rumF=C.createBiquadFilter();this.rumF.type="lowpass";this.rumF.frequency.value=90;
      this.rumG=C.createGain();this.rumG.gain.value=0;
      this.rum.connect(this.rumF);this.rumF.connect(this.rumG);this.rumG.connect(this.master);this.rum.start();
      this.ready=true;
    }catch(e){/* audio indisponible : le jeu reste jouable */}
  },
  setMute(){if(this.master)this.master.gain.value=G.audio?0.9:0;},
  beep(f,dur,type,vol,when){
    if(!this.ready||!G.audio)return;
    const C=this.ctx,t=C.currentTime+(when||0);
    const o=C.createOscillator(),g=C.createGain();
    o.type=type||"square";o.frequency.value=f;
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(vol||0.08,t+0.01);
    g.gain.exponentialRampToValueAtTime(0.0001,t+(dur||0.12));
    o.connect(g);g.connect(this.master);o.start(t);o.stop(t+(dur||0.12)+0.05);
  },
  noise(dur,freq,vol,when){
    if(!this.ready||!G.audio)return;
    const C=this.ctx,t=C.currentTime+(when||0);
    const s=C.createBufferSource();s.buffer=this.noiseBuf;
    const f=C.createBiquadFilter();f.type="bandpass";f.frequency.value=freq;f.Q.value=1.4;
    const g=C.createGain();
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(vol||0.1,t+0.03);
    g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    s.connect(f);f.connect(g);g.connect(this.master);s.start(t);s.stop(t+dur+0.05);
  },
  chime(){this.beep(660,0.1,"sine",0.07);this.beep(990,0.16,"sine",0.07,0.11);},
  confirm(){this.beep(520,0.08,"square",0.05);this.beep(780,0.1,"square",0.05,0.09);},
  error(){this.beep(140,0.22,"sawtooth",0.09);},
  click(){this.beep(900,0.04,"square",0.035);},
  pickup(){this.beep(440,0.07,"triangle",0.07);this.beep(880,0.09,"triangle",0.06,0.08);},
  door(){this.noise(0.7,300,0.14);this.beep(70,0.5,"sine",0.06);},
  spark(){this.noise(0.25,2600,0.16);this.beep(110,0.2,"sawtooth",0.08);},
  alarmFar(){this.beep(310,0.5,"sine",0.025);this.beep(310,0.5,"sine",0.02,0.9);},
  whisper(){this.noise(1.4,800,0.05);this.noise(1.1,500,0.05,0.5);},
  bigPower(){this.beep(50,1.6,"sine",0.16);this.noise(1.4,200,0.12);this.beep(100,1.2,"sine",0.1,0.4);this.chime();},
  setAmb(outside,echoProx){
    if(!this.ready)return;
    const t=this.ctx.currentTime;
    this.windG.gain.linearRampToValueAtTime(outside?0.16:0.018,t+0.8);
    this.rumG.gain.linearRampToValueAtTime(echoProx*0.3,t+0.4);
    this.rumF.frequency.linearRampToValueAtTime(60+echoProx*120,t+0.4);
    this.humG.gain.linearRampToValueAtTime(outside?0.003:(G.flags.genOn?0.018:0.01),t+0.8);
  }
};
window.addEventListener("pointerdown",()=>{Snd.init();if(Snd.ctx&&Snd.ctx.state==="suspended")Snd.ctx.resume();},{passive:true});
window.addEventListener("keydown",()=>{Snd.init();if(Snd.ctx&&Snd.ctx.state==="suspended")Snd.ctx.resume();});

/* ================================================================
   RENDU 3D
   ================================================================ */
let renderer,scene,camera,yawObj,pitchObj,lampSpot,clock,world;
let colliders=[],INTER=[],doorsL=[],lampsL=[],ANIM=[],snowSys=[],ringMeshes=[],coneL=[];
let WEBGL_OK=true;

function initGL(){
  try{
    if(!window.THREE)throw new Error("THREE absent");
    renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:"high-performance"});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.6));
    renderer.setSize(innerWidth,innerHeight);
    renderer.outputEncoding=THREE.sRGBEncoding;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure=1.1;
    $("stage").appendChild(renderer.domElement);
    scene=new THREE.Scene();
    scene.background=new THREE.Color(0x010309);
    scene.fog=new THREE.Fog(0x04070e,8,85);
    camera=new THREE.PerspectiveCamera(72,innerWidth/innerHeight,0.1,700);
    pitchObj=new THREE.Object3D();pitchObj.add(camera);
    yawObj=new THREE.Object3D();yawObj.add(pitchObj);scene.add(yawObj);
    lampSpot=new THREE.SpotLight(0xd8ecff,1.6,20,0.5,0.5,1.3);
    lampSpot.position.set(0.18,-0.12,0.05);
    camera.add(lampSpot);
    lampSpot.target.position.set(0,-0.18,-4);
    camera.add(lampSpot.target);
    clock=new THREE.Clock();
    window.addEventListener("resize",()=>{
      camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
      renderer.setSize(innerWidth,innerHeight);
    });
  }catch(e){
    WEBGL_OK=false;
    $("ui-menu").classList.remove("show");
    $("ui-nogl").classList.add("show");
  }
}

/* ================================================================
   TEXTURES PROCÉDURALES (canvas)
   ================================================================ */
function cnv(w,h){const c=document.createElement("canvas");c.width=w;c.height=h;return c;}
function mkTex(c,rx,ry){
  const t=new THREE.CanvasTexture(c);
  t.wrapS=t.wrapT=THREE.RepeatWrapping;
  if(rx)t.repeat.set(rx,ry||rx);
  t.encoding=THREE.sRGBEncoding;
  t.anisotropy=4;
  return t;
}
function noiseOn(x,n,alpha){
  const g=x.getContext("2d"),w=x.width,h=x.height;
  for(let i=0;i<n;i++){
    const v=Math.random()*255|0;
    g.fillStyle="rgba("+v+","+v+","+(v+10)+","+alpha+")";
    g.fillRect(Math.random()*w,Math.random()*h,1+Math.random()*2,1+Math.random()*2);
  }
}
function texPanel(){
  const c=cnv(256,256),g=c.getContext("2d");
  g.fillStyle="#2a3340";g.fillRect(0,0,256,256);
  const gr2=g.createLinearGradient(0,0,256,256);
  gr2.addColorStop(0,"rgba(70,90,115,.35)");gr2.addColorStop(.5,"rgba(20,26,36,.0)");gr2.addColorStop(1,"rgba(8,12,18,.45)");
  g.fillStyle=gr2;g.fillRect(0,0,256,256);
  g.strokeStyle="#161d28";g.lineWidth=4;
  g.strokeRect(2,2,252,124);g.strokeRect(2,130,124,124);g.strokeRect(130,130,124,124);
  g.fillStyle="#4a5a70";
  [[14,14],[242,14],[14,112],[242,112],[14,144],[112,144],[14,242],[112,242],[144,144],[242,144],[144,242],[242,242]]
    .forEach(p=>{g.beginPath();g.arc(p[0],p[1],3,0,TAU);g.fill();});
  g.strokeStyle="rgba(120,150,180,.12)";g.lineWidth=1;
  for(let i=0;i<8;i++){g.beginPath();g.moveTo(Math.random()*256,Math.random()*256);
    g.lineTo(Math.random()*256,Math.random()*256);g.stroke();}
  noiseOn(c,900,0.05);
  return c;
}
function texFloor(){
  const c=cnv(256,256),g=c.getContext("2d");
  g.fillStyle="#1e242e";g.fillRect(0,0,256,256);
  for(let y=0;y<4;y++)for(let x=0;x<4;x++){
    g.fillStyle=(x+y)%2?"#222a36":"#1c222c";
    g.fillRect(x*64+2,y*64+2,60,60);
    g.strokeStyle="#10141c";g.lineWidth=3;g.strokeRect(x*64+2,y*64+2,60,60);
  }
  g.strokeStyle="rgba(140,170,200,.07)";g.lineWidth=2;
  for(let i=0;i<10;i++){g.beginPath();g.moveTo(Math.random()*256,Math.random()*256);
    g.lineTo(Math.random()*256,Math.random()*256);g.stroke();}
  noiseOn(c,1200,0.06);
  return c;
}
function texGround(){
  const c=cnv(512,512),g=c.getContext("2d");
  g.fillStyle="#5d6f86";g.fillRect(0,0,512,512);
  for(let i=0;i<260;i++){
    g.fillStyle="rgba("+(150+Math.random()*60|0)+","+(170+Math.random()*50|0)+","+(200+Math.random()*40|0)+",.14)";
    g.beginPath();g.arc(Math.random()*512,Math.random()*512,4+Math.random()*26,0,TAU);g.fill();
  }
  for(let i=0;i<160;i++){
    g.fillStyle="rgba(20,28,40,.12)";
    g.beginPath();g.arc(Math.random()*512,Math.random()*512,3+Math.random()*16,0,TAU);g.fill();
  }
  noiseOn(c,2500,0.05);
  return c;
}
function texStripes(){
  const c=cnv(128,128),g=c.getContext("2d");
  g.fillStyle="#caa12c";g.fillRect(0,0,128,128);
  g.fillStyle="#15161a";
  for(let i=-128;i<256;i+=32){g.beginPath();g.moveTo(i,0);g.lineTo(i+64,128);g.lineTo(i+80,128);g.lineTo(i+16,0);g.fill();}
  noiseOn(c,500,0.08);
  return c;
}
function texPlanet(){
  const c=cnv(512,512),g=c.getContext("2d");
  g.fillStyle="#33476a";g.fillRect(0,0,512,512);
  let y=0;
  const cols=["#3b4f6e","#2c3c58","#51688a","#22304a","#43597a","#2e4260","#5d77a0","#26354e"];
  let i=0;
  while(y<512){
    const h=14+Math.random()*42;
    g.fillStyle=cols[i++%cols.length];
    g.fillRect(0,y,512,h);
    g.fillStyle="rgba(255,255,255,.05)";
    g.fillRect(0,y,512,3);
    y+=h;
  }
  for(let k=0;k<40;k++){
    g.fillStyle="rgba(180,200,230,.06)";
    g.beginPath();g.ellipse(Math.random()*512,Math.random()*512,30+Math.random()*80,6+Math.random()*12,0,0,TAU);g.fill();
  }
  noiseOn(c,1500,0.04);
  return c;
}
function texScreen(opts){
  const w=opts.w||512,h=opts.h||320;
  const c=cnv(w,h),g=c.getContext("2d");
  g.fillStyle=opts.bg||"#02100b";g.fillRect(0,0,w,h);
  const col=opts.col||"#46d684";
  g.fillStyle="rgba(120,255,180,.06)";g.fillRect(0,0,w,30);
  g.font="16px Consolas,monospace";g.fillStyle=col;
  g.fillText(opts.title||"KER-9 // TERMINAL",14,21);
  g.font=(opts.size||17)+"px Consolas,monospace";
  let y=58;
  (opts.lines||[]).forEach(l=>{g.fillText(l,16,y);y+=opts.lh||26;});
  if(opts.broken){
    for(let i=0;i<24;i++){
      g.fillStyle=Math.random()>.5?"rgba(70,214,132,.25)":"rgba(0,0,0,.7)";
      g.fillRect(Math.random()*w,Math.random()*h,20+Math.random()*120,2+Math.random()*8);
    }
    g.fillStyle="rgba(255,60,60,.5)";
    g.fillRect(0,h*0.4,w,3);
  }
  g.fillStyle="rgba(0,0,0,.25)";
  for(let yy=0;yy<h;yy+=3)g.fillRect(0,yy,w,1);
  const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;
  return t;
}

/* ================================================================
   MATÉRIAUX
   ================================================================ */
let M={};
function buildMats(){
  M.wall=new THREE.MeshStandardMaterial({map:mkTex(texPanel(),2,1),roughness:.6,metalness:.4});
  M.wallD=new THREE.MeshStandardMaterial({map:mkTex(texPanel(),2,1),roughness:.7,metalness:.3,color:0x8a93a5});
  M.floor=new THREE.MeshStandardMaterial({map:mkTex(texFloor(),4,4),roughness:.55,metalness:.45});
  M.ceil=new THREE.MeshStandardMaterial({color:0x12161e,roughness:.8,metalness:.3});
  M.ground=new THREE.MeshStandardMaterial({map:mkTex(texGround(),10,10),roughness:.95,metalness:.05,color:0xb7c6da});
  M.metal=new THREE.MeshStandardMaterial({color:0x39424f,roughness:.45,metalness:.7});
  M.dark=new THREE.MeshStandardMaterial({color:0x161a22,roughness:.7,metalness:.5});
  M.stripe=new THREE.MeshStandardMaterial({map:mkTex(texStripes(),2,2),roughness:.7,metalness:.2});
  M.crate=new THREE.MeshStandardMaterial({color:0x46566a,roughness:.6,metalness:.5});
  M.red=new THREE.MeshStandardMaterial({color:0x401012,roughness:.5,metalness:.3,emissive:0xff2a22,emissiveIntensity:.7});
  M.cyanGlow=new THREE.MeshStandardMaterial({color:0x10222e,roughness:.4,emissive:0x6fd0ff,emissiveIntensity:.9});
  M.white=new THREE.MeshStandardMaterial({color:0xc8d4e0,roughness:.6,metalness:.2});
  M.snowPile=new THREE.MeshStandardMaterial({color:0x9db0c6,roughness:1,metalness:0});
}

/* ================================================================
   HELPERS DE CONSTRUCTION
   ================================================================ */
const WH=3.4;
function addBox(w,h,d,mat,x,y,z,ry){
  const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
  m.position.set(x,y,z);if(ry)m.rotation.y=ry;
  world.add(m);return m;
}
function addCyl(rt,rb,h,seg,mat,x,y,z){
  const m=new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,seg),mat);
  m.position.set(x,y,z);world.add(m);return m;
}
function addCollider(x1,z1,x2,z2,door){
  colliders.push({x1:Math.min(x1,x2),z1:Math.min(z1,z2),x2:Math.max(x1,x2),z2:Math.max(z1,z2),door:door||null});
}
function wallX(x,z1,z2,mat,h){
  const hh=h||WH;
  addBox(0.4,hh,Math.abs(z2-z1),mat||M.wall,x,hh/2,(z1+z2)/2);
  addCollider(x-0.2,Math.min(z1,z2),x+0.2,Math.max(z1,z2));
}
function wallZ(z,x1,x2,mat,h){
  const hh=h||WH;
  addBox(Math.abs(x2-x1),hh,0.4,mat||M.wall,(x1+x2)/2,hh/2,z);
  addCollider(Math.min(x1,x2),z-0.2,Math.max(x1,x2),z+0.2);
}
function floorRect(x1,z1,x2,z2,mat,y){
  const m=new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(x2-x1),Math.abs(z2-z1)),mat||M.floor);
  m.rotation.x=-Math.PI/2;
  m.position.set((x1+x2)/2,y!==undefined?y:0.02,(z1+z2)/2);
  world.add(m);return m;
}
function addLightP(x,y,z,opts){
  const o=opts||{};
  const L=new THREE.PointLight(o.c0!==undefined?o.c0:0xff3522,o.b0!==undefined?o.b0:0.5,o.dist||14,1.6);
  L.position.set(x,y,z);world.add(L);
  L.userData={b0:o.b0!==undefined?o.b0:0.5,b1:o.b1!==undefined?o.b1:1.15,
    c0:o.c0!==undefined?o.c0:0xff3522,c1:o.c1!==undefined?o.c1:0xbfd9ff,
    fl:Math.random()*100,always:o.always||false};
  lampsL.push(L);
  if(!o.noFix){
    const f=addBox(0.9,0.08,0.45,new THREE.MeshStandardMaterial({color:0x11151c,emissive:o.c0!==undefined?o.c0:0xff3522,emissiveIntensity:.8}),x,Math.min(y+0.45,WH-0.08),z);
    L.userData.fix=f;
  }
  return L;
}
function addGlowCone(x,z,color,h,r,op){
  const m=new THREE.Mesh(new THREE.ConeGeometry(r,h,18,1,true),
    new THREE.MeshBasicMaterial({color:color,transparent:true,opacity:op||0.05,side:THREE.DoubleSide,
      blending:THREE.AdditiveBlending,depthWrite:false,fog:false}));
  m.position.set(x,WH-h/2-0.1,z);
  world.add(m);coneL.push(m);return m;
}
function addInter(mesh,label,fn,opts){
  const o=opts||{};
  if(mesh.material&&!o.shared)mesh.material=mesh.material.clone();
  const it={mesh:mesh,label:label,use:fn,r:o.r||3,when:o.when||null,id:o.id||null};
  mesh.userData.it=it;
  INTER.push(it);
  return it;
}
function removeInter(it){
  const i=INTER.indexOf(it);if(i>=0)INTER.splice(i,1);
  if(it.mesh.parent)it.mesh.parent.remove(it.mesh);
  if(it.extra)it.extra.forEach(m=>{if(m.parent)m.parent.remove(m);});
}
function addPickup(id,x,y,z,mesh,label,fn){
  if(G.taken[id])return null;
  mesh.position.set(x,y,z);
  world.add(mesh);
  const baseY=y;
  ANIM.push({u:(dt,t)=>{if(mesh.parent){mesh.position.y=baseY+Math.sin(t*2+x)*0.05;mesh.rotation.y+=dt*0.8;}}});
  const it=addInter(mesh,label,function(){
    G.taken[id]=1;
    removeInter(it);
    Snd.pickup();
    fn();
    refreshInv();saveGame(true);
  },{id:id});
  return it;
}
function pickupMesh(color){
  const grp=new THREE.Group();
  const core=new THREE.Mesh(new THREE.BoxGeometry(0.3,0.42,0.3),
    new THREE.MeshStandardMaterial({color:0x1a222e,roughness:.4,metalness:.6,emissive:color,emissiveIntensity:.85}));
  grp.add(core);
  const top=new THREE.Mesh(new THREE.BoxGeometry(0.36,0.06,0.36),M.metal.clone());
  top.position.y=0.26;grp.add(top);
  const bot=top.clone();bot.position.y=-0.26;grp.add(bot);
  return grp;
}
function padMesh(){
  const grp=new THREE.Group();
  const b=new THREE.Mesh(new THREE.BoxGeometry(0.34,0.05,0.24),
    new THREE.MeshStandardMaterial({color:0x121820,roughness:.4,metalness:.5}));
  grp.add(b);
  const s=new THREE.Mesh(new THREE.PlaneGeometry(0.28,0.17),
    new THREE.MeshBasicMaterial({color:0x6fd0ff}));
  s.rotation.x=-Math.PI/2;s.position.y=0.03;grp.add(s);
  return grp;
}

/* ================================================================
   TEXTES NARRATIFS
   ================================================================ */
const NOTES={
  n_land:{t:"Rapport d’approche — Navette T-117",x:"Atterrissage autorisé sur le pad nord de KER-9.\n\nDernier contact avec la station : il y a 43 jours. La maintenance automatique répond, l’équipage non. Huit personnes.\n\nMission : restaurer l’alimentation, réparer la liaison, rendre compte.\n\nBonne chance, technicien. Ne traînez pas dehors, la tempête arrive."},
  n_sas:{t:"Affiche — Procédure SAS",x:"PROCÉDURE D’URGENCE — SAS NORD\n\nEn cas de coupure d’alimentation, remplacer le fusible du panneau extérieur (type K-40).\n\nLes fusibles de rechange sont stockés dans les caisses de maintenance, zone d’atterrissage.\n\nNE JAMAIS ouvrir les deux portes simultanément."},
  n_dort:{t:"Note manuscrite — dortoirs",x:"Ils ont ENCORE changé le code de la salle de contrôle.\n\nMüller dit que le premier chiffre est 7. Je n’ai pas noté le reste, je n’arrive plus à me concentrer.\n\nLes murs vibrent quand l’antenne s’allume. Personne ne dort plus vraiment ici.\n\nSi tu lis ça : ne reste pas seul dans le couloir après l’extinction."},
  n_inf:{t:"Écran médical endommagé",x:"…RAPPORT MÉDICAL 22…\n\n…insomnies généralisées… acouphènes SYNCHRONISÉS chez 6 membres sur 8…\n\n…les patients décrivent le même son : une voix qui répète leurs propres mots, avec une seconde de retard…\n\n[FRAGMENT CODE CONTRÔLE : 2e chiffre — 2]\n\n…recommandation : évacuat—  [SIGNAL CORROMPU]",term:true,broken:true},
  n_serv:{t:"Journal technique 14-B",x:"Journal technique 14-B — salle serveurs\n\nL’antenne reçoit encore le signal, même hors tension. Ce n’est pas possible. J’ai débranché physiquement le bus. Le signal est toujours là, dans les disques, dans les câbles morts.\n\nL’équipe refuse maintenant de dormir près de la salle serveur.\n\n(PS pour la relève : 3e chiffre du code contrôle — 9. Le chef garde le dernier.)",term:true},
  n_gen:{t:"Plaque de maintenance — générateur",x:"MAINTENANCE GÉNÉRATEUR HX-3\n\nSéquence d’amorçage : insérer les modules EN SUIVANT LE MARQUAGE DES CONDUITES, de gauche à droite. Toute erreur purge la baie.\n\nRappel sécurité : code salle de contrôle, 4e chiffre — 4. (Arrêtez de l’écrire ici. — Le chef)"},
  n_log:{t:"Log de maintenance — AVERTISSEMENT",x:"ENTRÉE AUTOMATIQUE — SYSTÈME DE SURVEILLANCE\n\nENTITÉ ACOUSTIQUE NON IDENTIFIÉE DÉTECTÉE — désignation interne : « L’ÉCHO ».\n\nSe manifeste par : chute de tension locale, parasites, déplacement d’objets légers, distorsion auditive.\n\nCONSIGNES :\n— Éteignez vos lampes.\n— Ne courez pas.\n— Accroupissez-vous et attendez.\n\nIl suit la lumière et le bruit.",term:true},
  n_ctrl:{t:"Dernier message du chef de station",x:"Si quelqu’un lit ceci : nous n’avons pas été attaqués.\n\nNous avons écouté.\n\nLe signal vient de SOUS la glace. Il était là avant la station, avant nous. Il répète ce qu’on lui envoie — d’abord les ondes, puis les voix, puis… autre chose.\n\nJ’ai verrouillé la salle d’étude. La carte noire est restée aux serveurs.\n\nN’ouvrez pas. N’écoutez pas. Réparez l’antenne et partez."},
  n_secret:{t:"Console d’étude — dernière entrée",x:"Salle d’étude — accès restreint\n\nNous avons isolé la structure du signal. Ce n’est pas un balayage. Ce n’est pas une arme.\n\nC’est une question, répétée depuis des millénaires sous la glace :\n\n« Y A-T-IL QUELQU’UN ? »\n\nL’Écho ne nous chasse pas. Il nous imite pour apprendre à parler.\n\nNous avions trop peur pour répondre. Peut-être que vous, vous oserez.",term:true}
};

/* ================================================================
   PORTES
   ================================================================ */
function makeDoor(id,x,z,axis,label,lockedFn){
  const alongX=(axis==="z");
  const geo=alongX?new THREE.BoxGeometry(2.7,3.05,0.18):new THREE.BoxGeometry(0.18,3.05,2.7);
  const mat=new THREE.MeshStandardMaterial({color:0x4d5a6c,roughness:.45,metalness:.65});
  const panel=new THREE.Mesh(geo,mat);
  panel.position.set(x,1.55,z);
  world.add(panel);
  const sg=new THREE.Mesh(alongX?new THREE.BoxGeometry(2.5,0.18,0.2):new THREE.BoxGeometry(0.2,0.18,2.5),M.stripe);
  sg.position.set(x,2.55,z);world.add(sg);
  if(alongX){
    addBox(0.5,WH,0.6,M.dark,x-1.6,WH/2,z);addBox(0.5,WH,0.6,M.dark,x+1.6,WH/2,z);
    addBox(3.7,WH-3.05,0.6,M.dark,x,3.05+(WH-3.05)/2,z);
    addCollider(x-1.85,z-0.3,x-1.35,z+0.3);addCollider(x+1.35,z-0.3,x+1.85,z+0.3);
  }else{
    addBox(0.6,WH,0.5,M.dark,x,WH/2,z-1.6);addBox(0.6,WH,0.5,M.dark,x,WH/2,z+1.6);
    addBox(0.6,WH-3.05,3.7,M.dark,x,3.05+(WH-3.05)/2,z);
    addCollider(x-0.3,z-1.85,x+0.3,z-1.35);addCollider(x-0.3,z+1.35,x+0.3,z+1.85);
  }
  const lampM=new THREE.MeshStandardMaterial({color:0x220a0a,emissive:0xff3030,emissiveIntensity:1});
  const slamp=new THREE.Mesh(new THREE.BoxGeometry(alongX?0.5:0.14,0.1,alongX?0.14:0.5),lampM);
  slamp.position.set(alongX?x:x+(x<0?0.32:-0.32),3.18,alongX?z+(z<0?0.32:-0.32):z);
  if(!alongX)slamp.position.set(x,3.18,z);
  world.add(slamp);
  const door={id:id,x:x,z:z,alongX:alongX,panel:panel,open:0,t:0,locked:lockedFn||null,
    label:label,slampM:lampM,px:panel.position.x,pz:panel.position.z};
  if(G.doors[id]){door.open=1;door.t=1;lampM.emissive.setHex(0x30ff60);
    if(alongX)panel.position.x=door.px+2.55;else panel.position.z=door.pz+2.55;}
  addCollider(alongX?x-1.4:x-0.25,alongX?z-0.25:z-1.4,alongX?x+1.4:x+0.25,alongX?z+0.25:z+1.4,door);
  doorsL.push(door);
  addInter(panel,label,function(){
    if(door.open>0.5)return;
    const msg=door.locked?door.locked():null;
    if(msg){showToast(msg);Snd.error();return;}
    openDoor(door);
  });
  return door;
}
function openDoor(door){
  if(door.t===1)return;
  door.t=1;G.doors[door.id]=1;
  door.slampM.emissive.setHex(0x30ff60);
  Snd.door();
  if(door.id==="sasInt"&&!G.flags.inside){
    G.flags.inside=true;G.checkpoint=[0,12,0];
    setObj(3);
    setTimeout(()=>{Snd.alarmFar();showToast("Alimentation principale hors ligne. Éclairage de secours actif.");},1600);
  }
  saveGame(true);
}
function updateDoors(dt){
  for(const d of doorsL){
    d.open=lerp(d.open,d.t,dt*2.4);
    const off=d.open*2.55;
    if(d.alongX)d.panel.position.x=d.px+off;else d.panel.position.z=d.pz+off;
  }
}

/* ================================================================
   CIEL & EXTÉRIEUR
   ================================================================ */
function buildSky(){
  const sg=new THREE.BufferGeometry();
  const pos=[];
  for(let i=0;i<1300;i++){
    const th=Math.random()*TAU,ph=Math.acos(rand(-1,1));
    const r=420;
    pos.push(r*Math.sin(ph)*Math.cos(th),Math.abs(r*Math.cos(ph))*0.9+8,r*Math.sin(ph)*Math.sin(th));
  }
  sg.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  const stars=new THREE.Points(sg,new THREE.PointsMaterial({color:0xcfe2ff,size:1.4,sizeAttenuation:false,fog:false,transparent:true,opacity:.85}));
  world.add(stars);
  const pl=new THREE.Mesh(new THREE.SphereGeometry(60,48,48),
    new THREE.MeshBasicMaterial({map:mkTex(texPlanet()),fog:false}));
  pl.position.set(150,80,-330);
  world.add(pl);
  const shade=new THREE.Mesh(new THREE.SphereGeometry(60.6,48,48),
    new THREE.MeshBasicMaterial({color:0x000208,transparent:true,opacity:.55,fog:false,side:THREE.FrontSide}));
  shade.position.copy(pl.position);shade.position.x+=14;shade.position.y+=4;
  world.add(shade);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(92,7,2,90),
    new THREE.MeshBasicMaterial({color:0x4a5f80,transparent:true,opacity:.4,fog:false}));
  ring.position.copy(pl.position);ring.rotation.x=Math.PI/2.4;ring.rotation.y=.3;
  world.add(ring);
  ANIM.push({u:(dt,t)=>{pl.rotation.y+=dt*0.004;}});
  scene.add(new THREE.HemisphereLight(0x2a3c55,0x05070c,0.4));
  const moon=new THREE.DirectionalLight(0x8fb4e8,0.32);
  moon.position.set(80,120,-60);scene.add(moon);
}
function buildExterior(){
  floorRect(-90,-110,90,90,M.ground,0);
  for(let i=0;i<9;i++){
    const a=Math.PI*0.15+i*0.31,r=rand(95,150);
    const mt=new THREE.Mesh(new THREE.ConeGeometry(rand(18,40),rand(25,60),7),M.snowPile);
    mt.position.set(Math.cos(a)*r,0,Math.sin(a)*r+10);
    mt.rotation.y=Math.random()*TAU;
    world.add(mt);
  }
  for(let i=0;i<14;i++){
    const s=new THREE.Mesh(new THREE.SphereGeometry(rand(1.2,4),8,6),M.snowPile);
    const ok=[[rand(-24,-12),rand(26,58)],[rand(12,24),rand(26,58)],[rand(-24,24),rand(56,60)]][i%3];
    s.position.set(ok[0],rand(-1.6,-0.6),ok[1]);
    s.scale.y=0.45;world.add(s);
  }
  addCollider(-27,20,-25,64);addCollider(25,20,27,64);addCollider(-27,62,27,64);
  addCollider(-27,20,-17.2,22.4);addCollider(17.2,20,27,22.4);
  const pad=addCyl(7,7.4,0.3,28,M.dark,0,0.15,44);
  const padRing=new THREE.Mesh(new THREE.TorusGeometry(6.4,0.09,8,40),
    new THREE.MeshStandardMaterial({color:0x111620,emissive:0x6fd0ff,emissiveIntensity:1}));
  padRing.rotation.x=Math.PI/2;padRing.position.set(0,0.33,44);world.add(padRing);
  ANIM.push({u:(dt,t)=>{padRing.material.emissiveIntensity=0.6+Math.sin(t*2.2)*0.4;}});
  // navette
  const ship=new THREE.Group();
  const body=new THREE.Mesh(new THREE.CylinderGeometry(1.25,1.25,4.6,14),M.white);
  body.rotation.z=Math.PI/2;ship.add(body);
  const nose=new THREE.Mesh(new THREE.SphereGeometry(1.25,14,12),M.white);nose.position.x=2.3;ship.add(nose);
  const tail=new THREE.Mesh(new THREE.CylinderGeometry(0.8,1.1,1.1,12),M.dark);
  tail.rotation.z=Math.PI/2;tail.position.x=-2.7;ship.add(tail);
  for(let i=0;i<3;i++){
    const leg=new THREE.Mesh(new THREE.CylinderGeometry(0.08,0.12,1.7,8),M.metal);
    const a=i*TAU/3+0.5;
    leg.position.set(Math.cos(a)*1.3,-1.25,Math.sin(a)*1.3);
    leg.rotation.z=Math.cos(a)*0.5;leg.rotation.x=-Math.sin(a)*0.5;
    ship.add(leg);
  }
  const nav=new THREE.Mesh(new THREE.SphereGeometry(0.09,8,8),new THREE.MeshBasicMaterial({color:0xff4040}));
  nav.position.set(0,1.5,0);ship.add(nav);
  ANIM.push({u:(dt,t)=>{nav.material.color.setHex(Math.sin(t*3)>0?0xff4040:0x300808);}});
  ship.position.set(-9,2.1,47);ship.rotation.y=0.6;
  world.add(ship);
  addCollider(-12.4,44,-5.6,50);
  // caisses zone d'atterrissage
  const crate=(x,z,s,ry)=>{
    const c=addBox(s,s*0.8,s,M.crate,x,s*0.4,z,ry||0);
    const st=addBox(s+0.02,s*0.18,s+0.02,M.stripe,x,s*0.62,z,ry||0);
    addCollider(x-s/2,z-s/2,x+s/2,z+s/2);
    return c;
  };
  crate(8.6,38,1.4,0.3);crate(10.4,38.6,1.1,-0.2);crate(9.3,36.4,0.9,0.8);
  crate(-7,33,1.3,1.1);crate(14,48,1.2,0.5);
  // caisse au fusible
  if(!G.taken.fusible){
    const fc=addBox(1.5,1.1,1.5,M.crate,12.5,0.55,40.5,0.4);
    const fl=addBox(1.54,0.2,1.54,M.stripe,12.5,0.86,40.5,0.4);
    addCollider(11.7,39.7,13.3,41.3);
    const blip=new THREE.Mesh(new THREE.SphereGeometry(0.06,8,8),new THREE.MeshBasicMaterial({color:0x6fd0ff}));
    blip.position.set(12.5,1.25,40.5);world.add(blip);
    ANIM.push({u:(dt,t)=>{if(blip.parent)blip.material.color.setHex(Math.sin(t*4)>0?0x6fd0ff:0x123040);}});
    const it=addInter(fc,"Caisse de maintenance K-40",function(){
      G.taken.fusible=1;G.inv.fusible=true;
      removeInter(it);world.remove(blip);
      Snd.pickup();
      showToast("FUSIBLE K-40 récupéré. Le panneau du sas attend.");
      if(G.obj<2)setObj(2);
      refreshInv();saveGame(true);
    });
    it.extra=[blip];
  }else{
    crate(12.5,40.5,1.5,0.4);
  }
  // balises vers la station
  [[5,36],[3,30],[1.5,26.5]].forEach((p,i)=>{
    const post=addCyl(0.05,0.07,1.1,8,M.metal,p[0],0.55,p[1]);
    const tip=new THREE.Mesh(new THREE.SphereGeometry(0.09,8,8),new THREE.MeshBasicMaterial({color:0x6fd0ff}));
    tip.position.set(p[0],1.18,p[1]);world.add(tip);
    ANIM.push({u:(dt,t)=>{tip.material.color.setHex(Math.sin(t*3+i)>0?0x6fd0ff:0x10222e);}});
  });
  // datapad d'approche
  addPickup("n_land",1.8,0.55,42,padMesh(),"Datapad — Rapport d’approche",function(){
    G.inv.notes.push("n_land");showNote("n_land");
  });
  // lumière extérieure
  addLightP(0,3.2,25,{c0:0xff5030,b0:0.9,c1:0xffd9a0,b1:1.0,dist:16,noFix:true,always:true});
  // façade de la station
  wallZ(22,-17,-1.4,M.wall,4.4);wallZ(22,1.4,17,M.wall,4.4);
  addBox(36.6,0.55,70,M.dark,0,WH+0.27,-12.2);
  addBox(3.6,0.5,3.6,M.metal,-10,WH+0.8,10);
  addBox(2.6,0.9,2.6,M.metal,8,WH+0.95,-2);
  addCyl(0.12,0.12,2.6,8,M.metal,8,WH+2.4,-2);
  const fl2=new THREE.Mesh(new THREE.SphereGeometry(0.12,8,8),new THREE.MeshBasicMaterial({color:0xff3030}));
  fl2.position.set(8,WH+3.8,-2);world.add(fl2);
  ANIM.push({u:(dt,t)=>{fl2.material.color.setHex(Math.sin(t*2)>0?0xff3030:0x250505);}});
  [[-13,22.25],[-6,22.25],[6,22.25],[13,22.25]].forEach(p=>{
    addBox(2.4,2.6,0.18,M.wallD,p[0],1.5,p[1]);
  });
  const sign=texScreen({w:512,h:128,title:"",lines:["   STATION RELAIS KER-9 — ACCÈS NORD"],col:"#9fd6ff",bg:"#0a1018",size:30});
  const signM=new THREE.Mesh(new THREE.PlaneGeometry(6,1.5),new THREE.MeshBasicMaterial({map:sign,transparent:false}));
  signM.position.set(0,3.6,22.26);signM.rotation.y=0;
  world.add(signM);
  // neige
  mkSnow(0,14,42,64,26,46);
  mkSnow(0,12,-59,30,22,30);
}
function mkSnow(cx,cy,cz,sx,sy,sz){
  const n=900,g=new THREE.BufferGeometry(),pos=new Float32Array(n*3),spd=[];
  for(let i=0;i<n;i++){
    pos[i*3]=cx+rand(-sx/2,sx/2);pos[i*3+1]=rand(0,sy);pos[i*3+2]=cz+rand(-sz/2,sz/2);
    spd.push(rand(1.2,2.6));
  }
  g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  const p=new THREE.Points(g,new THREE.PointsMaterial({color:0xd5e4f5,size:0.07,transparent:true,opacity:.8}));
  world.add(p);
  snowSys.push({p:p,n:n,sy:sy,spd:spd,cx:cx,sx:sx,cz:cz,sz:sz});
}
function updateSnow(dt,t){
  for(const s of snowSys){
    const a=s.p.geometry.attributes.position.array;
    for(let i=0;i<s.n;i++){
      a[i*3+1]-=s.spd[i]*dt;
      a[i*3]+=Math.sin(t*0.8+i)*dt*0.5;
      if(a[i*3+1]<0)a[i*3+1]=s.sy;
    }
    s.p.geometry.attributes.position.needsUpdate=true;
  }
}

/* ================================================================
   SAS & COULOIR
   ================================================================ */
function buildSas(){
  floorRect(-3,16,3,22,M.floor);
  wallX(-3,16,22);wallX(3,16,22);
  wallZ(16,-3,-1.4);wallZ(16,1.4,3);
  makeDoor("sasExt",0,22,"z","Porte — Sas extérieur",function(){
    return G.flags.sasOpen?null:"SAS HORS TENSION — un panneau extérieur clignote faiblement à droite de la porte.";
  });
  makeDoor("sasInt",0,16,"z","Porte — Sas intérieur",function(){
    return G.flags.sasOpen?null:"Verrouillage de cycle : le sas extérieur doit d’abord être alimenté.";
  });
  // panneau à fusible (extérieur)
  const pmat=new THREE.MeshStandardMaterial({color:0x222a36,roughness:.5,metalness:.5,emissive:0xff8030,emissiveIntensity:.4});
  const pan=addBox(0.7,0.9,0.16,pmat,2.45,1.5,22.3);
  ANIM.push({u:(dt,t)=>{if(!G.flags.sasOpen)pmat.emissiveIntensity=0.25+Math.max(0,Math.sin(t*5))*0.5;}});
  addInter(pan,"Panneau d’alimentation du sas",function(){
    if(G.flags.sasOpen){showToast("Le sas est déjà alimenté.");return;}
    if(G.inv.fusible){
      G.inv.fusible=false;G.flags.sasOpen=true;
      Snd.spark();Snd.confirm();
      pmat.emissive.setHex(0x30ff60);pmat.emissiveIntensity=.8;
      showToast("Fusible inséré — SAS ALIMENTÉ.");
      const d=doorsL.find(d=>d.id==="sasExt");if(d)openDoor(d);
      refreshInv();saveGame(true);
    }else{
      showToast("Logement de fusible vide (type K-40). Cherchez dans les caisses de maintenance.");
      Snd.error();
      if(G.obj<1)setObj(1);
    }
  });
  // affiche procédure
  const aff=new THREE.Mesh(new THREE.PlaneGeometry(1.1,1.4),
    new THREE.MeshStandardMaterial({color:0xb8c4d2,roughness:.9}));
  aff.position.set(-2.78,1.8,19);aff.rotation.y=Math.PI/2;world.add(aff);
  addInter(aff,"Affiche — Procédure SAS",function(){showNote("n_sas");});
  addLightP(0,WH-0.2,19,{c0:0xff3522,b0:0.7,c1:0xbfd9ff,b1:1.1,dist:10});
  addGlowCone(0,19,0xff4030,2.6,1.4,0.05);
  addBox(0.2,0.2,5.4,M.metal,-2.8,2.7,19);
  addBox(0.2,0.2,5.4,M.metal,2.8,2.62,19);
}
function buildCorridor(){
  floorRect(-3,-30,3,16,M.floor);
  wallX(3,-30,-8.6);wallX(3,-5.4,6.6);wallX(3,9.4,16);
  wallX(-3,-30,-23.4);wallX(-3,-20.6,-8.6);wallX(-3,-5.4,6.6);wallX(-3,9.4,16);
  // tuyauterie
  [[-2.82,2.6],[-2.82,2.82],[2.82,2.7]].forEach((p,i)=>{
    const c=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.07,45,8),i===2?M.red:M.metal);
    c.rotation.x=Math.PI/2;c.position.set(p[0],p[1],-7);world.add(c);
  });
  [[-2.78,-12],[-2.78,2],[2.78,-20]].forEach(p=>{
    addBox(0.3,0.5,0.4,M.dark,p[0],1.1,p[1]);
  });
  // câbles au sol
  for(let i=0;i<4;i++){
    const cb=addBox(0.5,0.04,rand(3,8),M.dark,rand(-2.4,2.4),0.05,rand(-26,12));
    cb.rotation.y=rand(-0.3,0.3);
  }
  // caisses
  const cr=(x,z,s,ry)=>{addBox(s,s*0.8,s,M.crate,x,s*0.4,z,ry);addCollider(x-s/2,z-s/2,x+s/2,z+s/2);};
  cr(2.2,13.4,1.1,0.4);cr(-2.2,-2.2,0.9,0.9);cr(-2.3,-13,1.2,0.2);cr(2.3,-28.6,1,0.6);
  // module rouge dans une caisse ouverte
  cr(1.8,-26,1.1,0.15);
  addPickup("mod_rouge",1.8,1.15,-26,pickupMesh(0xe04434),"Module d’énergie — ROUGE",function(){
    G.inv.modules.push("rouge");
    showToast("Module d’énergie ROUGE récupéré ("+G.inv.modules.length+"/3 portés).");
  });
  // écran d'avertissement L'ÉCHO
  const scr=new THREE.Mesh(new THREE.PlaneGeometry(1.8,1.2),
    new THREE.MeshBasicMaterial({map:texScreen({title:"KER-9 // SURVEILLANCE",col:"#ff7a70",bg:"#180404",
      lines:["ENTITÉ ACOUSTIQUE NON IDENTIFIÉE","DÉSIGNATION : L’ÉCHO","","CONSIGNE : LUMIÈRES ÉTEINTES","NE PAS COURIR","[ LIRE LE PROTOCOLE ]"]})}));
  scr.position.set(-2.78,1.8,-15);scr.rotation.y=Math.PI/2;world.add(scr);
  addInter(scr,"Écran de surveillance — protocole",function(){showNote("n_log");});
  // panneaux directionnels
  const dirSign=(x,z,ry,txt)=>{
    const t=texScreen({w:512,h:96,title:"",lines:["  "+txt],col:"#9fd6ff",bg:"#0a1018",size:26});
    const m=new THREE.Mesh(new THREE.PlaneGeometry(2.6,0.5),new THREE.MeshBasicMaterial({map:t}));
    m.position.set(x,2.6,z);m.rotation.y=ry;world.add(m);
  };
  dirSign(-2.77,8,Math.PI/2,"GÉNÉRATEUR");
  dirSign(2.77,8,-Math.PI/2,"DORTOIRS");
  dirSign(2.77,-7,-Math.PI/2,"INFIRMERIE");
  dirSign(-2.77,-7,Math.PI/2,"SERVEURS");
  dirSign(-2.77,-22,Math.PI/2,"SALLE D’ÉTUDE — RESTREINT");
  dirSign(0,-29.77,0,"CONTRÔLE");
  // éclairage de secours
  addLightP(0,WH-0.2,10,{dist:13});
  addLightP(0,WH-0.2,-5,{dist:13});
  addLightP(0,WH-0.2,-24,{dist:13});
  addGlowCone(0,10,0xff4030,2.6,1.4,0.045);
  addGlowCone(0,-5,0xff4030,2.6,1.4,0.045);
  addGlowCone(0,-24,0xff4030,2.6,1.4,0.045);
  // poussière en suspension
  const n=350,g=new THREE.BufferGeometry(),pos=new Float32Array(n*3);
  for(let i=0;i<n;i++){pos[i*3]=rand(-3,3);pos[i*3+1]=rand(0.2,3.2);pos[i*3+2]=rand(-30,16);}
  g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  const dust=new THREE.Points(g,new THREE.PointsMaterial({color:0x8aa4c0,size:0.025,transparent:true,opacity:.5}));
  world.add(dust);
  ANIM.push({u:(dt,t)=>{
    const a=dust.geometry.attributes.position.array;
    for(let i=0;i<n;i++){a[i*3+1]+=Math.sin(t*0.6+i)*dt*0.03;a[i*3]+=Math.cos(t*0.4+i*2)*dt*0.02;}
    dust.geometry.attributes.position.needsUpdate=true;
  }});
}

/* ================================================================
   SALLES
   ================================================================ */
function carteMesh(hex){
  const g=new THREE.Group();
  const b=new THREE.Mesh(new THREE.BoxGeometry(0.3,0.04,0.2),
    new THREE.MeshStandardMaterial({color:0x10141c,roughness:.4,metalness:.4,emissive:hex,emissiveIntensity:.7}));
  g.add(b);return g;
}
let genCoreMat=null,ctrlScreen=null,obeMat=null;

function buildGenerator(){
  floorRect(-17,2,-3,14,M.floor);
  wallZ(14,-17,-3);wallZ(2,-17,-3);wallX(-17,2,14);
  makeDoor("genDoor",-3,8,"x","Porte — Salle du générateur",null);
  // générateur central
  const base=addCyl(2.0,2.3,0.5,20,M.dark,-11,0.25,9);
  const body=addCyl(1.55,1.55,2.1,20,M.metal,-11,1.55,9);
  const dome=new THREE.Mesh(new THREE.SphereGeometry(1.55,20,12,0,TAU,0,Math.PI/2),M.dark);
  dome.position.set(-11,2.6,9);world.add(dome);
  genCoreMat=new THREE.MeshStandardMaterial({color:0x0c1016,roughness:.4,metalness:.4,
    emissive:G.flags.genOn?0x6fd0ff:0x301008,emissiveIntensity:G.flags.genOn?1.4:.5});
  const ringG=new THREE.Mesh(new THREE.TorusGeometry(1.62,0.1,10,40),genCoreMat);
  ringG.rotation.x=Math.PI/2;ringG.position.set(-11,1.7,9);world.add(ringG);
  addCollider(-13,7,-9,11);
  for(let i=0;i<4;i++){
    const a=i*TAU/4+0.4;
    const p=new THREE.Mesh(new THREE.CylinderGeometry(0.12,0.12,1.8,8),M.metal);
    p.position.set(-11+Math.cos(a)*1.9,2.7,9+Math.sin(a)*1.9);
    p.rotation.x=0.5*Math.sin(a);p.rotation.z=0.5*Math.cos(a);
    world.add(p);
  }
  ANIM.push({u:(dt,t)=>{
    if(G.flags.genOn){genCoreMat.emissiveIntensity=1.1+Math.sin(t*6)*0.35;ringG.rotation.z+=dt*1.2;}
  }});
  // baie d'amorçage : trois logements
  const bay=addBox(2.6,1.4,0.7,M.dark,-8.2,0.7,5.2,0);
  addCollider(-9.5,4.8,-6.9,5.6);
  const slotInd=[];
  for(let i=0;i<3;i++){
    const sm=new THREE.MeshStandardMaterial({color:0x0a0e14,emissive:0x111418,emissiveIntensity:.8});
    const s=addBox(0.5,0.7,0.12,sm,-8.95+i*0.75,0.85,4.83,0);
    slotInd.push(sm);
  }
  window.__slotInd=slotInd;
  if(G.flags.genOn)slotInd.forEach((m,i)=>{
    m.emissive.setHex([0x1c4fd8,0xe8c43a,0xe04434][i]);m.emissiveIntensity=1.2;});
  addInter(bay,"Baie d’amorçage du générateur",function(){
    if(G.flags.genOn){showToast("Le générateur tourne. Vous sentez le sol vibrer doucement.");return;}
    openGenerator();
  });
  // marquage des conduites : BLEU, JAUNE, ROUGE de gauche à droite
  const cols=[0x1c4fd8,0xe8c43a,0xe04434];
  for(let i=0;i<3;i++){
    const cm=new THREE.MeshStandardMaterial({color:cols[i],roughness:.5,metalness:.3,emissive:cols[i],emissiveIntensity:.25});
    const tube=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,2.6,10),cm);
    tube.position.set(-9.1+i*0.9,2.2,2.3);world.add(tube);
    const elbow=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.09,2.4,10),cm);
    elbow.rotation.x=Math.PI/2;elbow.position.set(-9.1+i*0.9,3.3,3.4);world.add(elbow);
  }
  // plaque de maintenance
  const plq=new THREE.Mesh(new THREE.PlaneGeometry(1.3,0.9),
    new THREE.MeshStandardMaterial({color:0x8a96a6,roughness:.8}));
  plq.position.set(-7,1.7,2.22);world.add(plq);
  addInter(plq,"Plaque de maintenance HX-3",function(){showNote("n_gen");});
  // établi + outil
  addBox(2.4,0.9,1,M.metal,-15.6,0.45,4.4);
  addCollider(-16.8,3.9,-14.4,4.9);
  addBox(0.5,0.3,0.4,M.dark,-16.2,1.05,4.3);
  if(!G.taken.outil){
    const tool=new THREE.Group();
    const h=new THREE.Mesh(new THREE.CylinderGeometry(0.05,0.05,0.5,8),
      new THREE.MeshStandardMaterial({color:0xb04030,roughness:.5,emissive:0xb04030,emissiveIntensity:.3}));
    h.rotation.z=Math.PI/2.4;tool.add(h);
    const hd=new THREE.Mesh(new THREE.BoxGeometry(0.16,0.12,0.1),M.metal.clone());
    hd.position.set(0.2,0.18,0);tool.add(hd);
    addPickup("outil",-15.2,1.05,4.4,tool,"Outil de réparation multifonction",function(){
      G.inv.outil=true;
      showToast("Outil de réparation récupéré.");
    });
  }
  // barils
  const bar=(x,z)=>{addCyl(0.42,0.42,1.05,12,M.crate,x,0.52,z);addCollider(x-0.45,z-0.45,x+0.45,z+0.45);};
  bar(-16,12.6);bar(-15,13.1);bar(-15.6,11.8);
  addBox(1.2,1,1.2,M.crate,-4.4,0.5,12.8,0.5);addCollider(-5,12.2,-3.8,13.4);
  addLightP(-11,WH-0.2,8,{c0:0xff7030,b0:0.85,c1:0xffe2b8,b1:1.25,dist:15});
}

function buildDorms(){
  floorRect(3,2,17,14,M.floor);
  wallZ(14,3,17);wallZ(2,3,17);wallX(17,2,14);
  makeDoor("dortDoor",3,8,"x","Porte — Dortoirs",null);
  const bedM=new THREE.MeshStandardMaterial({color:0x2e4256,roughness:.85});
  const pilM=new THREE.MeshStandardMaterial({color:0x9fb2c4,roughness:.9});
  for(let i=0;i<4;i++){
    const x=6+i*3;
    addBox(1.1,0.22,2.2,M.metal,x,0.35,12.6);
    addBox(1.05,0.18,2.1,bedM,x,0.55,12.6);
    addBox(0.8,0.12,0.5,pilM,x,0.68,13.3);
    addCollider(x-0.6,11.4,x+0.6,13.8);
    addBox(0.5,1.5,0.4,M.dark,x+1.3,0.75,13.6);
  }
  // casiers
  for(let i=0;i<5;i++){
    const x=5.5+i*1.1;
    addBox(1,2.2,0.6,i===3?M.dark:M.metal,x,1.1,2.6);
  }
  addCollider(4.9,2.2,11.2,3);
  // casier ouvert avec module bleu
  addBox(1,2.2,0.6,M.dark,12.1,1.1,2.62);
  addPickup("mod_bleu",12.1,1.15,2.95,pickupMesh(0x1c4fd8),"Module d’énergie — BLEU",function(){
    G.inv.modules.push("bleu");
    showToast("Module d’énergie BLEU récupéré ("+G.inv.modules.length+"/3 portés).");
  });
  // bureau + carte bleue + note
  addBox(2,0.8,1,M.metal,15.6,0.4,6);
  addCollider(14.5,5.4,16.7,6.6);
  if(!G.taken.carteB){
    addPickup("carteB",15.2,0.95,6,carteMesh(0x2a6fff),"Carte d’accès BLEUE",function(){
      G.inv.carteB=true;
      showToast("Carte d’accès BLEUE — lecteurs de l’infirmerie.");
    });
  }
  addPickup("n_dort",16.1,0.92,6.2,padMesh(),"Note manuscrite",function(){
    G.inv.notes.push("n_dort");showNote("n_dort");
  });
  // affiche déco
  const post=new THREE.Mesh(new THREE.PlaneGeometry(1.4,1),
    new THREE.MeshBasicMaterial({map:texScreen({w:512,h:288,title:"",col:"#7a9cc0",bg:"#0c1422",size:22,
      lines:["  ERYON-IV — 312 JOURS","  SANS ACCIDENT","","  (corrigé à la main : 0)"]})}));
  post.position.set(16.78,1.9,9);post.rotation.y=-Math.PI/2;world.add(post);
  addLightP(10,WH-0.2,8,{dist:14,c1:0xcfe0ff,b1:1.1});
}

function buildInfirmary(){
  floorRect(3,-12,17,-2,M.floor);
  wallZ(-2,3,17);wallZ(-12,3,17);wallX(17,-12,-2);
  makeDoor("infDoor",3,-7,"x","Porte — Infirmerie",function(){
    return G.inv.carteB?null:"Lecteur BLEU actif — une carte d’accès bleue est requise.";
  });
  const wM=new THREE.MeshStandardMaterial({color:0xaebccb,roughness:.7});
  for(let i=0;i<2;i++){
    const z=-5-i*3.4;
    addBox(0.9,0.55,2.1,wM,14.5,0.45,z);
    addCollider(14,z-1.1,15,z+1.1);
    addBox(0.06,1.6,0.06,M.metal,13.8,0.8,z-0.8);
  }
  addBox(3.4,0.9,0.9,wM,7,0.45,-11.4);
  addCollider(5.3,-11.9,8.7,-10.9);
  addBox(1.4,2.2,0.5,wM,4.2,1.1,-11.5);
  addCollider(3.4,-11.9,4.9,-11.1);
  // module jaune sur le comptoir
  addPickup("mod_jaune",7,1.15,-11.3,pickupMesh(0xe8c43a),"Module d’énergie — JAUNE",function(){
    G.inv.modules.push("jaune");
    showToast("Module d’énergie JAUNE récupéré ("+G.inv.modules.length+"/3 portés).");
  });
  // écran médical cassé
  const scrM=new THREE.MeshBasicMaterial({map:texScreen({title:"MED-BAY // RAPPORT 22",col:"#7ce0a8",broken:true,
    lines:["insomnies généralisées","acouphènes synchronisés 6/8","« la voix répète nos mots »","","[FRAGMENT CODE : 2e chiffre — 2]","recommandation : évacuat—"]})});
  const scr=new THREE.Mesh(new THREE.PlaneGeometry(1.7,1.15),scrM);
  scr.position.set(16.78,1.8,-6);scr.rotation.y=-Math.PI/2;world.add(scr);
  ANIM.push({u:(dt,t)=>{scrM.opacity=1;scr.visible=(Math.sin(t*11)>-0.92);}});
  addInter(scr,"Écran médical endommagé",function(){showNote("n_inf");});
  const cross=new THREE.Mesh(new THREE.PlaneGeometry(0.8,0.8),
    new THREE.MeshStandardMaterial({color:0x101418,emissive:0x30ff80,emissiveIntensity:.5}));
  cross.position.set(3.22,2.5,-7);cross.rotation.y=Math.PI/2;world.add(cross);
  addLightP(10,WH-0.2,-7,{dist:14,c1:0xd8ffe9,b1:1.05});
}

function buildServers(){
  floorRect(-17,-12,-3,-2,M.floor);
  wallZ(-2,-17,-3);wallZ(-12,-17,-3);wallX(-17,-12,-2);
  makeDoor("servDoor",-3,-7,"x","Porte — Salle des serveurs",function(){
    return G.flags.genOn?null:"Verrouillage magnétique actif — nécessite l’alimentation principale.";
  });
  for(let r=0;r<2;r++)for(let i=0;i<4;i++){
    const x=-15.2+i*2.1,z=r===0?-4.2:-9.8;
    addBox(1.4,2.4,0.8,M.dark,x,1.2,z);
    addCollider(x-0.7,z-0.4,x+0.7,z+0.4);
    const led=new THREE.Mesh(new THREE.PlaneGeometry(1.2,2),
      new THREE.MeshBasicMaterial({map:texScreen({w:128,h:256,title:"",bg:"#05080c",col:"#3ad684",size:10,lh:14,
        lines:Array.from({length:14},()=>Math.random()>.5?"■ □ ■ ■ □ ■":"□ ■ □ □ ■ □")})}));
    led.position.set(x,1.2,z+(r===0?0.42:-0.42));
    if(r===1)led.rotation.y=Math.PI;
    world.add(led);
    const k=led;
    ANIM.push({u:(dt,t)=>{k.visible=Math.sin(t*7+x*3+z)>-0.85;}});
  }
  // terminal journal 14-B
  const term=new THREE.Mesh(new THREE.PlaneGeometry(1.5,1),
    new THREE.MeshBasicMaterial({map:texScreen({title:"KER-9 // JOURNAL TECHNIQUE",col:"#46d684",
      lines:["> journal_14B.log","","« L’antenne reçoit encore le","signal, même hors tension. »","","[ LIRE L’ENTRÉE COMPLÈTE ]"]})}));
  term.position.set(-16.78,1.7,-7);term.rotation.y=Math.PI/2;world.add(term);
  addInter(term,"Terminal — Journal technique 14-B",function(){showNote("n_serv");});
  // bureau + carte noire
  addBox(1.8,0.8,0.9,M.metal,-14.8,0.4,-11.4);
  addCollider(-15.7,-11.9,-13.9,-10.9);
  if(!G.taken.carteN){
    addPickup("carteN",-14.8,0.95,-11.3,carteMesh(0x8a30ff),"Carte d’accès NOIRE — salle d’étude",function(){
      G.inv.carteN=true;
      showToast("Carte NOIRE récupérée. « La salle d’étude. N’ouvrez pas. » — et pourtant.");
    });
  }
  addLightP(-10,WH-0.2,-7,{c0:0x30506a,b0:0.5,c1:0x9fd6ff,b1:1.0,dist:14});
}

function buildSecret(){
  floorRect(-17,-28,-3,-16,M.dark);
  wallZ(-16,-17,-3,M.wallD);wallZ(-28,-17,-3,M.wallD);wallX(-17,-28,-16,M.wallD);
  makeDoor("secretDoor",-3,-22,"x","Porte — Salle d’étude [RESTREINT]",function(){
    return G.inv.carteN?null:"ACCÈS RESTREINT — lecteur noir. Le voyant attend une carte qui n’existe officiellement pas.";
  });
  // l'obélisque : carotte de glace extraite du forage
  obeMat=new THREE.MeshStandardMaterial({color:0x0a1420,roughness:.25,metalness:.1,
    emissive:0x3a9fd0,emissiveIntensity:G.flags.secret?1.2:.45,transparent:true,opacity:.92});
  const obe=new THREE.Mesh(new THREE.ConeGeometry(0.8,3.4,6),obeMat);
  obe.position.set(-10,2.1,-22);obe.rotation.x=Math.PI;
  world.add(obe);
  addCyl(1.4,1.6,0.5,12,M.dark,-10,0.25,-22);
  addCollider(-11.4,-23.4,-8.6,-20.6);
  ANIM.push({u:(dt,t)=>{
    obe.position.y=2.1+Math.sin(t*1.1)*0.12;obe.rotation.y+=dt*0.25;
    obeMat.emissiveIntensity=(G.flags.secret?1.0:.4)+Math.sin(t*2.3)*0.25;
  }});
  // instruments d'analyse
  addBox(2.2,1,0.9,M.dark,-15.8,0.5,-19);addCollider(-16.9,-19.5,-14.7,-18.5);
  addBox(2.2,1,0.9,M.dark,-15.8,0.5,-25);addCollider(-16.9,-25.5,-14.7,-24.5);
  addCyl(0.06,0.06,2.8,6,M.metal,-12.5,1.4,-24.5);
  addCyl(0.06,0.06,2.8,6,M.metal,-7.5,1.4,-24.5);
  // console d'étude
  const con=addBox(1.6,1.1,0.7,M.dark,-10,0.55,-26.6,0);
  addCollider(-10.8,-27,-9.2,-26.2);
  const cs=new THREE.Mesh(new THREE.PlaneGeometry(1.4,0.8),
    new THREE.MeshBasicMaterial({map:texScreen({title:"SALLE D’ÉTUDE // ISOLÉE",col:"#7fd6ff",bg:"#040a14",
      lines:["> structure_signal.dat","","« Y A-T-IL QUELQU’UN ? »","","[ DERNIÈRE ENTRÉE ]"]})}));
  cs.position.set(-10,1.45,-26.45);cs.rotation.x=-0.35;world.add(cs);
  addInter(cs,"Console d’étude du signal",function(){
    if(!G.flags.secret){
      G.flags.secret=true;
      showNote("n_secret");
      setTimeout(()=>{showToast("Vous comprenez, enfin. Une nouvelle option existe à la console de l’antenne.");Snd.whisper();},800);
      saveGame(true);
    }else{
      showNote("n_secret");
    }
  });
  // particules ascendantes
  const n=120,g=new THREE.BufferGeometry(),pos=new Float32Array(n*3);
  for(let i=0;i<n;i++){pos[i*3]=-10+rand(-2,2);pos[i*3+1]=rand(0,3.4);pos[i*3+2]=-22+rand(-2,2);}
  g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));
  const pp=new THREE.Points(g,new THREE.PointsMaterial({color:0x7fd6ff,size:0.035,transparent:true,opacity:.7}));
  world.add(pp);
  ANIM.push({u:(dt,t)=>{
    const a=pp.geometry.attributes.position.array;
    for(let i=0;i<n;i++){a[i*3+1]+=dt*0.35;if(a[i*3+1]>3.4)a[i*3+1]=0;}
    pp.geometry.attributes.position.needsUpdate=true;
  }});
  addLightP(-10,2.6,-22,{c0:0x2a6fa0,b0:0.8,c1:0x55b8e8,b1:1.2,dist:13,noFix:true,always:true});
}

function buildControl(){
  floorRect(-9,-46,9,-30,M.floor);
  wallX(-9,-46,-30);wallX(9,-46,-30);
  wallZ(-30,-9,-1.4);wallZ(-30,1.4,9);
  // mur nord vitré sur l'antenne
  const glassM=new THREE.MeshBasicMaterial({color:0x9fc8e8,transparent:true,opacity:.1,side:THREE.DoubleSide});
  [[-9,-1.4],[1.4,9]].forEach(s=>{
    addBox(Math.abs(s[1]-s[0]),1.1,0.4,M.wall,(s[0]+s[1])/2,0.55,-46);
    addBox(Math.abs(s[1]-s[0]),WH-2.7,0.4,M.wall,(s[0]+s[1])/2,2.7+(WH-2.7)/2,-46);
    const gl=new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(s[1]-s[0])-0.3,1.6),glassM);
    gl.position.set((s[0]+s[1])/2,1.9,-46);world.add(gl);
    addCollider(Math.min(s[0],s[1]),-46.2,Math.max(s[0],s[1]),-45.8);
  });
  makeDoor("ctrlDoor",0,-30,"z","Porte — Salle de contrôle",function(){
    if(!G.flags.genOn)return "Console de porte morte — aucune alimentation détectée.";
    if(!G.flags.code)return "VERROUILLAGE À CODE ACTIF — utilisez le clavier mural, à droite de la porte.";
    return null;
  });
  makeDoor("antDoor",0,-46,"z","Porte — Plateforme antenne",function(){
    return G.flags.comm?null:"Porte asservie au terminal de communication. Réparez la liaison d’abord.";
  });
  // clavier à code, côté couloir
  const kpM=new THREE.MeshStandardMaterial({color:0x1a222e,roughness:.4,metalness:.4,emissive:0x46d684,emissiveIntensity:.35});
  const kp=addBox(0.5,0.7,0.12,kpM,2.3,1.5,-29.7);
  addInter(kp,"Clavier à code — salle de contrôle",function(){
    if(!G.flags.genOn){showToast("Le clavier est éteint. Sans alimentation, le verrou ne lira aucun code.");Snd.error();return;}
    if(G.flags.code){showToast("Verrouillage déjà levé.");return;}
    openKeypad();
  });
  // consoles
  for(let i=0;i<3;i++){
    const x=-5+i*5;
    addBox(3.2,0.9,1.3,M.dark,x,0.45,-42);
    addCollider(x-1.6,-42.7,x+1.6,-41.3);
    const sc=new THREE.Mesh(new THREE.PlaneGeometry(2.6,1.3),
      new THREE.MeshBasicMaterial({map:texScreen({title:"KER-9 // POSTE "+(i+1),col:i===1?"#9fd6ff":"#46d684",
        lines:i===0?["> diagnostic réseau","liaison sol : MORTE","liaison orbitale : MORTE","relais interne : 12%"]:
          i===2?["> météo de surface","tempête dans : 02:14:00","vent : 38 m/s","visibilité : nulle"]:
          ["> état antenne","ALIGNEMENT PERDU","anneaux de phase : 3/3 HS","gain : —"]})}));
    sc.position.set(x,1.75,-42.6);sc.rotation.x=-0.18;
    world.add(sc);
    addBox(0.6,0.5,0.6,M.metal,x,0.25,-40.4);
  }
  // grand écran mural
  ctrlScreen=new THREE.Mesh(new THREE.PlaneGeometry(5.4,2.4),
    new THREE.MeshBasicMaterial({map:texScreen({w:1024,h:448,title:"KER-9 // ÉTAT GÉNÉRAL",col:"#ff7a70",bg:"#140505",size:30,lh:44,
      lines:["  ALIMENTATION PRINCIPALE : COUPÉE","  COMMUNICATIONS : HORS LIGNE","  ÉQUIPAGE : 0 / 8 LOCALISÉ","  SIGNAL NON IDENTIFIÉ : ACTIF"]})}));
  ctrlScreen.position.set(-8.77,2,-38);ctrlScreen.rotation.y=Math.PI/2;
  world.add(ctrlScreen);
  // terminal de communication
  const comm=addBox(1.7,1.15,0.8,M.dark,5.5,0.57,-33.5,0.5);
  addCollider(4.6,-34.4,6.4,-32.6);
  const commScr=new THREE.Mesh(new THREE.PlaneGeometry(1.4,0.8),
    new THREE.MeshBasicMaterial({map:texScreen({title:"TERMINAL COMM",col:"#ff7a70",bg:"#140505",
      lines:["BUS DE LIAISON : SECTIONNÉ","","intervention manuelle requise"]})}));
  commScr.position.set(5.25,1.55,-33.2);commScr.rotation.y=0.5;commScr.rotation.x=-0.25;
  world.add(commScr);
  window.__commScr=commScr;
  addInter(comm,"Terminal de communication",function(){openComm();});
  // datapad du chef
  addPickup("n_ctrl",-5,1.0,-41.6,padMesh(),"Datapad — dernier message du chef",function(){
    G.inv.notes.push("n_ctrl");showNote("n_ctrl");
  });
  // sièges
  [[-5,-40.6],[0,-40.6],[5,-40.6]].forEach(p=>{
    addBox(0.55,0.1,0.55,M.metal,p[0],0.55,p[1]);
    addBox(0.55,0.7,0.1,M.metal,p[0],0.95,p[1]+0.25);
  });
  addLightP(-4,WH-0.2,-38,{dist:13,c1:0xcfe0ff,b1:1.15});
  addLightP(4,WH-0.2,-38,{dist:13,c1:0xcfe0ff,b1:1.15});
  addGlowCone(0,-38,0xff4030,2.6,1.5,0.04);
}

function buildAntenna(){
  floorRect(-12,-72,12,-46,M.floor,0.045);
  const rail=(x1,z1,x2,z2)=>{
    addBox(Math.abs(x2-x1)||0.12,1.05,Math.abs(z2-z1)||0.12,M.metal,(x1+x2)/2,0.52,(z1+z2)/2);
    addCollider(Math.min(x1,x2)-0.1,Math.min(z1,z2)-0.1,Math.max(x1,x2)+0.1,Math.max(z1,z2)+0.1);
  };
  rail(-12,-72,-12,-46);rail(12,-72,12,-46);rail(-12,-72,12,-72);
  rail(-12,-46,-9.2,-46);rail(9.2,-46,12,-46);
  // mât
  const mast=addCyl(0.5,0.8,7.5,10,M.metal,0,3.75,-63);
  addCollider(-1,-64,1,-62);
  for(let i=0;i<3;i++){
    const a=i*TAU/3;
    const strut=new THREE.Mesh(new THREE.CylinderGeometry(0.07,0.07,5.2,6),M.metal);
    strut.position.set(Math.cos(a)*2.1,2.2,-63+Math.sin(a)*2.1);
    strut.rotation.z=Math.cos(a)*0.66;strut.rotation.x=-Math.sin(a)*0.66;
    world.add(strut);
  }
  const dish=new THREE.Mesh(new THREE.ConeGeometry(2.6,1.4,18,1,true),M.metal);
  dish.position.set(0,8.1,-63);dish.rotation.x=Math.PI-0.5;
  world.add(dish);
  const tip=new THREE.Mesh(new THREE.SphereGeometry(0.12,8,8),new THREE.MeshBasicMaterial({color:0xff3030}));
  tip.position.set(0,8.9,-63);world.add(tip);
  ANIM.push({u:(dt,t)=>{tip.material.color.setHex(Math.sin(t*2.4)>0?0xff3030:0x250505);}});
  // anneaux de phase holographiques
  ringMeshes=[];
  for(let i=0;i<3;i++){
    const rm=new THREE.Mesh(new THREE.TorusGeometry(1.5+i*0.55,0.05,10,60),
      new THREE.MeshBasicMaterial({color:0x6fd0ff,transparent:true,opacity:.35,
        blending:THREE.AdditiveBlending,depthWrite:false,fog:false}));
    rm.position.set(0,3.4+i*1.1,-63);
    rm.rotation.x=Math.PI/2;
    world.add(rm);
    const marker=new THREE.Mesh(new THREE.SphereGeometry(0.09,8,8),
      new THREE.MeshBasicMaterial({color:0xbfeaff,fog:false}));
    marker.position.set(1.5+i*0.55,0,0);
    rm.add(marker);
    ringMeshes.push(rm);
  }
  // console d'alignement
  const con=addBox(1.5,1.1,0.8,M.dark,0,0.55,-56.5,0);
  addCollider(-0.85,-57,0.85,-56);
  const cs=new THREE.Mesh(new THREE.PlaneGeometry(1.3,0.75),
    new THREE.MeshBasicMaterial({map:texScreen({title:"ANTENNE // PHASE",col:"#7fd6ff",bg:"#040a14",
      lines:["anneaux de phase : DÉSALIGNÉS","","[ OUVRIR L’INTERFACE ]"]})}));
  cs.position.set(0,1.42,-56.7);cs.rotation.x=-0.4;cs.rotation.y=Math.PI;
  world.add(cs);
  addInter(con,"Console d’alignement de l’antenne",function(){openAntenna();});
  // caisses techniques
  addBox(1.2,1,1.2,M.crate,-9,0.5,-49,0.3);addCollider(-9.7,-49.7,-8.3,-48.3);
  addBox(1,0.8,1,M.crate,9.4,0.4,-52,0.7);addCollider(10,-52.6,8.8,-51.4);
  addLightP(0,3.4,-52,{c0:0x4a6a8a,b0:0.8,c1:0x9fd6ff,b1:1.1,dist:18,noFix:true,always:true});
}

/* ================================================================
   ÉNERGIE
   ================================================================ */
function applyPower(silent){
  for(const L of lampsL){
    if(L.userData.always)continue;
    L.color.setHex(L.userData.c1);
    if(L.userData.fix){L.userData.fix.material.emissive.setHex(L.userData.c1);}
  }
  for(const c of coneL){c.material.color.setHex(0x6fa8e0);}
  if(genCoreMat){genCoreMat.emissive.setHex(0x6fd0ff);genCoreMat.emissiveIntensity=1.4;}
  scene.fog.color.setHex(0x060b14);
  if(!silent){
    Snd.bigPower();
    showToast("ALIMENTATION PRINCIPALE RESTAURÉE. La station se souvient qu’elle est vivante.");
    G.checkpoint=[-8,8,-Math.PI/2];
    setTimeout(()=>{Snd.alarmFar();},2500);
  }
}

/* ================================================================
   PANNEAUX / ÉNIGMES (overlays)
   ================================================================ */
function openPanel(tag,html){
  $("panel-tag").textContent=tag;
  $("panel-content").innerHTML=html;
  $("ui-panel").classList.add("show");
  G.overlay=true;
  if(document.pointerLockElement)document.exitPointerLock();
}
function closePanel(){
  $("ui-panel").classList.remove("show");
  G.overlay=false;
  objPanelOpen=false;
  updateObjHUD();
  lockPointer();
}
function showNote(id){
  const n=NOTES[id];if(!n)return;
  if(G.inv.notes.indexOf(id)<0)G.inv.notes.push(id);
  const digitMap={n_dort:0,n_inf:1,n_serv:2,n_gen:3};
  if(digitMap[id]!==undefined&&!G.digits[digitMap[id]]){
    G.digits[digitMap[id]]=true;
    Snd.chime();
    setTimeout(()=>{showToast("Fragment de code mémorisé ("+G.digits.filter(Boolean).length+"/4).");},400);
  }
  Snd.click();
  const cls=n.term?("term"+(n.broken?" red":"")):"note-paper";
  openPanel(n.term?"TERMINAL":"DOCUMENT",
    '<div class="'+cls+'"><span class="nt">'+n.t+'</span>'+n.x+'</div>');
  refreshInv();saveGame(true);
}
function openKeypad(){
  let entry="";
  const hint=G.digits.map((d,i)=>d?["7","2","9","4"][i]:"·").join(" ");
  openPanel("CLAVIER À CODE",
    '<div class="kp-disp" id="kpDisp">····</div>'+
    '<div class="kp-grid" id="kpGrid"></div>'+
    '<div class="kp-hint">FRAGMENTS RETROUVÉS : '+hint+'</div>');
  const grid=$("kpGrid");
  ["1","2","3","4","5","6","7","8","9","C","0","OK"].forEach(k=>{
    const b=document.createElement("button");
    b.textContent=k;
    b.onclick=()=>{
      Snd.click();
      if(k==="C"){entry="";}
      else if(k==="OK"){
        if(entry==="7294"){
          G.flags.code=true;
          Snd.confirm();
          closePanel();
          showToast("CODE ACCEPTÉ — verrouillage de la salle de contrôle levé.");
          const d=doorsL.find(d=>d.id==="ctrlDoor");if(d)openDoor(d);
          setObj(5);
          G.checkpoint=[0,-32,0];
          saveGame(true);
          return;
        }else{
          Snd.error();entry="";
          $("kpDisp").textContent="REFUSÉ";
          setTimeout(()=>{if($("kpDisp"))$("kpDisp").textContent="····";},700);
          return;
        }
      }
      else if(entry.length<4)entry+=k;
      $("kpDisp").textContent=(entry+"····").slice(0,4).split("").join("");
    };
    grid.appendChild(b);
  });
}
const MODCOL={bleu:"#3a78ff",jaune:"#e8c43a",rouge:"#e04434"};
function openGenerator(){
  openPanel("BAIE D’AMORÇAGE HX-3",
    '<div class="term" style="margin-bottom:6px">SÉQUENCE D’AMORÇAGE REQUISE — 3 MODULES.\nSuivre le marquage des conduites, de gauche à droite.\nToute erreur purge la baie.</div>'+
    '<div class="gen-slots" id="genSlots"></div>'+
    '<div class="gen-mods" id="genMods"></div>'+
    '<div style="text-align:center"><button class="pbtn good" id="genGo">AMORCER</button></div>');
  renderGen();
  $("genGo").onclick=()=>{
    if(G.slots.some(s=>!s))return;
    if(G.slots[0]==="bleu"&&G.slots[1]==="jaune"&&G.slots[2]==="rouge"){
      G.flags.genOn=true;
      G.slots=["bleu","jaune","rouge"];
      closePanel();
      applyPower(false);
      setObj(4);
      if(window.__slotInd)window.__slotInd.forEach((m,i)=>{
        m.emissive.setHex([0x1c4fd8,0xe8c43a,0xe04434][i]);m.emissiveIntensity=1.2;});
      saveGame(true);
    }else{
      Snd.spark();
      G.slots.forEach(s=>{if(s)G.inv.modules.push(s);});
      G.slots=[null,null,null];
      showToast("PURGE DE LA BAIE — séquence incorrecte. Les modules sont éjectés.");
      renderGen();
    }
  };
}
function renderGen(){
  const slots=$("genSlots"),mods=$("genMods");
  if(!slots)return;
  slots.innerHTML="";mods.innerHTML="";
  G.slots.forEach((s,i)=>{
    const d=document.createElement("div");
    d.className="gen-slot"+(s?" f-"+s:"");
    d.innerHTML='<div class="core"></div><span>BAIE '+(i+1)+(s?" — "+s.toUpperCase():" — VIDE")+'</span>';
    d.onclick=()=>{
      if(G.slots[i]){G.inv.modules.push(G.slots[i]);G.slots[i]=null;Snd.click();renderGen();refreshInv();}
    };
    slots.appendChild(d);
  });
  if(G.inv.modules.length===0){
    const e=document.createElement("div");
    e.style.cssText="font-size:11px;color:#6f86a0;letter-spacing:.15em;padding:8px;";
    e.textContent=G.slots.some(s=>s)?"(cliquer une baie pour retirer son module)":"AUCUN MODULE PORTÉ — fouillez la station.";
    mods.appendChild(e);
  }
  G.inv.modules.forEach((m,idx)=>{
    const b=document.createElement("button");
    b.className="pbtn";
    b.style.borderColor=MODCOL[m];b.style.color=MODCOL[m];
    b.textContent="INSÉRER — "+m.toUpperCase();
    b.onclick=()=>{
      const free=G.slots.indexOf(null);
      if(free<0)return;
      G.slots[free]=m;
      G.inv.modules.splice(idx,1);
      Snd.click();renderGen();refreshInv();
    };
    mods.appendChild(b);
  });
  $("genGo").disabled=G.slots.some(s=>!s);
  refreshInv();
}
function openComm(){
  if(!G.flags.genOn){
    openPanel("TERMINAL COMM",'<div class="term red">ALIMENTATION INSUFFISANTE.\n\nLe terminal de communication a besoin du générateur principal.</div>');
    return;
  }
  if(G.flags.comm){
    openPanel("TERMINAL COMM",'<div class="term">BUS DE LIAISON : RÉPARÉ\nPORTE DE LA PLATEFORME : DÉVERROUILLÉE\n\nDernière étape : alignement des anneaux de phase, console extérieure.</div>');
    return;
  }
  openPanel("TERMINAL COMM",
    '<div class="term red">BUS DE LIAISON : SECTIONNÉ\n\nQuelqu’un a coupé la liaison VOLONTAIREMENT — la découpe est propre, méthodique.\n\nUne intervention manuelle peut rétablir le circuit.</div>'+
    '<button class="pbtn good" id="commFix"'+(G.inv.outil?"":" disabled")+'>RÉPARER LE BUS'+(G.inv.outil?"":" — OUTIL REQUIS")+'</button>'+
    (G.inv.outil?"":'<div style="font-size:11px;color:#6f86a0;margin-top:10px;letter-spacing:.1em">Un outil de réparation traîne sûrement sur un établi, quelque part.</div>'));
  const b=$("commFix");
  if(b)b.onclick=()=>{
    Snd.spark();
    setTimeout(()=>Snd.confirm(),500);
    G.flags.comm=true;
    closePanel();
    showToast("LIAISON RÉTABLIE — la porte de la plateforme antenne est déverrouillée.");
    setObj(6);
    if(window.__commScr)window.__commScr.material.map=texScreen({title:"TERMINAL COMM",col:"#46d684",
      lines:["BUS DE LIAISON : RÉPARÉ","","porte plateforme : OUVERTE"]});
    saveGame(true);
  };
}
function angDiff(a,b){return ((a-b+540)%360)-180;}
function openAntenna(){
  let html='<div class="term" style="margin-bottom:4px">STABILISATION DES ANNEAUX DE PHASE\nAmenez chaque anneau sur sa fréquence de consigne (écart ≤ 6°).</div>';
  ["ALPHA","BÊTA","GAMMA"].forEach((n,i)=>{
    html+='<div class="ant-row"><span class="lbl">ANNEAU '+n+'</span>'+
      '<button data-r="'+i+'" data-d="-15">−15</button>'+
      '<button data-r="'+i+'" data-d="-5">−5</button>'+
      '<span class="val" id="antV'+i+'">—</span>'+
      '<button data-r="'+i+'" data-d="5">+5</button>'+
      '<button data-r="'+i+'" data-d="15">+15</button>'+
      '<span class="val" id="antD'+i+'" style="width:auto;font-size:10px;color:#6f86a0"></span></div>';
  });
  html+='<div class="ant-meter"><div class="ant-fill" id="antFill"></div></div>'+
    '<div class="ant-status" id="antStatus">SIGNAL INSTABLE</div>'+
    '<div id="antChoice" style="margin-top:18px"></div>';
  openPanel("CONSOLE D’ALIGNEMENT",html);
  $("panel-content").querySelectorAll("button[data-r]").forEach(b=>{
    b.onclick=()=>{
      if(G.flags.aligned)return;
      const r=+b.dataset.r,d=+b.dataset.d;
      G.rings[r]=((G.rings[r]+d)%360+360)%360;
      Snd.click();
      renderAnt();
    };
  });
  renderAnt();
}
function renderAnt(){
  let tot=0,ok=0;
  for(let i=0;i<3;i++){
    const dv=Math.abs(angDiff(G.rings[i],G.ringT[i]));
    tot+=Math.max(0,1-dv/180);
    if(dv<=6)ok++;
    const v=$("antV"+i),dd=$("antD"+i);
    if(v)v.textContent=G.rings[i]+"°";
    if(dd)dd.textContent=dv<=6?"VERROUILLÉ":(dv<=20?"proche…":"écart "+Math.round(dv)+"°");
    if(v)v.style.color=dv<=6?"#5ce08a":(dv<=20?"#e8c43a":"#7fd6ff");
  }
  const pct=Math.round(tot/3*100);
  const f=$("antFill");if(f)f.style.width=pct+"%";
  const st=$("antStatus");
  if(ok===3&&!G.flags.aligned){
    G.flags.aligned=true;
    Snd.confirm();Snd.chime();
    setObj(7);
    saveGame(true);
  }
  if(st){
    if(G.flags.aligned){st.textContent="SIGNAL STABILISÉ — PORTEUSE PRÊTE";st.className="ant-status ok";}
    else{st.textContent="FORCE DU SIGNAL : "+pct+" %";st.className="ant-status";}
  }
  const ch=$("antChoice");
  if(ch&&G.flags.aligned&&!ch.hasChildNodes()){
    const mk=(txt,cls,fn)=>{const b=document.createElement("button");b.className="pbtn "+cls;
      b.style.display="block";b.style.width="100%";b.style.textAlign="left";b.textContent=txt;b.onclick=fn;ch.appendChild(b);};
    mk("◤ TRANSMETTRE LE SIGNAL DE SECOURS","good",()=>chooseEnding(1));
    mk("◤ SURCHARGER ET DÉTRUIRE L’ANTENNE","warn",()=>chooseEnding(2));
    if(G.flags.secret)mk("◤ OUVRIR TOUS LES CANAUX — RÉPONDRE","",()=>chooseEnding(3));
    else{
      const d=document.createElement("div");
      d.style.cssText="font-size:10px;color:#48607a;margin-top:8px;letter-spacing:.15em";
      d.textContent="(une option de plus existe peut-être, pour qui a tout compris)";
      ch.appendChild(d);
    }
  }
}

/* ================================================================
   FINS
   ================================================================ */
const ENDINGS={
  1:{t:"FIN 1 — SIGNAL ENVOYÉ",x:"L’antenne pulse une fois, longuement, et la nuit entière semble se pencher pour écouter.\n\nTrois jours plus tard, une voix humaine grésille dans le terminal : « Équipe de secours en route. Tenez bon. »\n\nVous avez sauvé la station. Vous rentrerez chez vous.\n\nMais dans le spectrogramme de votre transmission, tout en bas, une seconde porteuse voyage, enroulée autour de la vôtre comme un lierre.\n\nQuelque part, une autre antenne vient de la recevoir.\n\nL’Écho n’habite plus sous la glace.\nIl voyage."},
  2:{t:"FIN 2 — SIGNAL DÉTRUIT",x:"Vous poussez les amplificateurs au-delà du rouge. Les anneaux de phase hurlent, se voilent, et l’antenne s’effondre dans une gerbe d’étincelles qui retombent comme de la neige chaude.\n\nLe silence qui suit est le premier vrai silence de cette lune depuis des millénaires.\n\nPersonne ne viendra. Vous le savez. La navette n’a plus l’énergie du retour, et la tempête arrive.\n\nMais le signal meurt ici, avec vous.\n\nDans vos dernières notes, on lira plus tard, peut-être :\n« Certaines questions méritent de rester sans réponse. »"},
  3:{t:"FIN 3 — SIGNAL ACCEPTÉ",x:"Vous coupez les filtres. Vous ouvrez tous les canaux. Et, pour la première fois depuis que quelque chose chante sous la glace, quelqu’un répond.\n\nLe capteur d’exposition s’éteint. Les lumières cessent de trembler. Le souffle dans les couloirs devient une respiration calme, presque soulagée.\n\nCe n’était pas une menace. C’était une solitude plus vieille que la station, plus vieille que la glace.\n\nUne question répétée pendant des millénaires : « Y a-t-il quelqu’un ? »\n\nVous posez la main sur la console.\n\n— Oui. Maintenant, oui.\n\nVous n’êtes plus seul. Vous ne serez plus jamais seul."}
};
function chooseEnding(n){
  closePanel();
  G.ending=n;G.overlay=true;
  $("blackout").style.opacity=1;
  if(n===1){Snd.bigPower();Snd.chime();}
  if(n===2){Snd.spark();setTimeout(()=>Snd.spark(),300);setTimeout(()=>Snd.noise(2,120,0.2),500);}
  if(n===3){Snd.whisper();setTimeout(()=>Snd.chime(),1200);}
  saveGame(true);
  setTimeout(()=>{
    G.mode="end";
    renderer.domElement.style.filter="";
    $("dmg").style.opacity=0;
    $("hud").style.display="none";
    $("touch").style.display="none";
    $("end-title").textContent=ENDINGS[n].t;
    $("end-text").textContent=ENDINGS[n].x;
    $("ui-end").classList.add("show");
    $("blackout").style.opacity=0;
    if(document.pointerLockElement)document.exitPointerLock();
  },2600);
}

/* ================================================================
   MONDE
   ================================================================ */
function buildWorld(){
  if(world)scene.remove(world);
  world=new THREE.Group();scene.add(world);
  colliders=[];INTER=[];doorsL=[];lampsL=[];ANIM=[];snowSys=[];ringMeshes=[];coneL=[];
  buildMats();
  buildSky();
  buildExterior();
  buildSas();
  buildCorridor();
  buildGenerator();
  buildDorms();
  buildInfirmary();
  buildServers();
  buildSecret();
  buildControl();
  buildAntenna();
  if(G.flags.genOn)applyPower(true);
}

/* ================================================================
   OBJECTIFS / HUD / INVENTAIRE
   ================================================================ */
const OBJECTIVES=[
  {t:"Rejoindre la station relais",h:"Suivez les balises lumineuses depuis le pad d’atterrissage jusqu’à l’entrée nord. Ne traînez pas : la tempête approche."},
  {t:"Alimenter le sas — trouver un fusible",h:"Le panneau extérieur du sas réclame un fusible K-40. Les caisses de maintenance se trouvent autour de la zone d’atterrissage."},
  {t:"Entrer dans la station",h:"Le sas est alimenté. Cyclez la porte intérieure et entrez. L’éclairage de secours sera votre seul allié."},
  {t:"Restaurer le générateur principal",h:"Trouvez 3 modules d’énergie (bleu, jaune, rouge) dispersés dans la station, puis insérez-les dans la baie d’amorçage DANS LE BON ORDRE. Le marquage des conduites, dans la salle du générateur, donne la séquence."},
  {t:"Trouver le code de la salle de contrôle",h:"Quatre chiffres, éparpillés dans les notes et les écrans de la station : dortoirs, infirmerie, serveurs, générateur. Le clavier se trouve à droite de la porte de contrôle."},
  {t:"Réparer le terminal de communication",h:"Le bus de liaison a été sectionné volontairement. Il vous faut l’outil de réparation — un établi du générateur en garde un."},
  {t:"Aligner l’antenne extérieure",h:"Depuis la console de la plateforme, amenez les trois anneaux de phase sur leur consigne (écart ≤ 6°). Couvrez-vous, il gèle."},
  {t:"Envoyer le signal",h:"La porteuse est prête. Ce que vous en ferez n’appartient qu’à vous."}
];
function objSuffix(){
  if(G.obj===3){const c=G.inv.modules.length+G.slots.filter(Boolean).length;return " — modules : "+c+"/3";}
  if(G.obj===4)return " — fragments : "+G.digits.filter(Boolean).length+"/4";
  return "";
}
function updateObjHUD(){$("objText").textContent=OBJECTIVES[G.obj].t+objSuffix();}
function setObj(i){
  if(i<=G.obj)return;
  G.obj=i;
  Snd.chime();
  updateObjHUD();
  showToast("NOUVEL OBJECTIF — "+OBJECTIVES[i].t);
  saveGame(true);
}
let toastTimer=null;
function showToast(msg,dur){
  const t=$("toast");
  t.textContent=msg;t.style.opacity=1;
  if(toastTimer)clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>{t.style.opacity=0;},dur||3800);
}
function refreshInv(){
  const inv=$("inv");if(!inv)return;
  let h="";
  if(G.inv.fusible)h+='<span class="chip key">FUSIBLE K-40</span>';
  if(G.inv.carteB)h+='<span class="chip key">CARTE BLEUE</span>';
  if(G.inv.carteN)h+='<span class="chip key">CARTE NOIRE</span>';
  if(G.inv.outil)h+='<span class="chip">OUTIL RÉP.</span>';
  G.inv.modules.forEach(m=>{h+='<span class="chip" style="border-color:'+MODCOL[m]+';color:'+MODCOL[m]+'">MODULE '+m.toUpperCase()+'</span>';});
  if(G.inv.notes.length)h+='<span class="chip">NOTES ×'+G.inv.notes.length+'</span>';
  inv.innerHTML=h;
  if(G.obj===3||G.obj===4)updateObjHUD();
}
let objPanelOpen=false;
function openObjPanel(){
  objPanelOpen=true;
  const o=OBJECTIVES[G.obj];
  let html='<div class="note-paper"><span class="nt">OBJECTIF — '+o.t+objSuffix()+'</span>'+o.h+'</div>';
  if(G.inv.notes.length)
    html+='<div style="margin-top:16px;font-size:10px;letter-spacing:.3em;color:#7fd6ff">DOCUMENTS COLLECTÉS</div><ul class="notelist" id="noteList"></ul>';
  openPanel("JOURNAL DE MISSION",html);
  const ul=$("noteList");
  if(ul)G.inv.notes.forEach(id=>{
    if(!NOTES[id])return;
    const li=document.createElement("li");
    li.textContent="▸ "+NOTES[id].t;
    li.onclick=()=>{objPanelOpen=false;showNote(id);};
    ul.appendChild(li);
  });
}

/* ================================================================
   SAUVEGARDE
   ================================================================ */
function saveGame(silent){
  if(G.mode==="menu")return;
  try{
    const s={obj:G.obj,inv:G.inv,flags:G.flags,digits:G.digits,slots:G.slots,
      rings:G.rings,taken:G.taken,doors:G.doors,checkpoint:G.checkpoint,
      pos:[yawObj.position.x,yawObj.position.z,yawObj.rotation.y],
      exposure:G.exposure,audio:G.audio,lamp:G.lamp};
    localStorage.setItem(SAVE_KEY,JSON.stringify(s));
    if(!silent)showToast("Partie sauvegardée.");
  }catch(e){}
}
function readSave(){
  try{const r=localStorage.getItem(SAVE_KEY);return r?JSON.parse(r):null;}catch(e){return null;}
}
function hasSave(){return !!readSave();}
function clearSave(){try{localStorage.removeItem(SAVE_KEY);}catch(e){}}

/* ================================================================
   ENTRÉES — CLAVIER (positions physiques : ZQSD sur AZERTY)
   ================================================================ */
const keys={};
const joy={x:0,y:0};
function bindInput(){
  window.addEventListener("keydown",e=>{
    if(e.code==="Tab"){
      e.preventDefault();
      if(G.mode==="play"&&!G.paused&&!G.freeze){
        if(G.overlay){if(objPanelOpen)closePanel();}
        else openObjPanel();
      }
      return;
    }
    keys[e.code]=true;
    if(e.code==="Escape"){
      if(G.overlay){closePanel();return;}
      if(G.mode==="play"&&G.paused)resumeGame();
      return;
    }
    if(G.mode!=="play"||G.paused||G.freeze)return;
    if(G.overlay)return;
    if(e.code==="KeyE")doInteract();
    if(e.code==="KeyF")toggleLamp();
  });
  window.addEventListener("keyup",e=>{keys[e.code]=false;});
  document.addEventListener("pointerlockchange",()=>{
    const locked=document.pointerLockElement===renderer.domElement;
    if(!locked&&G.mode==="play"&&!G.paused&&!G.overlay&&!G.freeze&&!isTouch&&!G.ending)pauseGame();
  });
  document.addEventListener("mousemove",e=>{
    if(document.pointerLockElement!==renderer.domElement)return;
    yawObj.rotation.y-=e.movementX*0.0022;
    pitchObj.rotation.x=clamp(pitchObj.rotation.x-e.movementY*0.0022,-1.5,1.5);
  });
  renderer.domElement.addEventListener("mousedown",e=>{
    if(G.mode!=="play"||G.paused||G.overlay||G.freeze)return;
    if(document.pointerLockElement!==renderer.domElement){lockPointer();return;}
    if(e.button===0)doInteract();
  });
}
function lockPointer(){
  if(isTouch||G.mode!=="play"||G.paused||G.overlay||G.freeze)return;
  try{
    const p=renderer.domElement.requestPointerLock();
    if(p&&p.catch)p.catch(()=>{});
  }catch(e){}
}
function toggleLamp(){
  G.lamp=!G.lamp;
  Snd.click();
  $("lampState").textContent="LAMPE [F] : "+(G.lamp?"ON":"OFF");
}

/* ================================================================
   ENTRÉES — TACTILE
   ================================================================ */
function bindTouch(){
  if(!isTouch)return;
  const place=(el,x,y,r)=>{el.style.left=(x-r)+"px";el.style.top=(y-r)+"px";};
  const jz=$("joyZone"),jb=$("joyBase"),js=$("joyStick");
  let jid=null,ox=0,oy=0;
  jz.addEventListener("pointerdown",e=>{
    jid=e.pointerId;ox=e.clientX;oy=e.clientY;
    jb.style.display=js.style.display="block";
    place(jb,ox,oy,55);place(js,ox,oy,24);
    jz.setPointerCapture(jid);
  });
  jz.addEventListener("pointermove",e=>{
    if(e.pointerId!==jid)return;
    let dx=e.clientX-ox,dy=e.clientY-oy;
    const d=Math.hypot(dx,dy)||1,m=Math.min(d,46);
    dx=dx/d*m;dy=dy/d*m;
    place(js,ox+dx,oy+dy,24);
    joy.x=dx/46;joy.y=dy/46;
  });
  const jend=e=>{if(e.pointerId!==jid)return;jid=null;joy.x=joy.y=0;
    jb.style.display=js.style.display="none";};
  jz.addEventListener("pointerup",jend);jz.addEventListener("pointercancel",jend);
  const lz=$("lookZone");
  let lid=null,lx=0,ly=0;
  lz.addEventListener("pointerdown",e=>{lid=e.pointerId;lx=e.clientX;ly=e.clientY;lz.setPointerCapture(lid);});
  lz.addEventListener("pointermove",e=>{
    if(e.pointerId!==lid)return;
    yawObj.rotation.y-=(e.clientX-lx)*0.005;
    pitchObj.rotation.x=clamp(pitchObj.rotation.x-(e.clientY-ly)*0.005,-1.5,1.5);
    lx=e.clientX;ly=e.clientY;
  });
  const lend=e=>{if(e.pointerId===lid)lid=null;};
  lz.addEventListener("pointerup",lend);lz.addEventListener("pointercancel",lend);
  $("btnE").addEventListener("pointerdown",e=>{e.preventDefault();if(G.mode==="play"&&!G.paused&&!G.overlay&&!G.freeze)doInteract();});
  $("btnRun").addEventListener("pointerdown",e=>{e.preventDefault();G.runHold=!G.runHold;$("btnRun").classList.toggle("tgl",G.runHold);});
  $("btnLamp").addEventListener("pointerdown",e=>{e.preventDefault();toggleLamp();$("btnLamp").classList.toggle("tgl",!G.lamp);});
  $("btnObj").addEventListener("pointerdown",e=>{e.preventDefault();
    if(G.mode!=="play"||G.paused||G.freeze)return;
    if(G.overlay){if(objPanelOpen)closePanel();}else openObjPanel();});
  $("btnPause").addEventListener("pointerdown",e=>{e.preventDefault();
    if(G.mode!=="play"||G.freeze)return;
    if(G.paused)resumeGame();else if(!G.overlay)pauseGame();});
}

/* ================================================================
   JOUEUR — DÉPLACEMENT & COLLISIONS
   ================================================================ */
let moving=false,bobT=0,stepT=0;
function blocked(px,pz){
  const r=0.42;
  for(const c of colliders){
    if(c.door&&c.door.open>0.7)continue;
    if(px>c.x1-r&&px<c.x2+r&&pz>c.z1-r&&pz<c.z2+r)return true;
  }
  return false;
}
function isOutside(){return yawObj.position.z>21.8||yawObj.position.z<-45.8;}
function updatePlayer(dt,t){
  let mf=(keys.KeyW?1:0)-(keys.KeyS?1:0)-joy.y;
  let ms=(keys.KeyD?1:0)-(keys.KeyA?1:0)+joy.x;
  G.crouch=!!(keys.ControlLeft||keys.ControlRight);
  const run=(keys.ShiftLeft||keys.ShiftRight||G.runHold)&&!G.crouch;
  const len=Math.hypot(mf,ms);
  moving=len>0.1;
  if(len>1){mf/=len;ms/=len;}
  const speed=G.crouch?1.7:(run?5.4:3.1);
  const a=yawObj.rotation.y;
  const dx=(-Math.sin(a)*mf+Math.cos(a)*ms)*speed*dt;
  const dz=(-Math.cos(a)*mf-Math.sin(a)*ms)*speed*dt;
  const p=yawObj.position;
  if(!blocked(p.x+dx,p.z))p.x+=dx;
  if(!blocked(p.x,p.z+dz))p.z+=dz;
  if(moving){
    bobT+=dt*speed*2.2;
    stepT-=dt;
    if(stepT<=0){
      Snd.noise(0.07,isOutside()?260:170,run?0.04:0.022);
      stepT=run?0.32:(G.crouch?0.7:0.48);
    }
  }
  const targetH=(G.crouch?1.05:1.7)+(moving?Math.sin(bobT)*0.045:0);
  p.y=lerp(p.y,targetH,dt*8);
  if(G.obj===0&&p.z<30)setObj(1);
}

/* ================================================================
   INTERACTIONS
   ================================================================ */
const ray=new THREE.Raycaster();
ray.far=3.4;
let hoverIt=null;
function setHover(it){
  if(it===hoverIt)return;
  if(hoverIt&&hoverIt.mesh.material&&hoverIt.mesh.material.emissive&&hoverIt._save!==undefined){
    hoverIt.mesh.material.emissive.setHex(hoverIt._save);
  }
  hoverIt=it;
  if(it&&it.mesh.material&&it.mesh.material.emissive){
    it._save=it.mesh.material.emissive.getHex();
    it.mesh.material.emissive.setHex(0x153246);
  }
  const pr=$("prompt");
  if(it){
    pr.textContent=(isTouch?"TOUCHER":"E")+" — Interagir · "+it.label;
    pr.style.display="block";
    $("reticle").classList.add("hot");
  }else{
    pr.style.display="none";
    $("reticle").classList.remove("hot");
  }
}
function updateInteract(){
  if(G.mode!=="play"||G.paused||G.overlay||G.freeze){setHover(null);return;}
  ray.setFromCamera({x:0,y:0},camera);
  const hits=ray.intersectObjects(INTER.map(i=>i.mesh),true);
  let found=null;
  for(const h of hits){
    let o=h.object;
    while(o&&!(o.userData&&o.userData.it))o=o.parent;
    if(o&&o.userData.it){
      if(h.distance<=o.userData.it.r)found=o.userData.it;
      break;
    }
  }
  setHover(found);
}
function doInteract(){
  if(hoverIt)hoverIt.use();
}

/* ================================================================
   L'ÉCHO
   ================================================================ */
const ECHO_SPOTS=[[0,10],[0,-5],[0,-24],[-11,8],[10,8],[10,-7],[-10,-7],[0,-38],[-10,-22]];
const CATCH_MSGS=[
  "Vous reprenez conscience au dernier point sûr. Quelque chose vous a… traversé. Votre montre retarde de quatre minutes.",
  "Le noir. Puis le froid. Puis votre propre voix, quelque part devant vous, qui répète votre dernier mot. Vous êtes revenu au point sûr.",
  "Vous ne vous souvenez pas d’avoir marché jusqu’ici. Sur la buée de votre visière, quelque chose a écrit : « PRESQUE »."
];
const E={active:false,timer:24,dur:0,x:0,z:0,prox:0};
function updateEcho(dt,t){
  if(G.mode!=="play"||!G.flags.inside||G.ending){
    E.prox=lerp(E.prox,0,dt*2);
    Snd.setAmb(isOutside(),E.prox);
    return;
  }
  const px=yawObj.position.x,pz=yawObj.position.z;
  if(!E.active){
    E.timer-=dt;
    G.exposure=clamp(G.exposure-5*dt,0,100);
    E.prox=lerp(E.prox,0,dt*1.5);
    if(E.timer<=0){
      E.active=true;
      E.dur=12+Math.random()*9;
      const c=ECHO_SPOTS[Math.floor(Math.random()*ECHO_SPOTS.length)];
      E.x=c[0];E.z=c[1];
      Snd.whisper();
    }
  }else{
    E.dur-=dt;
    const ddx=px-E.x,ddz=pz-E.z,d=Math.hypot(ddx,ddz);
    const sp=G.flags.genOn?1.6:1.0;
    if(d>0.4){E.x+=ddx/d*sp*dt;E.z+=ddz/d*sp*dt;}
    const prox=clamp(1-d/15,0,1);
    E.prox=lerp(E.prox,prox,dt*3);
    const hidden=(!G.lamp)&&(G.crouch||(isTouch&&!moving));
    let rate;
    if(prox<=0.02)rate=-4;
    else if(hidden)rate=-9;
    else rate=4+prox*(G.lamp?24:11)*(moving?1.3:1);
    G.exposure=clamp(G.exposure+rate*dt,0,100);
    if(E.dur<=0){
      E.active=false;
      E.timer=30+Math.random()*35*(G.flags.genOn?0.7:1);
    }
    if(G.exposure>=100){echoCatch();return;}
  }
  Snd.setAmb(isOutside(),E.prox);
}
function echoCatch(){
  E.active=false;E.timer=45;E.prox=0;
  G.exposure=30;
  G.freeze=true;
  $("blackout").style.opacity=1;
  Snd.whisper();Snd.error();
  setTimeout(()=>{
    yawObj.position.x=G.checkpoint[0];
    yawObj.position.z=G.checkpoint[1];
    yawObj.rotation.y=G.checkpoint[2]||0;
    pitchObj.rotation.x=0;
    $("blackout").style.opacity=0;
    G.freeze=false;
    showToast(CATCH_MSGS[Math.floor(Math.random()*CATCH_MSGS.length)],6000);
    saveGame(true);
  },1700);
}

/* ================================================================
   LUMIÈRES, ANNEAUX, EFFETS
   ================================================================ */
function updateLights(dt,t){
  for(const L of lampsL){
    const ud=L.userData;
    const base=(G.flags.genOn&&!ud.always)?ud.b1:ud.b0;
    let f=0.9+0.1*Math.sin(t*7+ud.fl)*Math.sin(t*13.3+ud.fl*1.7);
    if(!G.flags.genOn&&!ud.always)f*=0.72+0.28*Math.abs(Math.sin(t*2.4+ud.fl));
    if(E.prox>0.05)f*=1-E.prox*0.75*(0.5+0.5*Math.sin(t*31+ud.fl));
    L.intensity=base*f;
    if(ud.fix)ud.fix.material.emissiveIntensity=0.85*f;
  }
  lampSpot.intensity=lerp(lampSpot.intensity,G.lamp&&G.mode==="play"?1.7:0,dt*8);
}
function updateRings(dt){
  for(let i=0;i<ringMeshes.length;i++){
    const rm=ringMeshes[i];
    const tg=G.rings[i]*Math.PI/180;
    rm.rotation.z+=(tg-rm.rotation.z)*Math.min(1,dt*4);
    const dv=Math.abs(angDiff(G.rings[i],G.ringT[i]));
    rm.material.opacity=G.flags.aligned?0.8:(0.22+Math.max(0,1-dv/180)*0.35);
  }
}
function fx(t){
  const sh=E.prox*0.05;
  camera.position.set(
    (Math.random()-0.5)*sh,
    (Math.random()-0.5)*sh,
    0
  );
  $("dmg").style.opacity=clamp(E.prox-0.15,0,1)*0.9;
  const f=E.prox>0.06
    ?"contrast("+(1+E.prox*0.25).toFixed(3)+") saturate("+(1-E.prox*0.45).toFixed(3)+") hue-rotate("+(-E.prox*16).toFixed(1)+"deg)"
    :"";
  if(renderer.domElement.style.filter!==f)renderer.domElement.style.filter=f;
}
function updateHUDFrame(){
  $("expoFill").style.width=G.exposure.toFixed(0)+"%";
  $("expoFill").style.background=G.exposure>70
    ?"linear-gradient(90deg,#c03bff,#ff3b30)":"linear-gradient(90deg,#5a3bbf,#c03bff)";
  const sn=$("sensor");
  const lvl=E.active?Math.ceil(E.prox*5):0;
  sn.classList.toggle("on",E.active&&E.prox>0.12);
  const bars=sn.querySelectorAll(".bars i");
  for(let i=0;i<bars.length;i++)bars[i].classList.toggle("f",i<lvl);
}

/* ================================================================
   MENU / PAUSE / CYCLE DE VIE
   ================================================================ */
function hideScreens(){
  ["ui-menu","ui-howto","ui-credits","ui-pause","ui-panel","ui-end"].forEach(id=>$(id).classList.remove("show"));
}
function startGame(fromSave){
  const s=fromSave?readSave():null;
  const audio=G.audio;
  G=freshState();
  G.audio=audio;
  if(s){
    G.obj=s.obj||0;G.inv=s.inv||G.inv;G.flags=s.flags||G.flags;
    G.digits=s.digits||G.digits;G.slots=s.slots||G.slots;G.rings=s.rings||G.rings;
    G.taken=s.taken||{};G.doors=s.doors||{};
    G.checkpoint=s.checkpoint||G.checkpoint;
    G.exposure=s.exposure||0;
    if(s.lamp!==undefined)G.lamp=s.lamp;
  }
  if(!fromSave)clearSave();
  buildWorld();
  yawObj.position.set(s?s.pos[0]:0,1.7,s?s.pos[1]:48);
  yawObj.rotation.y=s?(s.pos[2]||0):0;
  pitchObj.rotation.x=0;
  G.mode="play";
  E.active=false;E.timer=26;E.prox=0;E.dur=0;
  hideScreens();
  $("hud").style.display="block";
  if(isTouch)$("touch").style.display="block";
  $("lampState").textContent="LAMPE [F] : "+(G.lamp?"ON":"OFF");
  updateObjHUD();refreshInv();
  Snd.init();Snd.setMute();
  showToast(fromSave?"Reprise de la mission. La station vous attendait.":"Mission : rejoindre la station relais KER-9 et restaurer la liaison.");
  setTimeout(lockPointer,80);
}
function quitToMenu(){
  if(G.mode==="play"&&!G.ending)saveGame(true);
  G.mode="menu";G.paused=false;G.overlay=false;G.freeze=false;
  hideScreens();
  $("hud").style.display="none";
  $("touch").style.display="none";
  $("blackout").style.opacity=0;
  renderer.domElement.style.filter="";
  $("ui-menu").classList.add("show");
  $("bCont").style.display=hasSave()?"block":"none";
  if(document.pointerLockElement)document.exitPointerLock();
}
function pauseGame(){
  if(G.mode!=="play"||G.overlay||G.freeze)return;
  G.paused=true;
  $("ui-pause").classList.add("show");
  if(document.pointerLockElement)document.exitPointerLock();
}
function resumeGame(){
  G.paused=false;
  $("ui-pause").classList.remove("show");
  $("ui-howto").classList.remove("show");
  lockPointer();
}
function menuCam(t){
  const a=t*0.055;
  yawObj.position.set(Math.sin(a)*26,7+Math.sin(t*0.13)*1.5,38+Math.cos(a)*15);
  const dx=0-yawObj.position.x,dz=10-yawObj.position.z;
  yawObj.rotation.y=Math.atan2(-dx,-dz);
  pitchObj.rotation.x=-0.16;
  camera.position.set(0,0,0);
}
function audioLabel(){
  const txt="▸ AUDIO : "+(G.audio?"ACTIVÉ":"COUPÉ");
  $("bAudio").textContent=txt;$("bAudio2").textContent=txt;
}
let howFrom="menu";
function bindUI(){
  $("bNew").onclick=()=>{Snd.init();startGame(false);};
  $("bCont").onclick=()=>{Snd.init();startGame(true);};
  $("bHow").onclick=()=>{howFrom="menu";$("ui-menu").classList.remove("show");$("ui-howto").classList.add("show");};
  $("bHow2").onclick=()=>{howFrom="pause";$("ui-pause").classList.remove("show");$("ui-howto").classList.add("show");};
  $("bHowBack").onclick=()=>{
    $("ui-howto").classList.remove("show");
    $(howFrom==="menu"?"ui-menu":"ui-pause").classList.add("show");
  };
  $("bCred").onclick=()=>{$("ui-menu").classList.remove("show");$("ui-credits").classList.add("show");};
  $("bCredBack").onclick=()=>{$("ui-credits").classList.remove("show");$("ui-menu").classList.add("show");};
  $("bAudio").onclick=$("bAudio2").onclick=()=>{G.audio=!G.audio;Snd.setMute();audioLabel();};
  $("bResume").onclick=resumeGame;
  $("bSave").onclick=()=>{saveGame(false);};
  $("bQuit").onclick=quitToMenu;
  $("bPanelClose").onclick=()=>{closePanel();};
  $("bEndMenu").onclick=()=>{clearSave();quitToMenu();};
  $("bEndReplay").onclick=()=>{clearSave();startGame(false);};
  audioLabel();
}

/* ================================================================
   BOUCLE
   ================================================================ */
function animate(){
  requestAnimationFrame(animate);
  const dt=Math.min(clock.getDelta(),0.05),t=clock.elapsedTime;
  if(G.mode==="menu"){
    menuCam(t);
  }else if(G.mode==="play"&&!G.paused&&!G.freeze){
    if(!G.overlay)updatePlayer(dt,t);
    updateEcho(dt,t);
    updateInteract();
  }
  updateDoors(dt);
  updateLights(dt,t);
  updateSnow(dt,t);
  updateRings(dt);
  for(const an of ANIM)an.u(dt,t);
  if(G.mode==="play")fx(t);
  updateHUDFrame();
  renderer.render(scene,camera);
}

/* ================================================================
   DÉMARRAGE
   ================================================================ */
function boot(){
  initGL();
  if(!WEBGL_OK)return;
  bindUI();
  bindInput();
  bindTouch();
  buildWorld();
  $("bCont").style.display=hasSave()?"block":"none";
  animate();
}
boot();
