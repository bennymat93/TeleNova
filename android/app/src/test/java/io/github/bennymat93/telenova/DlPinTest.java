package io.github.bennymat93.telenova;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** 11.14.x: the PIN of the private APK download (DlPin). */
public class DlPinTest {
    @Test public void cleanKeepsDigitsOnly() {
        assertEquals("482915", DlPin.clean(" 48-29 15 "));
        assertEquals("", DlPin.clean(null));
        assertEquals("123456789012", DlPin.clean("1234567890123456"));
        assertEquals("", DlPin.clean("abc"));
    }

    @Test public void validIsFourToTwelveDigits() {
        assertTrue(DlPin.valid("1234"));
        assertTrue(DlPin.valid("123456789012"));
        assertFalse(DlPin.valid("123"));
        assertFalse(DlPin.valid("1234567890123"));
        assertFalse(DlPin.valid("12a4"));
        assertFalse(DlPin.valid(""));
        assertFalse(DlPin.valid(null));
    }

    @Test public void urlNamesTheVersion() {
        assertEquals("https://telenova-helper.hmi-analyzer.workers.dev/dl/apk?v=111405", DlPin.url(111405));
        assertEquals(DlPin.URL, DlPin.url(0));
    }

    @Test public void outcomes() {
        assertEquals(DlPin.OK, DlPin.outcome(200));
        assertEquals(DlPin.ASK, DlPin.outcome(401));
        assertEquals(DlPin.ASK, DlPin.outcome(403));
        assertEquals(DlPin.BUSY, DlPin.outcome(429));
        assertEquals(DlPin.FAIL, DlPin.outcome(503));
        assertEquals(DlPin.FAIL, DlPin.outcome(206));
        assertEquals(DlPin.FAIL, DlPin.outcome(-1));
    }
}
