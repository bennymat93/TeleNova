package io.github.bennymat93.telenova;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** apk/version.json -> "is it newer, and is the file name / hash safe to download" (Updater.parse). */
public class UpdaterTest {
    static final String SHA = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    private static String json(long code, String file, String sha) {
        return "{\"versionName\":\"10.0.2\",\"versionCode\":" + code + ",\"webVersion\":\"10.0.2\",\"file\":\"" + file + "\",\"sha256\":\"" + sha + "\"}";
    }

    @Test public void newerWhenTheCodeIsHigher() {
        Updater.Info i = Updater.parse(json(100002, "BN-Stream-10.0.2.apk", SHA), 100001);
        assertTrue(i.newer);
        assertEquals("10.0.2", i.name);
        assertEquals("BN-Stream-10.0.2.apk", i.file);
        assertEquals(SHA, i.sha);
        assertEquals(100002L, i.code);            // 11.14.x: sent to the Worker (?v=) so the file matches this sha256
    }

    @Test public void notNewerWhenEqualOrLower() {
        assertFalse(Updater.parse(json(100001, "a.apk", SHA), 100001).newer);
        assertFalse(Updater.parse(json(90000, "a.apk", SHA), 100001).newer);
    }

    @Test public void unsafeFileOrHashIsNeverOffered() {
        assertFalse(Updater.parse(json(200000, "../evil.apk", SHA), 1).newer);
        assertFalse(Updater.parse(json(200000, "a/b.apk", SHA), 1).newer);
        assertFalse(Updater.parse(json(200000, "evil.sh", SHA), 1).newer);
        assertFalse(Updater.parse(json(200000, "a.apk", "xyz"), 1).newer);
        assertFalse(Updater.parse(json(200000, "a.apk", SHA.toUpperCase().substring(0, 63)), 1).newer);
        assertTrue(Updater.parse(json(200000, "a.apk", SHA.toUpperCase()), 1).newer);          // upper-case hex is the same hash
    }

    @Test public void brokenJsonIsNotNewer() {
        assertFalse(Updater.parse("", 1).newer);
        assertFalse(Updater.parse("<html>", 1).newer);
        assertFalse(Updater.parse("{}", 1).newer);
    }
}
