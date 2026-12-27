// Runtime artwork resolution. No image URLs are stored in the repo or database.
// Primary: Wikipedia pageimages (CORS-enabled, usually box art). Fallback: printed
// placeholder cover rendered by the UI (labelled in game detail).
const cache = new Map(JSON.parse(sessionStorage.getItem('ct-art') || '[]'));
function save(){ try{ sessionStorage.setItem('ct-art', JSON.stringify([...cache].slice(-400))); }catch{} }
export async function coverUrl(game){
  if(cache.has(game.id)) return cache.get(game.id);
  let url = null;
  try{
    const q = encodeURIComponent(game.title + ' video game');
    const r = await fetch(`https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${q}&gsrlimit=3&prop=pageimages&piprop=thumbnail&pithumbsize=600&format=json&origin=*`);
    const j = await r.json();
    const pages = Object.values(j.query?.pages || {}).sort((a,b)=>(a.index||9)-(b.index||9));
    url = pages.find(p=>p.thumbnail?.source)?.thumbnail.source || null;
  }catch{}
  cache.set(game.id, url); save(); return url;
}
export function coverHTML(game, locked=false){
  return `<div class="cover ${locked?'locked':''}" data-cover="${game.id}"><div class="fallback">${escapeHtml(game.title)}<br><small>${game.platforms.includes('switch2')?'SWITCH 2':'SWITCH'}</small></div></div>`;
}
export function hydrateCovers(root, gamesById){
  root.querySelectorAll('[data-cover]').forEach(async el=>{
    const g = gamesById.get(el.dataset.cover); if(!g) return;
    const url = await coverUrl(g);
    if(url && el.isConnected) el.innerHTML = `<img loading="lazy" alt="" src="${url}">`;
  });
}
export function escapeHtml(s){ return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
