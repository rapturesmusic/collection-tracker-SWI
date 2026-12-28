// Artwork: verified retail scans for owned games in data/artwork-owned.json
// (cover/spine/back/cart/wrap per game_id:platform) take priority; otherwise
// runtime resolution below. Wrap = back|spine|front in one image.
// Order: (1) Wikipedia exact-title pageimage, (2) Wikipedia search pageimage
// with title-token validation, (3) deep mode only (shelf): Internet Archive
// retail-cover scan whose identifier matches the title. Fallback: labelled
// drawn recreation rendered by the UI / shelf. Results cached in sessionStorage.
const cache = new Map(JSON.parse(sessionStorage.getItem('ct-art2') || '[]'));
const inflight = new Map();
function save(){ try{ sessionStorage.setItem('ct-art2', JSON.stringify([...cache].slice(-500))); }catch{} }
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
function tokens(s){ return norm(s).split(' ').filter(w=>w.length>2&&!['the','and','edition','for','nintendo','switch'].includes(w)); }
async function wikiExact(game){
  const titles=[game.title, game.title+' (video game)'];
  const r=await fetch(`https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(titles.join('|'))}&prop=pageimages&piprop=thumbnail&pithumbsize=800&format=json&origin=*`);
  const j=await r.json();
  const pages=Object.values(j.query?.pages||{}).filter(p=>p.thumbnail?.source);
  return pages[0]?.thumbnail.source||null;
}
async function wikiSearch(game){
  const q=encodeURIComponent(game.title+' video game');
  const r=await fetch(`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${q}&gsrlimit=5&prop=pageimages&piprop=thumbnail&pithumbsize=800&format=json&origin=*`);
  const j=await r.json();
  const want=tokens(game.title);
  const pages=Object.values(j.query?.pages||{}).sort((a,b)=>(a.index||9)-(b.index||9));
  for(const p of pages){ if(!p.thumbnail?.source) continue;
    const got=new Set(tokens(p.title));
    const hits=want.filter(w=>got.has(w)).length;
    if(want.length&&hits>=Math.ceil(want.length*0.6)) return p.thumbnail.source; }
  return null;
}
async function archiveCover(game){
  // Internet Archive: look for a retail box/cover scan; identifier must
  // contain most title tokens to avoid wrong-game art.
  const want=tokens(game.title); if(want.length<1) return null;
  const q=encodeURIComponent(`title:(${game.title}) AND (switch) AND mediatype:(image)`);
  const r=await fetch(`https://archive.org/advancedsearch.php?q=${q}&fl[]=identifier&fl[]=title&rows=8&output=json`);
  const j=await r.json();
  for(const d of j.response?.docs||[]){
    const idn=norm(d.identifier+' '+d.title);
    if(want.filter(w=>idn.includes(w)).length<Math.ceil(want.length*0.7)) continue;
    if(!/(switch|box|cover|scan|nintendo)/.test(idn)) continue;
    const m=await (await fetch(`https://archive.org/metadata/${d.identifier}`)).json();
    const files=(m.files||[]).filter(f=>/\.(jpe?g|png)$/i.test(f.name)&&+f.size>30000&&+f.size<6000000)
      .sort((a,b)=>+b.size-+a.size);
    const f=files.find(f=>/(cover|front|box)/i.test(f.name))||files[0];
    if(f) return `https://archive.org/download/${d.identifier}/${encodeURIComponent(f.name)}`;
  }
  return null;
}
let scanIndex=null, scanPromise=null;
export function loadScans(){
  if(scanIndex) return Promise.resolve(scanIndex);
  if(!scanPromise) scanPromise=fetch('data/artwork-owned.json').then(r=>r.ok?r.json():{}).catch(()=>({}))
    .then(j=>{ scanIndex=j||{}; return scanIndex; });
  return scanPromise;
}
export async function scanFor(game){
  const idx=await loadScans();
  const plat=game._platform||(game.platforms?.includes('switch2')&&!game.platforms?.includes('switch')?'switch2':'switch1');
  return idx[game.id+':'+plat]||idx[game.id+':switch1']||idx[game.id+':switch2']||null;
}
// Display-size variant: julio originals are ~35MB; _resized is ~1.6MB.
export function displayUrl(url){
  if(!url) return url;
  return url.replace('cdn.switch-images-julio.com/file/switch-images-julio/',
                     'cdn.switch-images-julio.com/file/switch-images-julio/_resized/');
}
// CORS-safe resized copy for canvas/WebGL textures (most scan hosts send no
// CORS headers, which would taint the canvas). Local assets pass through.
export function textureUrl(url,w=1000){
  if(!url||!url.startsWith('http')) return url;
  if(url.includes('media.cibby.app')||url.includes('archive.org')) return url;
  return 'https://images.weserv.nl/?url='+encodeURIComponent(displayUrl(url).replace(/^https?:\/\//,''))
    +'&w='+w+'&output=webp&q=85';
}
export async function coverUrl(game, opts={}){
  const scan=await scanFor(game).catch(()=>null);
  if(scan?.cover) return displayUrl(scan.cover);
  if(scan?.wrap&&!scan.wrap.startsWith('http')) return scan.wrap;
  const key=game.id+(opts.deep?':deep':'');
  if(cache.has(key)) return cache.get(key);
  if(inflight.has(key)) return inflight.get(key);
  const job=(async()=>{
    let url=null;
    try{ url=await wikiExact(game); }catch{}
    if(!url) try{ url=await wikiSearch(game); }catch{}
    if(!url&&opts.deep) try{ url=await archiveCover(game); }catch{}
    cache.set(key,url); if(url) cache.set(game.id,url); save(); return url;
  })();
  inflight.set(key,job);
  try{ return await job; } finally{ inflight.delete(key); }
}
export function coverHTML(game, locked=false){
  return `<div class="cover ${locked?'locked':''}" data-cover="${escapeHtml(game.id)}"><div class="fallback">${escapeHtml(game.title)}<br><small>${game.platforms.includes('switch2')?'SWITCH 2':'SWITCH'}</small></div></div>`;
}
export function hydrateCovers(root, gamesById){
  const els=[...root.querySelectorAll('[data-cover]')];
  let i=0;
  const next=async()=>{ while(i<els.length){ const el=els[i++];
    const g=gamesById.get(el.dataset.cover); if(!g||!el.isConnected) continue;
    const scan=await scanFor(g).catch(()=>null);
    if(!el.isConnected) continue;
    if(scan?.cover){ el.innerHTML=`<img loading="lazy" alt="" src="${escapeHtml(displayUrl(scan.cover))}">`; continue; }
    if(scan?.wrap){ const u=displayUrl(scan.wrap);
      el.innerHTML=`<div class="wrapcrop" style="background-image:url('${escapeHtml(u)}')"></div>`; continue; }
    const url=await coverUrl(g);
    if(url&&el.isConnected) el.innerHTML=`<img loading="lazy" alt="" src="${escapeHtml(url)}">`; } };
  // bounded concurrency so the grid doesn't fire hundreds of API calls at once
  for(let k=0;k<6;k++) next();
}
export function escapeHtml(s){ return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
