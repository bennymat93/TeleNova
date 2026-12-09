// Invented links for the link list (screenshots, gate_links.mjs). Runs in the page: no request, no account, no real file.
window.fakeLinks = async function (o) {
  o = o || {};
  const N = o.n || 60, GB = 1073741824, ok = (he) => ({ok: true, mbit: 48, at: Date.now(), sniff: {v: 2, container: 'mp4', video: 'h264', audio: ['aac'], subs: !!he, he: !!he, alang: ['en']}, verdict: {play: 'yes', web: true}});
  const tg = [
    ['The.Matrix.1999.1080p.BluRay.x264.AAC-SPARKS.HebSub.mp4', 1080, 2.14, 'he_sub,en', 'סרטים בעברית HD', ok(true)],
    ['@MoviesHeb_Channel המטריקס 1999 תרגום מובנה 1080p WEB-DL H264.mp4', 1080, 1.8, 'he', 'סרטי איכות | Movies VIP ישראל'],
    ['The.Matrix.1999.REMASTERED.2160p.UHD.BluRay.x265.10bit.HDR.DTS-HD.MA.TrueHD.7.1.Atmos-SWTYBLZ.mkv', 2160, 24.6, 'en', '4K Archive'],
    ['Матрица.The.Matrix.1999.BDRip.1080p.Rus.Eng.mkv', 1080, 9.7, 'ru,en', 'Кино в 1080'],
    ['המטריקס (1999) מדובב לעברית 720p.mp4', 720, 1.1, 'he', 'ילדים ומשפחה'],
    ['matrix_dvdrip_old_xvid.avi', 480, 0.7, '', 'Old films'],
    ['The.Matrix.1999.1080p.BluRay.x264.DUAL-[www.some-long-site-name.example].mp4', 1080, 4.4, 'en', 'Films EN', {ok: false, status: 404, why: 'failed', at: Date.now()}]]
    .map((x, i) => ({label: x[0], quality: x[1], size: Math.round(x[2] * GB) + i, lang: x[3], from: x[4], probe: x[5], status: 'tg', tg: {peer: 'fake', msg: i + 1}}));
  const kinds = [['2160p.UHD.BluRay.REMUX.HEVC.DV.TrueHD.7.1.Atmos-FraMeSToR', 2160, 61.4], ['2160p.WEB-DL.DDP5.1.HDR.H.265-FLUX', 2160, 17.3], ['1080p.BluRay.x264.DTS-FGT', 1080, 10.92],
    ['1080p.WEB-DL.AAC.H.264-NTb', 1080, 5.63], ['1080p.BluRay.x265.AAC.5.1-Tigole', 1080, 4.21], ['720p.BluRay.x264.AAC-YIFY', 720, 0.87], ['480p.DVDRip.XviD-aXXo', 480, 0.69]];
  const hex = (i) => ('000000' + i.toString(16)).slice(-6).repeat(7).slice(0, 40);
  const rd = [], ad = [];
  const many = Math.max(0, N - 25);
  for (let i = 0; i < many; i++) {
    const k = kinds[i % kinds.length], cached = i % 3 !== 2, v = Math.floor(i / kinds.length);
    const label = 'The.Matrix.1999.' + (v ? ['EXTENDED.', 'PROPER.', 'MULTi.', 'Rus.Eng.'][v % 4] + (v > 3 ? 'v' + v + '.' : '') : '') + k[0] + '.mkv';
    rd.push({label, quality: k[1], size: Math.round((k[2] + v * 0.37) * GB), lang: v % 4 === 3 ? 'ru,en' : i % 5 === 0 ? 'en,he_sub' : 'en', from: ['Torrentio', 'Comet', 'MediaFusion'][i % 3], seeds: 12 + i * 7, seedsKnown: true,
      status: cached ? 'cached' : 'rd', url: 'https://fake.invalid/rd/' + i + '.mp4', probe: i === 3 || i === 4 ? ok(false) : undefined});
  }
  // the same file from two more places, a torrent, a season pack, a cinema recording
  rd.push(Object.assign({}, rd[3], {from: 'Jackettio', label: 'Matrix 1999 (1080p WEB-DL AAC H.264)', url: 'https://fake.invalid/rd/same1.mp4'}), Object.assign({}, rd[3], {from: 'StremThru', url: 'https://fake.invalid/rd/same2.mp4'}));
  for (let i = 0; i < 6; i++) ad.push({label: 'The.Matrix.1999.' + kinds[(i + 2) % 7][0] + '.TORRENT.mkv', quality: kinds[(i + 2) % 7][1], size: Math.round((kinds[(i + 2) % 7][2] + 0.11) * GB), lang: 'en', from: 'ThePirateBay+', status: 'torrent', hash: hex(i + 1), seeds: i * 30, seedsKnown: true});
  ad.push({label: 'The.Matrix.Trilogy.COMPLETE.S01.1080p.BluRay.PACK', quality: 1080, size: 31 * GB, lang: 'en', from: 'ThePirateBay+', status: 'torrent', hash: hex(99), pre: ['pack']});
  ad.push({label: 'The.Matrix.1999.HDCAM.x264.mkv', quality: 720, size: 1.4 * GB, lang: 'en', from: 'MediaFusion', status: 'direct', url: 'https://fake.invalid/cam.mp4'});
  ad.push({label: 'The.Matrix.1999.1080p.WEB.mp4', quality: 1080, size: 3.3 * GB, lang: 'en', from: 'Direct films', status: 'direct', url: 'https://fake.invalid/d.mp4'});
  const yt = ['The Matrix (1999) Full Movie HD', 'המטריקס סרט מלא תרגום לעברית', 'Матрица фильм полностью', 'The Matrix full film 720p'].map((l, i) => ({label: l, quality: i === 3 ? 720 : 0, lang: ['en', 'he', 'ru', 'en'][i], from: 'Channel ' + (i + 1), dur: '2:16:0' + i, status: 'yt', yt: 'AAAAAAAAAA' + i}));
  const dr = [['The Matrix 1999 1080p.mp4', 1080, 3.9], ['Matrix.4K.HDR.mkv', 2160, 18.2]].map((x, i) => ({label: x[0], quality: x[1], size: Math.round(x[2] * GB) + 7, lang: 'en', from: 'Google Drive', status: 'direct', url: 'https://fake.invalid/drive' + i + '.mp4', probe: i ? undefined : ok(false)}));
  await TN.providers('source');
  const wait = (ms, v) => new Promise((r) => setTimeout(() => r(v), ms));
  const reg = (name, label, ms, rows) => TN.registerProvider(name, {label, kinds: ['source'], sources: () => (rows ? wait(ms, rows) : new Promise(() => {})), leads: () => [], hasToken: () => false});
  for (const p of await TN.providers('source')) p.sources = null;
  const d = o.delay || [0, 0, 0, 0];
  reg('tgsearch', 'Telegram', d[0], tg); reg('rd', 'Real-Debrid', d[1], rd); reg('addons', 'Add-ons', d[2], ad); reg('yt', 'YouTube', d[3], yt); reg('mysrc2', 'My drives', 0, dr);
  if (!o.done) reg('slow1', 'Comet', 0, null);
  TN.settings.set('sources_autotest', false);
  if (o.rows) return {tg, rd, ad, yt, dr};
  const S = await TN.provider('sources');
  S.pick(Object.assign({type: 'movie', id: 603, imdb: 'tt0000000', title: {he: 'המטריקס', ru: 'Матрица'}[TN.lang()] || 'The Matrix', original: 'The Matrix', alts: ['Матрица', 'המטריקס', 'matrix'], year: 1999, runtime: 136, olang: 'en'}, o.req), {noAuto: true});
};
