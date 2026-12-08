package io.github.bennymat93.telenova;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.widget.ArrayAdapter;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

/**
 * V10: window.TNNativeHR for web/sleep.js (contract src/qa/web/sleep/ANDROID.md): a standard BLE heart-rate band
 * (service 0x180D). Scan with a filter, a picker (name + signal), notifications on 0x2A37, battery 0x2A19 every 10
 * minutes, reconnect 2 s x tries (at most 6). Permissions are asked only when the page calls start() ("Connect").
 * Heart-rate values go to the page only: never logged, never sent anywhere by the app.
 */
@SuppressLint("MissingPermission")
final class HeartRate {
    static final int REQ_PERM = 31;
    private static final UUID HR_SVC = uuid(0x180D), HR_MEAS = uuid(0x2A37), BAT_SVC = uuid(0x180F), BAT_LVL = uuid(0x2A19),
            CCC = uuid(0x2902);

    interface Page { void js(String code); }

    private final Activity a;
    private final Page page;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private BluetoothGatt gatt;
    private BluetoothDevice dev;
    private ScanCallback scanCb;
    private AlertDialog picker;
    private boolean started, stopped = true, waitingPerm;
    private int tries, battery = -1;

    HeartRate(Activity a, Page page) { this.a = a; this.page = page; }

    static boolean available(Context c) {
        if (!c.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) return false;
        BluetoothManager m = (BluetoothManager) c.getSystemService(Context.BLUETOOTH_SERVICE);
        return m != null && m.getAdapter() != null;
    }

    private static UUID uuid(int short16) { return UUID.fromString(String.format("%08x-0000-1000-8000-00805f9b34fb", short16)); }

    private String[] perms() {
        return Build.VERSION.SDK_INT >= 31 ? new String[]{Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT}
                : new String[]{Manifest.permission.ACCESS_FINE_LOCATION};
    }

    private boolean granted() {
        if (Build.VERSION.SDK_INT < 23) return true;
        for (String p : perms()) if (a.checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) return false;
        return true;
    }

    /** the page's start(): permissions, then scan + picker */
    void start() {
        stop();
        stopped = false; started = false; tries = 0; battery = -1;
        if (!granted()) { waitingPerm = true; a.requestPermissions(perms(), REQ_PERM); return; }
        scan();
    }

    void onPermissions(boolean ok) {
        if (!waitingPerm) return;
        waitingPerm = false;
        if (ok && granted()) scan(); else fail("denied");
    }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) a.getSystemService(Context.BLUETOOTH_SERVICE);
        return m == null ? null : m.getAdapter();
    }

    private void scan() {
        BluetoothAdapter ad = adapter();
        if (ad == null) { fail("no_ble"); return; }
        if (!ad.isEnabled()) { fail("bt_off"); return; }
        final BluetoothLeScanner sc = ad.getBluetoothLeScanner();
        if (sc == null) { fail("bt_off"); return; }
        final List<BluetoothDevice> found = new ArrayList<>();
        final ArrayAdapter<String> names = new ArrayAdapter<>(a, android.R.layout.simple_list_item_1, new ArrayList<>());
        scanCb = new ScanCallback() {
            @Override public void onScanResult(int type, ScanResult r) {
                BluetoothDevice d = r.getDevice();
                if (d == null || found.contains(d)) return;
                found.add(d);
                String n = d.getName();
                names.add((n == null || n.isEmpty() ? d.getAddress() : n) + "  (" + r.getRssi() + " dBm)");
            }
            @Override public void onScanFailed(int code) { ui.post(() -> { closePicker(); fail("scan"); }); }
        };
        ScanFilter f = new ScanFilter.Builder().setServiceUuid(new ParcelUuid(HR_SVC)).build();
        try { sc.startScan(Collections.singletonList(f), new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), scanCb); }
        catch (Exception e) { fail("scan"); return; }
        picker = new AlertDialog.Builder(a).setTitle(R.string.hr_pick)
                .setAdapter(names, (d, which) -> { stopScan(); if (which < found.size()) connect(found.get(which)); })
                .setNegativeButton(R.string.cancel, (d, w) -> { stopScan(); fail("cancel"); })
                .setOnCancelListener(d -> { stopScan(); fail("cancel"); })
                .show();
        ui.postDelayed(this::stopScan, 30000);
    }

    private void stopScan() {
        BluetoothAdapter ad = adapter();
        if (scanCb != null && ad != null && ad.getBluetoothLeScanner() != null) { try { ad.getBluetoothLeScanner().stopScan(scanCb); } catch (Exception e) { /* off */ } }
        scanCb = null;
    }

    private void closePicker() { if (picker != null) { try { picker.dismiss(); } catch (Exception e) { /* gone */ } picker = null; } }

    private void connect(BluetoothDevice d) {
        dev = d;
        if (gatt != null) { try { gatt.close(); } catch (Exception e) { /* closed */ } gatt = null; }
        gatt = Build.VERSION.SDK_INT >= 23 ? d.connectGatt(a, false, cb, BluetoothDevice.TRANSPORT_LE) : d.connectGatt(a, false, cb);
    }

    private final BluetoothGattCallback cb = new BluetoothGattCallback() {
        @Override public void onConnectionStateChange(BluetoothGatt g, int status, int state) {
            if (state == BluetoothProfile.STATE_CONNECTED) { tries = 0; g.discoverServices(); return; }
            if (state != BluetoothProfile.STATE_DISCONNECTED) return;
            ui.post(() -> {
                page.js("window.__tnhrs&&__tnhrs({\"connected\":false})");
                if (stopped || dev == null) return;
                if (!started || ++tries > 6) { if (!started) fail("connect"); return; }
                ui.postDelayed(() -> { if (!stopped && dev != null) connect(dev); }, 2000L * tries);
            });
        }

        @Override public void onServicesDiscovered(BluetoothGatt g, int status) {
            BluetoothGattService s = g.getService(HR_SVC);
            BluetoothGattCharacteristic c = s == null ? null : s.getCharacteristic(HR_MEAS);
            if (c == null) { ui.post(() -> fail("no_hr")); g.disconnect(); return; }
            g.setCharacteristicNotification(c, true);
            BluetoothGattDescriptor d = c.getDescriptor(CCC);
            if (d != null) writeCcc(g, d);
            ui.post(() -> {
                page.js("window.__tnhrs&&__tnhrs({\"connected\":true})");
                if (!started) {
                    started = true;
                    String n = dev.getName();
                    page.js("window.__tnhrStart&&__tnhrStart(true,"
                            + "{\"name\":" + DeviceProfile.q(n == null || n.isEmpty() ? "HR sensor" : n) + ",\"id\":" + DeviceProfile.q(dev.getAddress()) + "})");
                }
                ui.removeCallbacks(readBattery);
                ui.postDelayed(readBattery, 3000);
            });
        }

        @SuppressWarnings("deprecation")
        @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c) {
            if (Build.VERSION.SDK_INT < 33) sample(c.getUuid(), c.getValue());
        }

        @Override public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] v) { sample(c.getUuid(), v); }

        @SuppressWarnings("deprecation")
        @Override public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic c, int status) {
            if (Build.VERSION.SDK_INT < 33 && status == BluetoothGatt.GATT_SUCCESS) batteryValue(c.getUuid(), c.getValue());
        }

        @Override public void onCharacteristicRead(BluetoothGatt g, BluetoothGattCharacteristic c, byte[] v, int status) {
            if (status == BluetoothGatt.GATT_SUCCESS) batteryValue(c.getUuid(), v);
        }
    };

    @SuppressWarnings("deprecation")
    private static void writeCcc(BluetoothGatt g, BluetoothGattDescriptor d) {
        if (Build.VERSION.SDK_INT >= 33) g.writeDescriptor(d, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
        else { d.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE); g.writeDescriptor(d); }
    }

    private void batteryValue(UUID u, byte[] v) { if (BAT_LVL.equals(u) && v != null && v.length > 0) battery = v[0] & 0xff; }

    private void sample(UUID u, byte[] v) {
        if (!HR_MEAS.equals(u)) return;
        final String j = HrParse.json(v, battery);
        if (j != null) ui.post(() -> { if (!stopped) page.js("window.__tnhr&&__tnhr(" + j + ")"); });
    }

    private final Runnable readBattery = new Runnable() {
        @Override public void run() {
            if (stopped || gatt == null) return;
            BluetoothGattService s = gatt.getService(BAT_SVC);
            BluetoothGattCharacteristic c = s == null ? null : s.getCharacteristic(BAT_LVL);
            if (c != null) { try { gatt.readCharacteristic(c); } catch (Exception e) { /* busy */ } }
            ui.postDelayed(this, 10 * 60 * 1000L);
        }
    };

    private void fail(String why) {
        stopped = true;
        page.js("window.__tnhrStart&&__tnhrStart(false,{\"error\":" + DeviceProfile.q(why) + "})");
    }

    void stop() {
        stopped = true;
        waitingPerm = false;
        ui.removeCallbacksAndMessages(null);
        stopScan();
        closePicker();
        if (gatt != null) { try { gatt.disconnect(); gatt.close(); } catch (Exception e) { /* gone */ } gatt = null; }
        dev = null;
    }
}
