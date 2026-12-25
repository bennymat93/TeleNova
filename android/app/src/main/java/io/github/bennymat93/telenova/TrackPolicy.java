package io.github.bennymat93.telenova;

import java.util.Locale;

/**
 * 24/12 (owner: the strict subtitle order - a Hebrew track of the file first, the sources only if there is none, the AI
 * only if no source has one): what the app's player tells the page about the file's tracks, and when. Pure (unit-tested).
 *
 * The page (web/player.js subsBuiltin, BI_MS nshell 12 s) waits for the app player's track list before it may search the
 * subtitle sources. The list goes out in the 'ready' event of web/nativeplay.js; NativePlayer sends it as soon as the
 * tracks are known (before the picture is buffered) and again on every change, and never selects a text track itself.
 */
final class TrackPolicy {
    private TrackPolicy() {}

    /** May the page get the item's 'ready' now? READY or a first frame (as before 24/12), or the tracks are known with a
     *  duration (or a live stream, which has none). */
    static boolean readyNow(boolean ready, boolean frame, boolean tracksKnown, boolean durKnown, boolean live) {
        return ready || frame || (tracksKnown && (durKnown || live));
    }

    /** A track's name for the page: its label, and "Forced" when the file marks it so (the page never puts a forced
     *  track on as the film's subtitle - it holds only the lines of foreign speech - and reads that word in the name). */
    static String title(String label, boolean forced) {
        String l = label == null ? "" : label.trim();
        if (!forced || l.toLowerCase(Locale.ROOT).contains("forced")) return l;
        return l.isEmpty() ? "Forced" : l + " (Forced)";
    }

    /** What makes a new 'ready' worth sending: the track list, the duration of a film (a live window moves on every
     *  playlist refresh: not counted) and whether the picture's size is known yet (an HLS quality switch changes the size:
     *  the page gets no new 'ready' - and no new 'loadedmetadata' - for it). */
    static String readySig(String tracks, double durS, boolean live, boolean sized) {
        return String.valueOf(tracks) + "|" + (live ? "live" : String.valueOf(Math.round(durS))) + "|" + (sized ? "v" : "-");
    }
}
