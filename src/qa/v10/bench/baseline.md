# Link benchmark - 2026-12-08 (N=5 per scenario, simulated network)

All remote sides are the local mock; the numbers compare builds, they are not real-line numbers. ms = median / worst.
Browser: msedge.exe 158.0.4370.61 (headless, bare <video>). Node v24.16.0, Python 3.13.14.
Rows with app = web-page: the real app page (web/index.html from the mock, service worker in control), first frame = the first_frame mark of web/player.js.
orphans = torrents left in the mock RD account that are in no ledger of the app; "+N kept" = left and in the ledger of web/rdv.js (swept 24 h after the last use). web/rd.js and Kodi have no ledger in 9.4.9.

| scenario | app | source | what | ok | resolve | first 128 KB | first frame | RD calls | orphans | failure reason |
|---|---|---|---|---|---|---|---|---|---|---|
| rd_hash_cached | web | rd | cached torrent, 1 file | 5/5 | 729 / 795 | 762 / 850 | 823 / 975 | 6 | 1 | mp4 |
| rd_hash_pack_named | web | rd | cached 6-episode pack, row names E03 | 5/5 | 727 / 786 | 763 / 822 | 843 / 902 | 6 | 1 | mp4 |
| rd_hash_pack_wrong_episode | web | rd | cached pack, row has no file hint (wanted E03) | 0/5 | 697 / 714 | 732 / 746 | - / - | 6 | 1 | wrong_file x5; picked S01E05 |
| rd_hash_uncached | web | rd | not cached on RD (queued/downloading) | 0/5 | - / - | - / - | - / - | 11 | 1 | no_answer_in_12s x5 |
| rd_hash_zero_seeders | web | rd | not cached, 0 seeders, 0 % forever | 0/5 | - / - | - / - | - / - | 11 | 1 | no_answer_in_12s x5 |
| rd_hash_dead | web | rd | dead torrent (magnet_error after 4 s) | 0/5 | 5537 / 5547 | - / - | - / - | 6 | 1 | magnet_error x5 |
| rd_hash_429 | web | rd | rate-limited account (429 / code 34) | 0/5 | 74 / 77 | - / - | - / - | 1 | 0 | too_many_requests x5 |
| rd_hash_expired_link | web | rd | resolved, download address answers 404 | 0/5 | 742 / 746 | - / - | - / - | 6 | 1 | http_404 x5 |
| rd_hash_slow_first_byte | web | rd | resolved, first byte after 3 s | 5/5 | 728 / 759 | 3742 / 3775 | 6794 / 6827 | 6 | 1 | mp4 |
| rdv_cached_new | web | rd | cached, not yet in the account | 5/5 | 650 / 702 | 683 / 753 | 753 / 831 | 7 | 0 (+1 kept) | ok |
| rdv_cached_owned | web | rd | cached, already in the account | 5/5 | 229 / 233 | 260 / 269 | 334 / 345 | 3 | 0 | ok |
| rdv_cached_repeat | web | rd | the same row pressed a second time | 5/5 | 0 / 0 | 36 / 41 | 105 / 131 | 7 | 0 (+1 kept) | ok |
| rdv_pack | web | rd | cached 6-episode pack, address names file 0 | 5/5 | 661 / 665 | 694 / 698 | 768 / 776 | 7 | 0 (+1 kept) | ok |
| rdv_uncached | web | rd | not cached on RD | 0/5 | 2131 / 2200 | - / - | - / - | 14 (1 del) | 0 | rd_notcached x5 |
| rdv_removed | web | rd | infringing file (403 / code 35) | 0/5 | 138 / 139 | - / - | - / - | 2 | 0 | rd_removed x5 |
| rdv_429 | web | rd | rate-limited account -> the add-on address is used | 5/5 | 77 / 77 | 233 / 234 | 291 / 294 | 1 | 0 | rate+fallback |
| rdv_429_placeholder | web | rd | rate-limited + the add-on answers a stand-in video | 0/5 | 61 / 76 | - / - | - / - | 1 | 0 | placeholder x5; rate+fallback |
| stremio_list | web | stremio | stream list, 150 ms add-on | 5/5 | 157 / 158 | - / - | - / - | 0 | 0 | 3 rows |
| stremio_list_slow | web | stremio | stream list, 2.5 s add-on | 5/5 | 2510 / 2513 | - / - | - / - | 0 | 0 | 3 rows |
| stremio_direct_url | web | stremio | list, then its direct address | 5/5 | 156 / 157 | 189 / 190 | 248 / 253 | 0 | 0 | mp4 |
| stremio_resolve_url | web | stremio | list, then its /resolve address (302) | 5/5 | 157 / 158 | 313 / 317 | 373 / 377 | 0 | 0 | mp4 |
| stremio_placeholder | web | stremio | the /resolve address leads to a stand-in video | 0/5 | 156 / 159 | - / - | - / - | 0 | 0 | placeholder x5 |
| stremio_expired | web | stremio | the /resolve address answers 404 | 0/5 | 156 / 157 | - / - | - / - | 0 | 0 | http_404 x5 |
| torrent_press | web | torrent | healthy swarm, press (no check) | 5/5 | 0 / 0 | 933 / 950 | 1903 / 1912 | 0 | 0 | mp4 |
| torrent_check_press | web | torrent | healthy swarm, sheet check + press | 5/5 | 765 / 778 | 1704 / 1717 | 2667 / 2694 | 0 | 0 | mp4 |
| torrent_zero_seeders | web | torrent | metadata but 0 peers / 0 seeds | 0/5 | 765 / 778 | - / - | - / - | 0 | 0 | p2p_no_peers x5 |
| torrent_zero_seeders_press | web | torrent | 0 seeds, pressed without a check | 0/5 | 0 / 0 | - / - | - / - | 0 | 0 | timeout_12s x5 |
| torrent_dead | web | torrent | dead torrent: no metadata ever | 0/5 | 10013 / 10015 | - / - | - / - | 0 | 0 | p2p_no_metadata x5 |
| torrent_pack | web | torrent | 6-episode pack, row has no file hint, wanted S01E09 | 0/5 | 776 / 778 | - / - | - / - | 0 | 0 | p2p_pack x5 |
| torrent_wrong_episode | web | torrent | pack, row points at E05, wanted S01E03 | 0/5 | 765 / 778 | - / - | - / - | 0 | 0 | p2p_file_mismatch x5 |
| tg_file | web | tg | 110 ms a part | 5/5 | 122 / 123 | 251 / 265 | - / - | 0 | 0 |  |
| tg_slow_first_part | web | tg | part 0 after 2.5 s | 5/5 | 122 / 124 | 2641 / 2644 | - / - | 0 | 0 |  |
| tg_flood | web | tg | FLOOD_WAIT_3 on every part | 0/5 | 6147 / 6149 | - / - | - / - | 0 | 0 | tg_flood x5 |
| direct_mp4 | web | direct | MP4, index first | 5/5 | 0 / 0 | 34 / 35 | 106 / 111 | 0 | 0 | mp4 |
| direct_mp4_moov_end | web | direct | MP4, index at the end | 5/5 | 0 / 0 | 35 / 36 | 139 / 143 | 0 | 0 | mp4 |
| direct_mkv | web | direct | MKV (H.264 + AAC) | 5/5 | 0 / 0 | 36 / 36 | 104 / 115 | 0 | 0 | mkv |
| direct_slow_first_byte | web | direct | first byte after 3 s (every request) | 5/5 | 0 / 0 | 3016 / 3020 | 6050 / 6063 | 0 | 0 | mp4 |
| direct_expired | web | direct | expired address (404) | 0/5 | 0 / 0 | - / - | - / - | 0 | 0 | http_404 x5 |
| direct_429 | web | direct | host answers 429 | 0/5 | 0 / 0 | - / - | - / - | 0 | 0 | http_429 x5 |
| abort_mid_resolve | web | rd | cached torrent, the viewer leaves 200 ms after the press | 0/5 | 711 / 741 | - / - | - / - | 6 | 1 | orphans x5; left 200 ms after the press |
| abort_mid_wait | web | rd | not cached, the viewer leaves while it waits (1 s) | 5/5 | 1302 / 1315 | - / - | - / - | 6 | 0 | left 1000 ms after the press |
| abort_sheet_precheck | web | rd | link sheet with 3 RD rows, closed after 300 ms | 5/5 | 1006 / 1010 | - / - | - / - | 2 | 0 | sheet closed after 300 ms |
| pre_resolved_press | web | rd | sheet open 2.5 s, then the top row is pressed | 5/5 | 530 / 558 | 564 / 592 | 633 / 654 | 11 (1 del) (6 at press) | 0 (+1 kept) | ok |
| race_two | web | rd | candidate 1 answers 404, candidate 2 is fine | 5/5 | 1427 / 1442 | 1461 / 1476 | 1539 / 1566 | 12 | 2 | one after the other; candidate 1: http_404 |
| next_episode | web | rd | E03 of a pack was played, E04 is pressed | 5/5 | 685 / 697 | 718 / 731 | 788 / 797 | 12 (6 at press) | 2 | mp4 |
| two_clients_sweep | web | rd | device A keeps a torrent, B plays it, A sweeps | 5/5 | 185 / 200 | 220 / 234 | 285 / 299 | 10 (3 at press) | 0 (+1 kept) | ok; A swept 0 |
| two_clients_sweep_link_dies | web | rd | the same; a deleted torrent kills its download address | 5/5 | 203 / 216 | 236 / 248 | 306 / 327 | 10 (3 at press) | 0 (+1 kept) | ok; A swept 0 |
| two_clients_rate | web | rd | 2 devices x 30 cold presses back to back (250 / minute account) | 5/5 | 11923 / 12075 | - / - | - / - | 240 | 0 (+40 kept) | 60 presses, 0 x 429, 22 without an RD address |
| hls_live | web | hls | live HLS: list, then the first piece | 5/5 | 50 / 51 | 138 / 139 | - / - | 0 | 0 | list + first piece |
| mysrc_direct | web | mysrc | own M3U list, then its entry | 5/5 | 95 / 96 | 131 / 144 | 225 / 253 | 0 | 0 | 2 entries, movie |
| mysrc_direct_key | web | mysrc | media-server file, key in the address | 5/5 | 0 / 0 | 38 / 40 | 139 / 152 | 0 | 0 | mp4 |
| mysrc_direct_key_missing | web | mysrc | media-server file, no key (401) | 0/5 | 0 / 0 | - / - | - / - | 0 | 0 | http_401 x5 |
| ia_meta | web | ia | archive item: metadata, then the file | 5/5 | 189 / 190 | 224 / 239 | 319 / 373 | 0 | 0 | bench_film_512kb.mp4 |
| direct_mp4_page | web-page | direct | MP4 through player.js | 5/5 | 0 / 0 | - / - | 111 / 124 | 0 | 0 | engine: src |
| direct_mkv_page | web-page | direct | MKV (H.264 + AAC) through player.js | 5/5 | 0 / 0 | - / - | 113 / 170 | 0 | 0 | engine: src |
| rd_kept_page | web-page | rd | RD row pressed a second time (kept link) through player.js | 5/5 | 0 / 1 | - / - | 107 / 121 | 7 | 0 (+1 kept) | engine: src |
| rd_cold_page | web-page | rd | RD cached, cold press, through player.js | 5/5 | 665 / 667 | - / - | 773 / 803 | 7 | 0 (+1 kept) | engine: src |
| tg_file_page | web-page | tg | Telegram: tgplay.js + service-worker bridge + player.js, 110 ms a part | 5/5 | 141 / 141 | 266 / 269 | 298 / 298 | 0 | 0 | engine: src |
| tg_slow_first_part_page | web-page | tg | Telegram through the page, part 0 after 2.5 s | 5/5 | 125 / 142 | 2642 / 2657 | 2683 / 2694 | 0 | 0 | engine: src |
| k_rd_hash_cached | kodi | rd | cached torrent, 1 file | 5/5 | 572 / 576 | 618 / 622 | - / - | 6 | 1 | range_check: ok |
| k_rd_hash_repeat | kodi | rd | the same row pressed a second time (5 min memory) | 5/5 | 1 / 2 | 45 / 48 | - / - | 6 | 1 | range_check: ok |
| k_rd_hash_pack_episode | kodi | rd | cached 6-episode pack, S01E03 wanted | 5/5 | 566 / 574 | 614 / 620 | - / - | 6 | 1 | range_check: ok |
| k_rd_hash_pack_wrong_episode | kodi | rd | cached pack, no episode known (wanted E03) | 0/5 | 556 / 574 | 593 / 605 | - / - | 6 | 1 | wrong_file x5; picked Bench.Show.S01E05.1080p.mkv |
| k_rd_hash_uncached | kodi | rd | not cached on RD (queued/downloading) | 0/5 | 2214 / 2220 | - / - | - / - | 11 (1 del) | 0 | rd_notcached x5 |
| k_rd_hash_zero_seeders | kodi | rd | not cached, 0 seeders | 0/5 | 2202 / 2216 | - / - | - / - | 11 (1 del) | 0 | rd_notcached x5 |
| k_rd_hash_dead | kodi | rd | dead torrent (magnet_error after 4 s) | 0/5 | 4159 / 4697 | - / - | - / - | 12 (1 del) | 0 | no_video x5 |
| k_rd_hash_429 | kodi | rd | rate-limited account (429 / code 34) | 0/5 | 78 / 79 | - / - | - / - | 1 | 0 | rd_too_many_requests x5 |
| k_rd_hash_expired_link | kodi | rd | resolved, download address answers 404 | 0/5 | 568 / 590 | - / - | - / - | 6 | 1 | range_dead_HTTP404 x5; range_check: dead: HTTP 404 |
| k_rd_hash_slow_first_byte | kodi | rd | resolved, first byte after 3 s | 5/5 | 574 / 604 | 2589 / 2623 | - / - | 6 | 1 | range_check: slow |
| k_rd_addon_url | kodi | rd | an add-on's /resolve address (302) | 5/5 | 168 / 170 | 213 / 216 | - / - | 0 | 0 | range_check: ok |
| k_rd_addon_placeholder | kodi | rd | the /resolve address leads to a stand-in video | 0/5 | 139 / 141 | - / - | - / - | 0 | 0 | placeholder x5 |
| k_rd_addon_expired | kodi | rd | the /resolve address answers 404 | 0/5 | 136 / 150 | - / - | - / - | 0 | 0 | link_refused_404 x5 |
| k_torrent_check_open | kodi | torrent | TorrServer: healthy swarm, check + open | 5/5 | 762 / 775 | 1705 / 1721 | - / - | 0 | 0 | range_check: ok |
| k_torrent_zero_seeders | kodi | torrent | TorrServer: metadata but 0 peers / 0 seeds | 0/5 | 773 / 791 | - / - | - / - | 0 | 0 | p2p_no_peers x5 |
| k_torrent_dead | kodi | torrent | TorrServer: dead torrent, no metadata ever | 0/5 | 10055 / 10060 | - / - | - / - | 0 | 0 | p2p_no_metadata x5 |
| k_torrent_pack | kodi | torrent | TorrServer: 6-episode pack, no file hint, S01E09 wanted | 0/5 | 764 / 765 | - / - | - / - | 0 | 0 | p2p_pack x5 |
| k_direct_ok | kodi | direct | a plain address: range_check | 5/5 | 1 / 1 | 42 / 43 | - / - | 0 | 0 | range_check: ok |
| k_direct_slow_first_byte | kodi | direct | first byte after 3 s | 5/5 | 1 / 1 | 2007 / 2020 | - / - | 0 | 0 | range_check: slow |
| k_direct_expired | kodi | direct | expired address (404) | 0/5 | 0 / 1 | - / - | - / - | 0 | 0 | range_dead_HTTP404 x5; range_check: dead: HTTP 404 |
| k_tg_file | kodi | tg | Telegram through the stream server, 110 ms a chunk (1 MB) | 5/5 | 1 / 1 | 267 / 292 | - / - | 0 | 0 | stream server: first 128 KB read |
| k_tg_slow_first_part | kodi | tg | Telegram through the stream server, chunk 0 after 2.5 s | 5/5 | 1 / 1 | 2657 / 2679 | - / - | 0 | 0 | stream server: first 128 KB read |
