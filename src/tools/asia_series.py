# -*- coding: utf-8 -*-
"""Refresh web/data/asia_series.json - the key-less list of popular Asian series (4ב4ב).

The web catalogue shows these rows when there is no TMDb key: category -> grid -> series page (Cinemeta meta,
seasons + episodes) -> play. Titles below are resolved to IMDb ids through Cinemeta's public search (no key).
Edit TITLES and run:  python src/tools/asia_series.py
"""
import json
import os
import sys
import time
import urllib.parse
import urllib.request

CINE = 'https://v3-cinemeta.strem.io/catalog/series/top/search=%s.json'
OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'web', 'data', 'asia_series.json')
TITLES = {
    'kr': ['Squid Game', 'Crash Landing on You', 'Guardian: The Lonely and Great God|2016', 'Descendants of the Sun', 'Itaewon Class', 'Vincenzo', 'Hometown Cha-Cha-Cha',
           'Extraordinary Attorney Woo', 'The Glory', 'Kingdom', 'Reply 1988', 'My Mister', 'Business Proposal', 'Queen of Tears',
           'Moving', 'Sweet Home', 'All of Us Are Dead', 'Hospital Playlist', 'Signal', 'Mr. Sunshine', 'Twenty-Five Twenty-One',
           'Lovely Runner', 'Strong Girl Bong-soon', 'What\'s Wrong with Secretary Kim', 'Hotel del Luna', 'True Beauty', 'Start-Up',
           'It\'s Okay to Not Be Okay', 'The King: Eternal Monarch', 'Alchemy of Souls'],
    'cn': ['The Untamed', 'Nirvana in Fire', 'Love Between Fairy and Devil', 'Eternal Love', 'Story of Yanxi Palace', 'The Longest Day in Chang\'an',
           'Joy of Life', 'Go Ahead', 'A Love So Beautiful', 'Hidden Love', 'Till the End of the Moon', 'Word of Honor', 'Love Like the Galaxy',
           'The Blood of Youth', 'Lost You Forever', 'Meteor Garden', 'Empresses in the Palace', 'Nothing But Thirty',
           'The Bad Kids', 'Three-Body', 'Story of Minglan', 'Ashes of Love', 'Love and Redemption', 'Moonlight Mystique'],
    'jp': ['Alice in Borderland', 'Shogun|2024', 'Tokyo Vice', 'First Love', 'Midnight Diner: Tokyo Stories', 'The Naked Director',
           'Followers', 'Hanzawa Naoki', 'Unnatural', 'Japan Sinks: People of Hope', 'Yu Yu Hakusho', 'One Piece|2023',
           'Rurouni Kenshin', 'Kamen Rider', 'Terrace House: Tokyo', 'House of Ninjas', 'Gannibal', 'Tokyo Swindlers'],
    'anime': ['Attack on Titan', 'Demon Slayer: Kimetsu no Yaiba', 'Jujutsu Kaisen', 'One Piece|1999', 'Naruto Shippuden', 'Death Note',
              'Fullmetal Alchemist: Brotherhood', 'My Hero Academia', 'Spy x Family', 'Chainsaw Man', 'Hunter x Hunter', 'Dragon Ball Z',
              'Cowboy Bebop', 'Neon Genesis Evangelion', 'Frieren: Beyond Journey\'s End', 'Solo Leveling', 'Haikyu!!', 'Vinland Saga',
              'Mob Psycho 100', 'One Punch Man', 'Steins;Gate', 'Code Geass', 'Bleach', 'Tokyo Ghoul', 'Dandadan'],
}


def search(title):
    title, _, year = title.partition('|')        # 'Name|year' picks that year's show among same-named ones
    url = CINE % urllib.parse.quote(title)
    req = urllib.request.Request(url, headers={'User-Agent': 'TeleNova-tools'})
    with urllib.request.urlopen(req, timeout=20) as r:
        metas = json.loads(r.read().decode('utf-8')).get('metas') or []
    want = title.lower()
    if year:
        for m in metas:
            if str(m.get('releaseInfo') or '').startswith(year):
                return m
    for m in metas:                                   # an exact name first, then the first hit
        if str(m.get('name', '')).lower() == want:
            return m
    return metas[0] if metas else None


def main():
    out = {'_help': 'Key-less Asian series rows (web catalogue, v=asia). Made by src/tools/asia_series.py - edit the titles there.'}
    for cat, titles in TITLES.items():
        rows, seen = [], set()
        for t in titles:
            try:
                m = search(t)
            except Exception as e:                    # one failed title never stops the list
                print('skip', t, type(e).__name__)
                continue
            mid = str((m or {}).get('imdb_id') or (m or {}).get('id') or '')
            if not mid.startswith('tt') or mid in seen:
                print('no id', t)
                continue
            seen.add(mid)
            year = ''.join(ch for ch in str(m.get('releaseInfo') or '')[:4] if ch.isdigit())
            rows.append({'id': mid, 'name': m.get('name') or t.split('|')[0], 'year': year})
            time.sleep(0.2)
        out[cat] = rows
        print(cat, len(rows))
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    return 0


if __name__ == '__main__':
    sys.exit(main())
