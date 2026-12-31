package io.github.bennymat93.telenova;

import static org.junit.Assert.*;

import org.junit.Test;

/** 11.14.11 (owner 23/12, stalls): the app player's forward buffer, sized from the free heap (BufferPlan). */
public class BufferPlanTest {
    private static final long MB = 1024L * 1024L;

    @Test public void roomyHeapKeepsMinutes() {
        BufferPlan p = BufferPlan.of(512 * MB, 40 * MB, false, false);   // largeHeap on a 4 GB TV box
        assertEquals("big", p.tier);
        assertEquals(236 * MB, p.bytes);                                  // half of the free 472 MB
        assertEquals(180000, p.maxMs);
        assertEquals(p.maxMs, p.minMs);                                   // one steady stream of reads
        assertEquals(2500, p.playMs);                                     // the start is not delayed
        assertEquals(6000, p.rebufMs);
    }
    @Test public void aFastLineStartsAtOnce() {
        assertTrue(BufferPlan.quickStart(900, 900, 200, false));          // 4.5 times faster than it plays
        assertFalse(BufferPlan.quickStart(900, 900, 600, false));         // 1.5 times: the full 2.5 s first
        assertFalse(BufferPlan.quickStart(500, 500, 10, false));          // too little for a picture that goes on
        assertFalse(BufferPlan.quickStart(900, 900, 200, true));          // after a stall more is needed
        assertTrue(BufferPlan.quickStart(2600, 2600, 700, true));
        assertTrue(BufferPlan.quickStart(900, 900, 0, false));
    }
    @Test public void stallsMakeTheNextWaitLonger() {
        assertEquals(6000, BufferPlan.rebufAfter(6000, 1, 180000));
        assertEquals(10000, BufferPlan.rebufAfter(6000, 2, 180000));
        assertEquals(15000, BufferPlan.rebufAfter(6000, 9, 180000));
        assertEquals(15000, BufferPlan.rebufAfter(5000, 9, 30000));
        assertEquals(5000, BufferPlan.rebufAfter(5000, 1, 60000));
    }
    @Test public void capAt320MB() {
        assertEquals(BufferPlan.MAX_BYTES, BufferPlan.of(2048 * MB, 10 * MB, false, false).bytes);
    }
    @Test public void standardHeapMid() {
        BufferPlan p = BufferPlan.of(256 * MB, 30 * MB, false, false);
        assertEquals("mid", p.tier);
        assertEquals(113 * MB, p.bytes);
        assertEquals(120000, p.maxMs);
    }
    @Test public void smallHeapIsNotStarved() {
        BufferPlan p = BufferPlan.of(128 * MB, 60 * MB, false, false);
        assertEquals("small", p.tier);
        assertEquals(34 * MB, p.bytes);
        assertEquals(60000, p.maxMs);
        assertEquals(5000, p.rebufMs);
        // nothing free at all: the floor, never zero
        assertEquals(BufferPlan.MIN_BYTES, BufferPlan.of(64 * MB, 80 * MB, false, false).bytes);
        assertEquals(BufferPlan.MIN_BYTES, BufferPlan.of(0, 0, false, false).bytes);
    }
    @Test public void lowRamDeviceCapped() {
        BufferPlan p = BufferPlan.of(512 * MB, 0, true, false);
        assertEquals("low", p.tier);
        assertEquals(BufferPlan.LOW_RAM_BYTES, p.bytes);
        assertEquals(50000, p.maxMs);
    }
    @Test public void liveStaysNearTheEdge() {
        BufferPlan p = BufferPlan.of(512 * MB, 0, false, true);
        assertEquals("live", p.tier);
        assertEquals(30000, p.maxMs);
        assertEquals(30000, p.minMs);
    }
    @Test public void media3Invariants() {
        // DefaultLoadControl.Builder asserts these; a wrong plan would crash the player at open()
        long[][] cases = {{0, 0}, {64, 80}, {128, 0}, {192, 30}, {256, 30}, {384, 50}, {512, 40}, {4096, 0}};
        for (long[] c : cases) for (int lr = 0; lr < 2; lr++) for (int lv = 0; lv < 2; lv++) {
            BufferPlan p = BufferPlan.of(c[0] * MB, c[1] * MB, lr == 1, lv == 1);
            assertTrue(p.toString(), p.playMs >= 0 && p.playMs <= p.minMs);
            assertTrue(p.toString(), p.rebufMs >= 0 && p.rebufMs <= p.minMs);
            assertTrue(p.toString(), p.minMs <= p.maxMs);
            assertTrue(p.toString(), p.bytes >= BufferPlan.MIN_BYTES && p.bytes <= BufferPlan.MAX_BYTES);
        }
    }
    @Test public void retriesPerDrop() {
        assertEquals(2, BufferPlan.retriesAfter(2, 5000));
        assertEquals(0, BufferPlan.retriesAfter(3, BufferPlan.RETRY_RESET_MS));
        assertEquals(0, BufferPlan.retriesAfter(3, Long.MAX_VALUE));
        int[] codes = {2001, 2002, 2000};
        assertTrue(BufferPlan.netRetry(2000, codes));
        assertFalse(BufferPlan.netRetry(2004, codes));
        assertFalse(BufferPlan.netRetry(2001, null));
    }
    @Test public void diagnosticsText() {
        assertEquals("mid 120s/113MB", BufferPlan.of(256 * MB, 30 * MB, false, false).toString());
    }
}
