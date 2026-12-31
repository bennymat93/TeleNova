package io.github.bennymat93.telenova;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * 12.0: "a new episode is out" (web/appkit.js, TeleNovaNative.reminders). The page works out the dates and hands over the
 * whole list; the app keeps it and shows each notification at its time, also when it is closed. One inexact alarm at a
 * time (the nearest), so no exact-alarm permission; set again after a restart, an update or a change of the clock.
 * Nothing leaves the device.
 */
public final class Reminders extends BroadcastReceiver {
    static final String ACTION = "io.github.bennymat93.telenova.REMIND";
    private static final String CH = "episodes", KEY = "reminders";
    static final int MAX = 30;
    /** A phone that was off when an episode came out still tells about it, but not days later. */
    static final long LATE_MS = 36L * 3600_000L;

    static final class Item {
        final String id, title, body, hash;
        final long at;
        Item(String id, String title, String body, String hash, long at) { this.id = id; this.title = title; this.body = body; this.hash = hash; this.at = at; }
    }

    // ------------------------------------------------------------------ plain rules (RemindersTest)
    /** The page's list, checked: a title, a time, and only an address of a title page. */
    static List<Item> parse(String json) {
        List<Item> out = new ArrayList<>();
        try {
            JSONArray a = new JSONArray(json == null ? "[]" : json);
            for (int i = 0; i < a.length() && out.size() < MAX; i++) {
                JSONObject o = a.optJSONObject(i);
                if (o == null) continue;
                String id = o.optString("id"), title = o.optString("title"), hash = o.optString("hash");
                long at = o.optLong("at");
                if (!id.matches("[A-Za-z0-9:_-]{1,60}") || title.isEmpty() || at <= 0 || !okHash(hash)) continue;
                out.add(new Item(id, cut(title), cut(o.optString("body")), hash, at));
            }
        } catch (Exception e) { /* not a list */ }
        return out;
    }

    static boolean okHash(String h) { return h != null && h.matches("#/title/(movie|tv)/\\d{1,12}"); }

    private static String cut(String s) { return s.length() > 160 ? s.substring(0, 160) : s; }

    static List<Item> due(List<Item> all, long now) {
        List<Item> out = new ArrayList<>();
        for (Item x : all) if (x.at <= now && now - x.at <= LATE_MS) out.add(x);
        return out;
    }

    /** The time of the next alarm, 0 = none. */
    static long next(List<Item> all, long now) {
        long n = 0;
        for (Item x : all) if (x.at > now && (n == 0 || x.at < n)) n = x.at;
        return n;
    }

    static String write(List<Item> all, long now) {
        JSONArray a = new JSONArray();
        try {
            for (Item x : all) if (x.at > now) a.put(new JSONObject().put("id", x.id).put("title", x.title).put("body", x.body).put("hash", x.hash).put("at", x.at));
        } catch (Exception e) { /* plain values */ }
        return a.toString();
    }

    // ------------------------------------------------------------------ the app
    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("reminders", Context.MODE_PRIVATE); }

    static boolean allowed(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        return m != null && m.areNotificationsEnabled();
    }

    /** The page's list replaces the one kept here; what is still ahead of us is counted. */
    static int set(Context c, String json) {
        long now = System.currentTimeMillis();
        List<Item> all = parse(json);
        prefs(c).edit().putString(KEY, write(all, now)).apply();
        schedule(c, all, now);
        int n = 0;
        for (Item x : all) if (x.at > now) n++;
        return n;
    }

    private static void schedule(Context c, List<Item> all, long now) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = PendingIntent.getBroadcast(c, 0, new Intent(c, Reminders.class).setAction(ACTION), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long at = next(all, now);
        if (at == 0) am.cancel(pi); else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
    }

    @Override public void onReceive(Context c, Intent in) {
        String a = in == null ? null : in.getAction();
        if (!ACTION.equals(a) && !Intent.ACTION_BOOT_COMPLETED.equals(a) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)
                && !Intent.ACTION_TIME_CHANGED.equals(a) && !Intent.ACTION_TIMEZONE_CHANGED.equals(a)) return;
        long now = System.currentTimeMillis();
        List<Item> all = parse(prefs(c).getString(KEY, "[]"));
        if (allowed(c)) for (Item x : due(all, now)) { try { show(c, x); } catch (Exception e) { /* the next one */ } }
        prefs(c).edit().putString(KEY, write(all, now)).apply();
        schedule(c, all, now);
    }

    private static void show(Context c, Item x) {
        NotificationManager m = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (m == null) return;
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            m.createNotificationChannel(new NotificationChannel(CH, c.getString(R.string.rem_channel), NotificationManager.IMPORTANCE_DEFAULT));
            b = new Notification.Builder(c, CH);
        } else b = new Notification.Builder(c);
        PendingIntent open = PendingIntent.getActivity(c, x.id.hashCode(), open(c, x.hash), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        m.notify(x.id, 1, b.setSmallIcon(R.drawable.ic_stat_bn).setColor(0xffecb245).setContentTitle(x.title).setContentText(x.body)
                .setWhen(x.at).setShowWhen(true).setAutoCancel(true).setCategory(Notification.CATEGORY_REMINDER).setContentIntent(open).build());
    }

    /** Opens the app on one page (MainActivity.readIntent: telenova:// keeps the "#..." part). */
    static Intent open(Context c, String hash) {
        return new Intent(Intent.ACTION_VIEW, Uri.parse("telenova://open" + hash), c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }
}
