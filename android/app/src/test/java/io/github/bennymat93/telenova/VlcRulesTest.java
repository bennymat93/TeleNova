package io.github.bennymat93.telenova;

import static org.junit.Assert.*;

import org.junit.Test;

/** 11.4.0: which items go straight to libVLC, which Media3 errors hand over to it. */
public class VlcRulesTest {
    @Test public void rareContainersGoToVlc() {
        assertTrue(NativePlayer.vlcFirst("https://x/a/Movie.WMV?token=1", "", ""));
        assertTrue(NativePlayer.vlcFirst("http://127.0.0.1:9/tg/abc", "", "film.rmvb"));
        assertTrue(NativePlayer.vlcFirst("https://x/stream", "video/x-ms-asf", ""));
        assertTrue(NativePlayer.vlcFirst("https://x/a.rm#t=3", null, null));
    }
    @Test public void commonFormatsStayInMedia3() {
        assertFalse(NativePlayer.vlcFirst("https://x/a.mkv", "video/x-matroska", "a.mkv"));
        assertFalse(NativePlayer.vlcFirst("https://x/master.m3u8", "application/vnd.apple.mpegurl", ""));
        assertFalse(NativePlayer.vlcFirst("https://x/dir.wmv/a.mp4", "", ""));
    }
    @Test public void formatErrorsHandOver() {
        assertTrue(NativePlayer.exoCantPlay(androidx.media3.common.PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED));
        assertTrue(NativePlayer.exoCantPlay(androidx.media3.common.PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED));
        assertFalse(NativePlayer.exoCantPlay(androidx.media3.common.PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED));
        assertFalse(NativePlayer.exoCantPlay(androidx.media3.common.PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS));
    }
}
