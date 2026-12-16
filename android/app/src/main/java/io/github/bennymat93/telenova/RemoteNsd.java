package io.github.bennymat93.telenova;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;

/**
 * 11.5 phone remote: "_telenova._tcp" on the local network (DNS-SD / Bonjour), so a phone finds the TV without the
 * QR. The TV registers while the remote server runs; the phone (RemoteControllerActivity) browses and resolves.
 * Only the device name and port are published, never a pairing code.
 */
final class RemoteNsd {
    static final String TYPE = "_telenova._tcp.";

    interface Found { void found(String name, String host, int port); void lost(String name); }

    private final Context ctx;
    private NsdManager.RegistrationListener reg;
    private NsdManager.DiscoveryListener disc;
    private WifiManager.MulticastLock mlock;

    RemoteNsd(Context c) { ctx = c.getApplicationContext(); }

    private NsdManager nsd() { return (NsdManager) ctx.getSystemService(Context.NSD_SERVICE); }

    void register(String name, int port) {
        unregister();
        try {
            NsdServiceInfo s = new NsdServiceInfo();
            s.setServiceName(name);
            s.setServiceType(TYPE);
            s.setPort(port);
            reg = new NsdManager.RegistrationListener() {
                @Override public void onRegistrationFailed(NsdServiceInfo i, int e) { }
                @Override public void onUnregistrationFailed(NsdServiceInfo i, int e) { }
                @Override public void onServiceRegistered(NsdServiceInfo i) { }
                @Override public void onServiceUnregistered(NsdServiceInfo i) { }
            };
            nsd().registerService(s, NsdManager.PROTOCOL_DNS_SD, reg);
        } catch (Throwable t) { reg = null; }
    }

    void unregister() {
        if (reg != null) { try { nsd().unregisterService(reg); } catch (Throwable t) { /* not registered */ } reg = null; }
    }

    void discover(final Found f) {
        stopDiscovery();
        try {
            WifiManager w = (WifiManager) ctx.getSystemService(Context.WIFI_SERVICE);
            if (w != null) { mlock = w.createMulticastLock("tn-remote"); mlock.setReferenceCounted(false); mlock.acquire(); }
        } catch (Throwable t) { mlock = null; }
        final NsdManager m = nsd();
        disc = new NsdManager.DiscoveryListener() {
            @Override public void onStartDiscoveryFailed(String t, int e) { }
            @Override public void onStopDiscoveryFailed(String t, int e) { }
            @Override public void onDiscoveryStarted(String t) { }
            @Override public void onDiscoveryStopped(String t) { }
            @Override public void onServiceLost(NsdServiceInfo s) { f.lost(s.getServiceName()); }
            @Override public void onServiceFound(NsdServiceInfo s) {
                try {
                    m.resolveService(s, new NsdManager.ResolveListener() {
                        @Override public void onResolveFailed(NsdServiceInfo i, int e) { }
                        @Override public void onServiceResolved(NsdServiceInfo i) {
                            if (i.getHost() != null && RemoteServer.allowedSource(i.getHost()))
                                f.found(i.getServiceName(), i.getHost().getHostAddress(), i.getPort());
                        }
                    });
                } catch (Throwable t) { /* a resolve already runs (old Android: one at a time) */ }
            }
        };
        try { m.discoverServices(TYPE, NsdManager.PROTOCOL_DNS_SD, disc); } catch (Throwable t) { disc = null; }
    }

    void stopDiscovery() {
        if (disc != null) { try { nsd().stopServiceDiscovery(disc); } catch (Throwable t) { /* stopped */ } disc = null; }
        if (mlock != null) { try { mlock.release(); } catch (Throwable t) { /* released */ } mlock = null; }
    }
}
