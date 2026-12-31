package io.github.bennymat93.telenova;

import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.database.Cursor;
import android.graphics.drawable.Icon;
import android.media.tv.TvContract;
import android.net.Uri;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 12.0: the titles in the middle of being watched, outside the app (web/appkit.js, TeleNovaNative.shelf): the "Continue
 * watching" row of the Android TV home screen (the system's Watch Next list), and a long press on the app's icon on a phone.
 * The page sends the whole list each time it changes; an empty list takes everything of ours away.
 */
final class Shelf {
    private Shelf() { }

    static final class Item {
        final String id, title, sub, poster, hash;
        final boolean tv;
        final int s, e;
        final long posMs, durMs, at;
        Item(JSONObject o) {
            id = o.optString("id"); title = cut(o.optString("title")); sub = cut(o.optString("sub")); hash = o.optString("hash");
            String p = o.optString("poster");
            poster = p.startsWith("https://image.tmdb.org/") ? p : "";
            tv = "tv".equals(o.optString("type"));
            s = o.optInt("s"); e = o.optInt("e");
            posMs = Math.max(0, o.optLong("t")) * 1000; durMs = Math.max(0, o.optLong("d")) * 1000; at = o.optLong("at");
        }
    }

    private static String cut(String s) { return s.length() > 120 ? s.substring(0, 120) : s; }

    // ------------------------------------------------------------------ plain rules (ShelfTest)
    static List<Item> parse(JSONArray a) {
        List<Item> out = new ArrayList<>();
        for (int i = 0; a != null && i < a.length() && out.size() < 8; i++) {
            JSONObject o = a.optJSONObject(i);
            if (o == null) continue;
            Item x = new Item(o);
            if (x.id.matches("(movie|tv):\\d{1,12}") && !x.title.isEmpty() && Reminders.okHash(x.hash)) out.add(x);
        }
        return out;
    }

    /** What a row of the TV's list stands for: the episode and the place. The same mark = nothing was watched since. */
    static String mark(Item x) { return x.s + "." + x.e + "." + x.posMs / 1000; }

    static final int KEEP = 0, UPDATE = 1, RENEW = 2;
    /**
     * A row already on the TV: `shown` false = the viewer took it off the home screen. Then it stays off until the title is
     * watched again (a new mark), as Google's rules for this list ask.
     */
    static int decide(boolean shown, String oldMark, String newMark) {
        if (newMark.equals(oldMark)) return KEEP;
        return shown ? UPDATE : RENEW;
    }

    // ------------------------------------------------------------------ Android TV
    /** @return how many rows of ours the TV's list holds now. */
    static int tv(Context c, List<Item> list) {
        if (Build.VERSION.SDK_INT < 26) return 0;
        Uri base = TvContract.WatchNextPrograms.CONTENT_URI;
        SharedPreferences marks = c.getSharedPreferences("shelf", Context.MODE_PRIVATE);
        Map<String, Item> want = new HashMap<>();
        for (Item x : list) want.put(x.id, x);
        SharedPreferences.Editor ed = marks.edit().clear();
        // the provider refuses a selection from an app and shows it only its own rows
        try (Cursor q = c.getContentResolver().query(base, new String[]{TvContract.WatchNextPrograms._ID,
                TvContract.WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_ID, TvContract.WatchNextPrograms.COLUMN_BROWSABLE}, null, null, null)) {
            while (q != null && q.moveToNext()) {
                Uri row = ContentUris.withAppendedId(base, q.getLong(0));
                String id = q.getString(1);
                Item x = id == null ? null : want.remove(id);
                if (x == null) { c.getContentResolver().delete(row, null, null); continue; }
                int what = decide(q.getInt(2) != 0, marks.getString(id, ""), mark(x));
                if (what == UPDATE) c.getContentResolver().update(row, values(c, x), null, null);
                else if (what == RENEW) { c.getContentResolver().delete(row, null, null); c.getContentResolver().insert(base, values(c, x)); }
                ed.putString(id, mark(x));
            }
        }
        for (Item x : want.values()) { c.getContentResolver().insert(base, values(c, x)); ed.putString(x.id, mark(x)); }
        ed.apply();
        try (Cursor q = c.getContentResolver().query(base, new String[]{TvContract.WatchNextPrograms._ID}, null, null, null)) { return q == null ? 0 : q.getCount(); }
    }

    private static ContentValues values(Context c, Item x) {
        ContentValues v = new ContentValues();
        if (Build.VERSION.SDK_INT < 26) return v;
        v.put(TvContract.WatchNextPrograms.COLUMN_TYPE, x.tv ? TvContract.WatchNextPrograms.TYPE_TV_EPISODE : TvContract.WatchNextPrograms.TYPE_MOVIE);
        v.put(TvContract.WatchNextPrograms.COLUMN_WATCH_NEXT_TYPE, TvContract.WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE);
        v.put(TvContract.WatchNextPrograms.COLUMN_LAST_ENGAGEMENT_TIME_UTC_MILLIS, x.at > 0 ? x.at : System.currentTimeMillis());
        v.put(TvContract.WatchNextPrograms.COLUMN_INTERNAL_PROVIDER_ID, x.id);
        v.put(TvContract.WatchNextPrograms.COLUMN_TITLE, x.title);
        v.put(TvContract.WatchNextPrograms.COLUMN_SHORT_DESCRIPTION, x.sub);
        if (x.tv && x.e > 0) {
            v.put(TvContract.WatchNextPrograms.COLUMN_SEASON_DISPLAY_NUMBER, String.valueOf(x.s));
            v.put(TvContract.WatchNextPrograms.COLUMN_EPISODE_DISPLAY_NUMBER, String.valueOf(x.e));
        }
        if (!x.poster.isEmpty()) {
            v.put(TvContract.WatchNextPrograms.COLUMN_POSTER_ART_URI, x.poster);
            v.put(TvContract.WatchNextPrograms.COLUMN_POSTER_ART_ASPECT_RATIO, TvContract.WatchNextPrograms.ASPECT_RATIO_2_3);
        }
        if (x.durMs > 0) {
            v.put(TvContract.WatchNextPrograms.COLUMN_DURATION_MILLIS, (int) Math.min(Integer.MAX_VALUE, x.durMs));
            v.put(TvContract.WatchNextPrograms.COLUMN_LAST_PLAYBACK_POSITION_MILLIS, (int) Math.min(Integer.MAX_VALUE, x.posMs));
        }
        v.put(TvContract.WatchNextPrograms.COLUMN_INTENT_URI, Reminders.open(c, x.hash).toUri(Intent.URI_INTENT_SCHEME));
        return v;
    }

    // ------------------------------------------------------------------ phone / tablet: a long press on the icon
    static int phone(Context c, List<Item> list) {
        if (Build.VERSION.SDK_INT < 25) return 0;
        ShortcutManager m = c.getSystemService(ShortcutManager.class);
        if (m == null) return 0;
        List<ShortcutInfo> out = new ArrayList<>();
        for (int i = 0; i < list.size() && i < 2; i++) {      // launchers show four in all; two are the app's own
            Item x = list.get(i);
            out.add(new ShortcutInfo.Builder(c, "cw-" + i).setShortLabel(x.title).setLongLabel(x.sub.isEmpty() ? x.title : x.title + " \u00b7 " + x.sub)
                    .setIcon(Icon.createWithResource(c, R.drawable.ic_sc_play)).setIntent(Reminders.open(c, x.hash)).setRank(i).build());
        }
        return m.setDynamicShortcuts(out) ? out.size() : 0;
    }
}
