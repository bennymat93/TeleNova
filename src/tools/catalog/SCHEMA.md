# TeleNova open catalogue - data contract `v1`

Base URL: `https://bennymat93.github.io/TeleNova/catalog/v1/` (override: web `cfg.cat_base`, Kodi setting `cat_base`).
Built by `src/tools/catalog/build.py --site` into `catalog/v1/` of the TeleNova repo itself (9.4.3; workflow
`.github/workflows/catalog.yml` commits only the changed files to `gh-pages`; GitHub Pages serves them gzipped). **The index holds no TMDB content** (TMDB terms forbid republishing cached data sets); TMDB
appears only as plain counts from its public ID exports, and as `tmdbId` numbers taken from Wikidata (CC0).

Titles are ordered by global rank `r` (0 = most popular). Part `p` covers ranks `[p*partSize, (p+1)*partSize)`;
`partSize` comes from the manifest (16384 live since 9.4.3; the test fixture uses 600).

**Frozen order (9.4.3, `--site` builds).** Daily / weekly builds keep the published order: a title keeps its rank, new
titles are appended from `appendFrom`; only a re-rank (`--rerank`, once a quarter) re-sorts by popularity and sets
`order` (its date). Extra manifest fields of a site build:
`"order":"YYYY-MM-DD","appendFrom":n,"files":{"core/p000.bin":"<sha1[:10]>",... every core/ids/names part},
"search":{...,"nest":1}`. Clients add `?h=<hash>` to part URLs and `?o=<order>` to search URLs so a cached file never
mixes two orders; a manifest without these fields (fixtures) is read as before. With `nest`, the search file of key
`h1h2h3` (4 hex digits per character) is `search/h1/h2/h3.json` (`search/h1/h2/_.json` for 2-character keys).
`size.json` (written by the workflow): size of the tree and of the last commit.

## manifest.json (fetch with `cache:'no-store'`)
```
{"schema":1,"build":"<ISO UTC>","partSize":32768,"parts":N,"total":T,
 "dict":{"genre":[32 codes],"country":["AD",...ISO-3166-1 a2],"lang":["af",...ISO-639-1]},
 "counts":{"open":{"m","s","a","p","withHe","withRu","withImg","withTmdb","episodes","episodesShows","episodesCoverage"},
           "byGenre":{code:n},"byCountry":{cc:n},"byLang":{lc:n},"byDecade":{"1990":n},"byYear":{"1999":n}},
 "facetParts":{"g":{code:[parts]},"c":{cc:[parts]},"l":{lc:[parts]},"d":{"1990":[parts]}},
 "tmdb":{"date","movie","tv","person","collection","network","company","keyword","adultExcluded":true},
 "sources":{"wikidata"|"tvmaze"|"animedb"|"archive":{"date","items","licence"}},
 "search":{"keyLen":3,"cap":3000}}
```
`counts.open.m/s/a/p` = records of type 1/2/3/4 in the core parts (exact; tested). `byGenre` counts a title once
per genre bit. `byCountry` counts both country slots. `tmdb` may be `{}` if the export download failed.
`episodes` is the sum over TVmaze shows counted so far; `episodesCoverage` < 1 means partial.

## core/pNNN.bin - 16-byte little-endian records (`struct '<BBIHHHBBH'`)
| off | type | field |
|---|---|---|
| 0 | u8 | type: 1 movie, 2 series, 3 anime, 4 public-domain film (Internet Archive) |
| 1 | u8 | year - 1870 (0 = unknown) |
| 2 | u32 | genre bitmask, bit i = `dict.genre[i]` |
| 6 | u16 | country index + 1 (0 = none) |
| 8 | u16 | second country index + 1 |
| 10 | u16 | language index + 1 |
| 12 | u8 | flags: 1 hasHe, 2 hasRu, 4 hasImg, 8 hasTmdb, 16 hasImdb, 32 hasHewiki |
| 13 | u8 | imgKind: 0 none, 1 metahub by IMDb id, 2 TVmaze, 3 animedb picture URL, 4 Internet Archive |
| 14 | u16 | reserved 0 |

## ids/pNNN.json
Array aligned to rank: `[key, tmdbId|0, "tt..."|"", tvmazeId|0, anilistId|0, iaIdentifier|"", hewikiTitle|"", imgPath|""]`.
`key`: `wQ<n>` Wikidata, `t<n>` TVmaze, `n<anilist>` / `nm<mal>` / `nk<kitsu>` animedb, `i<identifier>` Internet Archive.
`imgPath`: TVmaze path (prefix `https://static.tvmaze.com`) for imgKind 2, full animedb picture URL for imgKind 3, else "".
`tmdbId` is movie id for type 1/4 and TV id for type 2/3 (from Wikidata P4947/P4983).

Image URL per imgKind: 1 `https://images.metahub.space/poster/medium/<tt>/img`; 2 `https://static.tvmaze.com<imgPath>`;
3 `<imgPath>`; 4 `https://archive.org/services/img/<ia>`.

## names/{he|en|ru|o}/pNNN.json
Array of strings aligned to rank; `""` = none. Client order: UI language -> en -> o -> he -> ru.

## search/<k>.json
`k` = 4-hex-digit code points of the first 3 characters of a normalised token (e.g. `05d405de05d8`);
2-character tokens go to `<hex2>_.json`. Body `{"t":[tokens sorted],"r":[[ranks ascending, <= cap]]}`.
Tokens come from all four name sets. A token whose list hit `cap` is truncated to its `cap` most popular titles.

## Normalisation (Python `util.norm` == JS; vectors in `src/qa/catalog/norm_vectors.json`)
1. NFKD, drop combining marks (Unicode category M: niqqud, accents; this also turns ё into е).
2. Lower-case. 3. Hebrew finals ך ם ן ף ץ -> כ מ נ פ צ. 4. ё -> е.
5. Every char that is not a letter/digit (`\p{L}\p{N}`, Python `isalnum`) -> space. 6. Split, keep tokens of length >= 2.

## state/tvmaze_eps.json
`{showId: episodeCount}` - carried between builds for the incremental episode backlog.

## Sources and licences
Wikidata CC0-1.0; TVmaze CC BY-SA 4.0; anime-offline-database ODbL-1.0; Internet Archive per item (only items whose
`licenseurl` is Creative Commons / Public Domain are indexed). See `site/LICENSES.md`.
Adult content is excluded at build time (Wikidata P31/P136 pornographic film or erotic genres, animedb hentai/erotica/
ecchi tags, the app's IA ADULT word list, TMDB exports counted without `adult:true`).
