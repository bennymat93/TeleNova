'use strict';
// TeleNova Web shell: the parts of the interface that are plain logic (no DOM), so node can test them
// (src/qa/web/t_shell.js). Loaded before app.js; app.js is the only user (self.ShellCore).
(function (root) {
  // ---------------------------------------------------------------- device
  // a TV browser by its user agent. \bTV\b alone misses "SmartTV", VIDAA (Hisense), NETTV (Philips), Android TV boxes.
  const TV_RE = /\b(TV|Tizen|Web0S|WebOS|AFT[A-Z]{1,6}|BRAVIA|GoogleTV|Android TV|CrKey|HbbTV|NetCast|Viera|AppleTV|VIDAA|NETTV|Roku|Chromecast)\b|Smart-?TV|AndroidTV|Opera TV|TV Bro|TVBro|DTV/i;
  function isTvUA(ua) { return TV_RE.test(String(ua || '')); }
  // device setting ('auto' | 'tv' | 'phone' | 'desktop'), the TV test, the window width -> the layout shell
  // 10.0.2: `nat` = the Android app's device profile (TeleNovaNative.device: {type, cls, folded}); it decides before the
  // width rule: a TV is a TV even when the user agent says nothing, a phone stays a phone in landscape (900 px wide), a
  // tablet / unfolded foldable / car touch screen never gets the desktop shell at 1280 px. A desktop / ChromeOS / unknown
  // profile still goes by width.
  function pickShell(device, isTv, width, nat) {
    if (device === 'tv' || device === 'phone' || device === 'desktop') return device;
    if (isTv) return 'tv';
    const w = Number(width) || 0;
    if (nat && typeof nat === 'object') {
      const ty = String(nat.type || ''), cls = String(nat.cls || '');
      if (ty === 'tv') return 'tv';
      if (ty === 'foldable') return nat.folded ? 'phone' : 'tablet';
      if (ty === 'phone') return 'phone';
      if (ty === 'tablet') return 'tablet';
      if (/^(automotive|car_)/.test(cls) || /^(automotive|car_)/.test(ty)) return w < 600 ? 'phone' : 'tablet';
    }
    return w < 600 ? 'phone' : w < 1024 ? 'tablet' : 'desktop';
  }
  // 6.5.1: a TV card is about 250 CSS px wide (6 columns): w342 is enough until the set really draws more than 2000
  // device pixels across (4K at dpr 1, 1920 at dpr 2) - half the download and half the decoded bitmap of w500
  function posterSize(shell, dpr, width) {
    if (shell === 'tv') return (Number(width) || 1920) * (dpr || 1) > 2000 ? 'w500' : 'w342';
    return (dpr || 1) >= 2 ? (shell === 'phone' ? 'w342' : 'w500') : shell === 'phone' ? 'w185' : 'w342';
  }
  // 6.5.1: the interface language of a first visit: the first supported entry of the browser's list ('iw' is Hebrew's
  // old code). A list with entries but none of ours gives English; no information at all (some TV browsers) keeps Hebrew.
  function pickLang(list, supported) {
    const sup = Array.isArray(supported) && supported.length ? supported : ['he', 'en', 'ru'];
    const arr = Array.isArray(list) ? list : list == null ? [] : [list];
    let any = false;
    for (const x of arr) {
      if (typeof x !== 'string' || !x.trim()) continue;
      any = true;
      let c = x.trim().toLowerCase().split(/[-_]/)[0];
      if (c === 'iw') c = 'he';
      if (sup.indexOf(c) >= 0) return c;
    }
    return any ? 'en' : 'he';
  }
  // 6.5.1: per-browser storage that never loses a write of this visit. A write the browser refuses (quota full, a
  // private mode where only writes throw, blocked cookies) is kept in memory and READ BACK from there - before, a read
  // still asked the storage and returned the old value. getLs is a function: touching localStorage itself can throw.
  function makeSafeStore(getLs, onFallback) {
    const mem = new Map();
    return {
      getItem(k) { if (mem.has(k)) return mem.get(k); try { return getLs().getItem(k); } catch (e) { return null; } },
      setItem(k, v) {
        try { getLs().setItem(k, v); mem.delete(k); }
        catch (e) { mem.set(k, String(v)); if (onFallback) { try { onFallback(k); } catch (e2) { /* the notice is optional */ } } }
      },
      removeItem(k) { try { getLs().removeItem(k); } catch (e) { /* refused */ } mem.delete(k); },
      // 11.12.0: the caller wrote k to the storage itself (app.js put()): only the memory copy of a refused write goes
      wrote(k) { mem.delete(k); },
    };
  }
  function backdropSize(shell) { return shell === 'phone' ? 'w780' : 'w1280'; }
  // 6.5: lite look (no shadows, blur, sheen) for weak devices. pref 'on' | 'off' | anything else = auto;
  // auto is on for the TV shell, a device that reports 2 GB of memory or less, or ?lite=1 in the address.
  function wantLite(pref, shell, mem, search) {
    if (pref === 'on') return true;
    if (pref === 'off') return false;
    if (/[?&]lite=1(?:&|$)/.test(String(search || ''))) return true;
    const m = Number(mem);
    return shell === 'tv' || (m > 0 && m <= 2);
  }
  // 6.5: the version as the interface names it: '6.5.0' -> 'V6.5' (the full number stays in the details)
  function verLabel(v) {
    const m = /^(\d+)\.(\d+)/.exec(String(v || ''));
    return m ? 'V' + m[1] + '.' + m[2] : String(v || '');
  }

  // ---------------------------------------------------------------- navigation tables
  // [page key, icon id, group]. Kodi root order inside each group; youtube + topics are home-screen items in Kodi.
  const MENU = [
    ['hub', 'search', 'watch'], ['movies', 'movies', 'watch'], ['tv', 'tv', 'watch'],
    ['live', 'live', 'watch'], ['radio', 'radio', 'watch'], ['telegram', 'telegram', 'watch'], ['youtube', 'youtube', 'watch'],
    ['topics', 'topics', 'watch'],
    // 11.7.0: Continue watching (#/continue, web/marks.js) had no way in on the old interface: listed beside Favourites
    ['history', 'history', 'mine'], ['favs', 'heart', 'mine'], ['continue', 'mine', 'mine'], ['upcoming', 'calendar', 'mine'], ['users', 'users', 'mine'], ['srcedit', 'library', 'mine'], ['ha', 'smarthome', 'mine'],
    ['premium', 'star', 'system'], ['freesrc', 'globe', 'system'], ['services', 'key', 'system'], ['backup', 'backup', 'system'], ['settings', 'settings', 'system'], ['info', 'help', 'system'],
  ];
  const GROUPS = ['watch', 'mine', 'system'];
  const RAIL = [['', 'home'], ['hub', 'search'], ['movies', 'movies'], ['tv', 'tv'], ['live', 'live'], ['radio', 'radio'], ['telegram', 'telegram'],
                null, ['favs', 'heart'], ['continue', 'mine'], ['history', 'history'], ['srcedit', 'library'], null, ['ha', 'smarthome'], ['menu', 'more']];   // 11.7.0: + Continue watching
  const TABS = [['', 'home'], ['hub', 'search'], ['live', 'live'], ['mine', 'mine'], ['ha', 'smarthome'], ['menu', 'more']];
  // where "back" leads from a page, and which bar item it lights up
  const PARENT = {upcoming: 'menu', catalog: 'movies', search: 'hub', searchhist: 'hub', title: 'movies', youtube: 'menu', topics: 'menu', users: 'menu',
                  services: 'menu', backup: 'menu', gdrive: 'backup', fit: 'settings', status: 'info', help: 'info', device: 'settings', settings: 'menu', bn: 'info',
                  about: 'info', library: 'srcedit', srcedit: 'menu', info: 'menu', aio: 'services', tglogin: 'settings',
                  browse: 'movies', stats: 'settings', ha: 'menu', premium: 'menu', freesrc: 'menu'};
  function parentOf(key, arg) {
    key = String(key || '');
    if (!key) return '';
    if (key === 'catalog' || key === 'title') return /(^|[&/])(m=tv|tv)([&/]|$)/.test(String(arg || '')) ? 'tv' : 'movies';
    // 11.7.0: Continue watching's History (#/continue/history) leads back to Continue watching, one video's stops
    // (#/continue/history/<key>) to the History (before: Home, so Back skipped both pages)
    if (key === 'continue') return !arg ? '' : /^history\/./.test(String(arg)) ? 'continue/history' : 'continue';
    return Object.prototype.hasOwnProperty.call(PARENT, key) ? PARENT[key] : '';
  }
  const backHash = (key, arg) => '#/' + parentOf(key, arg);
  // the bar item a page belongs to: itself when the bar has it, else its parent chain
  // 6.5.1: a page whose chain only ends at Home (Movies on the phone bar, a title, an unknown page) lights nothing
  // (null) - Home is lit on Home itself
  function navOwner(key, arg, items) {
    const has = (k) => items.some((it) => it && it[0] === k);
    const k0 = String(key || '');
    let k = k0, a = arg, n = 0;
    // the phone bar has one "My things" item for Favourites and History (asked first: their parent chain ends at home,
    // which every bar has, so the test after the loop never reached this)
    if (!has(k) && has('mine') && (k === 'favs' || k === 'history')) return 'mine';
    while (!has(k) && n++ < 4) { k = parentOf(k, a); a = ''; }
    if (has(k) && k === '' && k0 !== '') return null;
    return has(k) ? k : '';
  }

  // ---------------------------------------------------------------- provider switches
  // the Library's rows 'hub' and 'subs' stand for several registered providers
  const PROVIDER_GROUP = {dailymotion: 'hub', tmdb: 'hub', archive: 'hub', wizdom: 'subs', opensubs: 'subs', yify: 'subs', ktuvit: 'subs',
                          subsrv: 'subs', subs_ai: 'subs'};
  function providerOnIn(off, name) {
    const o = Array.isArray(off) ? off : [];
    if (o.indexOf(name) >= 0) return false;
    const g = PROVIDER_GROUP[name];
    return !(g && o.indexOf(g) >= 0);
  }

  // ---------------------------------------------------------------- history
  const httpsOnly = (u) => (typeof u === 'string' && /^https:\/\//i.test(u) ? u : '');
  // Kodi keeps pictures as image://<encoded address>/
  function picOf(h) {
    let p = h && typeof h.thumb === 'string' ? h.thumb : '';
    if (p.indexOf('image://') === 0) { try { p = decodeURIComponent(p.slice(8).replace(/\/$/, '')); } catch (e) { p = ''; } }
    return httpsOnly(p);
  }
  // one history entry (maybe written by a Kodi device) -> what the browser can do with it
  function histTarget(h) {
    const key = String((h && h.key) || ''), play = h && typeof h.play === 'string' ? h.play : '';
    let m;
    if ((m = /^movie:(\d+)$/.exec(key))) return {type: 'title', media: 'movie', id: m[1]};
    if ((m = /^tv:(\d+)(?::(\d+):(\d+))?$/.exec(key))) return {type: 'title', media: 'tv', id: m[1], season: m[2] || '', episode: m[3] || ''};
    if (key.indexOf('ia:') === 0 && key.length > 3) return {type: 'ia', id: key.slice(3)};
    if (key.indexOf('radio:') === 0 && httpsOnly(play)) return {type: 'radio', id: key.slice(6)};
    if (key.indexOf('ch:il:') === 0) return {type: 'il', id: key.slice(6)};
    if (key.indexOf('ch:') === 0 && httpsOnly(play)) return {type: 'stream'};
    if (/^yt:[A-Za-z0-9_-]{11}$/.test(key) || /plugin\.video\.youtube\/.*video_id=[A-Za-z0-9_-]{11}/.test(play)) return {type: 'module', module: 'yt'};
    if (key.indexOf('dm:') === 0) return {type: 'module', module: 'hub'};
    if (key.indexOf('tg:') === 0) return {type: 'module', module: 'tgsearch'};
    if (play.indexOf('plugin://') === 0) {            // a Kodi address cannot play here; when it names a TMDb title, its page opens instead
      const q = new URLSearchParams(play.split('?')[1] || ''), id = q.get('id') || q.get('tmdb_id') || '';
      if (/^\d+$/.test(id) && /plugin\.video\.(nova|pov)\//.test(play)) return {type: 'title', media: (q.get('m') || q.get('mediatype') || 'movie') === 'movie' ? 'movie' : 'tv', id};
      return {type: 'kodi'};
    }
    if (httpsOnly(play) && /\.m3u8(\?|$)/i.test(play)) return {type: 'stream'};
    return {type: 'kodi'};
  }
  // "Continue watching" (Design Rule 28): started = 2 minutes or 3 % in, finished = under 3 minutes (or 5 %) left;
  // one item per series (its newest episode). history is newest first and carries progress {t, d} in seconds.
  function continueWatching(history, limit) {
    const out = [], shows = {};
    for (const h of Array.isArray(history) ? history : []) {
      if (!h || typeof h !== 'object' || !h.key || !h.progress || typeof h.progress !== 'object') continue;
      const t = Math.floor(Number(h.progress.t) || 0), d = Math.floor(Number(h.progress.d) || 0);
      if (t <= 0) continue;
      const m = /^tv:(\d+):/.exec(String(h.key));
      if (m) { if (shows[m[1]]) continue; shows[m[1]] = true; }        // the newest episode decides for the whole series
      const started = t >= 120 || (d > 0 && t >= d * 0.03);
      const finished = d > 0 && (d - t < 180 || t >= d * 0.95);
      if (!started || finished) continue;
      out.push({entry: h, t, d, frac: d > 0 ? Math.min(1, t / d) : 0, left: d > 0 ? d - t : 0});
      if (limit && out.length >= limit) break;
    }
    return out;
  }
  function leftText(secs) {                           // 5400 -> '1:30', 240 -> '0:04'
    const m = Math.max(1, Math.round(secs / 60));
    return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
  }
  // an entry without Kodi's play address gets one, so a film started here starts in Kodi too (same key on every device)
  function kodiPlay(entry) {
    const m = /^movie:(\d+)$/.exec(String((entry && entry.key) || ''));
    if (!m || (entry.play && String(entry.play).trim())) return entry;
    return Object.assign({}, entry, {play: 'plugin://plugin.video.nova/?' + new URLSearchParams({a: 'play', m: 'movie', id: m[1], q: String(entry.label || '')})});
  }

  // ---------------------------------------------------------------- home rows
  // 5.2: 'mainmenu' - the build's main menu as tiles, first on Home (nobody has to look for a section)
  // 11.0 (owner 14/12): continue watching, "because you watched", movies, series, Israeli titles, then all the rest
  const HOME_ROWS = ['continue', 'because', 'trend_movie', 'trend_tv', 'il_movies', 'il_series', 'smarthome', 'mainmenu', 'favs', 'live', 'popular', 'family', 'radio',
                     'searches', 'telegram', 'mysources', 'classics', 'sections'];   // 9.4.8: + one row per own source
  const HOME_ROWS_V = 11;
  // saved = [{id, on}] in the viewer's order; rows added by a newer version are appended, unknown ones dropped.
  // ver = the version the order was saved with (setting home_rows_v): an order saved before 11.0 takes the new
  // default order and keeps only its on / off switches. No ver = the saved order is current.
  function homeRows(saved, ver) {
    const out = [], seen = {};
    if (ver !== undefined && !(+ver >= HOME_ROWS_V)) {
      const on = {};
      for (const r of Array.isArray(saved) ? saved : []) if (r && HOME_ROWS.indexOf(r.id) >= 0 && !(r.id in on)) on[r.id] = r.on !== false;
      return HOME_ROWS.map((id) => ({id, on: id in on ? on[id] : true}));
    }
    for (const r of Array.isArray(saved) ? saved : []) {
      if (!r || HOME_ROWS.indexOf(r.id) < 0 || seen[r.id]) continue;
      seen[r.id] = true;
      out.push({id: r.id, on: r.on !== false});
    }
    // a saved order from before 5.2 has no main menu: it goes first, not to the end like other new rows
    if (!seen.mainmenu && out.length) { out.unshift({id: 'mainmenu', on: true}); seen.mainmenu = true; }
    for (const id of HOME_ROWS) if (!seen[id]) out.push({id, on: true});
    return out;
  }
  function moveRow(rows, id, by) {
    const list = rows.slice(), i = list.findIndex((r) => r.id === id), j = i + by;
    if (i < 0 || j < 0 || j >= list.length) return list;
    const x = list[i]; list[i] = list[j]; list[j] = x;
    return list;
  }

  // ---------------------------------------------------------------- focus geometry
  // a grid of `count` items in `cols` columns, in reading order. dir: left / right / up / down on the SCREEN.
  // Returns the new index, or -1 when the move leaves the grid. In RTL the next item is on the left.
  function gridStep(index, count, cols, dir, rtl) {
    cols = Math.max(1, cols | 0);
    if (!(index >= 0 && index < count)) return -1;
    const col = index % cols;
    if (dir === 'up') return index - cols >= 0 ? index - cols : -1;
    if (dir === 'down') {
      if (index + cols < count) return index + cols;
      const lastRow = Math.floor((count - 1) / cols);
      return Math.floor(index / cols) < lastRow ? count - 1 : -1;      // a short last row: its last item
    }
    const fwd = (dir === 'left') === !!rtl;                             // forward in reading order
    if (fwd) return col + 1 < cols && index + 1 < count ? index + 1 : -1;
    return col > 0 ? index - 1 : -1;
  }
  // rects: [{left, top, right, bottom}] ; the best one in direction `dir` from `cur`, or -1.
  // Candidates must lie beyond the current edge; the score prefers overlap on the cross axis, then the nearest.
  function pickDir(cur, rects, dir) {
    const horiz = dir === 'left' || dir === 'right';
    let best = -1, bestScore = Infinity;
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (!r) continue;
      const along = dir === 'left' ? cur.left - r.right : dir === 'right' ? r.left - cur.right : dir === 'up' ? cur.top - r.bottom : r.top - cur.bottom;
      if (along < -4) continue;
      // behind the leading edge at all? (an element that merely overlaps is not "in that direction")
      const lead = dir === 'left' ? r.left < cur.left - 1 : dir === 'right' ? r.right > cur.right + 1 : dir === 'up' ? r.top < cur.top - 1 : r.bottom > cur.bottom + 1;
      if (!lead) continue;
      const a0 = horiz ? cur.top : cur.left, a1 = horiz ? cur.bottom : cur.right, b0 = horiz ? r.top : r.left, b1 = horiz ? r.bottom : r.right;
      const overlap = Math.min(a1, b1) - Math.max(a0, b0);
      const gap = overlap > 0 ? 0 : -overlap;                          // distance on the cross axis when they do not overlap
      const centre = Math.abs((a0 + a1) / 2 - (b0 + b1) / 2);
      const score = Math.max(0, along) + gap * 3 + (overlap > 0 ? 0 : 40) + centre * 0.05;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    return best;
  }
  // entering a group: the item with the largest overlap with `cur` on the cross axis, else the nearest centre
  function pickOverlap(cur, rects, dir) {
    const horiz = dir === 'left' || dir === 'right';
    let best = -1, bestScore = -Infinity;
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (!r) continue;
      const a0 = horiz ? cur.top : cur.left, a1 = horiz ? cur.bottom : cur.right, b0 = horiz ? r.top : r.left, b1 = horiz ? r.bottom : r.right;
      const overlap = Math.min(a1, b1) - Math.max(a0, b0);
      // nearest edge of the group first (top row when coming from above...), then the overlap
      const depth = dir === 'down' ? r.top : dir === 'up' ? -r.bottom : dir === 'right' ? r.left : -r.right;
      const score = -depth * 4 + overlap;
      if (score > bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  // 7.0.2 (harmony): the one key cleaner (was services.js only): junk from a copy (line wraps, zero-width / no-break
  // spaces, quotes, an "x-api-key:" / "Bearer" label) is taken off before a key is checked or saved
  function cleanKey(v) {
    let s = String(v || '').replace(/[\s\u00a0\u200b-\u200f\u2028\u2029\u2060\ufeff]+/g, '');
    s = s.replace(/^(?:x-api-key:|x-goog-api-key:|apikey:|key[:=]|bearer)/i, '');
    s = s.replace(/^["'`\u201c\u201d\u2018\u2019<]+|["'`\u201c\u201d\u2018\u2019>]+$/g, '');
    return s;
  }

  // 11.1.2: a TV-box remote whose keys reach the page without the standard names (key "Unidentified" / "Select" /
  // "Up", or only an Android key code 19-23): the standard name the TV navigation knows, '' when it is fine or unknown
  const KEY_ALIAS = {Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight', Select: 'Enter', Accept: 'Enter',
                     Ok: 'Enter', OK: 'Enter', DPadUp: 'ArrowUp', DPadDown: 'ArrowDown', DPadLeft: 'ArrowLeft', DPadRight: 'ArrowRight', DPadCenter: 'Enter',
                     Back: 'BrowserBack', Esc: 'Escape', PlayPause: 'MediaPlayPause', FastForward: 'MediaFastForward', Rewind: 'MediaRewind',
                     // 11.15: the Menu key under its other names (an item's menu, app.js menuKey)
                     Menu: 'ContextMenu', Apps: 'ContextMenu'};
  const KEY_CODE = {37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 13: 'Enter',
                    19: 'ArrowUp', 20: 'ArrowDown', 21: 'ArrowLeft', 22: 'ArrowRight', 23: 'Enter', 66: 'Enter', 160: 'Enter',
                    // 11.1.3: a Bluetooth remote as a keyboard (Sofabaton and the like) that the browser could not name: Android
                    // key codes / Windows media codes of Back, the media keys, the channel keys and the colour keys
                    4: 'BrowserBack', 27: 'Escape', 85: 'MediaPlayPause', 179: 'MediaPlayPause', 126: 'MediaPlay', 127: 'MediaPause', 86: 'MediaStop', 178: 'MediaStop',
                    87: 'MediaTrackNext', 176: 'MediaTrackNext', 88: 'MediaTrackPrevious', 177: 'MediaTrackPrevious', 90: 'MediaFastForward', 89: 'MediaRewind',
                    166: 'ChannelUp', 167: 'ChannelDown', 403: 'ColorF0Red', 404: 'ColorF1Green', 405: 'ColorF2Yellow', 406: 'ColorF3Blue',
                    // 11.15: Menu (Android 82, Windows 93) and Info (Android 165) of such a remote
                    82: 'ContextMenu', 93: 'ContextMenu', 165: 'Info'};
  function remoteKey(key, keyCode) {
    const k = String(key || '');
    if (/^(ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Enter)$/.test(k)) return '';
    if (Object.prototype.hasOwnProperty.call(KEY_ALIAS, k)) return KEY_ALIAS[k];
    if (k && k !== 'Unidentified' && k !== 'Process') return '';
    return KEY_CODE[Number(keyCode) || 0] || '';
  }

  const api = {cleanKey, remoteKey, isTvUA, pickShell, posterSize, backdropSize, MENU, GROUPS, RAIL, TABS, PARENT, parentOf, backHash, navOwner,
               PROVIDER_GROUP, providerOnIn, httpsOnly, picOf, histTarget, continueWatching, leftText, kodiPlay,
               HOME_ROWS, HOME_ROWS_V, homeRows, moveRow, gridStep, pickDir, pickOverlap, wantLite, verLabel, pickLang, makeSafeStore};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ShellCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
