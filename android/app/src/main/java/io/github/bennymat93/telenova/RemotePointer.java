package io.github.bennymat93.telenova;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;

/**
 * 11.5 phone remote: the laptop-style touchpad of the phone becomes a real mouse on the TV (docs/PHONE_REMOTE.md 1.10).
 * Keeps the cursor position, draws the cursor in an overlay View above everything (WebView, native player), and injects
 * mouse MotionEvents (SOURCE_MOUSE / TOOL_TYPE_MOUSE) into the activity's root view, which hands them to the view under
 * the cursor: hover effects, clicks, right click (BUTTON_SECONDARY = context menu), drag and wheel scrolling all work
 * in the page and in the native player, with no accessibility permission. Every call must be on the UI thread.
 */
final class RemotePointer {
    interface Moved { void cursor(float nx, float ny, boolean visible); }

    private static final long HIDE_MS = 5000;
    private static final float PX_PER_LINE = 64f;

    private final ViewGroup root;
    private final Cursor cursor;
    private final Moved moved;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private float x = -1, y = -1;
    private boolean down;
    private long downAt;
    private long lastReport;
    private final Runnable hide = () -> { RemotePointer.this.cursor.setVisibility(View.GONE); report(false); };

    RemotePointer(ViewGroup root, Moved moved) {
        this.root = root;
        this.moved = moved;
        cursor = new Cursor(root.getContext());
        cursor.setVisibility(View.GONE);
        root.addView(cursor, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    void release() {
        ui.removeCallbacks(hide);
        if (down) inject(MotionEvent.ACTION_UP, MotionEvent.BUTTON_PRIMARY, false);
        root.removeView(cursor);
    }

    /** Relative move in phone pixels (sensitivity / acceleration already applied on the phone), scaled to the TV. */
    void move(float dx, float dy) {
        ensure();
        float k = root.getResources().getDisplayMetrics().density;      // TV dp ~ phone px feels the same on any screen
        place(x + dx * k, y + dy * k);
    }

    /** Absolute, 0..1 of the screen (a tap on the live view). */
    void moveAbs(float nx, float ny) {
        ensure();
        place(nx * root.getWidth(), ny * root.getHeight());
    }

    void click(String b, int n) {
        ensure();
        int button = "right".equals(b) ? MotionEvent.BUTTON_SECONDARY : "middle".equals(b) ? MotionEvent.BUTTON_TERTIARY : MotionEvent.BUTTON_PRIMARY;
        for (int i = 0; i < Math.max(1, Math.min(3, n)); i++) {
            inject(MotionEvent.ACTION_DOWN, button, true);
            inject(MotionEvent.ACTION_UP, button, true);
        }
    }

    /** Drag: down ... moves ... up. */
    void button(String act) {
        ensure();
        if ("down".equals(act) && !down) { down = true; downAt = SystemClock.uptimeMillis(); inject(MotionEvent.ACTION_DOWN, MotionEvent.BUTTON_PRIMARY, false); }
        else if ("up".equals(act) && down) { inject(MotionEvent.ACTION_UP, MotionEvent.BUTTON_PRIMARY, false); down = false; }
    }

    /** Wheel: dy > 0 = content moves up (finger up), like a laptop touchpad with natural scrolling done on the phone. */
    void scroll(float dx, float dy, boolean lines) {
        ensure();
        float v = lines ? -dy : -dy / PX_PER_LINE, h = lines ? dx : dx / PX_PER_LINE;
        MotionEvent.PointerCoords c = new MotionEvent.PointerCoords();
        c.x = x; c.y = y;
        c.setAxisValue(MotionEvent.AXIS_VSCROLL, v);
        c.setAxisValue(MotionEvent.AXIS_HSCROLL, h);
        long t = SystemClock.uptimeMillis();
        MotionEvent s = MotionEvent.obtain(t, t, MotionEvent.ACTION_SCROLL, 1, props(), new MotionEvent.PointerCoords[]{c}, 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_MOUSE, 0);
        root.dispatchGenericMotionEvent(s);
        s.recycle();
    }

    private void ensure() {
        if (x < 0 || y < 0) { x = root.getWidth() / 2f; y = root.getHeight() / 2f; }
    }

    private void place(float nx, float ny) {
        x = Math.max(0, Math.min(root.getWidth() - 1, nx));
        y = Math.max(0, Math.min(root.getHeight() - 1, ny));
        cursor.at(x, y);
        cursor.setVisibility(View.VISIBLE);
        if (root.indexOfChild(cursor) != root.getChildCount() - 1) cursor.bringToFront();   // a view added later (player) stays under it
        ui.removeCallbacks(hide);
        ui.postDelayed(hide, HIDE_MS);
        long t = SystemClock.uptimeMillis();
        if (down) inject(MotionEvent.ACTION_MOVE, MotionEvent.BUTTON_PRIMARY, false);
        else {
            MotionEvent e = event(MotionEvent.ACTION_HOVER_MOVE, 0, t);
            root.dispatchGenericMotionEvent(e);
            e.recycle();
        }
        if (t - lastReport >= 33) report(true);                     // the phone's live view draws the cursor, <= 30 Hz
    }

    private void report(boolean visible) {
        lastReport = SystemClock.uptimeMillis();
        int w = root.getWidth(), h = root.getHeight();
        if (moved != null && w > 0 && h > 0) moved.cursor(x / w, y / h, visible);
    }

    private void inject(int action, int button, boolean tap) {
        long t = SystemClock.uptimeMillis();
        if (action == MotionEvent.ACTION_DOWN && tap) downAt = t;
        cursor.at(x, y);
        cursor.setVisibility(View.VISIBLE);
        ui.removeCallbacks(hide);
        ui.postDelayed(hide, HIDE_MS);
        MotionEvent e = MotionEvent.obtain(downAt, t, action, 1, props(), coords(), 0,
                action == MotionEvent.ACTION_UP ? 0 : button, 1f, 1f, 0, 0, InputDevice.SOURCE_MOUSE, 0);
        root.dispatchTouchEvent(e);
        e.recycle();
        if (button == MotionEvent.BUTTON_SECONDARY && action == MotionEvent.ACTION_DOWN && android.os.Build.VERSION.SDK_INT >= 23) {
            MotionEvent p = MotionEvent.obtain(downAt, t, MotionEvent.ACTION_BUTTON_PRESS, 1, props(), coords(), 0, button, 1f, 1f, 0, 0, InputDevice.SOURCE_MOUSE, 0);
            setActionButton(p, button);
            root.dispatchGenericMotionEvent(p);
            p.recycle();
        }
    }

    private static void setActionButton(MotionEvent e, int b) {
        try { MotionEvent.class.getMethod("setActionButton", int.class).invoke(e, b); } catch (Throwable t) { /* hidden API: the down event alone */ }
    }

    private MotionEvent event(int action, int button, long t) {
        return MotionEvent.obtain(t, t, action, 1, props(), coords(), 0, button, 1f, 1f, 0, 0, InputDevice.SOURCE_MOUSE, 0);
    }

    private static MotionEvent.PointerProperties[] props() {
        MotionEvent.PointerProperties p = new MotionEvent.PointerProperties();
        p.id = 0;
        p.toolType = MotionEvent.TOOL_TYPE_MOUSE;
        return new MotionEvent.PointerProperties[]{p};
    }

    private MotionEvent.PointerCoords[] coords() {
        MotionEvent.PointerCoords c = new MotionEvent.PointerCoords();
        c.x = x; c.y = y; c.pressure = 1f; c.size = 1f;
        return new MotionEvent.PointerCoords[]{c};
    }

    /** The cursor: a white arrow with a dark edge, drawn (no bitmap), never takes touches or focus. */
    static final class Cursor extends View {
        private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), edge = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path arrow = new Path();
        private float cx, cy;
        Cursor(Context c) {
            super(c);
            setClickable(false);
            setFocusable(false);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            float d = c.getResources().getDisplayMetrics().density, s = d;
            fill.setColor(0xFFFFFFFF);
            edge.setColor(0xE0000000);
            edge.setStyle(Paint.Style.STROKE);
            edge.setStrokeWidth(1.6f * d);
            arrow.moveTo(0, 0); arrow.lineTo(0, 17 * s); arrow.lineTo(4.5f * s, 13 * s); arrow.lineTo(8 * s, 20.5f * s);
            arrow.lineTo(11 * s, 19 * s); arrow.lineTo(7.5f * s, 12 * s); arrow.lineTo(13 * s, 12 * s); arrow.close();
            setLayerType(LAYER_TYPE_HARDWARE, null);
        }
        void at(float x, float y) { cx = x; cy = y; invalidate(); }
        @Override public boolean onTouchEvent(android.view.MotionEvent e) { return false; }
        @Override public boolean dispatchGenericMotionEvent(MotionEvent e) { return false; }
        @Override protected void onDraw(Canvas c) {
            c.save();
            c.translate(cx, cy);
            c.drawPath(arrow, fill);
            c.drawPath(arrow, edge);
            c.restore();
        }
    }
}
