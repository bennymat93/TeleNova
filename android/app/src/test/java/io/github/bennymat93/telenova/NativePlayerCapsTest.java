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
    @Test public void withoutFfmpegOnlyDevice() {
        List<String> l = NativePlayer.videoCodecs(new HashSet<>(Arrays.asList("video/avc", "video/av01")), false);
        assertEquals(Arrays.asList("h264", "av1"), l);
    }
}
