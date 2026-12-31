package io.github.bennymat93.telenova;

import static org.junit.Assert.*;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import org.junit.Test;

public class NativePlayerCapsTest {
    @Test public void unknownDeviceOffersAll() {
        assertEquals(7, NativePlayer.videoCodecs(new HashSet<>(), false).size());
    }
    @Test public void ffmpegAddsSoftwareCodecs() {
        List<String> l = NativePlayer.videoCodecs(new HashSet<>(Arrays.asList("video/avc")), true);
        assertTrue(l.contains("hevc"));
        assertTrue(l.contains("vp9"));
        assertFalse(l.contains("av1"));      // no FFmpeg AV1 decoder in nextlib: only the device's own
    }
    /** 12.0.0: an install without libVLC does not offer the kinds that only libVLC opens */
    @Test public void containersFollowLibVlc() {
        assertTrue(NativePlayer.containers(true).containsAll(Arrays.asList("mp4", "avi", "mpg", "wmv", "rmvb")));
        assertTrue(NativePlayer.containers(false).containsAll(Arrays.asList("mp4", "avi", "mpg", "vob")));
        assertFalse(NativePlayer.containers(false).contains("wmv"));
        assertFalse(NativePlayer.containers(false).contains("rmvb"));
    }
    @Test public void withoutFfmpegOnlyDevice() {
        List<String> l = NativePlayer.videoCodecs(new HashSet<>(Arrays.asList("video/avc", "video/av01")), false);
        assertEquals(Arrays.asList("h264", "av1"), l);
    }
}
