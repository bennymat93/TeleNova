package io.github.bennymat93.telenova;

import android.content.Context;
import android.content.Intent;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.KeyCharacterMap;
import android.view.KeyEvent;

/**
 * 23/12: ONE media session for the whole app, active once something of it played (the page's video or radio, the
 * app's own player, a service's official player), in front and behind the screen. Android gives the media keys that do
 * not come in as the focused window's input - a Bluetooth headset or car (AVRCP), the steering-wheel buttons of a
 * CarPlay / car box, the system's, a launcher's or Google TV's media controls - to the media session of the app that
 * played last. Before this the app had a session only for background audio (PlaybackService): in front those keys did
 * nothing in the app, or went to another app (its music started under our film).
 * Every key of the session goes the remote's way (MainActivity.sessionKey -> dispatchKeyEvent), so each player answers
 * it as it answers the remote's key; its transport controls (play, pause, next, ...) become the same keys.
 * The WebView hands a media key its page did not use back to the system's session - us: that echo (MediaEcho) is
 * dropped. The notification of PlaybackService shows this session (token()). Every call on the UI thread.
 */
final class MediaKeys {
    interface Host {
        /** A media key of the session (never an echo), down and up. */
        void sessionKey(KeyEvent e);
    }

    final MediaEcho echo = new MediaEcho();
    private final MediaSession session;
    private final Host host;
    private boolean active, on;
    private String title = "";

    MediaKeys(Context c, Host h) {
        host = h;
        session = new MediaSession(c.getApplicationContext(), "BN Stream");
        // Android 7: only a session with these flags gets the media buttons (8+: always, the flags are ignored there)
        if (Build.VERSION.SDK_INT < 26) setFlags();
        session.setCallback(new MediaSession.Callback() {
            @Override public boolean onMediaButtonEvent(Intent i) {
                KeyEvent e = i == null ? null : keyOf(i);
                if (e == null) return super.onMediaButtonEvent(i);
                if (!echo.echo(e.getKeyCode(), e.getAction(), e.getDownTime(), e.getEventTime(), SystemClock.uptimeMillis())) host.sessionKey(e);
                return true;                                // never left to the default (play / pause of its own)
            }
            @Override public void onPlay() { press(KeyEvent.KEYCODE_MEDIA_PLAY); }
            @Override public void onPause() { press(KeyEvent.KEYCODE_MEDIA_PAUSE); }
            @Override public void onStop() { press(KeyEvent.KEYCODE_MEDIA_STOP); }
            @Override public void onSkipToNext() { press(KeyEvent.KEYCODE_MEDIA_NEXT); }
            @Override public void onSkipToPrevious() { press(KeyEvent.KEYCODE_MEDIA_PREVIOUS); }
            @Override public void onFastForward() { press(KeyEvent.KEYCODE_MEDIA_FAST_FORWARD); }
            @Override public void onRewind() { press(KeyEvent.KEYCODE_MEDIA_REWIND); }
        }, new Handler(Looper.getMainLooper()));
    }

    @SuppressWarnings("deprecation")
    private static KeyEvent keyOf(Intent i) { return (KeyEvent) i.getParcelableExtra(Intent.EXTRA_KEY_EVENT); }

    @SuppressWarnings("deprecation")
    private void setFlags() { session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS); }

    /** A transport control (a system / car / TV media panel) as the key of a remote: down, then up. */
    private void press(int code) {
        long t = SystemClock.uptimeMillis();
        host.sessionKey(new KeyEvent(t, t, KeyEvent.ACTION_DOWN, code, 0, 0, KeyCharacterMap.VIRTUAL_KEYBOARD, 0, 0, InputDevice.SOURCE_KEYBOARD));
        host.sessionKey(new KeyEvent(t, t, KeyEvent.ACTION_UP, code, 0, 0, KeyCharacterMap.VIRTUAL_KEYBOARD, 0, 0, InputDevice.SOURCE_KEYBOARD));
    }

    /** A media key on its way into a WebView: its echo (the page did not use it) is known. */
    void sent(KeyEvent e) { echo.sent(e.getKeyCode(), e.getAction(), e.getDownTime(), e.getEventTime(), SystemClock.uptimeMillis()); }

    /** wanted = the session gets the keys now; playing = play or pause is shown; title = what plays ("" = the app's name). */
    void update(boolean wanted, boolean playing, String what, String appName) {
        String t = what == null || what.isEmpty() ? appName : what;
        try {
            if (playing != on || !t.equals(title) || (wanted && !active)) {
                on = playing;
                title = t;
                session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, t).build());
                session.setPlaybackState(new PlaybackState.Builder()
                        .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP
                                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                                | PlaybackState.ACTION_FAST_FORWARD | PlaybackState.ACTION_REWIND)
                        .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, playing ? 1f : 0f)
                        .build());
            }
            if (wanted != active) { active = wanted; session.setActive(wanted); }
        } catch (Exception e) { /* released */ }
    }

    boolean active() { return active; }

    MediaSession.Token token() { return session.getSessionToken(); }

    void release() {
        try { session.setActive(false); session.release(); } catch (Exception e) { /* released */ }
        active = false;
    }
}
