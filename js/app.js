import { coverHTML, hydrateCovers, escapeHtml, scanFor, displayUrl } from './artwork.js?v=20261229-mobile3';
import { validBarcode, scanWithCamera, scanPhoto } from './barcode.js?v=20261229-mobile3';
import { renderShelf } from './shelf.js?v=20261229-mobile3';

const cfg = window.CT_CONFIG || {};
const configured = !!(cfg.supabaseUrl && cfg.supabaseAnonKey);
const sb = configured ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey) : null;
const $ = s => document.querySelector(s);
const app = $('#app');
let catalogue = [], byId = new Map(), seriesMap = new Map();
let me = null, profile = null, owned = [], wishlist = new Set(), notes = {};
let view = 'catalogue', mode = 'cases', demoOwned = new Set(JSON.parse(localStorage.getItem('ct-demo-owned')||'[]'));
let shelfApi = null; // mounted shelf handle, for in-place theme switches

const TIERS = [['Bronze',1],['Silver',5],['Gold',15],['Platinum',30],['Diamond',60],['Jade',100]];
function toast(m){ const t=$('#toast'); t.textContent=m; t.classList.remove('hidden'); setTimeout(()=>t.classList.add('hidden'),3200); }
function modal(html){ $('#modalCard').innerHTML=html+'<p><button onclick="document.querySelector(\'#modal\').classList.add(\'hidden\')">Close</button></p>'; $('#modal').classList.remove('hidden'); }
$('#modal').addEventListener('click',e=>{ if(e.target.id==='modal') e.target.classList.add('hidden'); });

async function loadCatalogue(){
  const idx = await (await fetch('data/catalogue-index.json')).json();
  const parts = await Promise.all(idx.parts.map(p=>fetch(p).then(r=>r.json())));
  catalogue = parts.flat();
  catalogue.forEach(g=>{ g.platforms=(g.platforms||[]).map(p=>p==='switch'?'switch1':p); byId.set(g.id,g); if(!seriesMap.has(g.series)) seriesMap.set(g.series,[]); seriesMap.get(g.series).push(g); });
}
function eligibleSeries(){ return [...seriesMap.entries()].filter(([s,g])=>g.length>=2 && !/standalone/i.test(s)); }
function ownedSet(list=owned){ return new Set(list.map(o=>o.game_id)); }
function completedSeries(list=owned){ const s=ownedSet(list);
  return eligibleSeries().filter(([,games])=>games.every(g=>s.has(g.id))).map(([name])=>name); }
function collectorTier(count){ let cur=null,next=null;
  for(const [name,need] of TIERS){ if(count>=need) cur=[name,need]; else { next=[name,need]; break; } }
  return {cur,next}; }
function setTier(size){ return size>=12?'Platinum':size>=7?'Gold':size>=4?'Silver':'Bronze'; }

async function refreshMe(){
  if(!sb){ profile={username:'demo',display_name:'Demo (setup mode)',is_admin:true}; owned=[...demoOwned].map(k=>{const [game_id,platform]=k.split('|');return{game_id,platform};}); return; }
  const {data:{user}} = await sb.auth.getUser(); me=user;
  if(!user){ profile=null; owned=[]; return; }
  const {data} = await sb.from('profiles').select('*').eq('id',user.id).maybeSingle(); profile=data;
  if(!profile || profile.disabled){ await sb.auth.signOut(); me=null; profile=null; owned=[];
    toast(profile?'This account has been disabled.':'No member profile for this account — registration is invite-only.'); return; }
  const {data:o} = await sb.from('owned').select('*').eq('user_id',user.id); owned=o||[];
  const {data:w} = await sb.from('wishlist').select('game_id').eq('user_id',user.id); wishlist=new Set((w||[]).map(x=>x.game_id));
  const {data:n} = await sb.from('notes').select('*').eq('user_id',user.id); notes=Object.fromEntries((n||[]).map(x=>[x.game_id,x.body]));
  await syncAwards();
}
async function syncAwards(){
  if(!sb||!profile) return;
  const done=completedSeries();
  for(const s of done){ const size=seriesMap.get(s)?.length||2;
    await sb.from('trophies').upsert({user_id:me.id,series:s,tier:setTier(size)},{onConflict:'user_id,series',ignoreDuplicates:true}); }
  for(const [name,need] of TIERS) if(done.length>=need)
    await sb.from('collector_tiers').upsert({user_id:me.id,tier:name},{onConflict:'user_id,tier',ignoreDuplicates:true});
  if(done.length>=eligibleSeries().length && eligibleSeries().length)
    await sb.from('collector_tiers').upsert({user_id:me.id,tier:'The Full Shelf'},{onConflict:'user_id,tier',ignoreDuplicates:true});
}
function nav(){
  const items = profile ? [['catalogue','Catalogue'],['sets','Sets'],['shelf','Shelf'],['scan','Scan'],['trophies','Trophies'],['social','Social'],['profile','Profile'],...(profile.is_admin?[['admin','Admin']]:[])]
    : [['catalogue','Catalogue'],['login','Sign in'],['register','Create account']];
  const dark=document.documentElement.dataset.theme==='dark';
  $('#nav').innerHTML = items.map(([v,l])=>`<button data-v="${v}" class="${view===v?'active':''}">${l}</button>`).join('')
    + `<button id="themeToggle" aria-pressed="${dark}">${dark?'Light':'Dark'}</button>`
    + (profile&&sb?'<button id="logout">Sign out</button>':'');
  $('#themeToggle').onclick=e=>{ const next=document.documentElement.dataset.theme==='dark'?'light':'dark';
    document.documentElement.dataset.theme=next; try{localStorage.setItem('ct-theme',next);}catch(err){}
    // No render(): CSS variables restyle the page and the shelf swaps its
    // wall/lighting in place, so pulled case, spin, zoom and angle survive.
    e.currentTarget.textContent=next==='dark'?'Light':'Dark';
    e.currentTarget.setAttribute('aria-pressed',String(next==='dark'));
    if(shelfApi && $('#shelfHost')?.isConnected) shelfApi.setTheme(next==='dark'); };
  $('#nav').querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{view=b.dataset.v;render();});
  const lo=$('#logout'); if(lo) lo.onclick=async()=>{ await sb.auth.signOut(); profile=null;me=null;view='login';render(); };
}
function statsHTML(){
  const done=completedSeries(), tier=collectorTier(done.length);
  return `<div class="stats"><div><b>${catalogue.length.toLocaleString()}</b><span>Catalogue games</span></div>
  <div><b>${owned.length}</b><span>Copies owned</span></div><div><b>${done.length}/${eligibleSeries().length}</b><span>Sets complete</span></div>
  <div><b>${tier.cur?tier.cur[0]:'—'}</b><span>Collector tier${tier.next?` · ${done.length}/${tier.next[1]} to ${tier.next[0]}`:''}</span></div></div>`;
}
function gameCard(g){
  const mine=owned.filter(o=>o.game_id===g.id);
  return `<article class="game" data-game="${escapeHtml(g.id)}">${coverHTML(g,!mine.length)}
   <h3>${mine.length?'<span class="tick">✓</span> ':''}${escapeHtml(g.title)}</h3>
   <p>${escapeHtml(g.series)}${g.year?' · '+g.year:''}<br>${g.platforms.map(p=>p==='switch2'?'Switch 2':'Switch').join(' + ')}${mine.length?' · owned '+mine.map(o=>o.platform==='switch2'?'S2':'S1').join(','):''}</p></article>`;
}
function bindGames(root){ root.querySelectorAll('[data-game]').forEach(el=>el.onclick=()=>gameDetail(byId.get(el.dataset.game))); hydrateCovers(root,byId); }

function renderCatalogue(){
  app.innerHTML = `${statsHTML()}
  <div class="toolbar"><input id="q" placeholder="Search title or series" aria-label="Search">
  <select id="plat"><option value="">All platforms</option><option value="switch1">Switch</option><option value="switch2">Switch 2</option></select>
  <select id="filt"><option value="">All games</option><option value="owned">Owned</option><option value="missing">Not owned</option><option value="wish">Wishlist</option></select>
  <button id="modeBtn">${mode==='cases'?'Cases':'Cartridges'}</button></div>
  <p class="mono mut" id="count"></p><div class="grid" id="grid"></div><p><button id="more">Show more</button></p>`;
  let shown=96;
  const draw=()=>{ const q=$('#q').value.toLowerCase(),p=$('#plat').value,f=$('#filt').value,os=ownedSet();
    const list=catalogue.filter(g=>(!q||g.title.toLowerCase().includes(q)||g.series.toLowerCase().includes(q))
      &&(!p||g.platforms.includes(p))&&(!f||(f==='owned'&&os.has(g.id))||(f==='missing'&&!os.has(g.id))||(f==='wish'&&wishlist.has(g.id))));
    $('#count').textContent=`${list.length.toLocaleString()} games · ${mode}`;
    $('#grid').innerHTML=list.slice(0,shown).map(gameCard).join('')||'<p>No games match.</p>'; bindGames($('#grid'));
    $('#more').style.display=list.length>shown?'':'none'; };
  ['q','plat','filt'].forEach(id=>$('#'+id).addEventListener('input',()=>{shown=96;draw();}));
  $('#more').onclick=()=>{shown+=96;draw();};
  $('#modeBtn').onclick=()=>{mode=mode==='cases'?'cartridges':'cases';renderCatalogue();};
  draw();
}
function renderSets(){
  const os=ownedSet();
  app.innerHTML=`<h2>Series sets</h2>${statsHTML()}`+[...seriesMap.entries()].sort((a,b)=>a[0].localeCompare(b[0]))
   .map(([s,games])=>{const n=games.filter(g=>os.has(g.id)).length;
    return `<div class="setrow" data-set="${escapeHtml(s)}"><span><b>${escapeHtml(s)}</b></span><span class="mono">${n}/${games.length}${n===games.length&&games.length>=2?' · trophy':''}</span></div>`;}).join('');
  app.querySelectorAll('[data-set]').forEach(el=>el.onclick=()=>{
    const games=seriesMap.get(el.dataset.set);
    app.innerHTML=`<p><button id="back">← Sets</button></p><h2>${escapeHtml(el.dataset.set)}</h2><div class="grid">${games.map(gameCard).join('')}</div>`;
    $('#back').onclick=renderSets; bindGames(app); });
}
async function gameDetail(g){
  if(!g) return; const mine=owned.filter(o=>o.game_id===g.id);
  modal(`<div class="cols"><div>${coverHTML(g,!mine.length)}<div id="scanPanels"></div></div>
  <div><h2>${escapeHtml(g.title)}</h2><p class="mono">${escapeHtml(g.series)}${g.year?' · '+g.year:''}</p>
  <p>${g.platforms.map(p=>`<span class="pill">${p==='switch2'?'Switch 2':'Switch'}</span>`).join('')}</p>
  ${profile?g.platforms.map(p=>{const has=mine.some(o=>o.platform===p);
    return `<p><button data-own="${p}">${has?'Re-lock':(profile.is_admin?'Unlock (admin one-tap)':'Scan case to unlock')} · ${p==='switch2'?'Switch 2':'Switch'}</button></p>`;}).join('')
   +`<p><button id="wish">${wishlist.has(g.id)?'Remove from wishlist':'Add to wishlist'}</button></p>
     <label>Private note</label><textarea id="note" rows="3" style="width:100%">${escapeHtml(notes[g.id]||'')}</textarea>
     <p><button id="saveNote">Save note</button></p>`:'<p>Sign in to unlock, wishlist and add notes.</p>'}
  </div></div>`);
  hydrateCovers($('#modalCard'),byId);
  scanFor({...g,_platform:mine[0]?.platform}).then(scan=>{
    const host=$('#scanPanels'); if(!host||!scan) return;
    const panels=[['Cover',scan.cover],['Spine',scan.spine],['Back',scan.back],['Cartridge',scan.cart],['Full wrap',scan.wrap]]
      .filter(([,u])=>u);
    if(panels.length) host.innerHTML='<p class="mono mut">Retail scans</p><div class="scanrow">'
      +panels.map(([label,u])=>`<figure><img loading="lazy" alt="${label}" src="${escapeHtml(displayUrl(u))}"><figcaption>${label}</figcaption></figure>`).join('')+'</div>';
  }).catch(()=>{});
  $('#modalCard').querySelectorAll('[data-own]').forEach(b=>b.onclick=async()=>{
    const p=b.dataset.own, has=mine.some(o=>o.platform===p);
    if(has) await setOwned(g,p,false,'scan');
    else if(profile.is_admin) await setOwned(g,p,true,'admin');
    else { $('#modal').classList.add('hidden'); view='scan'; render(); toast('Scan the case barcode to unlock '+g.title); return; }
    $('#modal').classList.add('hidden'); render(); });
  const w=$('#wish'); if(w) w.onclick=async()=>{ if(!sb){toast('Setup mode: wishlist needs Supabase');return;}
    if(wishlist.has(g.id)) await sb.from('wishlist').delete().eq('user_id',me.id).eq('game_id',g.id);
    else await sb.from('wishlist').insert({user_id:me.id,game_id:g.id});
    await refreshMe(); gameDetail(g); };
  const sn=$('#saveNote'); if(sn) sn.onclick=async()=>{ if(!sb){toast('Setup mode: notes need Supabase');return;}
    await sb.from('notes').upsert({user_id:me.id,game_id:g.id,body:$('#note').value}); notes[g.id]=$('#note').value; toast('Note saved (private)'); };
}
async function setOwned(g,platform,on,via){
  if(!sb){ const k=g.id+'|'+platform; on?demoOwned.add(k):demoOwned.delete(k);
    localStorage.setItem('ct-demo-owned',JSON.stringify([...demoOwned])); await refreshMe(); toast(on?'Unlocked (demo)':'Re-locked (demo)'); return; }
  if(on){ const {error}=await sb.from('owned').insert({user_id:me.id,game_id:g.id,platform,via});
    if(error){toast(error.message);return;}
    await sb.from('activity').insert({user_id:me.id,kind:'unlock',game_id:g.id,body:`@${profile.username} unlocked ${g.title}`});
  } else await sb.from('owned').delete().eq('user_id',me.id).eq('game_id',g.id).eq('platform',platform);
  await refreshMe(); toast(on?'Unlocked '+g.title:'Re-locked '+g.title);
}
function renderScan(){
  app.innerHTML=`<h2>Scan case</h2><p class="mut">Members unlock catalogue games by scanning the physical case barcode. Unknown barcodes: scan, pick the game, and an admin approves the mapping before it unlocks — after that everyone matches instantly.</p>
  <div class="card"><video id="scanVideo" playsinline></video>
  <p><button id="cam" class="primary">Start camera</button> <label class="btn">Photo of barcode <input id="photo" type="file" accept="image/*" hidden></label></p>
  <form id="digits"><label>Or type barcode digits</label><input id="code" inputmode="numeric" placeholder="EAN-13 / UPC-A"><button>Look up</button></form>
  <div id="scanResult"></div></div>`;
  let stop=null;
  $('#cam').onclick=async()=>{ try{ stop=await scanWithCamera($('#scanVideo'),lookup); }catch(e){ toast(e.message); } };
  $('#photo').onchange=async e=>{ try{ lookup(await scanPhoto(e.target.files[0])); }catch(err){ toast(err.message); } };
  $('#digits').onsubmit=e=>{ e.preventDefault(); const v=validBarcode($('#code').value);
    v?lookup(v):toast('That barcode checksum is not valid.'); };
  async function lookup(code){
    const box=$('#scanResult'); box.innerHTML=`<p class="mono">Barcode ${escapeHtml(code)}</p>`;
    let match=null;
    if(sb){ const {data}=await sb.from('barcodes').select('*').eq('code',code).maybeSingle(); match=data; }
    if(match && match.status==='pending'){ box.innerHTML+=`<p>That barcode mapping is awaiting admin approval. Scan again once approved to unlock.</p>`; return; }
    if(match && byId.has(match.game_id)){ const g=byId.get(match.game_id);
      box.innerHTML+=`<p><b>${escapeHtml(g.title)}</b> · ${match.platform==='switch2'?'Switch 2':'Switch'}</p>
      <button id="confirm" class="primary">Confirm unlock</button> <button id="wrong">Wrong game</button>`;
      $('#confirm').onclick=async()=>{ await setOwned(g,match.platform,true,'scan'); view='catalogue'; render(); };
      $('#wrong').onclick=()=>teach(code,true);
    } else teach(code,false);
  }
  function teach(code,conflict){
    const box=$('#scanResult');
    box.innerHTML+=`<p>${conflict?'File a correction for admin review:':'Unknown barcode — pick the game and an admin will approve the mapping before it unlocks:'}</p>
    <input id="teachQ" placeholder="Search the game" style="width:100%"><div id="teachList"></div>`;
    $('#teachQ').oninput=()=>{ const q=$('#teachQ').value.toLowerCase();
      $('#teachList').innerHTML=catalogue.filter(g=>g.title.toLowerCase().includes(q)).slice(0,12)
       .map(g=>g.platforms.map(p=>`<p><button data-teach="${escapeHtml(g.id)}|${p}">${escapeHtml(g.title)} · ${p==='switch2'?'Switch 2':'Switch'}</button></p>`).join('')).join('');
      box.querySelectorAll('[data-teach]').forEach(b=>b.onclick=async()=>{
        const [gid,p]=b.dataset.teach.split('|'), g=byId.get(gid);
        if(sb){ if(conflict){ const {error}=await sb.from('barcode_conflicts').insert({code,proposed_game_id:gid,proposed_platform:p,reported_by:me.id});
            toast(error?error.message:'Correction filed for admin review.'); return; }
          const {error}=await sb.from('barcodes').insert({code,game_id:gid,platform:p,created_by:me.id,status:'pending'});
          if(error){ toast('Barcode was just submitted by someone else — look it up again.'); return; }
          toast('Barcode submitted — an admin approves it, then scan again to unlock '+g.title); return; }
        await setOwned(g,p,true,'scan'); view='catalogue'; render(); }); };
  }
}
async function renderShelfView(){
  app.innerHTML=`<h2>Your shelf</h2>${statsHTML()}<div id="shelfHost"></div>
  <p class="mut">Wall-mounted ledges, spine-out. Pull a case out, flick to spin a full 360° with momentum, pinch/scroll or +/− to zoom.</p>`;
  const games=owned.map(o=>({...byId.get(o.game_id),_platform:o.platform})).filter(g=>g.title);
  shelfApi=await renderShelf($('#shelfHost'),games,null,{username:profile?.username||'collector',
    count:owned.length,tier:collectorTier(completedSeries().length).cur?.[0]||''});
}
async function renderTrophies(){
  const done=completedSeries(), tier=collectorTier(done.length);
  let earned=[],tiers=[];
  if(sb){ earned=(await sb.from('trophies').select('*').eq('user_id',me.id)).data||[];
          tiers=(await sb.from('collector_tiers').select('*').eq('user_id',me.id)).data||[]; }
  app.innerHTML=`<h2>Trophy cabinet</h2>${statsHTML()}
  <div class="card award"><p class="mono">Collector tier</p><b>${tier.cur?tier.cur[0]:'Unranked'}</b>
  <p>${done.length}/${eligibleSeries().length} sets complete${tier.next?` · ${done.length}/${tier.next[1]} to ${tier.next[0]}`:''}</p>
  <p>${TIERS.map(([n,need])=>`<span class="pill">${n} ${need}${done.length>=need?' ✓':''}</span>`).join('')}<span class="pill">The Full Shelf ${eligibleSeries().length}</span></p></div>
  <h3>Set trophies</h3>${done.length?done.map(s=>`<div class="setrow"><span><b>${escapeHtml(s)}</b></span><span class="mono">${setTier(seriesMap.get(s).length)} · complete</span></div>`).join(''):'<p class="mut">Complete a series set to earn your first trophy.</p>'}
  <h3>In progress</h3>${eligibleSeries().map(([s,games])=>[s,games.filter(g=>ownedSet().has(g.id)).length,games.length])
    .filter(([,n,t])=>n>0&&n<t).sort((a,b)=>b[1]/b[2]-a[1]/a[2]).slice(0,20)
    .map(([s,n,t])=>`<div class="setrow"><span>${escapeHtml(s)}</span><span class="mono">${n}/${t}</span></div>`).join('')||'<p class="mut">Nothing in progress yet.</p>'}`;
}
async function renderSocial(){
  if(!sb){ app.innerHTML='<h2>Social</h2><p>Social needs Supabase configured (setup mode).</p>'; return; }
  const {data:people}=await sb.from('profiles').select('id,username,display_name,bio,is_private,is_admin').eq('disabled',false).neq('id',me.id).limit(100);
  const {data:feed}=await sb.from('activity').select('*').order('created_at',{ascending:false}).limit(50);
  const {data:notifs}=await sb.from('notifications').select('*').eq('user_id',me.id).order('created_at',{ascending:false}).limit(20);
  app.innerHTML=`<h2>Social</h2><div class="toolbar"><input id="mq" placeholder="Search username or name"></div>
  <div id="people"></div><div class="cols"><div class="card"><h3>Feed</h3>${(feed||[]).map(a=>`<p>${escapeHtml(a.body)}<br><span class="mono mut">${new Date(a.created_at).toLocaleString()}</span></p>`).join('')||'<p class="mut">No activity yet.</p>'}</div>
  <div class="card"><h3>Notifications</h3>${(notifs||[]).map(n=>`<p>${escapeHtml(n.body)}</p>`).join('')||'<p class="mut">None.</p>'}</div></div>`;
  const draw=q=>{ $('#people').innerHTML=(people||[]).filter(p=>!q||p.username.includes(q)||p.display_name.toLowerCase().includes(q))
    .map(p=>`<div class="setrow"><span><b>@${escapeHtml(p.username)}</b> ${escapeHtml(p.display_name)}${p.is_private?' · private':''}</span>
    <span><button data-profile="${escapeHtml(p.username)}">Profile</button> <button data-follow="${escapeHtml(p.id)}|${p.is_private}">Follow</button>
    <button data-compare="${escapeHtml(p.id)}|${escapeHtml(p.username)}">Compare</button></span></div>`).join('')||'<p class="mut">No other members yet — invite the group.</p>';
    $('#people').querySelectorAll('[data-profile]').forEach(b=>b.onclick=()=>publicProfile(b.dataset.profile));
    $('#people').querySelectorAll('[data-compare]').forEach(b=>b.onclick=()=>{const [id,u]=b.dataset.compare.split('|');compare(id,u);});
    $('#people').querySelectorAll('[data-follow]').forEach(b=>b.onclick=async()=>{const [id,priv]=b.dataset.follow.split('|');
      const {error}=await sb.from('follows').insert({follower_id:me.id,following_id:id,status:priv==='true'?'pending':'active'});
      toast(error?(error.code==='23505'?'Already following or request pending':error.message):(priv==='true'?'Follow request sent':'Following')); }); };
  $('#mq').oninput=e=>draw(e.target.value.toLowerCase()); draw('');
}
async function publicProfile(username){
  const {data:p}=await sb.from('profiles').select('*').eq('username',username).single();
  if(!p){toast('Member not found');return;}
  const {data:o}=await sb.from('owned').select('*').eq('user_id',p.id);
  const games=(o||[]).map(x=>byId.get(x.game_id)).filter(Boolean);
  const done=completedSeries(o||[]);
  modal(`<h2>@${escapeHtml(p.username)}</h2><p>${escapeHtml(p.display_name)} · ${escapeHtml(p.bio||'')}</p>
  ${p.is_private&&p.id!==me.id?'<p>Private profile.</p>':`<p class="mono">${games.length} games · ${done.length} sets complete · tier ${collectorTier(done.length).cur?.[0]||'Unranked'}</p>
  <div class="grid">${games.slice(0,48).map(gameCard).join('')}</div>`}
  <p><button id="blockBtn">Block</button> <button id="reportBtn">Report</button></p>`);
  bindGames($('#modalCard'));
  $('#blockBtn').onclick=async()=>{await sb.from('blocks').upsert({blocker_id:me.id,blocked_id:p.id});toast('Blocked');};
  $('#reportBtn').onclick=async()=>{await sb.from('reports').insert({reporter_id:me.id,reported_id:p.id,reason:'Reported from profile'});toast('Reported to admin');};
}
async function compare(id,username){
  const {data:o}=await sb.from('owned').select('*').eq('user_id',id);
  if(!o){toast('Cannot view that collection (private?)');return;}
  const mine=ownedSet(), theirs=new Set(o.map(x=>x.game_id));
  const both=[...mine].filter(x=>theirs.has(x)), onlyMine=[...mine].filter(x=>!theirs.has(x)), onlyTheirs=[...theirs].filter(x=>!mine.has(x));
  const list=ids=>ids.map(x=>byId.get(x)).filter(Boolean).slice(0,60).map(g=>`<div class="setrow"><span>${escapeHtml(g.title)}</span><span class="mono">${escapeHtml(g.series)}</span></div>`).join('')||'<p class="mut">None.</p>';
  app.innerHTML=`<h2>You vs @${escapeHtml(username)}</h2><div class="stats">
   <div><b>${owned.length}</b><span>Your copies</span></div><div><b>${o.length}</b><span>Their copies</span></div>
   <div><b>${completedSeries().length}</b><span>Your sets</span></div><div><b>${completedSeries(o).length}</b><span>Their sets</span></div></div>
   <h3>Both own (${both.length})</h3>${list(both)}<h3>Only you (${onlyMine.length})</h3>${list(onlyMine)}
   <h3>Only @${escapeHtml(username)} (${onlyTheirs.length})</h3>${list(onlyTheirs)}`;
}
function renderProfile(){
  app.innerHTML=`<h2>@${escapeHtml(profile.username)}</h2>${statsHTML()}
  <form id="pf" class="card"><label>Display name</label><input id="dn" value="${escapeHtml(profile.display_name||'')}">
  <label>Bio</label><textarea id="bio" maxlength="160">${escapeHtml(profile.bio||'')}</textarea>
  <label><input type="checkbox" id="priv" ${profile.is_private?'checked':''}> Private profile (approved followers only)</label>
  <button class="primary">Save profile</button></form>
  <div class="card"><h3>Custom game</h3><form id="custom"><input id="ct" placeholder="Title missing from catalogue">
  <select id="cp"><option value="switch1">Switch</option><option value="switch2">Switch 2</option></select><button>Add custom game</button></form></div>`;
  $('#pf').onsubmit=async e=>{e.preventDefault(); if(!sb){toast('Setup mode');return;}
    const priv=$('#priv').checked;
    const {error}=await sb.from('profiles').update({display_name:$('#dn').value,bio:$('#bio').value,is_private:priv}).eq('id',me.id);
    if(priv) await sb.from('follows').update({status:'pending'}).eq('following_id',me.id).eq('status','active');
    toast(error?error.message:'Profile saved'); await refreshMe(); render();};
  $('#custom').onsubmit=async e=>{e.preventDefault(); if(!sb){toast('Setup mode');return;}
    const {error}=await sb.from('custom_games').insert({owner_id:me.id,title:$('#ct').value,platform:$('#cp').value});
    toast(error?error.message:'Custom game added (private to you)');};
}
async function renderAdmin(){
  if(!sb){app.innerHTML='<h2>Admin</h2><p>Admin needs Supabase configured.</p>';return;}
  const {data:members}=await sb.from('profiles').select('*').order('created_at');
  const {data:conflicts}=await sb.from('barcode_conflicts').select('*').eq('resolved',false);
  const {data:pending}=await sb.from('barcodes').select('*').eq('status','pending');
  app.innerHTML=`<h2>Admin</h2><div class="card"><h3>Invite code</h3>
  <form id="inv"><label>Uses</label><input id="uses" type="number" value="10" min="1">
  <label>Expiry days</label><input id="days" type="number" value="30" min="1"><button class="primary">Create invite code</button></form>
  <p id="invOut" class="mono"></p><p class="mut">Shown once; only its hash is stored. Members enter it under Create account.</p></div>
  <div class="card"><h3>Members</h3>${(members||[]).map(m=>`<div class="setrow"><span><b>@${escapeHtml(m.username)}</b> ${escapeHtml(m.display_name)}${m.is_admin?' · admin':''}${m.disabled?' · disabled':''}</span>
  ${m.id!==me.id?`<button data-disable="${escapeHtml(m.id)}|${m.disabled}">${m.disabled?'Enable':'Disable'}</button>`:''}</div>`).join('')}</div>
  <div class="card"><h3>Pending barcode mappings</h3>${(pending||[]).map(c=>`<p class="mono">${escapeHtml(c.code)} → ${escapeHtml(byId.get(c.game_id)?.title||c.game_id)} (${escapeHtml(c.platform)})
  <button data-approve="${escapeHtml(c.code)}">Approve</button>
  <button data-reject="${escapeHtml(c.code)}">Reject</button></p>`).join('')||'<p class="mut">None pending.</p>'}</div>
  <div class="card"><h3>Barcode conflicts</h3>${(conflicts||[]).map(c=>`<p class="mono">${escapeHtml(c.code)} → ${escapeHtml(byId.get(c.proposed_game_id)?.title||c.proposed_game_id)} (${escapeHtml(c.proposed_platform)})
  <button data-accept="${escapeHtml(c.id)}|${escapeHtml(c.code)}|${escapeHtml(c.proposed_game_id)}|${escapeHtml(c.proposed_platform)}">Accept remap</button>
  <button data-dismiss="${escapeHtml(c.id)}">Dismiss</button></p>`).join('')||'<p class="mut">None open.</p>'}</div>
  <div class="card"><h3>Password resets</h3><p>Members use “Forgot password” (Supabase email reset). Ensure Auth email templates + site URL are configured in Supabase.</p></div>`;
  $('#inv').onsubmit=async e=>{e.preventDefault();
    const code='SWI-'+[...crypto.getRandomValues(new Uint8Array(6))].map(x=>'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[x%31]).join('');
    const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(code)))].map(x=>x.toString(16).padStart(2,'0')).join('');
    const exp=new Date(Date.now()+ +$('#days').value*864e5).toISOString();
    const {error}=await sb.from('invites').insert({code_hash:hash,created_by:me.id,max_uses:+$('#uses').value,expires_at:exp});
    $('#invOut').textContent=error?error.message:'Invite code: '+code; };
  app.querySelectorAll('[data-disable]').forEach(b=>b.onclick=async()=>{const [id,dis]=b.dataset.disable.split('|');
    await sb.from('profiles').update({disabled:dis!=='true'}).eq('id',id); renderAdmin();});
  app.querySelectorAll('[data-accept]').forEach(b=>b.onclick=async()=>{const [id,code,gid,p]=b.dataset.accept.split('|');
    await sb.from('barcodes').update({game_id:gid,platform:p}).eq('code',code);
    await sb.from('barcode_conflicts').update({resolved:true}).eq('id',id); renderAdmin();});
  app.querySelectorAll('[data-dismiss]').forEach(b=>b.onclick=async()=>{
    await sb.from('barcode_conflicts').update({resolved:true}).eq('id',b.dataset.dismiss); renderAdmin();});
  app.querySelectorAll('[data-approve]').forEach(b=>b.onclick=async()=>{
    await sb.from('barcodes').update({status:'approved'}).eq('code',b.dataset.approve); renderAdmin();});
  app.querySelectorAll('[data-reject]').forEach(b=>b.onclick=async()=>{
    await sb.from('barcodes').delete().eq('code',b.dataset.reject); renderAdmin();});
}
function renderAuth(register=false){
  app.innerHTML=`<h2>${register?'Create account':'Sign in'}</h2>
  ${configured?'':'<p class="banner">Setup mode: add Supabase URL + anon key in config.js to enable accounts. Catalogue/shelf demo still works.</p>'}
  <form id="auth" class="card">
  ${register?`<label>Invite code</label><input id="invite" required placeholder="SWI-XXXXXX">
  <label>Username</label><input id="username" required placeholder="username">
  <label>Display name</label><input id="display">`:''}
  <label>${register?'Email':'Email or username'}</label><input id="ident" autocomplete="username" required>
  <label>Password</label><input id="pass" type="password" autocomplete="${register?'new-password':'current-password'}" required>
  <button class="primary">${register?'Create account':'Sign in'}</button>
  ${register?'':'<button type="button" id="forgot">Forgot password</button>'}</form>`;
  $('#auth').onsubmit=async e=>{e.preventDefault(); if(!sb){toast('Add Supabase config first');return;}
    try{
      if(register){
        const r=await fetch(`${cfg.supabaseUrl}/functions/v1/register-invite`,{method:'POST',
          headers:{'Content-Type':'application/json',apikey:cfg.supabaseAnonKey},
          body:JSON.stringify({email:$('#ident').value,password:$('#pass').value,username:$('#username').value,
            displayName:$('#display').value,inviteCode:$('#invite').value})});
        const j=await r.json(); if(!r.ok) throw new Error(j.error||'Registration failed');
        toast('Account created — sign in'); view='login'; render(); return;
      }
      const ident=$('#ident').value.trim();
      const isEmail=/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(ident);
      if(isEmail){ const {error}=await sb.auth.signInWithPassword({email:ident,password:$('#pass').value});
        if(error) throw new Error('Email/username or password is incorrect.'); }
      else { const r=await fetch(`${cfg.supabaseUrl}/functions/v1/login-username`,{method:'POST',
          headers:{'Content-Type':'application/json',apikey:cfg.supabaseAnonKey},
          body:JSON.stringify({identifier:ident,password:$('#pass').value})});
        const j=await r.json(); if(!r.ok) throw new Error(j.error||'Sign-in failed');
        await sb.auth.setSession({access_token:j.access_token,refresh_token:j.refresh_token}); }
      await refreshMe(); view='catalogue'; render(); toast('Welcome @'+profile.username);
    }catch(err){ toast(err.message); } };
  const f=$('#forgot'); if(f) f.onclick=async()=>{ const ident=$('#ident').value.trim();
    if(!ident.includes('@')){toast('Enter your email for password reset');return;}
    const {error}=await sb.auth.resetPasswordForEmail(ident,{redirectTo:location.href});
    toast(error?error.message:'Reset email sent'); };
}
async function render(){
  if(shelfApi){ shelfApi.dispose?.(); shelfApi=null; }
  nav();
  if(!configured){ $('#setup').classList.remove('hidden');
    $('#setup').textContent='SETUP MODE — Supabase not configured yet (config.js). Catalogue, shelf and demo unlocks work locally; accounts/social/admin need Supabase.'; }
  if(view==='catalogue') renderCatalogue();
  else if(view==='sets') renderSets();
  else if(view==='shelf') await renderShelfView();
  else if(view==='scan') renderScan();
  else if(view==='trophies') await renderTrophies();
  else if(view==='social') await renderSocial();
  else if(view==='profile') renderProfile();
  else if(view==='admin') await renderAdmin();
  else if(view==='register') renderAuth(true);
  else renderAuth(false);
}
await loadCatalogue(); await refreshMe(); render();
