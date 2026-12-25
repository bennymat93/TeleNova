package io.github.bennymat93.telenova;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.view.KeyEvent;

import org.junit.Test;

/** 11.4.3: a physical remote's keys (real device, maybe a box not seen as TV, maybe no D-pad source) reach the page. */
public class RemoteKeysTest {
    @Test public void hardwareArrowsGoToPageOnAnyProfile() {
        assertTrue(RemoteKeys.pageFirst(KeyEvent.KEYCODE_DPAD_UP, false, false, false, true));
        assertFalse(RemoteKeys.pageFirst(KeyEvent.KEYCODE_DPAD_UP, false, false, true, true));
        assertFalse(RemoteKeys.pageFirst(KeyEvent.KEYCODE_DPAD_UP, false, false, false, false));
    }
    @Test public void hardwareOkGoesToPage() {
        assertTrue(RemoteKeys.pageFirst(KeyEvent.KEYCODE_DPAD_CENTER, false, true, false, true));
        assertTrue(RemoteKeys.pageFirst(KeyEvent.KEYCODE_BUTTON_SELECT, false, false, false, true));
        assertTrue(RemoteKeys.pageFirst(KeyEvent.KEYCODE_NUMPAD_ENTER, true, false, false, false));
        assertFalse(RemoteKeys.pageFirst(KeyEvent.KEYCODE_ENTER, false, false, true, true));
        assertFalse(RemoteKeys.pageFirst(KeyEvent.KEYCODE_BACK, true, true, false, true));
    }
    @Test public void systemNavigationIsDpad() {
        assertEquals(KeyEvent.KEYCODE_DPAD_UP, RemoteKeys.normalize(280));
        assertEquals(KeyEvent.KEYCODE_DPAD_RIGHT, RemoteKeys.normalize(283));
        assertTrue(RemoteKeys.pageFirst(281, false, false, false, true));
        assertEquals(KeyEvent.KEYCODE_BACK, RemoteKeys.normalize(KeyEvent.KEYCODE_BACK));
    }
    @Test public void hardwareFlag() {
        assertTrue(RemoteKeys.hardware(5, 0));
        assertFalse(RemoteKeys.hardware(-1, 0));
        assertTrue(RemoteKeys.hardware(0, 0));      // 23/12: the built-in keyboard (a box's IR receiver)
        assertFalse(RemoteKeys.hardware(-1, 0));
        assertFalse(RemoteKeys.hardware(5, KeyEvent.FLAG_SOFT_KEYBOARD));
    }
    @Test public void hat() {
        assertEquals(KeyEvent.KEYCODE_DPAD_LEFT, RemoteKeys.hatKey(-1f, 0f));
        assertEquals(KeyEvent.KEYCODE_DPAD_DOWN, RemoteKeys.hatKey(0f, 1f));
        assertEquals(0, RemoteKeys.hatKey(0.1f, -0.2f));
    }
    /** 23/12: the activity's last route (official player, full-screen view): system arrows and Select as in the page,
     *  numpad Enter and every other key unchanged. */
    @Test public void forViewOnTheLastRoute() {
        assertEquals(KeyEvent.KEYCODE_DPAD_LEFT, RemoteKeys.forView(282));
        assertEquals(KeyEvent.KEYCODE_DPAD_CENTER, RemoteKeys.forView(KeyEvent.KEYCODE_BUTTON_SELECT));
        assertEquals(KeyEvent.KEYCODE_NUMPAD_ENTER, RemoteKeys.forView(KeyEvent.KEYCODE_NUMPAD_ENTER));
        assertEquals(KeyEvent.KEYCODE_DPAD_UP, RemoteKeys.forView(KeyEvent.KEYCODE_DPAD_UP));
        assertEquals(KeyEvent.KEYCODE_BACK, RemoteKeys.forView(KeyEvent.KEYCODE_BACK));
        assertEquals(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, RemoteKeys.forView(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE));
        assertEquals(KeyEvent.KEYCODE_BUTTON_A, RemoteKeys.forView(KeyEvent.KEYCODE_BUTTON_A));
    }
    @Test public void ringKeepsTen() {
        RemoteKeys.clear();
        for (int i = 0; i < 15; i++) RemoteKeys.log("e" + i);
        String d = RemoteKeys.dump();
        assertTrue(d.startsWith("e14\n")); assertFalse(d.contains("e4\n"));
        RemoteKeys.clear(); assertEquals("-", RemoteKeys.dump());
    }

    // 24/12: Menu / Start / Info under the page's own key names (web/app.js menuKey, web/player.js Info)
    @Test public void pageKeys() {
        assertEquals("ContextMenu", RemoteKeys.pageKey(KeyEvent.KEYCODE_MENU));
        assertEquals("ContextMenu", RemoteKeys.pageKey(KeyEvent.KEYCODE_BUTTON_START));
        assertEquals("Info", RemoteKeys.pageKey(KeyEvent.KEYCODE_INFO));
        assertEquals(null, RemoteKeys.pageKey(KeyEvent.KEYCODE_DPAD_CENTER));
        assertEquals(null, RemoteKeys.pageKey(KeyEvent.KEYCODE_BACK));
    }
}
