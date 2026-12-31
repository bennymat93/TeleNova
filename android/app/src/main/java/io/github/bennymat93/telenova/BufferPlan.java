package io.github.bennymat93.telenova;

/**
 * 11.14.11 (owner 23/12: "fix these stalls thoroughly"): how much of a film the app's own player (NativePlayer, Media3)
 * keeps ahead of the picture. Media3's defaults (50 s or ~125 MB) were made for phones; a Real-Debrid file on a TV box
 * is often 20-80 Mbit/s, so 125 MB was 12-50 s, and a short dip of the line became a stall. The buffer lives in the app's
 * own Java heap (DefaultAllocator), so it is sized from what the heap really has free - a box with a small heap is never
 * starved, a roomy one keeps minutes. Pure (no Android classes): JVM test BufferPlanTest.
 *
 * Rules (VOD):
 *  - bytes  = half of the free heap, between 32 MB and 320 MB; a low-RAM device at most 64 MB
 *  - time   = 180 s / 120 s / 60 s by those bytes; min = max (one steady stream of reads: a long gap between loads let a
 *             debrid host drop the idle connection, and the next read hung for the whole read timeout)
 *  - start  = 2.5 s (as before: the first frame is not delayed); after a stall 6 s (5 s on small heaps), so one dip
 *             does not turn into a row of short stalls
 *  - back buffer 0 (it would take its bytes from the forward buffer)
 * Live: the stream is near its edge anyway - 30 s, start 2.5 s, after a stall 5 s, the same byte cap.
 */
final class BufferPlan {
    static final int MB = 1024 * 1024;
    static final int MIN_BYTES = 32 * MB, MAX_BYTES = 320 * MB, LOW_RAM_BYTES = 64 * MB;

    final int minMs, maxMs, playMs, rebufMs, bytes;
    final String tier;                      // big | mid | small | low | live (diagnostics: the page's stall line)

    private BufferPlan(int minMs, int maxMs, int playMs, int rebufMs, int bytes, String tier) {
        this.minMs = minMs; this.maxMs = maxMs; this.playMs = playMs; this.rebufMs = rebufMs; this.bytes = bytes; this.tier = tier;
    }

    boolean live() { return "live".equals(tier); }

    /** heapMax = Runtime.maxMemory(), heapUsed = totalMemory() - freeMemory(), lowRam = ActivityManager.isLowRamDevice() */
    static BufferPlan of(long heapMax, long heapUsed, boolean lowRam, boolean live) {
        long free = Math.max(0, heapMax - Math.max(0, heapUsed));
        long b = free / 2;
        if (b < MIN_BYTES) b = MIN_BYTES;
        if (b > MAX_BYTES) b = MAX_BYTES;
        if (lowRam && b > LOW_RAM_BYTES) b = LOW_RAM_BYTES;
        int bytes = (int) b;
        if (live) return new BufferPlan(30000, 30000, 2500, 5000, bytes, "live");
        if (lowRam) return new BufferPlan(50000, 50000, 2500, 5000, bytes, "low");
        if (bytes >= 160 * MB) return new BufferPlan(180000, 180000, 2500, 6000, bytes, "big");
        if (bytes >= 96 * MB) return new BufferPlan(120000, 120000, 2500, 6000, bytes, "mid");
        return new BufferPlan(60000, 60000, 2500, 5000, bytes, "small");
    }

    // ---- 12.0: when the picture may start before playMs / rebufMs are full
    static final int QUICK_MS = 800, QUICK_REBUF_MS = 2500;
    /**
     * bufferedMs = film time read ahead now, gainedMs = how much of it came in the last overMs of real time. A line that
     * brings the film at least 2.5 times faster than it plays starts it after 0.8 s of film (after a stall: 3 times,
     * 2.5 s); a slower one waits for the full playMs / rebufMs, so it does not stop again a moment later.
     */
    static boolean quickStart(long bufferedMs, long gainedMs, long overMs, boolean rebuffering) {
        if (bufferedMs < (rebuffering ? QUICK_REBUF_MS : QUICK_MS)) return false;
        return gainedMs >= (rebuffering ? 3 : 2.5) * Math.max(1, overMs);
    }
    /** a film that stalled again and again on this line waits longer each time: 6 s, 10 s, 15 s (never more than the plan holds) */
    static int rebufAfter(int rebufMs, int stalls, int maxMs) {
        int ms = stalls <= 1 ? rebufMs : stalls == 2 ? 10000 : 15000;
        return Math.min(Math.max(rebufMs, ms), Math.max(rebufMs, maxMs / 2));
    }

    /** the network errors that a fresh read from the same place may cure (Media3 PlaybackException codes, passed in) */
    static boolean netRetry(int code, int[] netCodes) {
        if (netCodes == null) return false;
        for (int c : netCodes) if (c == code) return true;
        return false;
    }

    /** a player that played on without an error for this long gets its quiet network retries back (per drop, not per film) */
    static final long RETRY_RESET_MS = 60000;
    static int retriesAfter(int used, long errFreeMs) { return errFreeMs >= RETRY_RESET_MS ? 0 : used; }

    @Override public String toString() { return tier + " " + maxMs / 1000 + "s/" + bytes / MB + "MB"; }
}
