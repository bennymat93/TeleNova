# V10 phase 3 - official Korean and Chinese sources

Checked live on 2026-12-08 from Israel. Only sources published by the rights holder, its broadcaster, or a distributor
that publishes under its own name. No logins, no joins, no Telegram account used.

**Result:** Korean + Chinese YouTube channels in the app: 10 -> 58. Live channels: 3 -> 17. Two sections (Korea, China) with
15 categories under Topics > Asian dramas, on the web and in Kodi (same file: `topics/asian.json`).

How it was checked: `python src/qa/check_yt_channels.py --topic asian` reads the newest ~90 videos of each channel the way
the app does, counts those of 20 minutes or more, and opens three of them. "Samples OK" = embedding allowed, playable from
here without signing in, and Israel is in the video's country list. It is the player's own answer, not a full viewing.
Three samples do not prove every video of a channel. Live: `python src/qa/check_channels.py --world` downloads a segment.

## 1. YouTube channels

**Korean dramas** (`korea`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| KBS WORLD TV | KBS | ko | en | 11 / 90 | 4 hours ago | 3/3 | already in the app |
| MBC 옛드 – classic dramas **new** | MBC | ko | - | 90 / 90 | 5 hours ago | 3/3 | verified mark |
| JTBC DRAMA Voyage **new** | JTBC | ko | - | 15 / 15 | 1 day ago | 3/3 | linked by the verified JTBC Drama channel |

**Korea – classic cinema** (`korea_film`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| Korean Classic Film (Korean Film Archive) **new** | Korean Film Archive (state) | ko | - | 89 / 90 | 5 days ago | 0/3 | links koreafilm.or.kr / kmdb.or.kr; linked by the KOFA channel |

**Korea – shows** (`korea_show`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| Diggin' K-Contents (CJ ENM) **new** | CJ ENM | ko | - | 87 / 90 | 2 days ago | 3/3 | verified mark |

**Korea – documentaries & archive** (`korea_doc`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| KBS 다큐 **new** | KBS | ko | - | 43 / 90 | 1 hour ago | 3/3 | verified mark |
| KBS Archive **new** | KBS | ko | - | 65 / 90 | 2 days ago | 3/3 | verified mark |
| EBS Documentary **new** | EBS | ko | - | 42 / 90 | 4 hours ago | 3/3 | verified mark |
| EBS Culture **new** | EBS | ko | - | 47 / 90 | 3 hours ago | 3/3 | verified mark |
| KTV 아카이브 **new** | KTV (government) | ko | - | 32 / 90 | 4 months ago | 3/3 | verified mark |
| Arirang TV **new** | Arirang | en | - | 10 / 90 | 6 days ago | 3/3 | verified mark |

**Korea – kids (in English)** (`korea_kids`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| Pororo the Little Penguin **new** | Pororo (Iconix / Ocon) | en | - | 72 / 90 | 1 day ago | 3/3 | verified mark |
| Pororo Episode Club **new** | Pororo (Iconix / Ocon) | en | - | 68 / 90 | 3 months ago | 3/3 | verified mark |
| Tayo the Little Bus **new** | Iconix | en | - | 76 / 90 | 1 hour ago | 3/3 | verified mark |
| Robocar POLI TV **new** | Roi Visual | en | - | 64 / 90 | 3 days ago | 3/3 | verified mark |

**Chinese dramas** (`china`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| iQIYI English | iQIYI | zh | en | 90 / 90 | 5 hours ago | 3/3 | already in the app |
| iQIYI 爱奇艺 | iQIYI | zh | en | 33 / 89 | 1 hour ago | 3/3 | already in the app |
| YOUKU English | Youku (Alibaba) | zh | en | 23 / 51 | 11 hours ago | 3/3 | already in the app |
| 腾讯视频 Tencent Video | Tencent | zh | en | 3 / 40 | 1 day ago | 3/3 | already in the app |
| WeTV English | Tencent | zh | en | 53 / 89 | 2 days ago | 3/3 | already in the app |
| MangoTV English | Hunan TV / Mango | zh | - | 43 / 63 | 9 days ago | 3/3 | already in the app |
| MangoTV C-Theatre | Hunan TV / Mango | zh | - | 88 / 90 | 5 hours ago | 3/3 | already in the app |
| Croton Media English | Croton (Huace) | zh | en | 90 / 90 | 1 month ago | 3/3 | already in the app |
| China Huace TV Official | Huace | zh | en ru | 64 / 87 | 3 days ago | 3/3 | already in the app |
| Huace Croton TV English **new** | Huace | zh | en | 90 / 90 | 5 hours ago | 3/3 | listed by the verified China Huace channel |
| HuashiTV (Jetsen) **new** | Jetsen Huashi (licensed distributor) | zh | en ru | 40 / 40 | 23 hours ago | 3/3 | verified mark |
| CCTV电视剧 **new** | CCTV-8 | zh | - | 60 / 90 | 3 hours ago | 3/3 | listed by the verified CCTV纪录 channel |
| Croton Media FRESH **new** | Croton (Huace) | zh | - | 90 / 90 | 9 days ago | 3/3 | listed by Croton Media English; links croton.com.cn |

**China – full films** (`china_film`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| iQIYI Movie Theater **new** | iQIYI | zh | en | 90 / 90 | 2 hours ago | 3/3 | verified mark |
| iQIYI Action Movie **new** | iQIYI | zh | en | 90 / 90 | 3 hours ago | 3/3 | verified mark |
| YOUKU Movie **new** | Youku (Alibaba) | zh | en | 79 / 87 | 2 hours ago | 3/3 | verified mark |
| Tencent Video Movie **new** | Tencent | zh | en | 57 / 72 | 13 days ago | 3/3 | listed by the verified Tencent Video channel |
| Shaw Brothers Cinema **new** | Celestial Pictures | zh | en | 90 / 90 | 14 hours ago | 3/3 | celestialpictures.com -> Shaw Brothers Clips -> this channel |

**Chinese dramas dubbed in Russian** (`china_ru`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| Huace Croton TV на русском **new** | Huace | ru (dub) | - | 86 / 90 | 4 hours ago | 3/3 | verified mark |

**Hong Kong – TVB dramas** (`china_hk`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| TVB Best Drama **new** | TVB | yue | - | 90 / 90 | 1 hour ago | 3/3 | verified mark |
| TVB Action & WuXia **new** | TVB | yue | - | 78 / 90 | 56 minutes ago | 3/3 | verified mark |
| TVB Crime & Mystery **new** | TVB | yue | - | 76 / 90 | 2 hours ago | 3/3 | verified mark |
| TVB Comedy **new** | TVB | yue | - | 90 / 90 | 2 hours ago | 3/3 | verified mark |

**Taiwan – dramas** (`china_tw`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| GTV DRAMA **new** | Gala TV | zh / nan | en | 55 / 59 | 1 month ago | 3/3 | verified mark |
| GTV DRAMA English **new** | Gala TV | zh / nan | en | 76 / 79 | 1 month ago | 3/3 | listed by the verified GTV DRAMA channel |
| 三立台劇 SET Drama **new** | Sanlih | zh / nan | - | 43 / 90 | 11 hours ago | 3/3 | verified mark |
| 三立戲劇 **new** | Sanlih | zh / nan | - | 14 / 90 | 3 days ago | 3/3 | verified mark |
| 民視戲劇館 Formosa TV **new** | Formosa TV | zh / nan | en | 8 / 86 | 1 hour ago | 3/3 | verified mark |
| TTV 台視 **new** | TTV | zh / nan | - | 9 / 90 | 11 hours ago | 3/3 | verified mark |
| 中視經典戲劇 CTV **new** | CTV | zh / nan | - | 27 / 90 | 3 hours ago | 3/3 | verified mark |
| 華視懷舊頻道 CTS **new** | CTS (public group) | zh / nan | - | 42 / 90 | 1 day ago | 3/3 | verified mark |

**China – animation** (`china_anim`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| Made By Bilibili **new** | Bilibili | zh | en | 16 / 77 | 4 hours ago | 3/3 | verified mark |
| iQIYI Animation **new** | iQIYI | zh | en | 18 / 54 | 4 days ago | 3/3 | verified mark |
| iQIYI Anime Asia **new** | iQIYI | zh | en | 73 / 90 | 4 days ago | 3/3 | listed by the verified iQIYI Animation channel |
| YOUKU Animation **new** | Youku (Alibaba) | zh | en | 6 / 51 | 10 hours ago | 3/3 | verified mark |
| 熊出没 Boonie Bears **new** | Fantawild | zh | - | 61 / 90 | 4 days ago | 3/3 | verified mark |
| Boonie Bears (English) **new** | Fantawild | en (dub) | - | 6 / 88 | 6 months ago | 3/3 | listed by the verified Boonie Bears channel |

**China – documentaries** (`china_doc`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| CGTN Documentary **new** | CGTN | en | - | 25 / 90 | 3 days ago | 3/3 | listed by the verified CGTN channel |
| CCTV纪录 **new** | CCTV | zh | - | 38 / 90 | 3 hours ago | 3/3 | verified mark |
| CCTV百家讲坛 **new** | CCTV | zh | - | 87 / 90 | 3 hours ago | 3/3 | listed by the verified CCTV纪录 channel |
| YOUKU Documentary **new** | Youku (Alibaba) | zh | - | 45 / 74 | 1 day ago | 3/3 | verified mark |

**China – shows** (`china_show`)

| Channel | Owner | Language | Caption tracks (en / he / ru) | Full length / read | Newest full | Samples OK | Proof |
|---|---|---|---|---|---|---|---|
| Hunan TV / MangoTV **new** | Hunan TV | zh | en | 73 / 90 | 11 hours ago | 3/3 | verified mark |
| Zhejiang STV **new** | Zhejiang TV | zh | - | 56 / 90 | 4 hours ago | 3/3 | verified mark |

Notes
- **Subtitles:** no sampled video had a Hebrew track. Many Korean and Chinese channels burn subtitles into the picture,
  which the track column cannot show; CJ ENM's "Diggin' K-Contents" says it is subtitled and its titles say Engsub.
- **Korean Film Archive:** of ten more films opened, six played and four need a signed-in adult account. Five of the six
  had English captions, one also Russian. The list cannot tell the age-limited ones apart.
- **Korean dramas are the weak spot.** Korean broadcasters put full recent episodes behind their own paid services. What is
  free is long cuts and old series (MBC, JTBC), mostly without English. KBS WORLD TV had 11 long videos, mostly shows.
- **Members-only videos** were listed as normal ones: YouTube changed the badge name. Fixed in `yt.py`; `web/yt.js` had no
  such filter and now has the same one for helper mode. With an API key YouTube does not say which are members-only.

## 2. Live channels

| Channel | Section | Language | Source |
|---|---|---|---|
| CGTN | CN | en | the broadcaster's own public stream (cgtn.com) |
| Arirang TV | KR | en | the broadcaster's own public stream (Arirang, Akamai) |
| CGTN Documentary | CN | en | the broadcaster's own public stream (cgtn.com) |
| Arirang TV UN | KR | en | Arirang's own public stream (the host of Arirang TV) |
| AsianCrush | KR | en | Cineverse's own free ad-supported feed |
| EBS 1 Korea | KR | ko | the public broadcaster's own stream (ebs.co.kr) |
| EBS 2 Korea | KR | ko | the public broadcaster's own stream (ebs.co.kr) |
| EBS Kids Korea | KR | ko | the public broadcaster's own stream (ebs.co.kr) |
| KTV Korea | KR | ko | the Korean government channel's own stream (ktv.go.kr) |
| TBS Seoul | KR | ko | the Seoul city broadcaster's own stream (tbs.seoul.kr) |
| Gugak TV | KR | ko | Gugak Broadcasting (public, traditional music), its own feed |
| CGTN Russian | CN | ru | the broadcaster's own public stream (cgtn.com) |
| CGTN Global Biz | CN | en | China Media Group's own free feed (cctvplus.com) |
| China Travel | CN | en | China Media Group's own free feed (cctvplus.com) |
| Discovering China | CN | en | China Media Group's own free feed (cctvplus.com) |
| RTHK TV 31 | CN | zh | Hong Kong's public broadcaster, its own stream |
| Taiwan Indigenous TV | CN | zh | Taiwan's public indigenous channel, its own stream |

All 17 returned a video segment from Israel and allow browser playback (CORS `*` checked on the 14 new ones). EBS 1 and
China Travel were also played in the web app itself. The EBS feeds are 400p. AsianCrush is pan-Asian, listed under Korea.
RTHK 31 is marked geo-blocked in the public index but played here; RTHK 32 answered 403.

## 3. Official Telegram channels
- `t.me/cgtn_russian` - CGTN in Russian, linked from its YouTube channel; 7,387 subscribers, posted today. News clips.
- `t.me/dramasettv` - Sanlih's drama fan group, linked from its YouTube channel. Chat, not a source of episodes.
- The obvious names for KBS World, TVB, CCTV and Yonhap lead to no public channel. `t.me/kocowa` (137 subscribers) is not proven official.

No broadcaster was found that publishes full episodes on Telegram, so nothing was wired. Telegram groups that carry full
Korean or Chinese series are re-uploads and were left out.

## 4. Public-domain and archive
Korean Film Archive, KBS Archive, KTV archive and CTS classics are in the list above. Taiwan's film institute (TFAI) has only
3 long videos among its newest 89, so it was left out.

## 5. Left out
| Source | Why |
|---|---|
| YoYo English / Russian, NewTV Russian, China Zone (all) | full episodes, but no page of a rights holder names them |
| Huashi TV Russian, Jetsen Film, CCTV-6 Movie Theater, WeTV Movie, Linmon, Daylight, BRTV, DaAi Drama | probably official; no proof found. First candidates to recheck |
| KBS history / travel / KBS 교양 | same: clearly KBS in style, no link from a verified KBS page found |
| KBS Drama Classic | two of three samples refuse embedding; full episodes are for paying members |
| SBS, tvN, KBS Drama, MBCdrama, KOCOWA, Viki, ENA, TV Chosun | almost only clips |
| Tencent Animation, Youku (Chinese) | nearly every full episode is members-only |
| PTS Drama, WeTV Russian, Arirang Culture | no long videos / stopped four years ago / closed |
| Close-Up China (live) | plays, but in Arabic |
| Regional MBC stations, KNN, CCTV+ 1 | do not play from Israel |
| K Drama+, NEW KMOVIES, Rakuten Viki, K Content by CJ ENM (live) | all four play, but the addresses were issued to Samsung / Rakuten TV sets. **Owner decision** |

## 6. Other thin parts of the app
Counted today. Candidates with numbers were audited the same way; none is wired.

| Part | Today | Official candidates |
|---|---|---|
| Turkish series | no YouTube category | TRT Drama English (verified): 86 of 86 long, 3/3 samples OK, English captions |
| Documentaries | 10 live, no topic category | DW Documentary (89 of 89 long, 3/3), National Film Board of Canada (13 of 79, 3/3) |
| Hebrew kids | 3 kids channels in the world live list | Kan Kids (25 of 90 long, 3/3); already in `watch_services.json`, not in a topic |
| Concerts | 11 music live, no topic category | ARTE Concert (47 of 72 long, 3/3) |
| Japan | 2 channels | Muse Asia and Ani-One show 7 and 1 videos from Israel, none long: region-locked, not useful |
| Thai | no curated list | GMMTV, Ch3Thailand: 2 and 3 long among ~90; little value |
| Sport | 3 live | FIFA: 0 long among 90; no good free source found yet |
| Movies, live | 0 in the world list | not researched |
| PLC makers, smart home in Hebrew, DIY plumbing / car / garden | 1-2 channels each | not researched; the makers' own channels are the natural start |
