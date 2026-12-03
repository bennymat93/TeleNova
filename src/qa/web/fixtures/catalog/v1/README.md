# TeleNova open catalogue

A free, keyless index of films, series, anime and public-domain classics, built weekly from open data and served
as static files by GitHub Pages. The format is documented in `SCHEMA.md` of the TeleNova repository
(`src/tools/catalog/SCHEMA.md`); `v1/manifest.json` holds the exact counts as of the build time.

This index holds **no TMDB content**. TMDB numbers in the manifest are plain counts of TMDB's public daily ID exports.
Licences and credits: see `LICENSES.md`.

## Repository layout (seeded from TeleNova `src/tools/catalog/`)
- `tools/` - the builder (`build.py`, `wikidata.py`, `tvmaze.py`, `animedb.py`, `iarchive.py`, `tmdb_exports.py`,
  `merge.py`, `pack.py`, `util.py`, `genre_map.json`, `SCHEMA.md`)
- `.github/workflows/catalog.yml` - weekly full build (Sun 03:00 UTC) + daily light build (09:30 UTC), deployed to Pages
- `index.html`, `README.md`, `LICENSES.md` - copied into the site root
