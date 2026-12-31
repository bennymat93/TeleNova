package io.github.bennymat93.telenova;

import android.os.SystemClock;
import androidx.media3.common.C;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.upstream.DefaultAllocator;

/** 12.0: Media3's load control with BufferPlan's own rule for when the picture may start: at once on a line much faster
 *  than the film, and after a longer wait each time a film keeps stalling. */
final class StartControl extends DefaultLoadControl {
    private final BufferPlan plan;
    private long fromMs = -1, fromBuf, lastBuf, lastStall = C.TIME_UNSET;
    private int stalls;

    StartControl(BufferPlan plan) {
        super(new DefaultAllocator(true, C.DEFAULT_BUFFER_SEGMENT_SIZE), plan.minMs, plan.maxMs, plan.playMs, plan.rebufMs,
                plan.bytes, false, 0, false);
        this.plan = plan;
    }

    int stalls() { return stalls; }

    /** where the filling of an empty buffer began (a start, a jump, a stall) */
    private void note(long buf) {
        if (fromMs < 0 || buf < lastBuf - 500 || lastBuf < 100) { fromMs = SystemClock.elapsedRealtime(); fromBuf = buf; }
        lastBuf = buf;
    }

    @Override public boolean shouldContinueLoading(Parameters p) {
        note(p.bufferedDurationUs / 1000);
        return super.shouldContinueLoading(p);
    }

    @Override public boolean shouldStartPlayback(Parameters p) {
        long buf = (long) (p.bufferedDurationUs / 1000 / Math.max(0.25f, p.playbackSpeed));
        if (p.rebuffering && p.lastRebufferRealtimeMs != lastStall) {
            if (lastStall != C.TIME_UNSET && p.lastRebufferRealtimeMs - lastStall > 600000) stalls = 0;
            lastStall = p.lastRebufferRealtimeMs;
            stalls++;
        }
        boolean ok = super.shouldStartPlayback(p);
        if (plan.live() || fromMs < 0) return ok;
        if (BufferPlan.quickStart(buf, buf - fromBuf, SystemClock.elapsedRealtime() - fromMs, p.rebuffering)) return true;
        // (super says yes too when the memory of the plan is full: then there is nothing more to wait for)
        if (ok && p.rebuffering && getAllocator().getTotalBytesAllocated() < plan.bytes) return buf >= BufferPlan.rebufAfter(plan.rebufMs, stalls, plan.maxMs);
        return ok;
    }
}
