# -*- coding: utf-8 -*-
"""Copies the builder + site files into a checkout of the TeleNova-catalog repo (release agent use):
   python seed_repo.py <path-to-TeleNova-catalog-checkout>"""
import os
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TOOLS = ['build.py', 'wikidata.py', 'tvmaze.py', 'animedb.py', 'iarchive.py', 'tmdb_exports.py', 'merge.py', 'pack.py',
         'util.py', 'genre_map.json', 'SCHEMA.md']


def main(dst):
    os.makedirs(os.path.join(dst, 'tools'), exist_ok=True)
    for f in TOOLS:
        shutil.copy(os.path.join(HERE, f), os.path.join(dst, 'tools', f))
    site = os.path.join(HERE, 'site')
    for root, _, files in os.walk(site):
        for f in files:
            src = os.path.join(root, f)
            rel = os.path.relpath(src, site)
            os.makedirs(os.path.dirname(os.path.join(dst, rel)) or dst, exist_ok=True)
            shutil.copy(src, os.path.join(dst, rel))
    with open(os.path.join(dst, '.gitignore'), 'w') as f:
        f.write('.cache/\npublic/\n__pycache__/\n')
    print('seeded', dst)


if __name__ == '__main__':
    main(sys.argv[1])
