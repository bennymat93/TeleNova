// Synthetic TMDB for the V10 screenshot walker (--mock src/qa/v10/mock_tmdb.mjs). No real key, no real network:
// api.themoviedb.org answers generated JSON, image.tmdb.org answers generated SVG posters, every other non-local host is
// aborted (deterministic, offline-like). Titles are invented placeholders, not catalogue data.
import zlib from 'node:zlib';
const TITLES = ['Northern Lights', 'The Last Orchard', 'Paper Moons', 'Echo Valley', 'Midnight Express', 'A Long Way Home', 'Glass Harbour', 'Seventh Summer',
  'The Quiet Machine', 'Salt and Iron', 'Blue Hour', 'City of Sparrows', 'Winter Garden', 'The Cartographer', 'Red Desert', 'Lighthouse Keepers',
  'Parallel Streets', 'Ocean Floor', 'Golden Age', 'Open Road'];
const HE = ['אורות הצפון', 'פרדס אחרון', 'ירחי נייר', 'עמק ההד', 'אקספרס חצות', 'דרך ארוכה הביתה', 'נמל זכוכית', 'הקיץ השביעי',
  'המכונה השקטה', 'מלח וברזל', 'שעה כחולה', 'עיר הדרורים', 'גן החורף', 'קרטוגרף', 'מדבר אדום', 'שומרי המגדלור',
  'רחובות מקבילים', 'קרקעית האוקיינוס', 'תור הזהב', 'כביש פתוח'];
const lang = (u) => (new URL(u).searchParams.get('language') || 'en').slice(0, 2);
function item(i, kind, l) {
  const k = kind === 'tv' ? 'tv' : 'movie', n = i % TITLES.length;
  const name = l === 'he' ? HE[n] : TITLES[n];
  const o = {id: 1000 + i, poster_path: `/p${n}.jpg`, backdrop_path: `/b${n}.jpg`, vote_average: 5.5 + (n % 9) / 2.2, vote_count: 120 + n * 37, popularity: 90 - n,
    overview: l === 'he' ? 'תקציר לדוגמה של סרט בדוי שנוצר לצורך בדיקת מראה. שורה שנייה ארוכה יותר כדי לבדוק גלישת טקסט ושבירת שורות.' : 'A placeholder synopsis generated for a layout test. A second, longer sentence checks wrapping and line breaks.',
    genre_ids: [18, 53, 878], original_language: 'en', media_type: k};
  if (k === 'tv') Object.assign(o, {name, original_name: TITLES[n], first_air_date: `${2010 + (n % 14)}-0${1 + (n % 9)}-15`});
  else Object.assign(o, {title: name, original_title: TITLES[n], release_date: `${2000 + n}-0${1 + (n % 9)}-15`});
  return o;
}
const list = (kind, l) => ({page: 1, total_pages: 5, total_results: 100, results: Array.from({length: 20}, (_, i) => item(i, kind, l))});
function detail(kind, id, l) {
  const i = Number(id) % 20, o = item(i, kind, l);
  o.id = Number(id);
  Object.assign(o, {genres: [{id: 18, name: l === 'he' ? 'דרמה' : 'Drama'}, {id: 53, name: l === 'he' ? 'מתח' : 'Thriller'}], runtime: 118, episode_run_time: [52], tagline: l === 'he' ? 'כותרת משנה לדוגמה' : 'A sample tagline',
    status: 'Released', number_of_seasons: 3, number_of_episodes: 24, production_companies: [],
    seasons: [1, 2, 3].map((s) => ({id: 50 + s, season_number: s, name: (l === 'he' ? 'עונה ' : 'Season ') + s, episode_count: 8, poster_path: `/p${s}.jpg`, air_date: `201${s}-01-01`})),
    external_ids: {imdb_id: 'tt0000000'}, videos: {results: []}, release_dates: {results: []}, content_ratings: {results: []},
    credits: {cast: Array.from({length: 12}, (_, j) => ({id: 2000 + j, name: (l === 'he' ? 'שחקן ' : 'Actor ') + (j + 1), character: (l === 'he' ? 'דמות ' : 'Role ') + (j + 1), profile_path: `/c${j % 5}.jpg`})), crew: [{id: 3000, name: l === 'he' ? 'במאי לדוגמה' : 'Sample Director', job: 'Director', department: 'Directing'}]},
    recommendations: list(kind, l), similar: list(kind, l)});
  return o;
}
const svg = (w, h, n, label) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${(n * 47) % 360},45%,30%)"/><stop offset="1" stop-color="hsl(${(n * 47 + 70) % 360},50%,14%)"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><text x="${w / 2}" y="${h / 2}" fill="#fff" fill-opacity=".55" font-family="sans-serif" font-size="${Math.round(w / 9)}" text-anchor="middle">${label}</text></svg>`;
// images carry access-control-allow-origin: * (app.js ambient() reads the w92 copy's colour; without it the house colours stay)
// {raster: true}: a real bitmap, as TMDB sends (an SVG poster with text is drawn again on every paint of the page)
const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xEDB88320 : 0); } return ~c >>> 0; };
const pngs = new Map();
function png(w, h, n) {
  const key = w + 'x' + h + ':' + n;
  if (pngs.has(key)) return pngs.get(key);
  const raw = Buffer.alloc((w * 3 + 1) * h), u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = (n * 47 + x * 90 / w) & 255; raw[o + 1] = (n * 83 + y * 90 / h) & 255; raw[o + 2] = 90 + ((x >> 4) ^ (y >> 4)) % 40; }
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); return Buffer.concat([u32(d.length), b, u32(crc(b))]); };
  const out = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', Buffer.concat([u32(w), u32(h), Buffer.from([8, 2, 0, 0, 0])])), chunk('IDAT', zlib.deflateSync(raw, {level: 1})), chunk('IEND', Buffer.alloc(0))]);
  pngs.set(key, out);
  return out;
}
export default async function mock(ctx, r) {
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, async (rt) => {
    const u = new URL(rt.request().url());
    if (u.hostname === 'image.tmdb.org') {
      const m = /\/t\/p\/(\w+)\/([pbc])(\d+)\.jpg/.exec(u.pathname) || [];
      const w = /^w(\d+)$/.exec(m[1] || '') ? Number(/^w(\d+)$/.exec(m[1])[1]) : 500, n = Number(m[3] || 0), kind = m[2] || 'p';
      const h = kind === 'p' ? Math.round(w * 1.5) : kind === 'b' ? Math.round(w * 0.5625) : Math.round(w * 1.5);
      if (r && r.raster) return rt.fulfill({status: 200, contentType: 'image/png', headers: {'access-control-allow-origin': '*'}, body: png(w, h, n)});
      return rt.fulfill({status: 200, contentType: 'image/svg+xml', headers: {'access-control-allow-origin': '*'}, body: svg(w, h, n, kind === 'c' ? 'cast' : 'poster ' + n)});
    }
    if (u.hostname === 'api.themoviedb.org') {
      const p = u.pathname.replace(/^\/3/, ''), l = lang(u.href), json = (b) => rt.fulfill({status: 200, contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: JSON.stringify(b)});
      let m;
      if ((m = /^\/(movie|tv)\/(\d+)$/.exec(p))) return json(detail(m[1], m[2], l));
      if (/^\/genre\//.test(p)) return json({genres: [[28, 'Action'], [18, 'Drama'], [35, 'Comedy'], [53, 'Thriller'], [878, 'Sci-Fi']].map(([id, name]) => ({id, name}))});
      if (/\/season\/\d+$/.test(p)) return json({episodes: Array.from({length: 8}, (_, i) => ({id: 9000 + i, episode_number: i + 1, name: (l === 'he' ? 'פרק ' : 'Episode ') + (i + 1), overview: 'Placeholder', still_path: `/b${i}.jpg`, air_date: '2012-02-0' + (1 + i), runtime: 50, vote_average: 7.2}))});
      if (/^\/(configuration|watch\/providers)/.test(p)) return json({});
      return json(list(/\/tv/.test(p) || u.searchParams.get('media_type') === 'tv' ? 'tv' : 'movie', l));
    }
    return rt.abort();
  });
}
