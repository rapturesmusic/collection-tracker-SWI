#!/usr/bin/env node
/**
 * build-catalogue.mjs — static catalogue seed for the Nintendo Switch
 * physical-games collection tracker. Node >= 18, standard library only
 * (global fetch + node:zlib). No image URLs are emitted.
 *
 * Usage:  node scripts/build-catalogue.mjs [--out data/catalogue.json] [--array]
 *         --array  emit a bare games array instead of { meta, games }
 *
 * SOURCES / PROVENANCE (all public, fetched live at build time)
 * 1. GameTDB Switch database — https://www.gametdb.com/switchtdb.zip
 *    (downloads page: https://www.gametdb.com/Switch/Downloads)
 *    The XML distinguishes cartridge releases (<type>Switch</type>) from
 *    digital-only ones (<type>eShop</type>). Only type=Switch rows are
 *    taken as physical Switch 1 releases; regional variants of the same
 *    normalised title are consolidated into one catalogue entry.
 *    eShop rows are used ONLY as a fallback for year/publisher of a title
 *    that already qualified as physical. GameTDB has no Switch 2 database
 *    yet (planned, per its moderators), hence sources 2–4.
 * 2. Nintendo Life, "Every Nintendo Switch 2 Physical Release With The
 *    Full Game On The Cart" — confirmed full-cartridge Switch 2 releases.
 * 3. Nintendo Everything, "List of all Nintendo Switch 2 games with a
 *    game-key card release" — boxed Game-Key Card releases.
 * 4. Nintendo Wire, "Every Switch 2 Physical Game Release and Type" —
 *    tables of full-cartridge / game-key / code-in-a-box / unknown boxed
 *    releases (this page lags the other two; unioned, not trusted alone).
 * 5. Wikipedia "List of Nintendo Switch games" (7 sub-lists) and "List of
 *    Nintendo Switch 2 games" via the MediaWiki API — used ONLY to fill
 *    missing year/publisher. These lists mix physical and digital, so
 *    they never add a title on their own.
 * TheGamesDB was evaluated and rejected: its API requires a personal API
 * key and does not flag physical vs digital.
 *
 * LIMITATIONS (honest)
 * - "Physical" = a boxed/cartridge release exists in SOME region,
 *   including Japan/Asia-only and limited-print releases, Game-Key Cards
 *   and code-in-a-box editions. Region is not recorded per entry.
 * - Announced/upcoming titles present in the sources are included.
 * - GameTDB is community-maintained: some physical releases are missing,
 *   a few entries are bundles/editions counted as separate titles, and
 *   year/publisher are blank where no source had them (year: null).
 * - Switch 2 coverage is the union of three editorial lists and will
 *   undercount obscure/regional boxed releases vs. a full database.
 * - A Switch 2 boxed release whose base title matches a Switch 1 entry
 *   (after stripping "Nintendo Switch 2 Edition" / "+ <extra>" suffixes)
 *   is consolidated into that entry's platforms: ["switch","switch2"].
 * - `series` is a heuristic set label (curated franchise prefixes, else
 *   title up to ":"/" - " with edition suffixes stripped). Standalone
 *   games form a set of one named after themselves. It is a grouping
 *   aid, not authoritative franchise data.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const UA = { 'user-agent': 'Mozilla/5.0 (compatible; switch-collection-tracker catalogue seed)' };
const WIKI_UA = { 'user-agent': 'switch-collection-tracker/1.0 (personal catalogue seed; contact via repo)' };

const args = process.argv.slice(2);
const outArg = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
const bareArray = args.includes('--array');
const here = path.dirname(fileURLToPath(import.meta.url));
const outPath = outArg ? path.resolve(outArg) : path.join(here, '..', 'data', 'catalogue.json');

/* ---------------- helpers ---------------- */
const decodeEntities = (s = '') => s
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
const stripTags = (s = '') => decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const norm = (t = '') => t.toLowerCase().normalize('NFKD')
  .replace(/[̀-ͯ]/g, '').replace(/[™®©]/g, '')
  .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const slugify = (t) => norm(t).replace(/ /g, '-') || 'untitled';

async function fetchRetry(url, headers = UA, tries = 4) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers });
      if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
      return res;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
  throw lastErr;
}
async function fetchText(url, headers = UA) {
  return (await fetchRetry(url, headers)).text();
}

/** Minimal ZIP reader (stored + deflate) — enough for switchtdb.zip. */
function unzipFirst(buf, suffix) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nlen = buf.readUInt16LE(off + 28), elen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nlen);
    if (name.endsWith(suffix)) {
      const lnlen = buf.readUInt16LE(lho + 26), lelen = buf.readUInt16LE(lho + 28);
      const data = buf.subarray(lho + 30 + lnlen + lelen, lho + 30 + lnlen + lelen + csize);
      return (method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data)).toString('utf8');
    }
    off += 46 + nlen + elen + clen;
  }
  throw new Error(`no *${suffix} entry in zip`);
}

/* ---------------- source 1: GameTDB ---------------- */
async function gametdb() {
  const res = await fetchRetry('https://www.gametdb.com/switchtdb.zip');
  const xml = unzipFirst(Buffer.from(await res.arrayBuffer()), '.xml');
  const version = xml.match(/<SwitchTDB version="([^"]+)" games="(\d+)"/);
  const rows = [];
  for (const m of xml.matchAll(/<game\s[^>]*>[\s\S]*?<\/game>/g)) {
    const g = m[0];
    const title = decodeEntities(g.match(/<locale lang="EN">\s*<title>([^<]*)<\/title>/)?.[1] || '').trim();
    if (!title) continue; // blank placeholder rows
    rows.push({
      id: g.match(/<id>([^<]*)<\/id>/)?.[1] || '',
      type: g.match(/<type>([^<]*)<\/type>/)?.[1] || '',
      title,
      publisher: decodeEntities(g.match(/<publisher>([^<]*)<\/publisher>/)?.[1] || '').trim(),
      year: +(g.match(/<date year="(\d{4})"/)?.[1] || 0) || null,
      genre: g.match(/<genre>([^<]*)<\/genre>/)?.[1] || '',
    });
  }
  return { rows, version: version?.[1] || null, declared: +(version?.[2] || 0) };
}

/* ---------------- source 5: Wikipedia (enrichment only) ---------------- */
const cleanWiki = (s = '') => s
  .replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '').replace(/<ref[^>]*\/>/g, '')
  .replace(/\{\{[^{}]*\}\}/g, '')
  .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/\[\[([^\]]*)\]\]/g, '$1')
  .replace(/'''?/g, '').replace(/\s+/g, ' ').trim();

async function wikipedia() {
  const pages = [
    'List of Nintendo Switch games (0–9)', 'List of Nintendo Switch games (A–Am)',
    'List of Nintendo Switch games (An–Az)', 'List of Nintendo Switch games (B)',
    'List of Nintendo Switch games (C–G)', 'List of Nintendo Switch games (H–P)',
    'List of Nintendo Switch games (Q–Z)', 'List of Nintendo Switch 2 games',
  ];
  const map = new Map(); // norm title -> {year, publisher}
  let rows = 0;
  for (const page of pages) {
    const url = 'https://en.wikipedia.org/w/api.php?action=parse&prop=wikitext&format=json&formatversion=2&page='
      + encodeURIComponent(page);
    const json = JSON.parse(await fetchText(url, WIKI_UA));
    const wt = json.parse?.wikitext || '';
    for (const row of wt.split(/\n\|-\n/)) {
      const titleM = row.match(/''(.+?)''/);
      if (!titleM) continue;
      const cells = row.split('\n').filter((l) => l.startsWith('|') && !l.startsWith('|-'))
        .map((l) => cleanWiki(l.slice(1).replace(/^[^|]*\|/, (m) => (m.includes('=') ? '' : m))));
      // cells: [developer, publisher, release date, refs]
      const title = cleanWiki(titleM[1]);
      if (!title || title === 'Title') continue;
      rows++;
      const year = +(cells[2]?.match(/\b(19|20)\d\d\b/)?.[0] || 0) || null;
      const publisher = (cells[1] || '').split(/[,/]/)[0].trim();
      const key = norm(title);
      const prev = map.get(key);
      if (!prev || (!prev.year && year) || (!prev.publisher && publisher)) {
        map.set(key, { year: prev?.year || year, publisher: prev?.publisher || publisher });
      }
      // also index the base title of "… – Nintendo Switch 2 Edition"
      const base = title.replace(/\s*[-–—]\s*Nintendo Switch 2 Edition.*$/i, '');
      if (base !== title && !map.has(norm(base))) map.set(norm(base), { year, publisher });
    }
  }
  return { map, rows };
}

/* ---------------- sources 2–4: Switch 2 boxed lists ---------------- */
const cleanSwitch2Title = (t) => t
  .replace(/\[[^\]]*\]/g, ' ')                       // [Japan-only …] notes
  .replace(/\((?:NA|EU|US|UK|Japan|West)[^)]*\)/gi, ' ')
  .replace(/\*+$/g, '').replace(/\s+/g, ' ').trim();

async function switch2Lists() {
  const found = new Map(); // norm title -> {title, year, publisher, kinds:Set}
  const add = (title, kind, year = null, publisher = '') => {
    title = cleanSwitch2Title(title).replace(/\s*[-–—]\s*Nintendo Switch 2 Edition.*$/i, '').trim();
    if (!title || /cancelled/i.test(title)) return;
    const key = norm(title);
    const prev = found.get(key) || { title, year: null, publisher: '', kinds: new Set() };
    prev.kinds.add(kind);
    if (!prev.year && year) prev.year = year;
    if (!prev.publisher && publisher) prev.publisher = publisher;
    found.set(key, prev);
  };

  // Nintendo Life — full cartridge only; items look like
  // "Title (Switch 2) 5th Jun 2025 / Publisher / Developer"
  const life = await fetchText('https://www.nintendolife.com/guides/every-nintendo-switch-2-physical-release-with-the-full-game-on-the-cart');
  let lifeCount = 0;
  for (const m of life.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)) {
    const text = stripTags(m[1]);
    const mm = text.match(/^(.+?)\s*\(Switch 2\)\s*(.*)$/);
    if (!mm) continue;
    const year = +(mm[2].match(/\b(20\d\d)\b/)?.[1] || 0) || null;
    const publisher = mm[2].split('/')[1]?.trim() || '';
    add(mm[1], 'full-cartridge', year, publisher); lifeCount++;
  }

  // Nintendo Everything — game-key cards; plain <li> titles in the article body
  const ne = await fetchText('https://nintendoeverything.com/list-of-all-nintendo-switch-2-games-with-a-game-key-card-release/');
  const bodyStart = ne.search(/Every Nintendo Switch 2 game with a game-key card release/i);
  const bodyEnd = ne.search(/keep this post updated/i);
  const neBody = ne.slice(bodyStart < 0 ? 0 : bodyStart, bodyEnd > bodyStart ? bodyEnd : undefined);
  let neCount = 0;
  for (const m of neBody.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)) {
    const text = stripTags(m[1]);
    if (text.length < 2 || text.length > 120) continue;
    add(text, 'game-key-card'); neCount++;
  }

  // Nintendo Wire — 4 tables: full cartridge / game-key / code-in-box / unknown
  const wire = await fetchText('https://nintendowire.com/guides/switch-2/all-physical-games-and-type/');
  const kinds = ['full-cartridge', 'game-key-card', 'code-in-box', 'boxed-unknown-type'];
  let wireCount = 0;
  [...wire.matchAll(/<table[\s\S]*?<\/table>/g)].slice(0, 4).forEach((t, i) => {
    for (const r of t[0].matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const cells = [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => stripTags(c[1]));
      if (!cells[0] || cells[0] === 'Game') continue;
      const yearM = (cells[1] || '').match(/\b(20\d\d)\b/) || (cells[1] || '').match(/\/(\d{2})$/);
      const year = yearM ? (yearM[1].length === 2 ? 2000 + +yearM[1] : +yearM[1]) : null;
      add(cells[0], kinds[i], year); wireCount++;
    }
  });

  return { found, counts: { nintendoLifeFullCart: lifeCount, nintendoEverythingGameKey: neCount, nintendoWireTables: wireCount } };
}

/* ---------------- series heuristic ---------------- */
const FRANCHISE_PREFIXES = [
  'The Legend of Zelda', 'Super Mario', 'Mario Kart', 'Mario Party', 'Mario Tennis',
  'Mario Golf', 'Mario Strikers', 'Paper Mario', 'Luigi\'s Mansion', 'Donkey Kong',
  'Pokémon', 'Pokemon', 'Kirby', 'Metroid', 'Fire Emblem', 'Xenoblade Chronicles',
  'Splatoon', 'Animal Crossing', 'Pikmin', 'Bayonetta', 'Star Fox', 'WarioWare',
  'Yoshi', 'Persona', 'Shin Megami Tensei', 'Dragon Quest', 'Final Fantasy',
  'Kingdom Hearts', 'Sonic', 'Mega Man', 'Resident Evil', 'Monster Hunter',
  'Tales of', 'Atelier', 'Neptunia', 'Ys', 'The Legend of Heroes', 'Trails',
  'Disgaea', 'Danganronpa', 'Ace Attorney', 'Professor Layton', 'Harvest Moon',
  'Story of Seasons', 'Rune Factory', 'Super Smash Bros', 'Hyrule Warriors',
  'Fire Emblem Warriors', 'Just Dance', 'LEGO', 'FIFA', 'EA Sports FC', 'NBA 2K',
  'WWE 2K', 'Madden NFL', 'Crash Bandicoot', 'Spyro', 'Rayman', 'Assassin\'s Creed',
  'The Witcher', 'Dark Souls', 'NieR', 'Octopath Traveler', 'Bravely Default',
  'Dragon Ball', 'Naruto', 'One Piece', 'JoJo', 'Demon Slayer', 'My Hero',
  'Sword Art Online', 'Fate', 'Hatsune Miku', 'Taiko no Tatsujin', 'Puyo Puyo',
  'Tetris', 'Super Bomberman', 'Bomberman', 'Castlevania', 'Contra', 'Gradius',
  'SteamWorld', 'Shantae', 'Hollow Knight', 'Celeste', 'Stardew Valley', 'Minecraft',
  'Fortnite', 'Apex Legends', 'Overwatch', 'Diablo', 'DOOM', 'Wolfenstein',
  'Borderlands', 'BioShock', 'Batman', 'Harry Potter', 'Star Wars', 'Disney',
  'Nickelodeon', 'SpongeBob', 'PAW Patrol', 'Barbie', 'Hot Wheels', 'Cars',
  'Five Nights at Freddy\'s', 'Bendy', 'Cuphead', 'Undertale', 'Deltarune',
  'Doki Doki Literature Club', 'Pretty Girls',
];
function seriesFor(title) {
  const lower = title.toLowerCase();
  for (const p of FRANCHISE_PREFIXES) {
    if (lower.startsWith(p.toLowerCase())) {
      // normalise Pokémon spelling into one set
      return p === 'Pokemon' ? 'Pokémon' : p;
    }
  }
  let base = title
    .replace(/\s*[-–—]\s*Nintendo Switch 2 Edition.*$/i, '')
    .split(/\s*[:：]\s*/)[0]
    .split(/\s+[-–—]\s+/)[0]
    .replace(/\s*\+\s*.*$/, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\b(Deluxe|Definitive|Complete|Ultimate|Enhanced|Remastered|HD|Edition|Collection|Trilogy|Bundle|Special|Limited|Anniversary|Remake|Remaster)\b.*$/i, '')
    .replace(/\s+(?:[0-9]+|[IVX]{1,4})$/, '')
    .replace(/\s+/g, ' ').trim();
  return base || title;
}

/* ---------------- build ---------------- */
const baseTitleKey = (t) => norm(t
  .replace(/\s*[-–—]\s*Nintendo Switch 2 Edition.*$/i, '')
  .replace(/\s*\+\s*.*$/, ''));
/** Title variants for year/publisher fallback matching across sources. */
const variantKeys = (t) => [...new Set([
  norm(t), baseTitleKey(t),
  norm(t.replace(/\s+for Nintendo Switch.*$/i, '')),
  norm(t.replace(/\b(Deluxe|Definitive|Complete|Ultimate|Enhanced|Special|Limited|Collector'?s|Anniversary|Day One|Launch|Standard|Physical|Extra|Super|Mega|Platinum|Gold|GOTY|Game of the Year)(\s+\w+){0,2}\s+Edition\b.*$/i, '')),
  norm(t.replace(/\s*[-–—:]\s*(Definitive|Complete|Ultimate|Deluxe|Enhanced|Remastered|HD)(\s+Edition)?\s*$/i, '')),
  norm(t.replace(/\s*\[[^\]]*\]\s*$/g, '')),
])].filter(Boolean);

async function main() {
  const [gtdb, wiki, s2] = await Promise.all([gametdb(), wikipedia(), switch2Lists()]);

  const physical = gtdb.rows.filter((r) => r.type === 'Switch' && !/demo|sampler|software/.test(r.genre));
  const byTitleAll = new Map(); // every GameTDB row, for year/publisher fallback
  for (const r of gtdb.rows) {
    const k = norm(r.title);
    if (!byTitleAll.has(k)) byTitleAll.set(k, []);
    byTitleAll.get(k).push(r);
  }

  const games = new Map(); // norm title -> entry
  for (const r of physical) {
    const key = norm(r.title);
    if (!games.has(key)) {
      games.set(key, { title: r.title, platforms: new Set(['switch']), years: [], publishers: new Map() });
    }
    const e = games.get(key);
    if (r.year) e.years.push(r.year);
    if (r.publisher) e.publishers.set(r.publisher, (e.publishers.get(r.publisher) || 0) + 1);
  }
  const switch1Count = games.size;

  // Switch 2: consolidate into a Switch 1 entry when the base title matches,
  // otherwise add a Switch 2-only entry.
  const byBase = new Map();
  for (const [key, e] of games) if (!byBase.has(baseTitleKey(e.title))) byBase.set(baseTitleKey(e.title), key);
  let s2Merged = 0, s2New = 0;
  const s2KindCounts = {};
  for (const item of s2.found.values()) {
    for (const k of item.kinds) s2KindCounts[k] = (s2KindCounts[k] || 0) + 1;
    const existingKey = games.has(norm(item.title)) ? norm(item.title) : byBase.get(baseTitleKey(item.title));
    if (existingKey) {
      const e = games.get(existingKey);
      if (!e.platforms.has('switch2')) { e.platforms.add('switch2'); s2Merged++; }
      if (item.year) e.years.push(item.year);
      if (item.publisher && !e.publishers.size) e.publishers.set(item.publisher, 1);
    } else {
      games.set(norm(item.title), {
        title: item.title, platforms: new Set(['switch2']),
        years: item.year ? [item.year] : [],
        publishers: new Map(item.publisher ? [[item.publisher, 1]] : []),
      });
      s2New++;
    }
  }

  // Resolve year/publisher with fallbacks: physical rows -> GameTDB eShop
  // twin -> Wikipedia. Year = earliest known (first physical release).
  const out = [];
  for (const [key, e] of games) {
    let years = e.years.filter((y) => y >= 2017 && y <= 2030);
    let publisher = [...e.publishers.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    if (!years.length || !publisher) {
      for (const vk of variantKeys(e.title)) {
        for (const twin of byTitleAll.get(vk) || []) {
          if (!years.length && twin.year) years = [twin.year];
          if (!publisher && twin.publisher) publisher = twin.publisher;
        }
        if (years.length && publisher) break;
      }
    }
    if (!years.length || !publisher) {
      for (const vk of variantKeys(e.title)) {
        const w = wiki.map.get(vk);
        if (w) { if (!years.length && w.year) years = [w.year]; if (!publisher) publisher = w.publisher || ''; }
        if (years.length && publisher) break;
      }
    }
    out.push({
      title: e.title,
      series: seriesFor(e.title),
      year: years.length ? Math.min(...years) : null,
      platforms: [...e.platforms].sort(),
      publisher: publisher || null,
    });
  }

  out.sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }));
  const usedIds = new Set();
  const finalGames = out.map((g) => {
    let id = slugify(g.title);
    if (usedIds.has(id)) { let n = 2; while (usedIds.has(`${id}-${n}`)) n++; id = `${id}-${n}`; }
    usedIds.add(id);
    return { id, title: g.title, series: g.series, year: g.year, platforms: g.platforms, publisher: g.publisher };
  });

  const seriesSets = new Map();
  for (const g of finalGames) seriesSets.set(g.series, (seriesSets.get(g.series) || 0) + 1);
  const meta = {
    generatedAt: new Date().toISOString(),
    generator: 'scripts/build-catalogue.mjs (Node stdlib only)',
    definition: 'Boxed/cartridge release exists in some region (incl. Game-Key Card and code-in-a-box for Switch 2; incl. announced titles present in sources). Switch 1+2 versions of one base title are consolidated into a single entry.',
    sources: [
      `GameTDB switchtdb.zip v${gtdb.version} (${gtdb.declared} rows; type=Switch = cartridge, type=eShop excluded)`,
      'Nintendo Life full-cartridge Switch 2 guide',
      'Nintendo Everything game-key card list',
      'Nintendo Wire Switch 2 physical tables',
      'Wikipedia Switch / Switch 2 game lists (year/publisher enrichment only)',
    ],
    counts: {
      total: finalGames.length,
      switch1Titles: switch1Count,
      switch2BoxedTitlesFound: s2.found.size,
      switch2MergedIntoSwitch1: s2Merged,
      switch2OnlyTitles: s2New,
      bothPlatforms: finalGames.filter((g) => g.platforms.length === 2).length,
      switch2Kinds: s2KindCounts,
      sourceRows: s2.counts,
      missingYear: finalGames.filter((g) => !g.year).length,
      missingPublisher: finalGames.filter((g) => !g.publisher).length,
      seriesSets: seriesSets.size,
      multiGameSeriesSets: [...seriesSets.values()].filter((n) => n > 1).length,
    },
    limitations: 'Community/editorial sources: obscure regional and limited-print releases may be missing; some bundles/editions are separate entries; series is a heuristic grouping; year is earliest known release year and may be null.',
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const payload = bareArray ? finalGames : { meta, games: finalGames };
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 1) + '\n');
  console.log(JSON.stringify(meta.counts, null, 2));
  console.log(`wrote ${finalGames.length} games -> ${outPath} (${(fs.statSync(outPath).size / 1024).toFixed(0)} KiB)`);
}

main().catch((err) => { console.error(err); process.exit(1); });
