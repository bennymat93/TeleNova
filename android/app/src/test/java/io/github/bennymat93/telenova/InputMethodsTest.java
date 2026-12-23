package io.github.bennymat93.telenova;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.view.KeyEvent;

import org.junit.Test;

/** 23/12: every kind of control the owner's devices have: car knobs, transport keys, a headset, game pad sticks and
 *  buttons, and the media session's echo guard. */
public class InputMethodsTest {
    private static final int UP = KeyEvent.KEYCODE_DPAD_UP, DOWN = KeyEvent.KEYCODE_DPAD_DOWN, LEFT = KeyEvent.KEYCODE_DPAD_LEFT, RIGHT = KeyEvent.KEYCODE_DPAD_RIGHT;

    @Test public void carKnobNavigateKeys() {
        assertEquals(UP, RemoteKeys.normalize(RemoteKeys.NAV_PREV));
        assertEquals(DOWN, RemoteKeys.normalize(RemoteKeys.NAV_NEXT));
        assertEquals(KeyEvent.KEYCODE_DPAD_CENTER, RemoteKeys.normalize(RemoteKeys.NAV_IN));
        assertEquals(RemoteKeys.NAV_OUT, RemoteKeys.normalize(RemoteKeys.NAV_OUT));   // Back, by the activity
        assertTrue(RemoteKeys.sysNav(RemoteKeys.NAV_PREV) && RemoteKeys.sysNav(RemoteKeys.NAV_IN) && RemoteKeys.sysNav(RemoteKeys.SYS_NAV_LEFT));
        assertFalse(RemoteKeys.sysNav(RemoteKeys.NAV_OUT) || RemoteKeys.sysNav(UP) || RemoteKeys.sysNav(KeyEvent.KEYCODE_BACK));
        assertTrue(RemoteKeys.pageFirst(RemoteKeys.NAV_NEXT, false, false, false, true));    // a real knob: before the system keyboard
        assertTrue(RemoteKeys.pageFirst(RemoteKeys.NAV_IN, false, false, false, true));
    }

    @Test public void transportKeysAndHeadset() {
        assertEquals(KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, RemoteKeys.media(RemoteKeys.SKIP_FWD));
        assertEquals(KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, RemoteKeys.media(RemoteKeys.STEP_FWD));
        assertEquals(KeyEvent.KEYCODE_MEDIA_REWIND, RemoteKeys.media(RemoteKeys.SKIP_BACK));
        assertEquals(KeyEvent.KEYCODE_MEDIA_REWIND, RemoteKeys.media(RemoteKeys.STEP_BACK));
        assertEquals(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, RemoteKeys.media(KeyEvent.KEYCODE_HEADSETHOOK));
        assertEquals(KeyEvent.KEYCODE_MEDIA_NEXT, RemoteKeys.media(KeyEvent.KEYCODE_MEDIA_NEXT));   // steering wheel: unchanged
        assertEquals(UP, RemoteKeys.media(UP));
    }

    @Test public void gamePadPlayerButtons() {
        assertEquals("MediaPlayPause", RemoteKeys.padMedia(KeyEvent.KEYCODE_BUTTON_X));
        assertEquals("MediaPlayPause", RemoteKeys.padMedia(KeyEvent.KEYCODE_BUTTON_Y));
        assertEquals("MediaRewind", RemoteKeys.padMedia(KeyEvent.KEYCODE_BUTTON_L1));
        assertEquals("MediaRewind", RemoteKeys.padMedia(KeyEvent.KEYCODE_BUTTON_L2));
        assertEquals("MediaFastForward", RemoteKeys.padMedia(KeyEvent.KEYCODE_BUTTON_R1));
        assertEquals("MediaFastForward", RemoteKeys.padMedia(KeyEvent.KEYCODE_BUTTON_R2));
        assertNull(RemoteKeys.padMedia(KeyEvent.KEYCODE_BUTTON_A));
        assertNull(RemoteKeys.padMedia(KeyEvent.KEYCODE_BUTTON_B));
    }

    @Test public void stickDeadZoneAndDirection() {
        assertEquals(0, RemoteKeys.stickKey(0.1f, -0.2f, 0));
        assertEquals(0, RemoteKeys.stickKey(0.55f, 0.55f, 0));        // a stick resting off centre never presses
        assertEquals(RIGHT, RemoteKeys.stickKey(0.9f, 0.3f, 0));
        assertEquals(LEFT, RemoteKeys.stickKey(-0.7f, 0.1f, 0));
        assertEquals(UP, RemoteKeys.stickKey(0.2f, -0.8f, 0));
        assertEquals(DOWN, RemoteKeys.stickKey(-0.3f, 1f, 0));
    }

    @Test public void stickHysteresis() {
        assertEquals(RIGHT, RemoteKeys.stickKey(0.45f, 0f, RIGHT));       // between 0.35 and 0.6: still held (no flutter)
        assertEquals(0, RemoteKeys.stickKey(0.3f, 0f, RIGHT));           // back under 0.35: let go
        assertEquals(0, RemoteKeys.stickKey(0.45f, 0f, 0));              // not pressed from rest at 0.45
        assertEquals(UP, RemoteKeys.stickKey(0.45f, -0.9f, RIGHT));      // the other axis took over
        assertEquals(RIGHT, RemoteKeys.stickKey(0.9f, -0.7f, RIGHT));    // a diagonal keeps the stronger, held one
        assertEquals(LEFT, RemoteKeys.stickKey(-0.9f, 0f, RIGHT));       // flipped side
        assertEquals(DOWN, RemoteKeys.stickKey(0f, 0.4f, DOWN));
    }

    @Test public void hatStillWins() {
        assertEquals(LEFT, RemoteKeys.hatKey(-1f, 0f));
        assertEquals(0, RemoteKeys.hatKey(0.2f, 0.2f));
    }

    @Test public void mediaEchoDroppedOnce() {
        MediaEcho m = new MediaEcho();
        m.sent(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.ACTION_DOWN, 1000, 1000, 5000);
        m.sent(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.ACTION_UP, 1000, 1080, 5080);
        assertTrue(m.echo(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.ACTION_DOWN, 1000, 1000, 5010));
        assertFalse(m.echo(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.ACTION_DOWN, 1000, 1000, 5020));   // only once
        assertTrue(m.echo(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.ACTION_UP, 1000, 1080, 5090));
        // a new press (the steering wheel again) is no echo: its own down time
        assertFalse(m.echo(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.ACTION_DOWN, 2000, 2000, 6000));
        // another key with the same times is no echo
        m.sent(KeyEvent.KEYCODE_MEDIA_NEXT, KeyEvent.ACTION_DOWN, 3000, 3000, 7000);
        assertFalse(m.echo(KeyEvent.KEYCODE_MEDIA_PREVIOUS, KeyEvent.ACTION_DOWN, 3000, 3000, 7001));
    }

    @Test public void mediaEchoForgottenAfterAWhile() {
        MediaEcho m = new MediaEcho();
        m.sent(KeyEvent.KEYCODE_MEDIA_NEXT, KeyEvent.ACTION_DOWN, 10, 10, 1000);
        assertFalse(m.echo(KeyEvent.KEYCODE_MEDIA_NEXT, KeyEvent.ACTION_DOWN, 10, 10, 7000));
    }

    @Test public void mediaEchoRingKeepsTheNewest() {
        MediaEcho m = new MediaEcho();
        for (int i = 1; i <= 40; i++) m.sent(KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.ACTION_DOWN, i, i, 100 + i);
        assertTrue(m.echo(KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.ACTION_DOWN, 40, 40, 200));
        assertFalse(m.echo(KeyEvent.KEYCODE_MEDIA_REWIND, KeyEvent.ACTION_DOWN, 1, 1, 200));   // pushed out of the ring
    }
}
