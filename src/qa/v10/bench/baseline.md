# Link benchmark - 2026-12-07 (N=5 per scenario, simulated network)

All remote sides are the local mock; the numbers compare builds, they are not real-line numbers. ms = median / worst.
Browser: msedge.exe 158.0.4370.61 (headless, bare <video>). Node v24.16.0, Python 3.13.14.

| scenario | app | source | what | ok | resolve | first 128 KB | first frame | RD calls | failure reason |
|---|---|---|---|---|---|---|---|---|---|
| rd_hash_cached | web | rd | cached torrent, 1 file | 5/5 | 757 / 775 | 791 / 817 | 857 / 940 | 6 | mp4 |
| rd_hash_pack_named | web | rd | cached 6-episode pack, row names E03 | 5/5 | 742 / 772 | 776 / 812 | 860 / 881 | 6 | mp4 |
| rd_hash_pack_wrong_episode | web | rd | cached pack, row has no file hint (wanted E03) | 0/5 | 718 / 750 | 752 / 789 | - / - | 6 | wrong_file x5; picked S01E05 |
| rd_hash_uncached | web | rd | not cached on RD (queued/downloading) | 0/5 | - / - | - / - | - / - | 11 | no_answer_in_12s x5 |
| rd_hash_zero_seeders | web | rd | not cached, 0 seeders, 0 % forever | 0/5 | - / - | - / - | - / - | 11 | no_answer_in_12s x5 |
| rd_hash_dead | web | rd | dead torrent (magnet_error after 4 s) | 0/5 | 5531 / 5569 | - / - | - / - | 6 | magnet_error x5 |
| rd_hash_429 | web | rd | rate-limited account (429 / code 34) | 0/5 | 73 / 76 | - / - | - / - | 1 | too_many_requests x5 |
| rd_hash_expired_link | web | rd | resolved, download address answers 404 | 0/5 | 745 / 758 | - / - | - / - | 6 | http_404 x5 |
| rd_hash_slow_first_byte | web | rd | resolved, first byte after 3 s | 5/5 | 733 / 745 | 3749 / 3763 | 6787 / 6816 | 6 | mp4 |
| rdv_cached_new | web | rd | cached, not yet in the account | 5/5 | 675 / 684 | 713 / 741 | 784 / 815 | 7 | ok |
| rdv_cached_owned | web | rd | cached, already in the account | 5/5 | 220 / 231 | 259 / 273 | 298 / 315 | 3 | ok |
| rdv_cached_repeat | web | rd | the same row pressed a second time | 5/5 | 0 / 1 | 35 / 39 | 111 / 112 | 7 | ok |
| rdv_pack | web | rd | cached 6-episode pack, address names file 0 | 5/5 | 657 / 665 | 691 / 700 | 770 / 782 | 7 | ok |
| rdv_uncached | web | rd | not cached on RD | 0/5 | 2202 / 2211 | - / - | - / - | 14 (1 del) | rd_notcached x5 |
| rdv_removed | web | rd | infringing file (403 / code 35) | 0/5 | 144 / 154 | - / - | - / - | 2 | rd_removed x5 |
| rdv_429 | web | rd | rate-limited account -> the add-on address is used | 5/5 | 67 / 78 | 230 / 235 | 266 / 294 | 1 | rate+fallback |
| rdv_429_placeholder | web | rd | rate-limited + the add-on answers a stand-in video | 0/5 | 75 / 77 | - / - | - / - | 1 | placeholder x5; rate+fallback |
| stremio_list | web | stremio | stream list, 150 ms add-on | 5/5 | 157 / 165 | - / - | - / - | 0 | 3 rows |
| stremio_list_slow | web | stremio | stream list, 2.5 s add-on | 5/5 | 2511 / 2517 | - / - | - / - | 0 | 3 rows |
| stremio_direct_url | web | stremio | list, then its direct address | 5/5 | 157 / 167 | 206 / 213 | 245 / 292 | 0 | mp4 |
| stremio_resolve_url | web | stremio | list, then its /resolve address (302) | 5/5 | 158 / 165 | 320 / 326 | 350 / 417 | 0 | mp4 |
| stremio_placeholder | web | stremio | the /resolve address leads to a stand-in video | 0/5 | 155 / 168 | - / - | - / - | 0 | placeholder x5 |
| stremio_expired | web | stremio | the /resolve address answers 404 | 0/5 | 156 / 159 | - / - | - / - | 0 | http_404 x5 |
| torrent_press | web | torrent | healthy swarm, press (no check) | 5/5 | 0 / 1 | 939 / 948 | 983 / 1929 | 0 | mp4 |
| torrent_check_press | web | torrent | healthy swarm, sheet check + press | 5/5 | 772 / 777 | 1712 / 1722 | 1749 / 1751 | 0 | mp4 |
| torrent_zero_seeders | web | torrent | metadata but 0 peers / 0 seeds | 0/5 | 770 / 774 | - / - | - / - | 0 | p2p_no_peers x5 |
| torrent_zero_seeders_press | web | torrent | 0 seeds, pressed without a check | 0/5 | 0 / 0 | - / - | - / - | 0 | timeout_12s x5 |
| torrent_dead | web | torrent | dead torrent: no metadata ever | 0/5 | 10013 / 10015 | - / - | - / - | 0 | p2p_no_metadata x5 |
| torrent_pack | web | torrent | 6-episode pack, row has no file hint, wanted S01E09 | 0/5 | 775 / 780 | - / - | - / - | 0 | p2p_pack x5 |
| torrent_wrong_episode | web | torrent | pack, row points at E05, wanted S01E03 | 0/5 | 775 / 779 | - / - | - / - | 0 | p2p_file_mismatch x5 |
| tg_file | web | tg | 110 ms a part | 5/5 | 117 / 122 | 249 / 260 | - / - | 0 |  |
| tg_slow_first_part | web | tg | part 0 after 2.5 s | 5/5 | 120 / 124 | 2652 / 2656 | - / - | 0 |  |
| tg_flood | web | tg | FLOOD_WAIT_3 on every part | 0/5 | 6142 / 6159 | - / - | - / - | 0 | tg_flood x5 |
| direct_mp4 | web | direct | MP4, index first | 5/5 | 0 / 0 | 41 / 45 | 67 / 98 | 0 | mp4 |
| direct_mp4_moov_end | web | direct | MP4, index at the end | 5/5 | 0 / 0 | 38 / 43 | 67 / 151 | 0 | mp4 |
| direct_mkv | web | direct | MKV (H.264 + AAC) | 5/5 | 0 / 0 | 38 / 42 | 67 / 116 | 0 | mkv |
| direct_slow_first_byte | web | direct | first byte after 3 s (every request) | 5/5 | 0 / 0 | 3021 / 3023 | 3055 / 6053 | 0 | mp4 |
| direct_expired | web | direct | expired address (404) | 0/5 | 0 / 0 | - / - | - / - | 0 | http_404 x5 |
| direct_429 | web | direct | host answers 429 | 0/5 | 0 / 0 | - / - | - / - | 0 | http_429 x5 |
| k_rd_hash_cached | kodi | rd | cached torrent, 1 file | 5/5 | 606 / 618 | 653 / 679 | - / - | 6 | range_check: ok |
| k_rd_hash_repeat | kodi | rd | the same row pressed a second time (5 min memory) | 5/5 | 2 / 2 | 46 / 49 | - / - | 6 | range_check: ok |
| k_rd_hash_pack_episode | kodi | rd | cached 6-episode pack, S01E03 wanted | 5/5 | 601 / 605 | 649 / 655 | - / - | 6 | range_check: ok |
| k_rd_hash_pack_wrong_episode | kodi | rd | cached pack, no episode known (wanted E03) | 0/5 | 606 / 624 | 655 / 670 | - / - | 6 | wrong_file x5; picked Bench.Show.S01E05.1080p.mkv |
| k_rd_hash_uncached | kodi | rd | not cached on RD (queued/downloading) | 0/5 | 2259 / 2289 | - / - | - / - | 11 (1 del) | rd_notcached x5 |
| k_rd_hash_zero_seeders | kodi | rd | not cached, 0 seeders | 0/5 | 2250 / 2267 | - / - | - / - | 11 (1 del) | rd_notcached x5 |
| k_rd_hash_dead | kodi | rd | dead torrent (magnet_error after 4 s) | 0/5 | 4191 / 4201 | - / - | - / - | 12 (1 del) | no_video x5 |
| k_rd_hash_429 | kodi | rd | rate-limited account (429 / code 34) | 0/5 | 79 / 91 | - / - | - / - | 1 | rd_too_many_requests x5 |
| k_rd_hash_expired_link | kodi | rd | resolved, download address answers 404 | 0/5 | 584 / 616 | - / - | - / - | 6 | range_dead_HTTP404 x5; range_check: dead: HTTP 404 |
| k_rd_hash_slow_first_byte | kodi | rd | resolved, first byte after 3 s | 5/5 | 606 / 619 | 2625 / 2642 | - / - | 6 | range_check: slow |
| k_rd_addon_url | kodi | rd | an add-on's /resolve address (302) | 5/5 | 171 / 171 | 213 / 218 | - / - | 0 | range_check: ok |
| k_rd_addon_placeholder | kodi | rd | the /resolve address leads to a stand-in video | 0/5 | 136 / 155 | - / - | - / - | 0 | placeholder x5 |
| k_rd_addon_expired | kodi | rd | the /resolve address answers 404 | 0/5 | 136 / 152 | - / - | - / - | 0 | link_refused_404 x5 |
| k_torrent_check_open | kodi | torrent | TorrServer: healthy swarm, check + open | 5/5 | 777 / 790 | 1721 / 1739 | - / - | 0 | range_check: ok |
| k_torrent_zero_seeders | kodi | torrent | TorrServer: metadata but 0 peers / 0 seeds | 0/5 | 780 / 805 | - / - | - / - | 0 | p2p_no_peers x5 |
| k_torrent_dead | kodi | torrent | TorrServer: dead torrent, no metadata ever | 0/5 | 10035 / 10042 | - / - | - / - | 0 | p2p_no_metadata x5 |
| k_torrent_pack | kodi | torrent | TorrServer: 6-episode pack, no file hint, S01E09 wanted | 0/5 | 773 / 790 | - / - | - / - | 0 | p2p_pack x5 |
| k_direct_ok | kodi | direct | a plain address: range_check | 5/5 | 1 / 2 | 38 / 48 | - / - | 0 | range_check: ok |
| k_direct_slow_first_byte | kodi | direct | first byte after 3 s | 5/5 | 2 / 3 | 2013 / 2044 | - / - | 0 | range_check: slow |
| k_direct_expired | kodi | direct | expired address (404) | 0/5 | 0 / 1 | - / - | - / - | 0 | range_dead_HTTP404 x5; range_check: dead: HTTP 404 |
