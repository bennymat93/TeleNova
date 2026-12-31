package io.github.bennymat93.telenova;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.net.InetAddress;
import org.junit.Test;

/** What a plugin may never reach: this device and the home network (web/nuvio.js isPrivate is the page's twin). */
public class AddonFetchTest {
    @Test public void names() {
        for (String h : new String[]{"localhost", "nas", "nas.local", "pc.tail1.ts.net", "router.lan", "a.localhost", "[::1]", "::1", "", "x.internal.", "helper.telenova.invalid"})
            assertFalse(h, AddonFetch.publicName(h));
        for (String h : new String[]{"example.org", "cdn1.site.io", "8.8.8.8", "mylocal.com", "ts.network"}) assertTrue(h, AddonFetch.publicName(h));
    }

    @Test public void addresses() throws Exception {
        for (String a : new String[]{"127.0.0.1", "10.0.0.1", "172.16.0.1", "172.31.255.1", "192.168.1.1", "169.254.169.254", "100.100.1.1", "0.0.0.0", "224.0.0.1",
                "255.255.255.255", "::1", "fe80::1", "fd00::1", "::ffff:192.168.1.1", "64:ff9b::a00:1"})
            assertFalse(a, AddonFetch.publicIp(InetAddress.getByName(a).getAddress()));
        for (String a : new String[]{"8.8.8.8", "172.15.0.1", "172.32.0.1", "192.167.1.1", "100.63.0.1", "2606:4700::1111"})
            assertTrue(a, AddonFetch.publicIp(InetAddress.getByName(a).getAddress()));
    }
}
