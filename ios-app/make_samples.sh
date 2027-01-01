#!/bin/bash
# Play-test samples (CI only, never shipped): 6-second files of the formats people actually have, written into the
# web copy of the SIMULATOR build: <web>/_samples/. Needs ffmpeg (brew install ffmpeg).
#   ./make_samples.sh <web folder>
set -euo pipefail
OUT="$1/_samples"
# one encode that never ends (a newer ffmpeg did, on the Mac runners) must not hold the whole run
ffmpeg() { perl -e 'alarm shift; exec @ARGV' 120 "$(type -P ffmpeg)" -nostdin "$@"; }
AV1="$(type -P ffmpeg >/dev/null && "$(type -P ffmpeg)" -hide_banner -encoders 2>/dev/null | grep -q libaom-av1 && echo "libaom-av1 -cpu-used 8" || echo "libsvtav1 -preset 10")"
mkdir -p "$OUT"
V="-f lavfi -i testsrc2=size=640x360:rate=25:duration=6"
A="-f lavfi -i sine=frequency=440:sample_rate=48000:duration=6"
mk() { local name="$1"; shift; ffmpeg -hide_banner -loglevel error -y $V $A "$@" -shortest "$OUT/$name" || echo "could not make $name"; }
mk mp4_h264_aac.mp4      -c:v libx264 -pix_fmt yuv420p -c:a aac -movflags +faststart
mk mov_h264_aac.mov      -c:v libx264 -pix_fmt yuv420p -c:a aac
mk mp4_hevc_aac.mp4      -c:v libx265 -tag:v hvc1 -pix_fmt yuv420p -c:a aac -movflags +faststart
mk mkv_h264_aac.mkv      -c:v libx264 -pix_fmt yuv420p -c:a aac
mk mkv_h264_ac3.mkv      -c:v libx264 -pix_fmt yuv420p -c:a ac3 -ac 2
mk mkv_h264_eac3.mkv     -c:v libx264 -pix_fmt yuv420p -c:a eac3 -ac 2
mk mkv_h264_dts.mkv      -c:v libx264 -pix_fmt yuv420p -c:a dca -strict -2 -ac 2
mk mkv_hevc_aac.mkv      -c:v libx265 -pix_fmt yuv420p -c:a aac
mk mkv_hevc_eac3.mkv     -c:v libx265 -pix_fmt yuv420p -c:a eac3 -ac 2
mk mkv_h264_flac.mkv     -c:v libx264 -pix_fmt yuv420p -c:a flac
mk avi_mpeg4_mp3.avi     -c:v mpeg4 -q:v 5 -c:a libmp3lame
mk ts_h264_aac.ts        -c:v libx264 -pix_fmt yuv420p -c:a aac -f mpegts
mk webm_vp9_opus.webm    -c:v libvpx-vp9 -b:v 300k -c:a libopus
mk webm_vp8_opus.webm    -c:v libvpx -b:v 300k -c:a libopus
# 12.0: the rest of what people have: old Windows / DVD / phone / camera files, the newest codecs, lossless sound
mk wmv_wmv2_wma.wmv      -c:v wmv2 -b:v 800k -c:a wmav2
mk mpg_mpeg2_mp2.mpg     -c:v mpeg2video -b:v 1500k -c:a mp2
mk vob_mpeg2_ac3.vob     -c:v mpeg2video -b:v 1500k -c:a ac3 -ac 2 -f vob
mk m2ts_h264_ac3.m2ts    -c:v libx264 -pix_fmt yuv420p -c:a ac3 -ac 2 -f mpegts -mpegts_m2ts_mode 1
mk 3gp_mpeg4_aac.3gp     -c:v mpeg4 -q:v 5 -c:a aac -f 3gp
mk flv_h264_aac.flv      -c:v libx264 -pix_fmt yuv420p -c:a aac
mk flv_flv1_mp3.flv      -c:v flv1 -q:v 5 -c:a libmp3lame -ar 44100
mk ogv_theora_vorbis.ogv -c:v libtheora -q:v 5 -c:a libvorbis
mk avi_xvid_ac3.avi      -c:v mpeg4 -vtag XVID -bf 2 -q:v 5 -c:a ac3 -ac 2
mk avi_msmpeg4_mp3.avi   -c:v msmpeg4 -q:v 5 -c:a libmp3lame
mk mkv_h264_10bit.mkv    -c:v libx264 -pix_fmt yuv420p10le -c:a aac
mk mkv_h264_truehd.mkv   -c:v libx264 -pix_fmt yuv420p -c:a truehd -strict -2 -ac 2
mk mkv_h264_pcm.mkv      -c:v libx264 -pix_fmt yuv420p -c:a pcm_s16le
mk mkv_h264_opus.mkv     -c:v libx264 -pix_fmt yuv420p -c:a libopus
mk mkv_mpeg2_ac3.mkv     -c:v mpeg2video -b:v 1500k -c:a ac3 -ac 2
mk mkv_av1_opus.mkv      -c:v $AV1 -b:v 400k -pix_fmt yuv420p -c:a libopus
mk mp4_av1_aac.mp4       -c:v $AV1 -b:v 400k -pix_fmt yuv420p -c:a aac -movflags +faststart
printf '1\n00:00:00,500 --> 00:00:05,000\nשורה ראשונה\n' > "$OUT/he.srt"
ffmpeg -hide_banner -loglevel error -y $V $A -i "$OUT/he.srt" -map 0:v -map 1:a -map 2:s -c:v libx264 -pix_fmt yuv420p -c:a aac -c:s srt -metadata:s:s:0 language=heb -t 6 "$OUT/mkv_h264_subs_he.mkv" || echo "could not make subs"
rm -f "$OUT/he.srt"
# the hard ones (owner's iPad: Real-Debrid / Telegram releases): 8 s each, must play to the end with sound
V8="-f lavfi -i testsrc2=size=1920x1080:rate=24:duration=8"
A51="-f lavfi -i sine=frequency=440:sample_rate=48000:duration=8"
ffmpeg -hide_banner -loglevel error -y $V8 $A51 -c:v libx265 -pix_fmt yuv420p10le -x265-params log-level=error -c:a eac3 -ac 6 -shortest "$OUT/mkv_hevc10_eac351.mkv" || echo "could not make hevc10 eac3"
ffmpeg -hide_banner -loglevel error -y $V8 $A51 -c:v libx264 -pix_fmt yuv420p -c:a dca -strict -2 -ac 6 -shortest "$OUT/mkv_h264_dts51.mkv" || echo "could not make dts"
[ -n "${SMALL:-}" ] || ffmpeg -hide_banner -loglevel error -y -f lavfi -i testsrc2=size=3840x2160:rate=24:duration=8 $A51 -c:v libx265 -preset ultrafast -pix_fmt yuv420p10le -x265-params log-level=error -c:a eac3 -ac 6 -shortest "$OUT/mkv_hevc_2160p.mkv" || echo "could not make 2160p"
ffmpeg -hide_banner -loglevel error -y $A -c:a libmp3lame "$OUT/audio.mp3" || true
ffmpeg -hide_banner -loglevel error -y $A -c:a flac "$OUT/audio.flac" || true
ffmpeg -hide_banner -loglevel error -y $A -c:a aac "$OUT/audio.m4a" || true
ffmpeg -hide_banner -loglevel error -y $A -c:a libvorbis "$OUT/audio.ogg" || true
ffmpeg -hide_banner -loglevel error -y $A -c:a libopus "$OUT/audio.opus" || true
ffmpeg -hide_banner -loglevel error -y $A "$OUT/audio.wav" || true
find "$OUT" -maxdepth 1 -type f -size 0 -delete
# the list the play tests walk through
( cd "$OUT" && ls -1 | grep -E '\.(mp4|mov|mkv|avi|ts|webm|wmv|mpg|vob|m2ts|3gp|flv|ogv|mp3|flac|m4a|ogg|opus|wav)$' | sed 's/.*/"&"/' | paste -sd, - | sed 's/^/[/; s/$/]/' > index.json )
[ -n "${SMALL:-}" ] && exit 0
ls -la "$OUT"
# speech for the AI-from-sound test: a known English sentence (macOS say), as HLS (TS segments) and as MP4
if command -v say >/dev/null 2>&1; then
  say -o "$OUT/speech.aiff" "Hello. This is a test of the subtitles. The weather today is sunny and warm. We are going to the beach this afternoon, and then we will have dinner with our friends. Tomorrow it will rain, so we will stay at home and watch a film. Thank you for watching, and see you next time." || true
  if [ -f "$OUT/speech.aiff" ]; then
    D="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/speech.aiff" | cut -d. -f1)"; D=$((D + 1))
    mkdir -p "$OUT/speech_hls"
    ffmpeg -hide_banner -loglevel error -y -f lavfi -i "testsrc2=size=640x360:rate=25:duration=$D" -i "$OUT/speech.aiff" \
      -c:v libx264 -pix_fmt yuv420p -c:a aac -ar 48000 -shortest -f hls -hls_time 4 -hls_playlist_type vod \
      -hls_segment_filename "$OUT/speech_hls/s%03d.ts" "$OUT/speech_hls/index.m3u8" || true
    ffmpeg -hide_banner -loglevel error -y -f lavfi -i "testsrc2=size=640x360:rate=25:duration=$D" -i "$OUT/speech.aiff" \
      -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest -movflags +faststart "$OUT/speech.mp4" || true
  fi
fi
ls -la "$OUT" "$OUT/speech_hls" 2>/dev/null || true
