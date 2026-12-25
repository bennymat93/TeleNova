// 24/12 free-text search fixture (t_search_groups_2412.js, the before / after screenshots): a stub TMDb search and
// stub file / video sources that answer with release names, in the order that used to put loose files on top
// (files first, the title catalogue late). Invented ids; the names are only test strings.
export const TMDB = [
  {media_type: 'tv', id: 61950, overview: 'יחידת מסתערבים יוצאת לפעולה ומנסה לעצור את האיש שברח ממנה לפני שנה וחצי.', name: 'פאודה', original_name: 'Fauda', first_air_date: '2015-02-15', vote_average: 8.1, vote_count: 1200, popularity: 60, poster_path: '/p3.jpg'},
  {media_type: 'movie', id: 70001, title: 'פאודה: מאחורי הקלעים', original_title: 'Fauda: Behind the Scenes', release_date: '2019-05-01', vote_average: 6.4, vote_count: 14, popularity: 3, poster_path: '/p7.jpg'},
  {media_type: 'person', id: 70100, name: 'ליאור רז', known_for_department: 'Acting', profile_path: '/c1.jpg', popularity: 9},
  {media_type: 'tv', id: 70003, name: 'קפטן פאודה', original_name: 'Captain Fauda', first_air_date: '2021-01-01', vote_average: 5.2, vote_count: 8, popularity: 2, poster_path: ''},
];
// a TMDb answer for a query: the stub knows the names above (and their first three letters, the typo fallback)
export function tmdbAnswer(q) {
  const s = String(q || '').toLowerCase().trim();
  const hit = /fauda|פאודה/.test(s) || /^(?:fau|פאו)$/.test(s);      // (a typo like "faudda" finds nothing - only its loose "fau" does)
  return {page: 1, total_pages: 1, total_results: hit ? TMDB.length : 0, results: hit ? TMDB : []};
}
export async function route(ctx, o) {
  o = o || {};
  await ctx.route(/^https:\/\/api\.themoviedb\.org\/3\/search\/multi/, async (rt) => {
    const u = new URL(rt.request().url());
    if (o.tmdbDelay) await new Promise((r) => setTimeout(r, o.tmdbDelay));
    rt.fulfill({status: 200, contentType: 'application/json', headers: {'access-control-allow-origin': '*'}, body: JSON.stringify(tmdbAnswer(u.searchParams.get('query')))}).catch(() => {});
  });
}
// in the page: stub sources (registered over the real ones once their modules loaded). Self-contained (page.evaluate).
export async function install(o) {
  o = o || {};
  await TN.providers('search');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.__opened = [];
  const row = (title, sub, kind) => ({title, sub, kind, open: () => window.__opened.push(title)});
  const files = (list, kind) => list.map(([n, s]) => row(n, s, kind));
  TN.registerProvider('tgsearch', {kinds: ['search', 'source'], label: 'Telegram', async search(q, so) {
    window.__tgLate = so;
    await wait(o.tg || 150);
    return files([['Fauda.S01E01.1080p.WEB-DL.x264-GRP.mkv', '1.4 GB'], ['Fauda.S01E02.720p.HDTV.HebSub.mkv', '700 MB'], ['Fauda.S02E03.1080p.NF.WEB-DL.DDP5.1.H.264.mkv', '2.1 GB'],
      ['פאודה עונה 3 פרק 1.mp4', '900 MB'], ['Fauda.Behind.the.Scenes.2019.720p.WEB.mkv', '1.1 GB'], ['Random.Home.Video.2020.mp4', '80 MB'], ['Fauda.S04E05.2160p.WEB-DL.HDR.x265.mkv', '5.3 GB']], 'tg');
  }});
  TN.registerProvider('rd', {kinds: ['search', 'source'], label: 'Real-Debrid', hasToken: () => true, async search() {
    await wait(o.rd || 300);
    return files([['Fauda.S04.COMPLETE.1080p.WEB-DL.x265-GRP', '18 GB'], ['Some.Other.Show.S01E01.720p.mkv', '600 MB']], 'torrent');
  }});
  TN.registerProvider('archive', {kinds: ['search'], label: 'Internet Archive', async search() {
    await wait(o.ia || 2600);
    return [row('Fauda lecture 2017', '2017', ''), row('Fauda.S03E02.480p.mp4', '', '')];
  }});
  TN.registerProvider('yt', {kinds: ['search', 'source'], label: 'YouTube', ready: () => true, async search() {
    await wait(o.yt || 500);
    return [row('Fauda S01E01 full episode', 'Channel · 44:10', 'wide'), row('Fauda season 5 official trailer', 'Netflix · 2:01', 'wide')];
  }});
  return true;
}
