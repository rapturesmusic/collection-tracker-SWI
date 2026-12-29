import * as THREE from 'three';
import { coverUrl, scanFor, textureUrl } from './artwork.js?v=20261229-mobile3';
// 3D wall shelf matching the Muse tracker: 3-tier oak ledges w/ front lips +
// black steel brackets on a plaster wall, real case proportions
// (105 x 170 x 10.5 mm), spine-out with seeded lean, soft shadows, slight
// perspective camera, tap pull-out, 360 momentum spin, zoom/fullscreen,
// small info box. Print is unlit; the dim plane always tracks BEHIND the
// pulled case's rotated extent (no diagonal line across the case).
const CW=0.105,CH=0.17;
const FOV=25; // longer lens: flatter, less perspective stretch at shelf edges
const CD=0.0105;
// Shelf geometry (metres, both angles): wall face z=-0.085. A spine-out case
// occupies CW (105mm) of depth. Case centre z=CASE_Z puts its back at
// -0.078 (7mm off wall) and spine front at +0.027. Ledge spans z -0.082..+0.034
// (116mm deep, centre -0.024) so the whole case sits on it; front lip back
// face is at +0.0275, 0.5mm in front of the spine — nothing overhangs.
const CASE_Z=-0.0255, LEDGE_D=0.116, LEDGE_Z=-0.024, LIP_Z=0.031;
function seeded(s){ let h=2166136261; for(const c of String(s)){h^=c.codePointAt(0);h=Math.imul(h,16777619);} return ()=>{h=Math.imul(h^h>>>15,2246822519);h^=h>>>13;return (h>>>0)/4294967295;}; }
let MAXANISO=16;
// Mobile memory guard: 46 cases x full-size face/spine canvases + 2K oak
// clones + 2K wall/env maps blew past iOS Safari's GPU budget and crashed
// the tab on shelf open. Phones keep ALL case art loaded (front, back and
// spine for every case, never unloaded on pull) but right-sized by a
// memory budget with no mipmaps, scans decoded one case at a time.
// (RGB565/RGB5_A1 were evaluated: three r160 cannot upload 565, and
// packing 5551 needs a full canvas readback per texture.) Desktop is
// untouched (120fps).
const MOBILE=(typeof matchMedia!=='undefined'&&matchMedia('(pointer:coarse)').matches)
  ||(typeof innerWidth!=='undefined'&&innerWidth<768);
const TS=MOBILE?0.5:1; // canvas texture scale (desktop face canvas)
// Mobile art plan, set in buildShelf once the case count is known.
// Budget: <=76MiB GPU for all case art, RGBA, no mipmaps (mipmaps alone
// added a third again). 46 cases -> 320x520 faces + 128x768 spines =
// 75.6MiB; smaller shelves get 384/512px faces.
let ART={faceW:320,faceH:520,spineW:128,spineH:768,bytes:0};
function setArtPlan(count){
  const budget=76*1048576, spineBytes=128*768*4;
  let faceW=192;
  for(const w of [512,448,384,320,288,256,224,192]){
    const h=Math.round(w*1.625);
    if(count*(2*w*h*4+spineBytes)<=budget){ faceW=w; break; } }
  const faceH=Math.round(faceW*1.625);
  ART={faceW,faceH,spineW:128,spineH:768,
    bytes:count*(2*faceW*faceH*4+spineBytes)};
  return ART; }
// Shared geometry cache: tripled segment counts must not mean per-case geometry.
const _geoCache=new Map();
function boxGeo(w,h,d){ const k=`b${w},${h},${d}`; const sg=MOBILE?1:3; if(!_geoCache.has(k))_geoCache.set(k,new THREE.BoxGeometry(w,h,d,sg,sg,sg)); return _geoCache.get(k); }
function planeGeo(w,h,sx=3,sy=3){ if(MOBILE){sx=Math.min(sx,2);sy=Math.min(sy,2);} const k=`p${w},${h},${sx},${sy}`; if(!_geoCache.has(k))_geoCache.set(k,new THREE.PlaneGeometry(w,h,sx,sy)); return _geoCache.get(k); }
function ctex(w,h,draw){ const c=document.createElement('canvas');c.width=w;c.height=h;draw(c.getContext('2d'),w,h);
  const t=new THREE.CanvasTexture(c);t.anisotropy=MAXANISO;t.colorSpace=THREE.SRGBColorSpace;
  if(MOBILE){ t.generateMipmaps=false; t.minFilter=THREE.LinearFilter; t.anisotropy=1; }
  return t; }
// Case-art texture: sRGB RGBA; on phones ctex already drops mipmaps
// and anisotropy, and ART sizes keep the whole set inside budget.
const artTex=(w,h,draw)=>ctex(w,h,draw);
function disposeTex(t){ if(!t) return; t.dispose();
  const img=t.image; // free the canvas backing store, not just the GPU copy
  if(img&&img.tagName==='CANVAS'){ img.width=0; img.height=0; } }
// Printed paper: lit MeshStandardMaterial, roughness ~0.5, so covers
// and spines sit slightly darker in shadow and brighter toward the
// window. No saturation filter; lights are balanced to keep art vivid.
let _requestRender=()=>{};
const printMat=map=>new THREE.MeshStandardMaterial({map:map||null,roughness:0.5,
  metalness:0,envMapIntensity:MOBILE?0:0.35,color:map?0xffffff:0xf3efe4});
function wrap(x,text,px,py,max,lh){ const words=String(text).split(' ');let line='';
  for(const wd of words){ if(x.measureText(line+wd).width>max&&line){x.fillText(line,px,py);py+=lh;line='';} line+=wd+' '; } x.fillText(line.trim(),px,py); return py; }
// Real 2K oak photo texture (Poly Haven "Oak Veneer 01", CC0), bundled
// as SVG-wrapped WebP: colour + roughness + OpenGL normal, grain rotated horizontal.
// No drawn knots. Each shelf row clones the maps with its own offset.
const _oakBase={};
function oakMaps(){
  if(_oakBase.diff) return _oakBase;
  _oakBase.clones=[];
  const load=(file,srgb)=>{ const t=new THREE.TextureLoader().load(
      'assets/oak/'+file,()=>{ if(MOBILE&&t.image){ // 2K->512: clones each upload separately
          const c=document.createElement('canvas'); c.width=c.height=512;
          c.getContext('2d').drawImage(t.image,0,0,512,512); t.image=c; }
        t.needsUpdate=true;
        for(const c of _oakBase.clones){ if(MOBILE)c.image=t.image; c.needsUpdate=true; }
        _requestRender(); });
    t.wrapS=t.wrapT=THREE.RepeatWrapping; t.anisotropy=MAXANISO;
    t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace; return t; };
  _oakBase.diff=load('oak_diff_2k.svg',true);
  _oakBase.rough=load('oak_rough_2k.svg',false);
  _oakBase.normal=load('oak_nor_gl_2k.svg',false);
  return _oakBase;
}
function oakMaterial(row,frontFace,shelfW,dark){
  if(MOBILE) return new THREE.MeshStandardMaterial({ // no oak maps on phones
    color:dark?0x6e4f30:0x8a6238,roughness:0.8,envMapIntensity:0});
  const base=oakMaps(), maps={};
  for(const k of ['diff','rough','normal']){
    const t=base[k].clone(); base.clones.push(t);
    if(base[k].image) t.needsUpdate=true;
    t.repeat.set(Math.max(0.12,shelfW/1.83),frontFace?0.012:0.07);
    t.offset.set((row*0.37)%1,(row*0.53+(frontFace?0.31:0))%1);
    maps[k]=t;
  }
  return new THREE.MeshStandardMaterial({map:maps.diff,
    roughnessMap:maps.rough,roughness:1,normalMap:maps.normal,
    normalScale:new THREE.Vector2(0.55,0.55),
    color:dark?0x9a8878:0xffffff,envMapIntensity:0.45});
}
// 2K painted plaster: periodic value-noise heightfield -> colour + normal
// maps. Fine grain only, no blotches; wraps seamlessly (correct tiling).
function wallMaps(dark){
  if(MOBILE) return {map:null,normalMap:null}; // flat plaster colour on phones
  const W=512,H=512; // grain tile, tiled 4x4 into the 2K maps below
  const lat=(n,seed)=>{ const r=seeded(seed),g=new Float32Array(n*n);
    for(let i=0;i<n*n;i++)g[i]=r(); return g; };
  const layers=[[8,0.55],[16,0.28],[32,0.16],[64,0.10],[128,0.06],[256,0.035]]
    .map(([n,a])=>({n,a,g:lat(n,'plaster'+n)}));
  const height=new Float32Array(W*H);
  for(const {n,a,g} of layers){
    for(let y=0;y<H;y++){ const fy=y/H*n, y0=Math.floor(fy)%n, y1=(y0+1)%n;
      let ty=fy-Math.floor(fy); ty=ty*ty*(3-2*ty);
      for(let x=0;x<W;x++){ const fx=x/W*n, x0=Math.floor(fx)%n, x1=(x0+1)%n;
        let tx=fx-Math.floor(fx); tx=tx*tx*(3-2*tx);
        const v=(g[y0*n+x0]*(1-tx)+g[y0*n+x1]*tx)*(1-ty)
              +(g[y1*n+x0]*(1-tx)+g[y1*n+x1]*tx)*ty;
        height[y*W+x]+=v*a; } } }
  const cc=document.createElement('canvas'); cc.width=cc.height=W;
  const nc=document.createElement('canvas'); nc.width=nc.height=W;
  const cx=cc.getContext('2d'), nx=nc.getContext('2d');
  const cImg=cx.createImageData(W,H), nImg=nx.createImageData(W,H);
  const base=dark?[62,57,50]:[172,163,150]; // mid-tone warm grey
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
    const i=y*W+x, h=height[i], o=i*4;
    const shade=0.94+ (h-0.55)*0.22;
    cImg.data[o]=base[0]*shade; cImg.data[o+1]=base[1]*shade;
    cImg.data[o+2]=base[2]*shade; cImg.data[o+3]=255;
    const dx=(height[y*W+(x+1)%W]-height[y*W+(x-1+W)%W])*2.2;
    const dy=(height[((y+1)%H)*W+x]-height[((y-1+H)%H)*W+x])*2.2;
    const inv=1/Math.hypot(dx,dy,1);
    nImg.data[o]=(-dx*inv*0.5+0.5)*255; nImg.data[o+1]=(dy*inv*0.5+0.5)*255;
    nImg.data[o+2]=(inv*0.5+0.5)*255; nImg.data[o+3]=255; }
  cx.putImageData(cImg,0,0); nx.putImageData(nImg,0,0);
  const tile=src=>{ if(MOBILE) return src; // 512 tile + repeat, same grain scale
    const big=document.createElement('canvas');
    big.width=big.height=2048; const bx=big.getContext('2d');
    for(let ty=0;ty<4;ty++)for(let tx=0;tx<4;tx++) bx.drawImage(src,tx*512,ty*512);
    return big; };
  const mk=(cv,srgb)=>{ const t=new THREE.CanvasTexture(cv);
    t.wrapS=t.wrapT=THREE.RepeatWrapping; t.repeat.set(MOBILE?8:2,MOBILE?4.8:1.2);
    t.anisotropy=MAXANISO; if(srgb)t.colorSpace=THREE.SRGBColorSpace;
    else t.colorSpace=THREE.NoColorSpace; return t; };
  return {map:mk(tile(cc),true),normalMap:mk(tile(nc),false)};
}
const isS2=g=>g._platform==='switch2'||(!g._platform&&g.platforms?.includes('switch2'));
function spineTex(g){ const s2=isS2(g); return artTex(MOBILE?ART.spineW:192,MOBILE?ART.spineH:2048,(x,w0,h0)=>{ x.scale(w0/96,h0/1024); const w=96,h=1024;
  x.fillStyle=s2?'#d80012':'#f7f4ec';x.fillRect(0,0,w,h);
  x.fillStyle=s2?'rgba(255,255,255,.07)':'rgba(0,0,0,.07)';x.fillRect(0,0,7,h);x.fillRect(w-7,0,7,h);
  x.fillStyle=s2?'#fff':'#e60012'; x.beginPath(); if(x.roundRect)x.roundRect(18,16,w-36,64,10); else x.rect(18,16,w-36,64); x.fill();
  x.fillStyle=s2?'#d80012':'#fff';x.font='800 40px Archivo,sans-serif';x.textAlign='center';
  x.fillText(s2?'2':'S',w/2,62);
  x.save();x.translate(w/2+16,h-120);x.rotate(-Math.PI/2);x.textAlign='left';
  x.fillStyle=s2?'#fff':'#191713'; let fs=46; x.font=`700 ${fs}px Archivo,sans-serif`;
  while(x.measureText(g.title).width>h-280&&fs>20){fs-=2;x.font=`700 ${fs}px Archivo,sans-serif`;}
  x.fillText(g.title,0,0); x.restore();
  if(g.publisher){ x.save();x.translate(w/2-26,h-26);x.rotate(-Math.PI/2);x.textAlign='left';
    x.fillStyle=s2?'rgba(255,255,255,.85)':'#6d675d';x.font='600 21px Archivo,sans-serif';
    x.fillText(String(g.publisher).toUpperCase().slice(0,26),0,0);x.restore(); } }); }
function faceTex(g,kind,img){ const s2=isS2(g);
  const cw=MOBILE?ART.faceW:1024*TS, ch=MOBILE?ART.faceH:1664*TS;
  return artTex(cw,ch,(x,w0,h0)=>{ x.scale(w0/512,h0/832); const w=512,h=832;
  x.fillStyle=s2?'#d80012':'#f7f4ec';x.fillRect(0,0,w,h);
  x.fillStyle=s2?'#d80012':'#e60012';x.fillRect(0,0,w,74);
  x.fillStyle='#fff';x.font='800 34px Archivo,sans-serif';x.textAlign='left';
  x.fillText(s2?'Nintendo Switch 2':'Nintendo Switch',22,49);
  if(img){
    const iw=img.naturalWidth||img.width,ih=img.naturalHeight||img.height;
    const scale=Math.max(w/iw,(h-74)/ih),dw=iw*scale,dh=ih*scale;
    x.save();x.beginPath();x.rect(0,74,w,h-74);x.clip();
    x.drawImage(img,(w-dw)/2,74+(h-74-dh)/2,dw,dh);x.filter='none';x.restore();
  } else {
    const hues=[8,28,200,150,265,330]; const hue=hues[Math.abs([...g.id].reduce((a,c)=>a+c.charCodeAt(0),0))%hues.length];
    const gr=x.createLinearGradient(0,74,0,h);gr.addColorStop(0,`hsl(${hue},45%,72%)`);gr.addColorStop(1,`hsl(${hue},55%,42%)`);
    x.fillStyle=gr;x.fillRect(0,74,w,h-74);
    x.fillStyle='rgba(255,255,255,.94)';x.font='800 56px Archivo,sans-serif';
    wrap(x,kind==='back'?(g.series||g.title):g.title,30,230,w-60,64);
    x.font='26px "IBM Plex Mono",monospace';
    x.fillText(kind==='back'?'Back cover recreation':'Cover recreation',30,h-44); }
  const sh=x.createLinearGradient(0,0,w,0);sh.addColorStop(0,'rgba(255,255,255,.03)');
  sh.addColorStop(.08,'rgba(255,255,255,0)');sh.addColorStop(.94,'rgba(0,0,0,0)');sh.addColorStop(1,'rgba(0,0,0,.03)');
  x.fillStyle=sh;x.fillRect(0,0,w,h); }); }

// Real retail scan texture, full-bleed (scan already carries the banner).
// region = [x0,x1] fractions for cropping a panel out of a full wrap
// (back|spine|front = 104|10.5|104mm).
function scanTex(img,w,h,region){
  return artTex(w,h,(x)=>{
    const iw=img.naturalWidth||img.width, ih=img.naturalHeight||img.height;
    const sx=region?iw*region[0]:0, sw=region?iw*(region[1]-region[0]):iw;
    x.drawImage(img,sx,0,sw,ih,0,0,w,h); // no saturation filter: lit print
  });
}
const WRAP={back:[0,0.476],spine:[0.476,0.524],front:[0.524,1]};
function loadImg(url){ return new Promise((res,rej)=>{ const img=new Image();
  img.crossOrigin='anonymous'; img.onload=()=>res(img); img.onerror=rej; img.src=url; }); }
let _scanQueue=Promise.resolve(), _scanStarted=false;
function queueScan(job){ // phones: one case at a time, staged, after first paint
  if(!_scanStarted){ _scanStarted=true;
    _scanQueue=new Promise(r=>setTimeout(r,350)); }
  const run=async()=>{ try{ await job(); }catch(e){}
    await new Promise(r=>setTimeout(r,40)); }; // yield between cases/rows
  _scanQueue=_scanQueue.then(run,run); return _scanQueue;
}
async function loadSpine(g,spineMats,scan){
  scan??=await scanFor(g).catch(()=>null);
  const spineUrl=scan&&(scan.spine||scan.wrap);
  if(!spineUrl) return;
  const img=await loadImg(textureUrl(spineUrl,scan.spine?450:2100));
  const t=scanTex(img,192,1536,scan.spine?null:WRAP.spine);
  spineMats.forEach(m=>{ const old=m.map; m.map=t; if(old&&old!==t)disposeTex(old);
    m.color.set(0xffffff); m.needsUpdate=true; }); _requestRender();
}
async function loadFaces(g,front,back){ // desktop path
  const scan=await scanFor(g).catch(()=>null);
  if(!scan){ const url=await coverUrl(g,{deep:true}).catch(()=>null);
    if(url){ const img=await loadImg(textureUrl(url,1400));
      const old=front.map; front.map=faceTex(g,'front',img); disposeTex(old);
      front.color.set(0xffffff); front.needsUpdate=true; _requestRender(); }
    return; }
  const jobs=[];
  const setFace=(mat,url,region)=>{ if(!url)return;
    jobs.push(loadImg(textureUrl(url,900)).then(img=>{
      const old=mat.map; mat.map=scanTex(img,936,1530,region);
      disposeTex(old); mat.color.set(0xffffff); mat.needsUpdate=true;
      _requestRender(); }).catch(()=>{})); };
  setFace(front,scan.cover||scan.wrap,scan.cover?null:WRAP.front);
  setFace(back,scan.back||scan.wrap,scan.back?null:WRAP.back);
  await Promise.all(jobs);
}
// Phones: ALL case art stays loaded. Recreations are drawn up front for
// every front/back/spine; scans then replace them one case at a time
// (staged queue, sequential decodes, each source image decoded once and
// sliced for front/spine/back when it is a full wrap). Nothing is ever
// unloaded when a case is pulled or put back.
async function loadCaseArt(g,front,back,spineMats){
  const scan=await scanFor(g).catch(()=>null);
  const setTex=(mats,tex)=>{ for(const m of mats){ const old=m.map; m.map=tex;
      if(old&&old!==tex)disposeTex(old);
      m.color.set(0xffffff); m.needsUpdate=true; } _requestRender(); };
  if(!scan){ const url=await coverUrl(g,{deep:true}).catch(()=>null);
    if(url){ const img=await loadImg(textureUrl(url,512)).catch(()=>null);
      if(img) setTex([front],faceTex(g,'front',img)); }
    return; }
  // [materials, url, region, outW, outH, fetchW]
  const parts=[
    [[front],scan.cover||scan.wrap,scan.cover?null:WRAP.front,ART.faceW,ART.faceH,scan.cover?512:1024],
    [[back],scan.back||scan.wrap,scan.back?null:WRAP.back,ART.faceW,ART.faceH,scan.back?512:1024],
    [spineMats,scan.spine||scan.wrap,scan.spine?null:WRAP.spine,ART.spineW,ART.spineH,scan.spine?256:1024],
  ].filter(p=>p[1]);
  const byUrl=new Map(); // wrap: one decode serves all three panels
  for(const p of parts){ if(!byUrl.has(p[1])) byUrl.set(p[1],[]);
    byUrl.get(p[1]).push(p); }
  for(const [url,group] of byUrl){
    const fetchW=Math.max(...group.map(p=>p[5]));
    const img=await loadImg(textureUrl(url,fetchW)).catch(()=>null);
    if(!img) continue;
    for(const [mats,,region,w,h] of group) setTex(mats,scanTex(img,w,h,region));
    // img reference dropped here; next decode starts only after this one
  }
}
// Returns {loadFaces, unloadFaces} for the pull/put-back hooks. Desktop
// loads everything immediately, as before. Phones queue every case's
// full art through the staged loader and never unload it.
function applyScans(g,front,back,spineMats){
  if(MOBILE){ queueScan(()=>loadCaseArt(g,front,back,spineMats));
    return {loadFaces:()=>Promise.resolve(),unloadFaces:()=>{}}; }
  loadFaces(g,front,back).catch(()=>{});
  loadSpine(g,spineMats).catch(()=>{});
  return {loadFaces:()=>Promise.resolve(),unloadFaces:()=>{}};
}

// ---- Real Switch case model (researched spec) ----
// Real case: 170 x 105 x 10-11mm polypropylene (No.5 PP), clear S1 /
// translucent red S2, same mould both generations. Paper wrap is
// 208 x 161mm = 99mm front + 10mm spine + 99mm back, sitting in a clear
// outer sleeve: artwork is INSET ~3mm at the sides and ~4.5mm top/bottom
// inside a raised plastic tray frame, front face slightly recessed.
// Corners are SMALL moulded radii (~2.5mm plan corner, ~0.4-0.7mm edge
// break) with flat faces between them — a real case is a flat-faced slab,
// not a pillow. Every part (caps, frame, sleeve, lips) shares the same
// 105 x 170 x 10.5mm silhouette so no part humps past another at a corner.
// Spine is a living hinge; opening edge has two lips with
// a centre seam + thumb notch; top/bottom show the two-half seam.
// Local axes: front +z, back -z, printed spine -x ONLY, opening +x.
function roundedRectShape(w,h,r){
  const x=-w/2,y=-h/2,sh=new THREE.Shape();
  sh.moveTo(x+r,y); sh.lineTo(x+w-r,y); sh.absarc(x+w-r,y+r,r,-Math.PI/2,0);
  sh.lineTo(x+w,y+h-r); sh.absarc(x+w-r,y+h-r,r,0,Math.PI/2);
  sh.lineTo(x+r,y+h); sh.absarc(x+r,y+h-r,r,Math.PI/2,Math.PI);
  sh.lineTo(x,y+r); sh.absarc(x+r,y+r,r,Math.PI,Math.PI*1.5);
  return sh;
}
// Slab with a small moulded edge break: extruded rounded rect, bevel =
// edge-break radius. bevelSize = bevel exactly, so the slab's footprint
// is precisely w x h x d (the flat end faces are inset by the bevel) —
// parts built from it sit flush in one shared silhouette, no bulge.
function slabGeo(w,h,d,corner,bevel){
  const k=`s${w},${h},${d},${corner},${bevel}`;
  if(_geoCache.has(k))return _geoCache.get(k);
  const b=Math.min(bevel,d/2-0.0002), depth=Math.max(0.0004,d-2*b);
  const geo=new THREE.ExtrudeGeometry(
    roundedRectShape(w-2*b,h-2*b,Math.max(0.0005,corner-b)),
    {depth,bevelEnabled:true,bevelThickness:b,bevelSize:b,
     bevelSegments:MOBILE?2:6,curveSegments:MOBILE?5:12,steps:1});
  geo.translate(0,0,-depth/2); geo.computeVertexNormals();
  _geoCache.set(k,geo); return geo;
}
// Shelf board/lip: box with a real 2.5mm bevel on every long edge.
// Extruded rounded rect (x-y) along z; bevel chamfers the front/back
// perimeter, so the top-front and bottom-front long edges are bevelled
// 2.5mm while the flat underside still meets the brackets flush.
// UVs are rebuilt per dominant normal so the oak grain runs along x on
// the top and front faces (ExtrudeGeometry's raw UVs are in metres).
function bevelBoxGeo(w,h,d,bevel=0.0025){
  const k=`bb${w},${h},${d},${bevel}`;
  if(_geoCache.has(k))return _geoCache.get(k);
  const b=Math.min(bevel,h/2-0.0002,d/2-0.0002);
  const depth=Math.max(0.0004,d-2*b);
  const geo=new THREE.ExtrudeGeometry(
    roundedRectShape(w-2*b,h-2*b,Math.min(b,h/2-b)),
    {depth,bevelEnabled:true,bevelThickness:b,bevelSize:b,
     bevelSegments:MOBILE?2:4,curveSegments:MOBILE?4:8,steps:1});
  geo.translate(0,0,-depth/2); geo.computeVertexNormals();
  const pos=geo.attributes.position, nor=geo.attributes.normal, uv=geo.attributes.uv;
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i);
    const ax=Math.abs(nor.getX(i)),ay=Math.abs(nor.getY(i)),az=Math.abs(nor.getZ(i));
    if(ay>=ax&&ay>=az) uv.setXY(i,x/w+0.5,(z/d+0.5)*0.9);        // top/bottom
    else if(az>=ax) uv.setXY(i,x/w+0.5,y/h+0.5);                  // front/back grain band via map repeat
    else uv.setXY(i,z/d+0.5,y/h+0.5);                             // ends
  }
  _geoCache.set(k,geo); return geo;
}
// Tray frame (front/back): opening-side border strip ONLY. The
// top/bottom margins are the closed shell caps themselves (their front
// faces are the border there), and on the spine (-x) side there is no
// border at all — sleeve and artwork wrap around uncovered. An earlier
// full C-ring ran its top/bottom bars through the cap band and poked
// out as pink humps where the cap's plan corner curves away.
// Strip: x 49.8..52.35mm (inner edge clears the 99mm print at 49.5mm,
// outer edge just inside the 52.5mm case silhouette), y +-80.5mm
// ending where the caps begin. The strip's ends curve away with a
// 2.2mm radius so its corner recedes as it meets the cap's plan
// corner instead of ending in an abrupt ledge/hump. 1.2mm thick with
// a 0.35mm edge break. Same geometry front and back (the extrude is
// z-symmetric); do NOT rotate the back copy, or the strip would flip
// to the spine edge.
function frameGeo(){
  const k='frameStrip2'; if(_geoCache.has(k))return _geoCache.get(k);
  // Pre-bevel outline (bevel 0.35mm expands to x 49.8..52.35, y +-80.5).
  // Ends are nearly square: 1.0mm outer corner, 0.35mm inner — no hump
  // where the strip meets the caps at either end.
  const xL=0.05015, xR=0.0520, y=0.08015, rO=0.00065;
  const sh=new THREE.Shape();
  sh.moveTo(xL,-y);
  sh.lineTo(xR-rO,-y); sh.absarc(xR-rO,-y+rO,rO,-Math.PI/2,0);
  sh.lineTo(xR,y-rO); sh.absarc(xR-rO,y-rO,rO,0,Math.PI/2);
  sh.lineTo(xL,y); sh.closePath();
  const geo=new THREE.ExtrudeGeometry(sh,{depth:0.0005,bevelEnabled:true,
    bevelThickness:0.00035,bevelSize:0.00035,bevelSegments:MOBILE?1:3,curveSegments:MOBILE?3:6,steps:1});
  geo.translate(0,0,-0.00025); geo.computeVertexNormals();
  _geoCache.set(k,geo); return geo;
}
// Top/bottom cap: outline in the FACE plane (x-y) — 2.5mm top corners
// matching the case outline, near-square bottom corners where it meets
// the print, extruded through the 10.5mm depth with only a 0.4mm edge
// break. (Previous cap had its 2.5mm radius in the x-z plan plane, so
// on a 10.5mm depth the ends were near-semicircular blobs.) Bottom cap
// is this geometry rotated 180deg about z.
function capGeo(){
  const k='cap2'; if(_geoCache.has(k))return _geoCache.get(k);
  const b=0.0004, w=0.1044-2*b, h=0.0045-2*b, rT=0.0021, rB=0.0004; // 104.4 wide: spine plane -52.2 to opening +52.2, flush
  const x=-w/2, y=-h/2, sh=new THREE.Shape();
  sh.moveTo(x+rB,y); sh.lineTo(x+w-rB,y); sh.absarc(x+w-rB,y+rB,rB,-Math.PI/2,0);
  sh.lineTo(x+w,y+h-rT); sh.absarc(x+w-rT,y+h-rT,rT,0,Math.PI/2);
  sh.lineTo(x+rT,y+h); sh.absarc(x+rT,y+h-rT,rT,Math.PI/2,Math.PI);
  sh.lineTo(x,y+rB); sh.absarc(x+rB,y+rB,rB,Math.PI,Math.PI*1.5);
  const depth=0.010-2*b; // 10mm deep: z +-5 flush with cover print planes
  const geo=new THREE.ExtrudeGeometry(sh,{depth,bevelEnabled:true,
    bevelThickness:b,bevelSize:b,bevelSegments:MOBILE?1:3,curveSegments:MOBILE?4:10,steps:1});
  geo.translate(0,0,-depth/2); geo.computeVertexNormals();
  _geoCache.set(k,geo); return geo;
}
// ---- Continuous printed wrap, real 10mm spine ----
// Front print plane z=+5mm, x -49.5..49.5 (99mm). Corner arc r=2.7mm
// centre (-49.5,+-2.3) bends to the spine plane x=-52.2mm. Spine flat
// is z -2.3..2.3; with both corner arcs the printed spine spans the
// full real 10mm (z -5..5). Caps are 104.4 x 10mm, so their ends sit
// flush with the spine plane and both cover planes, no overhang.
// UVs are continuous across the bend: the flat cover shows u .027..1
// (front) and the first half of the arc shows the cover's real edge
// strip u 0...027 (2.7mm of artwork, many pixel columns, never one
// stretched column); the second half shows the spine texture's edge
// strip (u .73..1 front side), and the spine flat shows u .27...73.
const WRAP_R=0.0027, WRAP_CZ=0.0023, PRINT_Z=0.005, SPINE_X=-0.0522;
function printGeo(back){
  const k='print'+(back?'B':'F'); if(_geoCache.has(k))return _geoCache.get(k);
  const geo=new THREE.ShapeGeometry(roundedRectShape(0.099,0.161,0.002),MOBILE?6:24);
  const pos=geo.attributes.position, uv=geo.attributes.uv, e=WRAP_R/0.099;
  for(let i=0;i<pos.count;i++){ const u=pos.getX(i)/0.099+0.5;
    uv.setXY(i,back?u*(1-e):e+u*(1-e),pos.getY(i)/0.161+0.5); }
  _geoCache.set(k,geo); return geo;
}
function spineGeo(){
  const k='spineFlat'; if(_geoCache.has(k))return _geoCache.get(k);
  const geo=new THREE.PlaneGeometry(2*WRAP_CZ,0.161,MOBILE?1:6,MOBILE?1:32);
  const uv=geo.attributes.uv, e=WRAP_R/0.010;
  for(let i=0;i<uv.count;i++) uv.setX(i,e+uv.getX(i)*(1-2*e));
  _geoCache.set(k,geo); return geo;
}
function cornerGeo(frontSide,coverHalf){
  const k=`corner${frontSide?'F':'B'}${coverHalf?'C':'S'}`;
  if(_geoCache.has(k))return _geoCache.get(k);
  const seg=MOBILE?8:16,pos=[],uv=[],idx=[],sgn=frontSide?1:-1;
  const a0=coverHalf?0:Math.PI/4, a1=coverHalf?Math.PI/4:Math.PI/2;
  for(let i=0;i<=seg;i++){ const t=a0+(a1-a0)*i/seg;
    const x=-0.0495-WRAP_R*Math.sin(t), z=sgn*(WRAP_CZ+WRAP_R*Math.cos(t));
    pos.push(x,-0.0805,z, x,0.0805,z);
    let u;
    if(coverHalf){ const e=WRAP_R/0.099, f=i/seg;
      u=frontSide?e*(1-f):1-e*f; }
    else { const e=WRAP_R/0.010, f=i/seg;
      u=frontSide?1-e*f:e*(1-f); }
    uv.push(u,0, u,1);
    if(i<seg){ const a=i*2; idx.push(a,a+1,a+2, a+1,a+3,a+2); } }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(idx); geo.computeVertexNormals();
  _geoCache.set(k,geo); return geo;
}
// Continuous clear sleeve wrapping front -> spine -> back, 0.15mm
// outside the print (front z=5.15, spine x=-52.35), inside the case
// silhouette. Ends flush at y=+-80.5 where the caps begin.
function sleeveGeo(){
  const k='sleeveWrap2'; if(_geoCache.has(k))return _geoCache.get(k);
  const path=[], NF=MOBILE?12:48, NC=MOBILE?8:24;
  for(let i=0;i<=NF;i++) path.push([0.051-(0.051+0.0495)*i/NF,0.00515]);
  for(let i=1;i<=NC;i++){ const t=i/NC*Math.PI/2;
    path.push([-0.0495-0.00285*Math.sin(t),WRAP_CZ+0.00285*Math.cos(t)]); }
  path.push([SPINE_X-0.00015,-WRAP_CZ]);
  for(let i=1;i<=NC;i++){ const t=i/NC*Math.PI/2;
    path.push([-0.0495-0.00285*Math.cos(t),-(WRAP_CZ+0.00285*Math.sin(t))]); }
  for(let i=1;i<=NF;i++) path.push([-0.0495+(0.051+0.0495)*i/NF,-0.00515]);
  const pos=[],uv=[],idx=[],y=0.0805;
  path.forEach(([x,z],i)=>{ pos.push(x,-y,z, x,y,z); uv.push(i/(path.length-1),0, i/(path.length-1),1);
    if(i<path.length-1){ const a=i*2; idx.push(a,a+1,a+2, a+1,a+3,a+2); } });
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(idx); geo.computeVertexNormals();
  _geoCache.set(k,geo); return geo;
}
let _plasticTex,_shellMats;
function plasticTex(){ if(_plasticTex)return _plasticTex;
  _plasticTex=ctex(512,512,(x,w,h)=>{ x.fillStyle='#808080';x.fillRect(0,0,w,h);
    const r=seeded('plastic'); for(let i=0;i<27000;i++){ const v=110+r()*40|0;
      x.fillStyle=`rgb(${v},${v},${v})`; x.fillRect(r()*w,r()*h,1.3,1.3); }
    for(let i=0;i<40;i++){ x.strokeStyle=`rgba(150,150,150,${.05+r()*.08})`;
      x.beginPath(); const y=r()*h; x.moveTo(0,y); x.lineTo(w,y+(r()-.5)*8); x.stroke(); } });
  _plasticTex.wrapS=_plasticTex.wrapT=THREE.RepeatWrapping; _plasticTex.repeat.set(3,5);
  _plasticTex.colorSpace=THREE.NoColorSpace; return _plasticTex; }
function shellMats(s2){ _shellMats??={};
  if(_shellMats[s2])return _shellMats[s2];
  if(MOBILE){ // cheap standard materials, no clearcoat, no bump map
    const std=o=>new THREE.MeshStandardMaterial({envMapIntensity:0,...o});
    const shell=std({color:s2?0xf4003c:0xffffff,transparent:true,opacity:s2?0.05:0.04,roughness:0.25,depthWrite:false,side:THREE.FrontSide});
    const frame=std({color:s2?0xe6002e:0xf7f9f8,transparent:true,opacity:s2?0.58:0.36,roughness:0.25,depthWrite:false});
    const seam=std({color:s2?0x8f000c:0x8b918c,roughness:0.6});
    const paper=std({color:0xf3efe4,roughness:0.92});
    const edge=std({color:s2?0xd8002a:0xeef1ef,transparent:true,opacity:s2?0.94:0.84,roughness:0.3,depthWrite:true});
    const sleeve=std({color:0xffffff,transparent:true,opacity:0.05,roughness:0.15,depthWrite:false,side:THREE.FrontSide});
    const sleeveTx=sleeve.clone(); sleeveTx.opacity=0.06;
    const frameTx=std({color:s2?0xd8002a:0xf2f4f2,transparent:true,opacity:s2?0.88:0.72,roughness:0.45,depthWrite:false});
    const edgeTx=std({color:s2?0xd8002a:0xeef1ef,transparent:true,opacity:s2?0.97:0.96,roughness:s2?0.45:0.55,depthWrite:true});
    return _shellMats[s2]={shell,frame,seam,paper,edge,sleeve,sleeveTx,frameTx,edgeTx};
  }
  const bump=plasticTex();
  // Moulded PP: glossy but not glass — clearcoat over a slightly rough
  // body, env reflections carry the edge highlights. Transmission is
  // avoided (46 transmissive cases = a full extra scene render); thin
  // opacity + clearcoat reads the same at shelf scale.
  const shell=new THREE.MeshPhysicalMaterial({
    color:s2?0xf4003c:0xffffff, transparent:true, opacity:s2?0.05:0.04,
    roughness:s2?0.18:0.2, metalness:0, clearcoat:1, clearcoatRoughness:0.12,
    ior:1.49, envMapIntensity:1.5, bumpMap:bump, bumpScale:0.012,
    depthWrite:false, side:THREE.FrontSide});
  const frame=new THREE.MeshPhysicalMaterial({
    color:s2?0xe6002e:0xf7f9f8, transparent:true, opacity:s2?0.58:0.36,
    roughness:s2?0.18:0.2, clearcoat:1, clearcoatRoughness:0.18,
    envMapIntensity:1.25, bumpMap:bump, bumpScale:0.015, depthWrite:false});
  const seam=new THREE.MeshStandardMaterial({color:s2?0x8f000c:0x8b918c,roughness:0.6,polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1});
  const paper=new THREE.MeshStandardMaterial({color:0xf3efe4,roughness:0.92});
  // Edge caps: the shell plastic is thickest at the perimeter, so the
  // top/bottom edges read near-opaque saturated (S2) / frosted (S1),
  // unlike the thin sleeve face. depthWrite on so the cream insert core
  // can never show through the closed edge.
  const edge=new THREE.MeshPhysicalMaterial({
    color:s2?0xd8002a:0xeef1ef, transparent:true, opacity:s2?0.94:0.84,
    roughness:s2?0.2:0.24, clearcoat:1, clearcoatRoughness:0.16,
    envMapIntensity:1.25, bumpMap:bump, bumpScale:0.015, depthWrite:true});
  // Clear glossy sleeve over the print: near-invisible face-on, soft
  // window reflections from the env map slide across it on rotation.
  // Glare kept a touch down (~12%) so artwork text stays readable.
  // Shine, not glare: very low opacity + near-zero roughness so the
  // sleeve adds only crisp sliding specular highlights and no milky
  // diffuse wash — print saturation/contrast stays untouched.
  // FrontSide ONLY (sleeveGeo winding is outward): DoubleSide also drew
  // the sleeve's front/back faces projecting BEHIND the spine at the
  // default angle, stacking 2-3 env-reflection layers over the spine
  // print — the main washed-out cause. Env/specular also cut ~40%:
  // shine stays, milky wash over spines goes.
  // One soft window reflection: moderate roughness spreads the env
  // window into a single broad highlight that slides across the cover
  // as the case turns, instead of a sharp glare streak.
  const sleeve=new THREE.MeshPhysicalMaterial({
    color:0xffffff, transparent:true, opacity:0.04,
    roughness:0.11, metalness:0, clearcoat:1, clearcoatRoughness:0.14,
    ior:1.5, envMapIntensity:2.0, specularIntensity:1.25, depthWrite:false,
    side:THREE.FrontSide});
  // Selected (pulled) case: FROSTED plastic, no transmission at all.
  // Ends are milky clear (S1) / solid translucent red (S2), near-opaque
  // with high roughness, so no sharp shapes from behind show through.
  const sleeveTx=new THREE.MeshPhysicalMaterial({
    color:0xffffff, transparent:true, opacity:0.05,
    roughness:0.10, metalness:0, clearcoat:1, clearcoatRoughness:0.13,
    ior:1.5, envMapIntensity:2.3, specularIntensity:1.3, depthWrite:false,
    side:THREE.FrontSide});
  const frameTx=new THREE.MeshPhysicalMaterial({
    color:s2?0xd8002a:0xf2f4f2, transparent:true, opacity:s2?0.88:0.72,
    roughness:0.42, clearcoat:0.7, clearcoatRoughness:0.3,
    envMapIntensity:1.1, bumpMap:bump, bumpScale:0.02, depthWrite:false});
  const edgeTx=new THREE.MeshPhysicalMaterial({
    color:s2?0xd8002a:0xeef1ef, transparent:true, opacity:s2?0.97:0.96,
    roughness:s2?0.45:0.55, clearcoat:0.6, clearcoatRoughness:0.35,
    envMapIntensity:1.0, bumpMap:bump, bumpScale:0.02, depthWrite:true});
  return _shellMats[s2]={shell,frame,seam,paper,edge,sleeve,sleeveTx,frameTx,edgeTx};
}
function buildCase(g,front,back,spineMat){
  const s2=isS2(g), M=shellMats(s2), grp=new THREE.Group();
  const add=(geo,mat,x=0,y=0,z=0,ry=0,rx=0,rz=0)=>{ const m=new THREE.Mesh(geo,mat);
    m.position.set(x,y,z); m.rotation.set(rx,ry,rz); grp.add(m); return m; };
  // Paper insert core: 99 x 161mm panels (researched wrap size), inset
  // inside the shell; front/back print on its faces, paper edges else.
  const core=add(slabGeo(0.0984,0.1604,0.0096,0.002,0.001),M.paper);
  core.castShadow=core.receiveShadow=true;
  // No polygonOffset on print: planes sit physically proud of the core,
  // and a depth bias let spine-coloured ticks bleed through the ledge lip.
  add(printGeo(false),front,0,0,PRINT_Z);
  add(printGeo(true),back,0,0,-PRINT_Z,Math.PI);
  // Printed art sits slightly inside the case, behind a separate clear
  // glossy sleeve layer (0.5mm in front of the print, inside the face).
  grp.userData.plastic=[];
  // One continuous clear sleeve wrapping front, spine and back.
  const sl=add(sleeveGeo(),M.sleeve);
  sl.renderOrder=6; grp.userData.plastic.push([sl,'sleeve']);
  // Printed spine: flat z -2.3..2.3 at x=-52.2 plus both corner arcs
  // = the real 10mm spine. Corner halves carry real cover/spine edge
  // artwork across the bend (see cornerGeo UVs).
  const spine=add(spineGeo(),spineMat,SPINE_X,0,0,-Math.PI/2);
  spine.material.side=THREE.DoubleSide;
  for(const fs of [true,false]){
    const c1=add(cornerGeo(fs,true),fs?front:back); c1.material.side=THREE.DoubleSide;
    const c2=add(cornerGeo(fs,false),spineMat); c2.material.side=THREE.DoubleSide;
  }
  // No shell face over artwork: print is outermost; plastic only in
  // margins/edges (opening strip, lips, tab, caps).
  // Opening-side border strips front+back, seated so the outer face
  // (z=+-5.15mm) sits just inside the cap front face (z=+-5.25mm) and
  // proud of the sleeve (z=+-4.95mm) — one flat face plane, no step
  // hump at the corners. No rotation for the back copy — rotating
  // would move the strip to the spine edge.
  for(const sgn of MOBILE?[]:[1,-1]){
    const f=add(frameGeo(),M.frame,0,0,sgn*0.00455);
    f.renderOrder=5; grp.userData.plastic.push([f,'frame']);
  }
  // No hinge web/knuckles over the spine: real spine-out view is just
  // printed spine + thin shell edges (frame/hinge strips washed pink).
  // Opening edge: two rounded lips, centre seam groove, thumb notch.
  for(const sgn of MOBILE?[]:[1,-1]){
    const lip=add(slabGeo(0.0022,CH-0.01,0.0010,0.0005,0.0003),M.frame,
      CW/2-0.0013,0,sgn*(CD/2-0.0007)); lip.renderOrder=5; grp.userData.plastic.push([lip,'frame']);
  }
  if(!MOBILE) add(slabGeo(0.001,CH-0.014,0.0014,0.0005,0.0004),M.seam,CW/2-0.0008);
  // Recessed channel + central thumb tab on opening edge (official photos).
  if(!MOBILE){ const tab=add(slabGeo(0.0022,0.052,0.0032,0.0005,0.0003),M.frame,CW/2-0.0012);
    tab.renderOrder=5; grp.userData.plastic.push([tab,'frame']); }
  // Top/bottom CLOSED shell edges: a rounded cap slab spanning the full
  // case width and depth fills the whole margin band between the print
  // edge (y=+-80.5mm) and the case edge (y=+-85mm), so from above/below
  // you see solid shell plastic, never the cream insert core or a gap
  // between the front/back frame bars. The cap starts exactly where the
  // print ends, so no plastic ever overlays artwork or spine print.
  // slabGeo is built in the xy plane extruded along z; rotating x by 90deg
  // lays its width along x, its height along z (case depth) and its
  // extrusion along y (cap thickness).
  for(const sgn of [1,-1]){
    const capH=0.0045; // 80.5mm print edge -> 85mm case edge
    // Full 105 x 10.5mm footprint, 2.5mm plan corners, only a 0.4mm
    // edge break: flat top face and flat side faces, flush with the
    // frame/sleeve face planes. (Was corner 4mm + bevel 1.8mm on a
    // 4.5mm cap — a bulbous pillow blob at every corner.)
    const cap=add(capGeo(),M.edge,
      0,sgn*(CH/2-capH/2),0,0,0,sgn>0?0:Math.PI);
    cap.renderOrder=4; cap.castShadow=cap.receiveShadow=true; grp.userData.plastic.push([cap,'edge']);
    // No seam groove/clasp geometry on the cap: flush strips on the cap
    // face z-fought and flickered while spinning. The real two-half seam
    // is subtle; clean solid caps read better and never flicker.
  }
  return grp;
}
// Indoor room environment (equirect, PMREM'd at use): warm walls, ceiling,
  // floor, one large soft window upper-left (the key reflection), a smaller
  // cool window right, warm lamp glow. Reflections + fill light source.
function envTexture(dark,hi){ const S=hi?2:(MOBILE?0.5:1); // desktop 4096, mobile 1024
  const t=ctex(2048*S,1024*S,(x)=>{ x.scale(S,S); const w=2048,h=1024;
    const wall=x.createLinearGradient(0,0,0,h);
    if(dark){ wall.addColorStop(0,'#3a332a'); wall.addColorStop(.45,'#2b251e');
      wall.addColorStop(.72,'#1d1914'); wall.addColorStop(1,'#120f0c'); }
    else { wall.addColorStop(0,'#f3ead9'); wall.addColorStop(.45,'#d9cbb2');
      wall.addColorStop(.72,'#a68f6f'); wall.addColorStop(1,'#6d5a43'); }
    x.fillStyle=wall; x.fillRect(0,0,w,h);
    // ceiling / floor bands
    x.fillStyle=dark?'rgba(90,78,60,.55)':'rgba(255,250,238,.9)';
    x.fillRect(0,0,w,h*0.16);
    x.fillStyle=dark?'rgba(0,0,0,.5)':'rgba(84,64,44,.55)';
    x.fillRect(0,h*0.82,w,h*0.18);
    const soft=(cx,cy,rw,rh,color,alpha)=>{ // blurred bright rect (window)
      for(let i=10;i>=1;i--){ x.globalAlpha=alpha*(1-i/11)*0.55+alpha*0.08;
        x.fillStyle=color; const e=i*14;
        x.beginPath(); x.roundRect(cx-rw/2-e,cy-rh/2-e,rw+2*e,rh+2*e,26+e);
        x.fill(); } x.globalAlpha=1; };
    // large soft window, upper left — key light source
    soft(w*0.30,h*0.30,w*0.20,h*0.34,dark?'#ffe9c8':'#ffffff',dark?0.95:1);
    x.fillStyle=dark?'rgba(255,244,220,.95)':'rgba(255,255,255,1)';
    x.beginPath(); x.roundRect(w*0.20,h*0.13,w*0.20,h*0.34,18); x.fill();
    // window mullions (soft dark cross) so reflections have structure
    x.fillStyle='rgba(70,58,44,.35)';
    x.fillRect(w*0.297,h*0.13,7,h*0.34); x.fillRect(w*0.20,h*0.295,w*0.20,7);
    // smaller cool window right
    soft(w*0.78,h*0.34,w*0.09,h*0.24,'#cfe0ff',dark?0.5:0.8);
    x.fillStyle=dark?'rgba(190,210,255,.8)':'rgba(230,240,255,.95)';
    x.beginPath(); x.roundRect(w*0.735,h*0.22,w*0.09,h*0.24,14); x.fill();
    // warm lamp glow low left + picture-frame darks for contrast
    const lamp=x.createRadialGradient(w*0.08,h*0.62,10,w*0.08,h*0.62,w*0.11);
    lamp.addColorStop(0,dark?'rgba(255,190,110,.95)':'rgba(255,214,150,.8)');
    lamp.addColorStop(1,'rgba(255,190,110,0)');
    x.fillStyle=lamp; x.fillRect(0,h*0.4,w*0.24,h*0.45);
    x.fillStyle=dark?'rgba(0,0,0,.45)':'rgba(74,60,44,.35)';
    x.fillRect(w*0.52,h*0.30,w*0.10,h*0.20); x.fillRect(w*0.90,h*0.26,w*0.07,h*0.26);
    // Fine structure for crisp high-res reflections: window frame edges,
    // extra mullions, ceiling light strip, shelf/picture edges.
    x.strokeStyle=dark?'rgba(255,240,215,.85)':'rgba(255,255,255,.95)'; x.lineWidth=3;
    x.strokeRect(w*0.20,h*0.13,w*0.20,h*0.34);
    x.strokeRect(w*0.735,h*0.22,w*0.09,h*0.24);
    x.fillStyle='rgba(70,58,44,.5)';
    x.fillRect(w*0.25,h*0.13,3,h*0.34); x.fillRect(w*0.35,h*0.13,3,h*0.34);
    x.fillRect(w*0.20,h*0.21,w*0.20,3); x.fillRect(w*0.20,h*0.38,w*0.20,3);
    x.fillStyle=dark?'rgba(255,225,180,.9)':'rgba(255,252,240,.95)';
    x.fillRect(w*0.42,h*0.055,w*0.34,7); // ceiling light strip
    x.fillRect(w*0.05,h*0.10,w*0.10,5);
    x.fillStyle='rgba(60,48,36,.55)';
    x.fillRect(w*0.52,h*0.30,w*0.10,4); x.fillRect(w*0.52,h*0.496,w*0.10,4);
    x.fillRect(w*0.60,h*0.56,w*0.26,6); x.fillRect(w*0.08,h*0.74,w*0.30,6);
  });
  t.mapping=THREE.EquirectangularReflectionMapping;
  t.minFilter=THREE.LinearMipmapLinearFilter; t.magFilter=THREE.LinearFilter;
  t.generateMipmaps=true; t.anisotropy=MAXANISO; return t; }

export async function renderShelf(container, games, onInfo, shareInfo={}){
  let angle=1; try{ angle=localStorage.getItem('ct-shelf-angle')==='2'?2:1; }catch(e){}
  container.innerHTML=`<div id="shelfAngle"><button data-angle="1">Angle 1</button><button data-angle="2">Angle 2</button></div><div id="shelfStage"></div>`;
  const stage=container.querySelector('#shelfStage');
  let shelf;
  try{ shelf=await buildShelf(stage,games,onInfo,angle,shareInfo); }
  catch(e){ // error boundary: message + Retry, never a crashed/empty box
    stage.innerHTML=`<div style="display:flex;flex-direction:column;gap:12px;align-items:center;justify-content:center;text-align:center;padding:32px 24px">
      <p style="margin:0;max-width:340px">The 3D shelf could not load on this device.</p>
      <button onclick="location.reload()">Retry</button></div>`;
    return {setAngle(){},setTheme(){},dispose(){}};
  }
  const mark=()=>container.querySelectorAll('[data-angle]').forEach(b=>b.classList.toggle('active',+b.dataset.angle===angle));
  mark();
  container.querySelectorAll('[data-angle]').forEach(b=>b.onclick=()=>{ const a=+b.dataset.angle;
    if(a!==angle){ angle=a; try{localStorage.setItem('ct-shelf-angle',String(a));}catch(e){} mark(); shelf.setAngle(a); } });
  return shelf;
}
async function buildShelf(container, games, onInfo, initialAngle, shareInfo={}){
  let angle=initialAngle;
  container.innerHTML=`<div id="shelfWrap"><div id="shelfCtl">
    <button id="shPrev" aria-label="Previous case">‹</button><button id="shNext" aria-label="Next case">›</button>
    <button id="shZoomIn">+</button><button id="shZoomOut">−</button>
    <button id="shReset">Reset</button><button class="fsAngle" data-angle="1">Angle 1</button><button class="fsAngle" data-angle="2">Angle 2</button><button id="shShare">Share My Shelf</button><button id="shFull">Full screen</button></div>
    <div id="shelfInfo">Tap a case to pull it out. Drag or flick to spin.</div>
    <div id="shareSheet" class="hidden" role="dialog" aria-label="Share My Shelf">
      <div class="shareCard">
        <div class="shareHead"><b>Share My Shelf</b><button id="shareClose" aria-label="Close">×</button></div>
        <p class="shareSub">Pick a size. Your shelf is photographed as it looks now, in the current light/dark mode.</p>
        <div class="shareFormats">
          <button data-fmt="1080x1920" data-label="IG Story">IG Story<span>1080 × 1920</span></button>
          <button data-fmt="1080x1080" data-label="IG Post">IG Post<span>1080 × 1080</span></button>
          <button data-fmt="1080x1350" data-label="IG Portrait">IG Portrait<span>1080 × 1350</span></button>
          <button data-fmt="1600x900" data-label="X / Twitter">X / Twitter<span>1600 × 900</span></button>
        </div>
        <label class="shareCaption"><input type="checkbox" id="shareCaption" checked> Add my username, game count and tier</label>
        <img id="sharePreview" class="hidden" alt="Shelf snapshot preview">
        <p id="shareStatus" class="shareStatus"></p>
        <div class="shareActions">
          <button id="shareDownload" class="primary" disabled>Download PNG</button>
          <button id="shareSend" disabled>Share…</button>
        </div>
      </div>
    </div></div>`;
  const wrapEl=container.querySelector('#shelfWrap'), info=container.querySelector('#shelfInfo');
  const fpsMode=new URLSearchParams(location.search).has('fps');
  let fpsEl=null;
  if(fpsMode){ fpsEl=document.createElement('div'); fpsEl.id='shelfFps';
    fpsEl.style.cssText='position:absolute;left:8px;top:8px;z-index:9;background:rgba(20,18,14,.82);color:#f2ead8;font:12px "IBM Plex Mono",monospace;padding:5px 8px;border-radius:4px;pointer-events:none';
    wrapEl.appendChild(fpsEl); }
  const coarse=matchMedia?.('(pointer:coarse)').matches||innerWidth<768;
  let renderer=null;
  try{ renderer=new THREE.WebGLRenderer({antialias:!coarse,powerPreference:coarse?'low-power':'high-performance'});
    if(!renderer.getContext()) throw new Error('no context');
  }catch(e){ renderer=null; }
  if(!renderer){
    const fail=document.createElement('div');
    fail.style.cssText='position:absolute;inset:0;display:flex;flex-direction:column;gap:12px;align-items:center;justify-content:center;text-align:center;padding:24px;background:var(--shelfbg);color:var(--ink);z-index:12';
    fail.innerHTML='<p style="margin:0;max-width:340px">The 3D shelf could not start — WebGL is unavailable in this browser.</p>';
    const rb=document.createElement('button'); rb.textContent='Retry';
    rb.onclick=()=>location.reload(); fail.appendChild(rb); wrapEl.appendChild(fail);
    info.textContent='3D shelf unavailable.';
    return {setAngle(){},setTheme(){},dispose(){ wrapEl.remove(); }};
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,coarse?1.25:2.5));
  MAXANISO=Math.min(renderer.capabilities.getMaxAnisotropy(),coarse?1:16);
  renderer.shadowMap.enabled=!coarse; renderer.shadowMap.type=THREE.VSMShadowMap; // no shadow pass on phones
  if(coarse){ setArtPlan(games.length);
    wrapEl.dataset.mobileArt=`${ART.faceW}x${ART.faceH} faces, ${ART.spineW}x${ART.spineH} spines, RGBA, no mipmaps, ${(ART.bytes/1048576).toFixed(1)}MiB GPU for ${games.length} cases, all art resident`; }
  renderer.outputColorSpace=THREE.SRGBColorSpace; renderer.toneMapping=THREE.ACESFilmicToneMapping; // Neutral needs three>=162
  renderer.toneMappingExposure=1.14;
  wrapEl.appendChild(renderer.domElement);
  let dark=document.documentElement.dataset.theme==='dark';
  const scene=new THREE.Scene(); scene.background=new THREE.Color(dark?0x2e2a24:0xaca396);
  scene.fog=new THREE.Fog(dark?0x2e2a24:0xaca396,2.4,5.0);
  const pmrem=new THREE.PMREMGenerator(renderer);
  const envCache={};
  const envFor=d=>{ if(coarse) return null; // no env map on phones
    envCache[d]??=pmrem.fromEquirectangular(envTexture(d,true)).texture; // 4096x2048 desktop
    return envCache[d]; };
  scene.environment=envFor(dark);
  const camera=new THREE.PerspectiveCamera(FOV,1,0.05,8);
  const hemi=new THREE.HemisphereLight(0xfff4e0,dark?0x3a332a:0x9a8b74,(dark?0.7:0.95)+(coarse?0.55:0));
  scene.add(hemi);
  // Large soft key from the upper left (matches env window).
  const key=new THREE.DirectionalLight(0xffe9c4,dark?2.1:2.7); key.position.set(-0.85,1.0,0.95);
  key.castShadow=!coarse; key.shadow.mapSize.set(coarse?1024:2048,coarse?1024:2048); key.shadow.normalBias=0.0025;
  key.shadow.radius=coarse?4:7; key.shadow.blurSamples=coarse?8:16; // VSM soft blur w/ distance
  key.shadow.camera.left=-0.9;key.shadow.camera.right=0.9;key.shadow.camera.top=0.8;key.shadow.camera.bottom=-0.8;
  key.shadow.camera.near=0.1;key.shadow.camera.far=3.5;key.shadow.bias=-0.00025;
  scene.add(key);
  const fill=new THREE.DirectionalLight(0xdfe8ff,dark?0.45:0.65); fill.position.set(0.8,0.25,0.7); scene.add(fill);
  const wallCache={}; wallCache[dark]=wallMaps(dark);
  const wallGeo=planeGeo(4.4,2.6,32,20);
  { // soft falloff of light across the wall (vertex colours, tiling intact)
    const pos=wallGeo.attributes.position, cols=[];
    for(let i=0;i<pos.count;i++){ const px=pos.getX(i)/2.2, py=pos.getY(i)/1.3;
      const d=Math.hypot(px*0.85,py-0.25);
      const v=THREE.MathUtils.clamp(1.06-d*0.34,0.62,1.06);
      cols.push(v,v*0.995,v*0.985); }
    wallGeo.setAttribute('color',new THREE.Float32BufferAttribute(cols,3)); }
  const wall=new THREE.Mesh(wallGeo,
    new THREE.MeshStandardMaterial(coarse
      ? {color:dark?0x4a4238:0xb3a892,roughness:.94,vertexColors:true,envMapIntensity:0}
      : {map:wallCache[dark].map,
        normalMap:wallCache[dark].normalMap,normalScale:new THREE.Vector2(0.4,0.4),
        roughness:.94,vertexColors:true}));
  wall.position.z=-0.085; wall.receiveShadow=false; scene.add(wall); // fake AO grounds cases; real wall shadow blobs at 25deg
  const rows=games.length<=12?1:(games.length>72?3:2);
  const perRow=Math.max(1,Math.ceil(games.length/rows)||1);
  const gap=0.0016, pitch=CD+gap; // packed close, real shelf spacing
  const rowGap=0.215, topY=(rows-1)*rowGap/2;
  const shelfW=Math.max(0.12,perRow*pitch-gap+0.036);
  const contentH=(rows-1)*rowGap+CH+0.105;
  const oakMatsAll=[]; // for theme tint
  const oakDark=new THREE.MeshStandardMaterial({color:0x8a6238,roughness:.75,envMapIntensity:coarse?0:1});
  const steel=new THREE.MeshStandardMaterial({color:0x3d3a36,roughness:.38,metalness:coarse?0.2:0.85,envMapIntensity:coarse?0:1.3});
  for(let r=0;r<rows;r++){ const y=topY-r*rowGap, baseY=y-CH/2, secW=shelfW, secX=0;
    // Real oak maps, different offset on each shelf row.
    const oakTop=oakMaterial(r,false,shelfW,dark);
    const oakFront=oakMaterial(r,true,shelfW,dark);
    oakMatsAll.push(oakTop,oakFront);
    const ledge=new THREE.Mesh(bevelBoxGeo(secW,0.016,LEDGE_D,0.0025),oakFront);
    ledge.position.set(secX,baseY-0.008,LEDGE_Z);
    ledge.receiveShadow=true; // no self-cast: VSM acne stripes on front
    scene.add(ledge);
    // Front lip lowered: top only 5mm above the case bottoms, so the
    // publisher logos at the bottom of the spines stay visible.
    const lip=new THREE.Mesh(bevelBoxGeo(secW,0.014,0.007,0.0025),oakFront);
    lip.position.set(secX,baseY-0.002,LIP_Z); lip.receiveShadow=true; scene.add(lip);
    const endL=new THREE.Mesh(boxGeo(0.007,0.014,LEDGE_D),oakDark);
    endL.position.set(secX-secW/2+0.0035,baseY-0.002,LEDGE_Z); scene.add(endL);
    const endR=endL.clone(); endR.position.x=secX+secW/2-0.0035; scene.add(endR);
    // Brackets live entirely in the 29mm gap under the ledge (above the
    // row below's case tops at baseY-0.045) and against the wall, so
    // they never intersect cases in either row.
    const nB=Math.max(2,Math.round(secW/0.22)+1);
    for(let b=0;b<nB;b++){ const bx=secX-secW/2+0.045+b*(secW-0.09)/(nB-1);
      const plate=new THREE.Mesh(boxGeo(0.026,0.026,0.004),steel);
      plate.position.set(bx,baseY-0.029,-0.082); // top at baseY-0.016 = board underside plate.castShadow=plate.receiveShadow=true; scene.add(plate);
      const foot=new THREE.Mesh(boxGeo(0.026,0.004,0.10),steel);
      foot.position.set(bx,baseY-0.018,-0.032); // top touches board underside foot.castShadow=true; scene.add(foot);
      const strut=new THREE.Mesh(boxGeo(0.018,0.004,0.085),steel);
      strut.position.set(bx,baseY-0.030,-0.042); strut.rotation.x=0.28; strut.castShadow=true; scene.add(strut); }
    // Fake AO: inter-case vertical occlusion stripes + bottom gradient on
    // a plane just behind the cases, and a contact strip on the ledge top
    // where cases meet the shelf. Cheap, no post-processing.
    const aoTex=ctex(coarse?512:1024,coarse?128:256,(x,w,h)=>{
      const img=x.createImageData(w,h);
      for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++){
        const u=xx/w, v=yy/h;
        const cell=((u*perRow)%1+1)%1;
        const edge=Math.min(cell,1-cell);
        const between=Math.pow(Math.max(0,1-edge/0.16),2)*0.5;
        const bottom=Math.pow(Math.max(0,1-v/0.30),2)*0.45;
        const fade=Math.min(1,Math.min(u,1-u)/0.06)*Math.min(1,Math.min(v,1-v)/0.10);
        const a=Math.min(0.72,between+bottom)*fade;
        const o=(yy*w+xx)*4;
        img.data[o]=18; img.data[o+1]=14; img.data[o+2]=10; img.data[o+3]=a*255; }
      x.putImageData(img,0,0); });
    const ao=new THREE.Mesh(planeGeo(shelfW,CH,1,1),
      new THREE.MeshBasicMaterial({map:aoTex,transparent:true,depthWrite:false}));
    ao.position.set(0,baseY+CH/2,-0.0805); ao.renderOrder=1; scene.add(ao);
    const contactTex=ctex(64,coarse?128:256,(x,w,h)=>{
      const g=x.createLinearGradient(0,0,0,h);
      g.addColorStop(0,'rgba(20,15,10,0.55)'); g.addColorStop(0.55,'rgba(20,15,10,0.28)');
      g.addColorStop(1,'rgba(20,15,10,0)');
      x.fillStyle=g; x.fillRect(0,0,w,h); });
    const contact=new THREE.Mesh(planeGeo(shelfW,LEDGE_D,1,1),
      new THREE.MeshBasicMaterial({map:contactTex,transparent:true,depthWrite:false}));
    contact.rotation.x=-Math.PI/2;
    contact.position.set(0,baseY+0.0006,LEDGE_Z); contact.renderOrder=1;
    scene.add(contact); }
  const cases=[];
  games.forEach((g,i)=>{
    const s2=isS2(g), rng=seeded(g.id+(g._platform||''));
    const front=printMat(faceTex(g,'front')); // all art resident, phones too
    const back=printMat(faceTex(g,'back'));
    const spineMat=printMat(spineTex(g));
    const mesh=buildCase(g,front,back,spineMat);
    const row=Math.floor(i/perRow), col=i%perRow;
    const inRow=Math.min(perRow,games.length-row*perRow);
    const x0=-((inRow-1)*pitch)/2;
    const lean=(rng()-.5)*0.016;
    const baseY=topY-row*rowGap-CH/2;
    const pivot=new THREE.Group();
    mesh.rotation.y=Math.PI/2; mesh.position.y=CH/2; pivot.add(mesh);
    pivot.userData={game:g,index:i,lean,
      home:new THREE.Vector3(x0+col*pitch,baseY+(CD/2)*Math.sin(Math.abs(lean)),CASE_Z)};
    pivot.position.copy(pivot.userData.home);
    pivot.rotation.z=lean;
    scene.add(pivot); cases.push(pivot);
    Object.assign(pivot.userData,applyScans(g,front,back,[spineMat]));
  });
  const dim=new THREE.Mesh(planeGeo(4.4,2.6,24,16),
    new THREE.MeshBasicMaterial({color:0x14120e,transparent:true,opacity:0,depthWrite:false}));
  scene.add(dim);
  // Soft shadow cast behind the pulled case onto the shelf behind it.
  const shadowTex=ctex(256,384,(x,w,h)=>{
    const g=x.createRadialGradient(w/2,h/2,10,w/2,h/2,w*0.62);
    g.addColorStop(0,'rgba(12,9,6,0.85)'); g.addColorStop(0.55,'rgba(12,9,6,0.45)');
    g.addColorStop(1,'rgba(12,9,6,0)');
    x.save(); x.translate(w/2,h/2); x.scale(1,h/w); x.translate(-w/2,-w/2);
    x.fillStyle=g; x.fillRect(0,-h,w,h*2); x.restore(); });
  const shadowMesh=new THREE.Mesh(planeGeo(0.20,0.27,1,1),
    new THREE.MeshBasicMaterial({map:shadowTex,transparent:true,opacity:0,depthWrite:false}));
  shadowMesh.renderOrder=2; shadowMesh.visible=false; scene.add(shadowMesh);
  // Window reflection: one soft angled highlight band (~17% strength)
  // attached to the pulled case; its texture offset slides it across
  // the cover as the case turns. Front and back planes, gloss only.
  const hlTex=ctex(512,512,(x,w,h)=>{
    x.clearRect(0,0,w,h);
    const g=x.createLinearGradient(0,0,w,h*0.35); // angled band
    g.addColorStop(0,'rgba(255,252,244,0)');
    g.addColorStop(0.38,'rgba(255,252,244,0)');
    g.addColorStop(0.50,'rgba(255,252,244,1)');
    g.addColorStop(0.62,'rgba(255,252,244,0)');
    g.addColorStop(1,'rgba(255,252,244,0)');
    x.fillStyle=g; x.fillRect(0,0,w,h); });
  hlTex.wrapS=THREE.ClampToEdgeWrapping;
  const hlMat=()=>new THREE.MeshBasicMaterial({map:hlTex.clone(),
    transparent:true,opacity:0.17,depthWrite:false});
  const highlight=new THREE.Group();
  const hlF=new THREE.Mesh(planeGeo(0.099,0.161,1,1),hlMat());
  hlF.position.z=0.00528; hlF.renderOrder=7; highlight.add(hlF);
  const hlB=new THREE.Mesh(planeGeo(0.099,0.161,1,1),hlMat());
  hlB.position.z=-0.00528; hlB.rotation.y=Math.PI; hlB.renderOrder=7; highlight.add(hlB);
  hlF.material.map.needsUpdate=true; hlB.material.map.needsUpdate=true;
  // Background blur (desktop only; phones keep the dim plane): render
  // the shelf without the pulled case to a target, composite it back
  // blurred, then draw the pulled case sharp on top.
  let blurRT=null, blurAmt=0;
  const blurScene=new THREE.Scene();
  const blurCam=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  const blurMat=new THREE.ShaderMaterial({
    uniforms:{tD:{value:null},res:{value:new THREE.Vector2(1,1)},rad:{value:0}},
    vertexShader:'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader:`varying vec2 vUv; uniform sampler2D tD; uniform vec2 res; uniform float rad;
      void main(){ vec2 px=rad/res; vec4 c=texture2D(tD,vUv)*0.20;
        for(int i=0;i<16;i++){ float a=float(i)*2.39996; float r=sqrt((float(i)+0.5)/16.0);
          c+=texture2D(tD,vUv+vec2(cos(a),sin(a))*px*r)*0.05; }
        gl_FragColor=c; }`,
    depthTest:false,depthWrite:false});
  blurScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2,2),blurMat));
  function renderFrame(focus){
    const useBlur=!coarse&&focus&&blurAmt>0.02;
    if(!useBlur){ shadowMesh.visible=!!focus; renderer.render(scene,camera); return; }
    const size=renderer.getDrawingBufferSize(new THREE.Vector2());
    if(!blurRT||blurRT.width!==size.x||blurRT.height!==size.y){
      blurRT?.dispose();
      blurRT=new THREE.WebGLRenderTarget(size.x,size.y,{samples:4}); }
    focus.visible=false; shadowMesh.visible=true;
    renderer.setRenderTarget(blurRT); renderer.render(scene,camera);
    renderer.setRenderTarget(null);
    focus.visible=true; shadowMesh.visible=false;
    blurMat.uniforms.tD.value=blurRT.texture;
    blurMat.uniforms.res.value.copy(size);
    blurMat.uniforms.rad.value=9*blurAmt*renderer.getPixelRatio();
    renderer.autoClear=true; renderer.render(blurScene,blurCam);
    // Pulled case sharp on top; lights stay, everything else hides.
    const hidden=[];
    for(const o of scene.children){ if(o!==focus&&o.visible&&!o.isLight){ o.visible=false; hidden.push(o); } }
    renderer.autoClear=false; renderer.clearDepth();
    renderer.render(scene,camera);
    renderer.autoClear=true;
    for(const o of hidden) o.visible=true;
  }
  let pulled=null,rotY=0,rotX=0,vel=0,dragging=false,lastX=0,lastY=0,lastT=0,moved=0;
  let camZ=1,panX=0,panY=0; const pointers=new Map(); let pinchD=0;
  // Render only when something moves: dirty flag + animation state.
  // Idle shelf renders 0 fps (no rAF loop running at all).
  let raf=null, dirty=true, renderCount=0;
  function requestRender(){ dirty=true;
    if(!raf) raf=requestAnimationFrame(animate); }
  _requestRender=requestRender;
  // Fit the WHOLE shelf with a margin on every side at the 25deg lens.
  // Solved numerically: project the shelf bounding box (both camera
  // angles, Angle 1's offset included) and binary-search the distance
  // where every corner sits inside NDC +-0.92 (4% margin each side).
  function fitFor(aspect,ang){
    const cam=new THREE.PerspectiveCamera(FOV,aspect,0.05,8);
    const ox=ang===2?0:0.16, oy=ang===2?0:0.10;
    const corners=[];
    for(const x of [-shelfW/2,shelfW/2]) for(const y of [-contentH/2,contentH/2])
      for(const z of [-0.085,0.038]) corners.push(new THREE.Vector3(x,y,z));
    const fits=z=>{ cam.position.set(z*ox,z*oy,z); cam.lookAt(0,0,0);
      cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      return corners.every(c=>{ const v=c.clone().project(cam);
        return Math.abs(v.x)<=0.92&&Math.abs(v.y)<=0.92; }); };
    let lo=0.25,hi=4; if(fits(lo)) return lo;
    for(let i=0;i<28;i++){ const mid=(lo+hi)/2; fits(mid)?hi=mid:lo=mid; }
    return hi; }
  function fitZ(){ const a=wrapEl.clientWidth/Math.max(1,wrapEl.clientHeight);
    return Math.max(fitFor(a,1),fitFor(a,2)); }
  let baseZ=1; camZ=1;
  const ray=new THREE.Raycaster(), ptr=new THREE.Vector2();
  function resize(){ requestRender(); const availW=container.clientWidth||wrapEl.clientWidth; if(!availW)return;
    if(!document.fullscreenElement&&!wrapEl.classList.contains('immersive')){
      const ratio=shelfW/contentH, maxH=Math.min(innerHeight*0.78,720);
      const h=Math.max(320,Math.min(maxH,availW/ratio)), w=Math.min(availW,h*ratio);
      wrapEl.style.width=w+'px'; wrapEl.style.height=h+'px'; wrapEl.style.margin='0 auto';
    } else { wrapEl.style.width=''; wrapEl.style.height=''; }
    const w=wrapEl.clientWidth,h=wrapEl.clientHeight; if(!w||!h)return;
    renderer.setSize(w,h); camera.aspect=w/h; camera.updateProjectionMatrix();
    const nb=fitZ(); if(Math.abs(camZ-baseZ)<0.01||baseZ===1) camZ=nb; baseZ=nb; }
  resize(); addEventListener('resize',resize);
  document.addEventListener('fullscreenchange',()=>setTimeout(resize,120));
  function setPlastic(mesh,selected){
    const M=shellMats(isS2(mesh.userData.game));
    for(const [m,kind] of mesh.children[0].userData.plastic||[])
      m.material=selected?M[kind+'Tx']:M[kind]; }
  function pull(mesh){ if(pulled&&pulled!==mesh){ pulled.userData.unloadFaces?.(); putBack(true); }
    pulled=mesh; requestRender(); rotY=0;rotX=0;vel=0;
    mesh.userData.loadFaces?.(); // art already resident; hook kept for parity
    mesh.children[0].add(highlight);
    setPlastic(mesh,true); // frosted plastic on selected case only
    const g=mesh.userData.game;
    info.innerHTML=`<b>${g.title}</b><br>${g.series||''} · ${isS2(g)?'Switch 2':'Switch'}<br><span class="mut">Drag or flick to spin · tap case to put back</span>`;
    onInfo?.(g); }
  function putBack(snap){ if(!pulled)return; const m=pulled; pulled=null; requestRender(); setPlastic(m,false);
    highlight.removeFromParent();
    if(snap){ m.position.copy(m.userData.home); m.rotation.set(0,0,m.userData.lean); m.children[0].position.y=CH/2; }
    else { m.rotation.y=Math.atan2(Math.sin(m.rotation.y),Math.cos(m.rotation.y)); m.userData.returning=true; }
    dim.material.opacity=0; info.textContent='Tap a case to pull it out. Drag or flick to spin.'; }
  const el=renderer.domElement; el.style.touchAction='none';
  el.addEventListener('pointerdown',e=>{ pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    dragging=true;moved=0;lastX=e.clientX;lastY=e.clientY;lastT=performance.now();vel=0;
    if(pointers.size===2){ const p=[...pointers.values()]; pinchD=Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y); }
    el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove',e=>{ if(!pointers.has(e.pointerId))return; requestRender();
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pointers.size===2){ const p=[...pointers.values()],d=Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y);
      if(pinchD) camZ=THREE.MathUtils.clamp(camZ*pinchD/d,0.45,baseZ*1.7); pinchD=d; moved+=4; return; }
    if(!dragging)return;
    const dx=e.clientX-lastX,dy=e.clientY-lastY,now=performance.now(),dt=Math.max(1,now-lastT);
    moved+=Math.abs(dx)+Math.abs(dy);
    if(pulled){ rotY+=dx*0.012; rotX=THREE.MathUtils.clamp(rotX+dy*0.006,-0.55,0.55);
      vel=dx*0.012/(dt/1000); }
    else { panX=THREE.MathUtils.clamp(panX-dx*0.0009,-shelfW/2,shelfW/2);
      panY=THREE.MathUtils.clamp(panY+dy*0.0009,-0.22,0.22); }
    lastX=e.clientX;lastY=e.clientY;lastT=now; });
  function endPointer(e){ pointers.delete(e.pointerId); if(pointers.size) return; dragging=false;
    if(moved<6){ const r=el.getBoundingClientRect();
      ptr.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);
      ray.setFromCamera(ptr,camera);
      const hit=ray.intersectObjects(cases,true)[0];
      let mesh=hit?hit.object:null;
      while(mesh&&!mesh.userData.game) mesh=mesh.parent;
      if(mesh&&mesh.userData.game){ mesh===pulled?putBack():pull(mesh); }
      else if(pulled) putBack(); }
    if(Math.abs(vel)<0.35) vel=0; }
  el.addEventListener('pointerup',endPointer); el.addEventListener('pointercancel',endPointer);
  // WebGL context lost: message + Retry, never an empty box.
  const ctxOverlay=document.createElement('div');
  ctxOverlay.style.cssText='position:absolute;inset:0;display:none;flex-direction:column;gap:12px;align-items:center;justify-content:center;text-align:center;padding:24px;background:var(--shelfbg);color:var(--ink);z-index:12';
  ctxOverlay.innerHTML='<p style="margin:0;max-width:340px">The 3D shelf lost its graphics context.</p>';
  const ctxRetry=document.createElement('button'); ctxRetry.textContent='Retry';
  ctxOverlay.appendChild(ctxRetry); wrapEl.appendChild(ctxOverlay);
  el.addEventListener('webglcontextlost',e=>{ e.preventDefault();
    ctxOverlay.style.display='flex'; });
  el.addEventListener('webglcontextrestored',()=>{ ctxOverlay.style.display='none';
    blurRT?.dispose(); blurRT=null; resize(); requestRender(); });
  ctxRetry.onclick=()=>{ let restored=false;
    const onR=()=>{ restored=true; };
    el.addEventListener('webglcontextrestored',onR,{once:true});
    try{ renderer.forceContextRestore(); }catch(e){}
    setTimeout(()=>{ if(!restored) location.reload(); },1500); };
  el.addEventListener('wheel',e=>{ e.preventDefault();
    camZ=THREE.MathUtils.clamp(camZ+e.deltaY*0.0014,0.45,baseZ*1.7); requestRender(); },{passive:false});
  const step=d=>{ if(!cases.length)return; const i=pulled?pulled.userData.index:-1;
    pull(cases[(i+d+cases.length)%cases.length]); };
  container.querySelector('#shPrev').onclick=()=>step(-1);
  container.querySelector('#shNext').onclick=()=>step(1);
  container.querySelector('#shZoomIn').onclick=()=>{camZ=Math.max(0.45,camZ-0.18);requestRender();};
  container.querySelector('#shZoomOut').onclick=()=>{camZ=Math.min(baseZ*1.7,camZ+0.18);requestRender();};
  container.querySelector('#shReset').onclick=()=>{camZ=baseZ;panX=panY=0;putBack();requestRender();};
  container.querySelector('#shFull').onclick=()=>{ if(document.fullscreenElement)document.exitFullscreen();
    else (wrapEl.requestFullscreen?.()||Promise.reject()).catch(()=>wrapEl.classList.toggle('immersive'));
    setTimeout(resize,300); };
  let prev=performance.now(),frames=0;
  let camOX=angle===2?0:0.16, camOY=angle===2?0:0.10, lookF=angle===2?1:0.85;
  // FPS readout (?fps=1): rendered fps, idle vs case-pulled.
  let fpsLastCount=0, fpsLastT=performance.now();
  const fpsTimer=fpsMode?setInterval(()=>{
    const now=performance.now(), dt=(now-fpsLastT)/1000;
    const fps=dt>0?Math.round((renderCount-fpsLastCount)/dt):0;
    fpsLastCount=renderCount; fpsLastT=now;
    wrapEl.dataset.renderFps=String(fps);
    if(fpsEl) fpsEl.textContent=raf||fps>0
      ? `${fps} fps rendered · ${wrapEl.dataset.frameMs||'?'}ms/frame · ${pulled?'case pulled':'moving'}`
      : `0 fps rendered · idle (on-demand)${pulled?' · case pulled':''}`;
  },500):null;
  function animate(now){ raf=null;
    const dt=Math.min(0.05,Math.max(0.001,(now-prev)/1000)); prev=now;
    camOX+=((angle===2?0:0.16)-camOX)*0.07; camOY+=((angle===2?0:0.10)-camOY)*0.07;
    lookF+=((angle===2?1:0.85)-lookF)*0.07;
    const tx=pulled?0:panX+camZ*camOX, ty=pulled?0.01:panY+camZ*camOY;
    const camTarget=new THREE.Vector3(tx,ty,camZ);
    camera.position.lerp(camTarget,0.08);
    if(camera.position.distanceTo(camTarget)<0.0008) camera.position.copy(camTarget);
    camera.lookAt(pulled?0:panX*lookF,pulled?0.01:panY*lookF,0);
    let moving=dragging||!!vel;
    if(Math.abs((angle===2?0:0.16)-camOX)>0.0005||Math.abs((angle===2?0:0.10)-camOY)>0.0005) moving=true;
    if(camera.position.distanceTo(camTarget)>0.0008) moving=true;
    for(const m of cases){ if(m===pulled) continue;
      if(m.userData.returning){ moving=true; m.position.lerp(m.userData.home,0.18);
        m.children[0].position.y+=(CH/2-m.children[0].position.y)*0.18;
        m.rotation.y+=(0-m.rotation.y)*0.18; m.rotation.x*=0.82;
        m.rotation.z+=(m.userData.lean-m.rotation.z)*0.18;
        if(m.position.distanceTo(m.userData.home)<0.0015){ m.position.copy(m.userData.home);
          m.rotation.set(0,0,m.userData.lean); m.userData.returning=false; } } }
    if(pulled){ if(!dragging&&vel){ rotY+=vel*dt; vel*=Math.exp(-1.15*dt); if(Math.abs(vel)<0.02)vel=0; }
      pulled.children[0].position.y+=(0-pulled.children[0].position.y)*0.16;
      const pTarget=new THREE.Vector3(0,0.01,Math.max(0.46,camZ*0.42));
      pulled.position.lerp(pTarget,0.16);
      if(pulled.position.distanceTo(pTarget)<0.0008) pulled.position.copy(pTarget);
      else moving=true;
      if(Math.abs(pulled.children[0].position.y)>0.0008) moving=true;
      pulled.rotation.set(rotX,rotY-Math.PI/2,0);
      const extent=Math.abs(Math.sin(rotY))*CW/2+Math.abs(Math.cos(rotY))*CD/2;
      dim.position.z=pulled.position.z-extent-0.025;
      const dimT=coarse?0.44:0.14; // desktop: blur does the work, less darkening
      dim.material.opacity+=(dimT-dim.material.opacity)*0.15;
      if(Math.abs(dimT-dim.material.opacity)>0.005) moving=true;
      shadowMesh.position.set(0.012,-0.005,dim.position.z+0.002);
      shadowMesh.material.opacity+=(0.5-shadowMesh.material.opacity)*0.15;
      // Highlight slides across the cover as the case turns.
      const slide=((rotY%(Math.PI*2))+Math.PI*2)%(Math.PI*2)/(Math.PI*2);
      hlF.material.map.offset.x=0.55-slide*1.1;
      hlB.material.map.offset.x=slide*1.1-0.55; }
    else if(dim.material.opacity>0.001){ dim.material.opacity*=0.85; moving=true; }
    if(!pulled&&shadowMesh.material.opacity>0.01){ shadowMesh.material.opacity*=0.85; moving=true; }
    const blurT=(pulled&&!coarse)?1:0;
    if(Math.abs(blurT-blurAmt)>0.01){ blurAmt+=(blurT-blurAmt)*0.14; moving=true; }
    else blurAmt=blurT;
    const focus=pulled||cases.find(m=>m.userData.returning)||null;
    const _t0=performance.now(); renderFrame(focus);
    wrapEl.dataset.frameMs=String(Math.round(performance.now()-_t0));
    renderCount++;
    if(++frames===3) wrapEl.dataset.ready='1';
    if(moving||dirty){ dirty=false; raf=requestAnimationFrame(animate); }
  }
  requestRender();
  if(!games.length) info.textContent='No unlocked games yet — scan a case to start your shelf.';
  // ---- Share My Shelf: render the live scene at social dimensions ----
  // Synchronous render + drawImage in the same task, so no
  // preserveDrawingBuffer is needed. Renderer size, pixel ratio, camera
  // and pulled-case state are all restored afterwards.
  async function snapshot(w,h,withCaption){
    const prevPR=renderer.getPixelRatio();
    const prevDim=dim.material.opacity; dim.material.opacity=0;
    if(shadowMesh) shadowMesh.visible=false;
    const prevPos=camera.position.clone(), prevQuat=camera.quaternion.clone();
    try{
      renderer.setPixelRatio(1);
      renderer.setSize(w,h,false);
      camera.aspect=w/h; camera.fov=FOV;
      const z=fitFor(camera.aspect,angle); // 25deg lens, margin every side
      const ox=angle===2?0:0.16, oy=angle===2?0:0.10;
      const lift=withCaption?0.035:0; // shelf sits a touch high, caption band below
      camera.position.set(z*ox,z*oy+lift,z);
      camera.lookAt(0,lift,0);
      camera.updateProjectionMatrix();
      renderer.render(scene,camera);
      const out=document.createElement('canvas'); out.width=w; out.height=h;
      const x=out.getContext('2d');
      x.drawImage(renderer.domElement,0,0,w,h);
      if(withCaption){
        const band=Math.max(72,Math.round(h*0.085));
        x.fillStyle=dark?'rgba(23,21,18,0.94)':'rgba(244,241,234,0.94)';
        x.fillRect(0,h-band,w,band);
        x.fillStyle='#e60012'; x.fillRect(0,h-band,w,Math.max(3,Math.round(band*0.045)));
        const ink=dark?'#ece5d8':'#191713', mut=dark?'#a89f8f':'#6d675d';
        const pad=Math.round(w*0.045);
        x.textBaseline='middle';
        x.fillStyle=ink;
        x.font=`800 ${Math.round(band*0.34)}px Archivo, system-ui, sans-serif`;
        x.textAlign='left';
        x.fillText('@'+(shareInfo.username||'collector'),pad,h-band/2+band*0.04);
        const bits=[`${shareInfo.count??games.length} games`];
        if(shareInfo.tier) bits.push(shareInfo.tier+' tier');
        x.fillStyle=mut;
        x.font=`600 ${Math.round(band*0.24)}px "IBM Plex Mono", monospace`;
        x.textAlign='right';
        x.fillText(bits.join(' · ').toUpperCase(),w-pad,h-band/2+band*0.04);
      }
      return await new Promise((res,rej)=>out.toBlob(b=>b?res(b):rej(new Error('Could not make the image.')),'image/png'));
    } finally {
      dim.material.opacity=prevDim;
      renderer.setPixelRatio(prevPR);
      camera.position.copy(prevPos); camera.quaternion.copy(prevQuat);
      resize(); requestRender(); // restores canvas + camera for live view
    }
  }
  { // Share sheet wiring
    const sheet=container.querySelector('#shareSheet');
    const status=container.querySelector('#shareStatus');
    const preview=container.querySelector('#sharePreview');
    const dlBtn=container.querySelector('#shareDownload');
    const sendBtn=container.querySelector('#shareSend');
    const capBox=container.querySelector('#shareCaption');
    let blob=null, fileName='my-shelf.png', previewUrl=null, fmt=null, busy=false;
    const canShareFiles=!!(navigator.share&&navigator.canShare);
    if(!canShareFiles) sendBtn.classList.add('hidden');
    async function generate(){
      if(!fmt||busy) return;
      if(!games.length){ status.textContent='Unlock a game first — your shelf is empty.'; return; }
      busy=true; status.textContent='Taking the photo…';
      dlBtn.disabled=true; sendBtn.disabled=true;
      try{
        blob=await snapshot(fmt.w,fmt.h,capBox.checked);
        fileName=`my-shelf-${fmt.label.toLowerCase().replace(/[^a-z]+/g,'-')}-${fmt.w}x${fmt.h}.png`;
        if(previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl=URL.createObjectURL(blob);
        preview.src=previewUrl; preview.classList.remove('hidden');
        dlBtn.disabled=false;
        sendBtn.disabled=!(canShareFiles&&navigator.canShare({files:[new File([blob],fileName,{type:'image/png'})]}));
        status.textContent=`${fmt.label} · ${fmt.w} × ${fmt.h} PNG ready.`;
      }catch(e){ status.textContent=e.message||'Something went wrong taking the photo.'; }
      busy=false;
    }
    container.querySelector('#shShare').onclick=()=>{ sheet.classList.remove('hidden');
      if(!fmt) container.querySelector('[data-fmt="1080x1350"]').click(); };
    container.querySelector('#shareClose').onclick=()=>sheet.classList.add('hidden');
    sheet.addEventListener('click',e=>{ if(e.target===sheet) sheet.classList.add('hidden'); });
    sheet.querySelectorAll('[data-fmt]').forEach(b=>b.onclick=()=>{
      sheet.querySelectorAll('[data-fmt]').forEach(o=>o.classList.toggle('active',o===b));
      const [w,h]=b.dataset.fmt.split('x').map(Number);
      fmt={w,h,label:b.dataset.label}; generate(); });
    capBox.onchange=generate;
    dlBtn.onclick=()=>{ if(!blob) return;
      const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=fileName;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),4000); };
    sendBtn.onclick=async()=>{ if(!blob) return;
      try{ await navigator.share({files:[new File([blob],fileName,{type:'image/png'})],
        title:'My shelf',text:`@${shareInfo.username||'collector'} · ${shareInfo.count??games.length} games on the shelf`}); }
      catch(e){ if(e.name!=='AbortError') status.textContent='Sharing did not work here — download the PNG instead.'; } };
  }
  // In-place theme switch: swap wall/env textures (cached per theme),
  // background, fog, lights and oak tint only. Scene, cases, pulled case,
  // spin, zoom, pan and angle are untouched, so nothing resets.
  function setTheme(nextDark){ nextDark=!!nextDark; if(nextDark===dark) return; dark=nextDark; requestRender();
    scene.background.set(dark?0x2e2a24:0xaca396);
    scene.fog.color.set(dark?0x2e2a24:0xaca396);
    scene.environment=envFor(dark);
    if(coarse) wall.material.color.set(dark?0x4a4238:0xb3a892);
    else { wallCache[dark]??=wallMaps(dark);
      wall.material.map=wallCache[dark].map;
      wall.material.normalMap=wallCache[dark].normalMap; }
    wall.material.needsUpdate=true;
    hemi.groundColor.set(dark?0x3a332a:0x9a8b74);
    hemi.intensity=(dark?0.7:0.95)+(coarse?0.55:0);
    key.intensity=dark?2.1:2.7; fill.intensity=dark?0.45:0.65;
    for(const m of oakMatsAll) m.color.set(coarse?(dark?0x6e4f30:0x8a6238):(dark?0x9a8878:0xffffff)); }
  return {setAngle(a){ angle=a; requestRender(); },setTheme,dispose(){
    cancelAnimationFrame(raf); clearInterval(fpsTimer); blurRT?.dispose();
    removeEventListener('resize',resize);
    scene.traverse(o=>{ if(coarse) disposeTex(o.material?.map);
      else o.material?.map?.dispose?.(); o.material?.dispose?.();
      if(coarse) o.geometry?.dispose?.(); });
    if(coarse){ _geoCache.clear(); _shellMats=undefined;
      _plasticTex?.dispose?.(); _plasticTex=undefined; _scanStarted=false;
      _scanQueue=Promise.resolve(); }
    for(const k in envCache) envCache[k]?.dispose?.();
    pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss?.();
    wrapEl.remove(); }};
}
