import * as THREE from 'three';
import { coverUrl } from './artwork.js';
// 3D wall shelf: oak ledges, spine-out cases, pull-out with 360 momentum spin.
// Print materials are unlit (MeshBasicMaterial); dim plane always tracks BEHIND
// the pulled case's rotated extent (fixes the diagonal dim artefact).
function tex(draw,w=512,h=832){ const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);
  const t=new THREE.CanvasTexture(c); t.anisotropy=8; t.colorSpace=THREE.SRGBColorSpace; return t; }
function faceTex(game,kind,img){
  return tex((x,w,h)=>{
    const s2=game.platforms.includes('switch2')&&game._platform!=='switch1';
    x.fillStyle=s2?'#c8000f':'#f2efe8'; x.fillRect(0,0,w,h);
    if(kind==='spine'){ x.save();x.translate(w/2,h-30);x.rotate(-Math.PI/2);x.fillStyle=s2?'#fff':'#191713';
      x.font='700 44px Archivo,sans-serif';x.textAlign='left';x.fillText(game.title,0,14,w-160);x.restore();
      x.fillStyle=s2?'#fff':'#e60012';x.font='700 30px Archivo';x.fillText(s2?'2':'S',w/2-10,52); return; }
    x.fillStyle=s2?'#fff':'#e60012'; x.fillRect(0,0,w,86);
    x.fillStyle='#fff'; x.font='800 40px Archivo'; x.fillText(s2?'Nintendo Switch 2':'Nintendo Switch',24,56);
    if(img){ x.drawImage(img,0,86,w,h-86); }
    else { x.fillStyle='#191713'; x.font='800 54px Archivo';
      wrap(x,game.title,28,220,w-56,62); x.font='28px IBM Plex Mono'; x.fillText(kind==='back'?(game.series||''):'Artwork loading / recreation',28,h-60); }
  }, kind==='spine'?128:512, 832);
}
function wrap(x,text,px,py,max,lh){ const words=text.split(' ');let line='';
  for(const wd of words){ if(x.measureText(line+wd).width>max){x.fillText(line,px,py);py+=lh;line='';} line+=wd+' '; } x.fillText(line,px,py); }

export async function renderShelf(container, games, onInfo){
  container.innerHTML='<div id="shelfWrap"><div id="shelfCtl"><button id="shZoomIn">+</button><button id="shZoomOut">−</button><button id="shReset">Reset</button><button id="shFull">Full screen</button></div><div id="shelfInfo">Tap a case to pull it out. Drag or flick to spin.</div></div>';
  const wrapEl=container.querySelector('#shelfWrap'), info=container.querySelector('#shelfInfo');
  const renderer=new THREE.WebGLRenderer({antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2)); wrapEl.appendChild(renderer.domElement);
  const scene=new THREE.Scene(); scene.background=new THREE.Color(0xe9e2d4);
  const camera=new THREE.PerspectiveCamera(42,1,0.01,10);
  let camZ=1.05; const targetZ=()=>camZ;
  scene.add(new THREE.AmbientLight(0xffffff,1.15));
  const wall=new THREE.Mesh(new THREE.PlaneGeometry(4,2.4),new THREE.MeshStandardMaterial({color:0xe3dac8,roughness:.95}));
  wall.position.z=-0.09; scene.add(wall);
  const perRow=Math.max(6,Math.min(14,Math.ceil(games.length/3)||6));
  const rows=Math.ceil(games.length/perRow)||1;
  const caseW=0.105,caseH=0.17,caseD=0.0105,gap=0.004;
  const shelfW=perRow*(caseD+gap)+0.08;
  for(let r=0;r<rows;r++){ const y=0.24-r*0.24;
    const ledge=new THREE.Mesh(new THREE.BoxGeometry(shelfW,0.014,0.055),new THREE.MeshStandardMaterial({color:0xb98a5a,roughness:.7}));
    ledge.position.set(0,y-caseH/2-0.007,0.012); scene.add(ledge);
    const lip=new THREE.Mesh(new THREE.BoxGeometry(shelfW,0.02,0.006),ledge.material);
    lip.position.set(0,y-caseH/2+0.004,0.04); scene.add(lip); }
  const cases=[];
  games.forEach((g,i)=>{
    const s2=g._platform==='switch2'||(!g._platform&&g.platforms.includes('switch2'));
    const shell=new THREE.MeshPhysicalMaterial({color:s2?0xd80012:0xf5f2ea,roughness:.25,transparent:true,opacity:.96});
    const mats=[shell,shell,shell,shell,
      new THREE.MeshBasicMaterial({map:faceTex(g,'front')}),
      new THREE.MeshBasicMaterial({map:faceTex(g,'back')})];
    // spine on -x face via thin plane for readable title
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(caseW,caseH,caseD),mats);
    const spine=new THREE.Mesh(new THREE.PlaneGeometry(caseD,caseH),new THREE.MeshBasicMaterial({map:faceTex(g,'spine')}));
    spine.rotation.y=-Math.PI/2; spine.position.x=-caseW/2-0.0004; mesh.add(spine);
    const row=Math.floor(i/perRow), col=i%perRow;
    mesh.userData={game:g,home:new THREE.Vector3(-shelfW/2+0.04+col*(caseD+gap)+caseD/2,0.24-row*0.24,0)};
    mesh.position.copy(mesh.userData.home); mesh.rotation.y=Math.PI/2; // spine out
    scene.add(mesh); cases.push(mesh);
    coverUrl(g).then(url=>{ if(!url)return; const img=new Image(); img.crossOrigin='anonymous';
      img.onload=()=>{ mesh.material[4].map=faceTex(g,'front',img); mesh.material[4].needsUpdate=true; }; img.src=url; });
  });
  const dim=new THREE.Mesh(new THREE.PlaneGeometry(4,2.4),new THREE.MeshBasicMaterial({color:0x14120e,transparent:true,opacity:0,depthWrite:false}));
  scene.add(dim);
  let pulled=null,rotY=0,rotX=0,vel=0,dragging=false,lastX=0,lastY=0,lastT=0,moved=0;
  const ray=new THREE.Raycaster(), ptr=new THREE.Vector2();
  function resize(){ const w=wrapEl.clientWidth,h=wrapEl.clientHeight; renderer.setSize(w,h); camera.aspect=w/h; camera.updateProjectionMatrix(); }
  resize(); addEventListener('resize',resize);
  function pull(mesh){ if(pulled&&pulled!==mesh) putBack(); pulled=mesh; rotY=0;rotX=0;vel=0;
    info.innerHTML=`<b>${mesh.userData.game.title}</b><br>${mesh.userData.game.series||''} · ${mesh.userData.game._platform==='switch2'?'Switch 2':'Switch'}<br><span class="mut">Drag or flick to spin · tap case to put back</span>`;
    onInfo?.(mesh.userData.game); }
  function putBack(){ if(!pulled)return; pulled.position.copy(pulled.userData.home); pulled.rotation.set(0,Math.PI/2,0); pulled=null; dim.material.opacity=0;
    info.textContent='Tap a case to pull it out. Drag or flick to spin.'; }
  const el=renderer.domElement; el.style.touchAction='none';
  el.addEventListener('pointerdown',e=>{ dragging=true;moved=0;lastX=e.clientX;lastY=e.clientY;lastT=performance.now();vel=0; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove',e=>{ if(!dragging||!pulled)return;
    const dx=e.clientX-lastX,dy=e.clientY-lastY,now=performance.now(),dt=Math.max(1,now-lastT);
    rotY+=dx*0.012; rotX=Math.max(-0.55,Math.min(0.55,rotX+dy*0.006));
    vel=dx*0.012/(dt/1000); moved+=Math.abs(dx)+Math.abs(dy); lastX=e.clientX;lastY=e.clientY;lastT=now; });
  el.addEventListener('pointerup',e=>{ dragging=false;
    if(moved<6){ const r=el.getBoundingClientRect();
      ptr.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);
      ray.setFromCamera(ptr,camera); const hit=ray.intersectObjects(cases,false)[0];
      if(hit){ hit.object===pulled?putBack():pull(hit.object); } else if(pulled) putBack(); }
    if(Math.abs(vel)<0.35) vel=0; });
  el.addEventListener('wheel',e=>{ e.preventDefault(); camZ=Math.max(0.42,Math.min(1.5,camZ+e.deltaY*0.001)); },{passive:false});
  container.querySelector('#shZoomIn').onclick=()=>camZ=Math.max(0.42,camZ-0.15);
  container.querySelector('#shZoomOut').onclick=()=>camZ=Math.min(1.5,camZ+0.15);
  container.querySelector('#shReset').onclick=()=>{camZ=1.05;putBack();};
  container.querySelector('#shFull').onclick=()=>{ if(document.fullscreenElement)document.exitFullscreen();
    else wrapEl.requestFullscreen?.().catch(()=>wrapEl.classList.toggle('immersive')); setTimeout(resize,300); };
  let prev=performance.now();
  (function animate(now){ requestAnimationFrame(animate); const dt=Math.min(0.05,(now-prev)/1000); prev=now;
    camera.position.set(0,0.02,targetZ()); camera.lookAt(0,0.02,0);
    if(pulled){ if(!dragging&&vel){ rotY+=vel*dt; vel*=Math.exp(-1.15*dt); if(Math.abs(vel)<0.02)vel=0; }
      pulled.position.lerp(new THREE.Vector3(0,0.03,0.34),0.16);
      pulled.rotation.set(rotX,rotY,0);
      // dim plane strictly behind the case's rotated depth extent
      const extent=Math.abs(Math.sin(rotY))*caseW/2+Math.abs(Math.cos(rotY))*caseD/2;
      dim.position.z=pulled.position.z-extent-0.02; dim.material.opacity+=(0.44-dim.material.opacity)*0.15;
    }
    renderer.render(scene,camera); })(prev);
  if(!games.length) info.textContent='No unlocked games yet — scan a case to start your shelf.';
}
