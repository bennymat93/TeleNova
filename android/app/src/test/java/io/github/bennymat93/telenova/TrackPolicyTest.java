package io.github.bennymat93.telenova;

import static org.junit.Assert.*;

import org.junit.Test;

public class TrackPolicyTest {
    @Test public void listGoesOutOnceTracksAndDurationAreKnown() {
        assertFalse(TrackPolicy.readyNow(false, false, false, true, false));   // nothing read yet
        assertFalse(TrackPolicy.readyNow(false, false, true, false, false));   // tracks, no duration (VOD): wait for the timeline
        assertTrue(TrackPolicy.readyNow(false, false, true, true, false));     // a buffering MKV with its header read
        assertTrue(TrackPolicy.readyNow(false, false, true, false, true));     // live: no duration ever
        assertTrue(TrackPolicy.readyNow(true, false, false, false, false));    // READY as before
        assertTrue(TrackPolicy.readyNow(false, true, false, false, false));    // a first frame as before
    }
    @Test public void forcedTracksSayForced() {
        assertEquals("Hebrew", TrackPolicy.title("Hebrew", false));
        assertEquals("English (Forced)", TrackPolicy.title(" English ", true));
        assertEquals("Forced", TrackPolicy.title(null, true));
        assertEquals("English forced", TrackPolicy.title("English forced", true));
        assertEquals("", TrackPolicy.title(null, false));
    }
    @Test public void readyAgainOnlyForRealChanges() {
        String a = TrackPolicy.readySig("[he]", 5400.2, false, false);
        assertEquals(a, TrackPolicy.readySig("[he]", 5400.4, false, false));          // same film
        assertNotEquals(a, TrackPolicy.readySig("[he]", 5400.2, false, true));         // the size became known: once more
        assertEquals(TrackPolicy.readySig("[he]", 5400, false, true), TrackPolicy.readySig("[he]", 5400, false, true));
        assertNotEquals(a, TrackPolicy.readySig("[he,en]", 5400.2, false, false));     // a late track
        assertEquals(TrackPolicy.readySig("[]", 30, true, true), TrackPolicy.readySig("[]", 42, true, true));   // a live window moved
    }
}
