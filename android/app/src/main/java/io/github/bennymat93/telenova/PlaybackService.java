package io.github.bennymat93.telenova;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;

import java.lang.ref.WeakReference;

/**
 * Background audio: while the app's own player plays AUDIO ONLY (radio, music, a podcast) and the screen is off or
 * another app is in front, this foreground service keeps the process alive and shows the lock-screen / notification
 * controls. A MediaSession gives the Bluetooth, headset and steering-wheel keys something to talk to. Video never
 * plays in the background (MainActivity.onStop pauses it). The service holds no player of its own: every command goes
 * back to NativePlayer in the activity.
 */
public class PlaybackService extends Service {
    private static final String CH = "playback", ACT_PLAY = "tn.PLAY", ACT_PAUSE = "tn.PAUSE", ACT_STOP = "tn.STOP";
    private static final int NID = 71;
    private static WeakReference<MainActivity> host = new WeakReference<>(null);
    private static PlaybackService live;
    private MediaSession session;

    static void attach(MainActivity a) { host = new WeakReference<>(a); }

    // 11.10.0: a start asked for with startForegroundService() MUST reach startForeground(): stopping the service before
    // that (back in the app a moment after leaving it: onStop -> start, onStart -> stop) crashed the app on Android 8+
    // ("Context.startForegroundService() did not then call Service.startForeground()"). Such a stop is remembered and done
    // by onStartCommand right after startForeground.
    private static boolean starting, stopWanted;

    /** Starts (or refreshes) the service for audio that plays behind the app. Never throws.
     *  -> false: the system refused the start (Android 12+ from the background) - the caller pauses the sound. */
    static boolean start(Context c) {
        try {
            Intent i = new Intent(c, PlaybackService.class);
            stopWanted = false;
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
            starting = true;
            return true;
        } catch (Exception e) { return false; }   // 11.10.0: said to the caller (ForegroundServiceStartNotAllowedException)
    }

    /** 11.10.0: started (or on its way) and not asked to stop: a second start is not needed (and may be refused). */
    static boolean running() { return (starting && !stopWanted) || (!starting && live != null); }

    static void stop(Context c) {
        if (starting) { stopWanted = true; return; }          // 11.10.0: onStartCommand stops it after startForeground
        PlaybackService s = live;
        if (s != null) s.shutdown(); else { try { c.stopService(new Intent(c, PlaybackService.class)); } catch (Exception e) { /* not running */ } }
    }

    /** Pause / play changed: the notification and the session follow. */
    static void refresh() { PlaybackService s = live; if (s != null) s.update(); }

    @Override public void onCreate() {
        super.onCreate();
        live = this;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CH, getString(R.string.pb_channel), NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(ch);
        }
        session = new MediaSession(this, "BN Stream");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { cmd("play"); }
            @Override public void onPause() { cmd("pause"); }
            @Override public void onStop() { MainActivity a = host.get(); if (a != null) a.stopBackgroundAudio(); shutdown(); }
            @Override public boolean onMediaButtonEvent(Intent mediaButtonIntent) { return super.onMediaButtonEvent(mediaButtonIntent); }
        });
        session.setActive(true);
    }

    private void cmd(String name) {
        MainActivity a = host.get();
        if (a != null) a.backgroundCmd(name);
        update();
    }

    @Override public int onStartCommand(Intent in, int flags, int startId) {
        String act = in == null ? null : in.getAction();
        boolean stop = ACT_STOP.equals(act);
        if (ACT_PLAY.equals(act)) cmd("play");
        else if (ACT_PAUSE.equals(act)) cmd("pause");
        else if (stop) { MainActivity a = host.get(); if (a != null) a.stopBackgroundAudio(); }
        // 11.10.0: startForeground first, ALWAYS (also for Stop and for a stop asked for meanwhile): every start of this
        // service is a startForegroundService (the notification buttons too), and one that never reaches it crashes
        Notification n = build();
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(NID, n);
        } catch (Exception e) { starting = false; stopWanted = false; stopSelf(); return START_NOT_STICKY; }   // not allowed to run as a foreground service
        boolean late = starting && stopWanted;
        starting = false; stopWanted = false;
        if (stop || late) shutdown();
        return START_NOT_STICKY;
    }

    private void update() {
        try { ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NID, build()); } catch (Exception e) { /* gone */ }
    }

    private PendingIntent act(String a, int code) {
        Intent i = new Intent(this, PlaybackService.class).setAction(a);
        int fl = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return Build.VERSION.SDK_INT >= 26 ? PendingIntent.getForegroundService(this, code, i, fl) : PendingIntent.getService(this, code, i, fl);
    }

    private Notification build() {
        MainActivity a = host.get();
        boolean on = a != null && a.backgroundPlaying();
        String title = a == null ? "" : a.backgroundTitle();
        if (title == null || title.isEmpty()) title = getString(R.string.app_name);
        try {
            session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title).build());
            session.setPlaybackState(new PlaybackState.Builder()
                    .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP)
                    .setState(on ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f).build());
        } catch (Exception e) { /* session closed */ }
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        b.setSmallIcon(R.drawable.ic_stat_bn).setColor(0xffecb245).setContentTitle(title).setContentText(getString(R.string.app_name))
                .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0)))
                .setOngoing(on).setVisibility(Notification.VISIBILITY_PUBLIC).setOnlyAlertOnce(true);
        if (on) b.addAction(new Notification.Action.Builder(android.R.drawable.ic_media_pause, getString(R.string.pb_pause), act(ACT_PAUSE, 1)).build());
        else b.addAction(new Notification.Action.Builder(android.R.drawable.ic_media_play, getString(R.string.pb_play), act(ACT_PLAY, 2)).build());
        b.addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, getString(R.string.pb_stop), act(ACT_STOP, 3)).build());
        b.setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1));
        return b.build();
    }

    private void shutdown() {
        try { stopForeground(true); } catch (Exception e) { /* not foreground */ }
        stopSelf();
    }

    @Override public void onTaskRemoved(Intent rootIntent) { MainActivity a = host.get(); if (a != null) a.stopBackgroundAudio(); shutdown(); }

    @Override public void onDestroy() {
        if (live == this) live = null;
        starting = false; stopWanted = false;
        if (session != null) { try { session.setActive(false); session.release(); } catch (Exception e) { /* released */ } session = null; }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
