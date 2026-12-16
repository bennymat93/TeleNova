package io.github.bennymat93.telenova;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.view.KeyEvent;

import org.junit.Test;

/** 11.4.2: the remote's arrows reach the page before the system keyboard (only OK did: arrows dead in the app). */
public class PageFirstKeysTest {
    private static boolean pf(int k, boolean okFirst, boolean dpad, boolean ime) { return MainActivity.TnWebView.pageFirst(k, okFirst, dpad, ime); }

    @Test public void arrowsOnTvGoToPage() {
        assertTrue(pf(KeyEvent.KEYCODE_DPAD_UP, true, false, false));
        assertTrue(pf(KeyEvent.KEYCODE_DPAD_LEFT, true, true, false));
    }

    @Test public void dpadArrowsOnBoxSeenAsTabletGoToPage() {
        assertTrue(pf(KeyEvent.KEYCODE_DPAD_DOWN, false, true, false));
        assertTrue(pf(KeyEvent.KEYCODE_DPAD_RIGHT, false, true, false));
    }

    @Test public void systemKeyboardOnScreenKeepsArrows() {
        assertFalse(pf(KeyEvent.KEYCODE_DPAD_DOWN, true, true, true));
    }

    @Test public void keyboardArrowsOnPhoneUnchanged() {
        assertFalse(pf(KeyEvent.KEYCODE_DPAD_DOWN, false, false, false));
    }

    @Test public void okUnchanged() {
        assertTrue(pf(KeyEvent.KEYCODE_DPAD_CENTER, true, false, false));
        assertFalse(pf(KeyEvent.KEYCODE_DPAD_CENTER, false, true, false));
        assertFalse(pf(KeyEvent.KEYCODE_BACK, true, true, false));
    }
}
