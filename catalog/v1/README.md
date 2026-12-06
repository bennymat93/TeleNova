# TeleNova open catalogue

A free, keyless index of films, series, anime and public-domain classics, built from open data and served as static
files by GitHub Pages at https://bennymat93.github.io/TeleNova/catalog/v1/ . The format is documented in
`src/tools/catalog/SCHEMA.md` of the TeleNova repository; `manifest.json` holds the exact counts as of the build time,
`size.json` the size of the last update.

This index holds **no TMDB content**. TMDB numbers in the manifest are plain counts of TMDB's public daily ID exports.
Licences and credits: see `LICENSES.md`. The `catalog/` folder is a database under its own licences (ODbL / CC BY-SA
share-alike for the derived parts, CC0 for Wikidata parts), not under the TeleNova code licence.

## How it is built
- builder: `src/tools/catalog/` (`build.py --site`), run by `.github/workflows/catalog.yml`
- daily light run (09:30 UTC), weekly full run (Sun 03:00 UTC), a full re-rank once a quarter (or by hand)
- the title order stays frozen between re-ranks and only changed files are committed, so the git history grows slowly
