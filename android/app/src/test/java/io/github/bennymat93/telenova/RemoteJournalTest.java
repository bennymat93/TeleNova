package io.github.bennymat93.telenova;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.util.Collections;
import java.util.List;

/** 11.4.4: the persistent remote journal (ring of 500, survives a restart, rotation) and its warnings. */
public class RemoteJournalTest {
    @Rule public TemporaryFolder tmp = new TemporaryFolder();

    private static RemoteJournal.Key key(long t, int code, int dev, boolean soft, String stage, String route) {
        RemoteJournal.Key k = new RemoteJournal.Key();
        k.t = t; k.eventTime = t; k.code = code; k.name = "KEYCODE_" + code; k.dev = dev; k.softKb = soft; k.virtual = dev <= 0;
        k.stage = stage; k.route = route; k.player = "page"; k.answer = Boolean.TRUE;
        return k;
    }

    @Test
    public void digitsAndLettersAreNotKept() {   // 11.12.0: a PIN typed on the remote's digit keys
        for (int code : new int[]{7, 12, 16, 29, 54, 144, 153}) {
            RemoteJournal.Key k = key(5, code, 7, false, "preIme", "pageFirst");
            k.scan = 33;
            String s = RemoteJournal.keyJson(k);
            assertTrue(s, s.contains("\"code\":0") && s.contains("\"name\":\"char\"") && s.contains("\"scan\":0") && !s.contains("KEYCODE_"));
        }
        assertTrue(RemoteJournal.keyJson(key(5, 20, 7, false, "preIme", "pageFirst")).contains("\"code\":20"));
    }

    @Test public void ringSurvivesRestartAndRotates() throws Exception {
        File dir = tmp.newFolder("rl");
        RemoteJournal j = new RemoteJournal(dir, Runnable::run);
        for (int i = 0; i < 1200; i++) j.add("{\"i\":" + i + "}");
        assertEquals(RemoteJournal.MAX, j.size());
        assertTrue(new File(dir, "journal.1.jsonl").isFile());
        RemoteJournal again = new RemoteJournal(dir, Runnable::run);
        List<String> l = again.lines();
        assertEquals(RemoteJournal.MAX, l.size());
        assertEquals("{\"i\":1199}", l.get(l.size() - 1));
        assertEquals("{\"i\":700}", l.get(0));
        again.clear();
        assertEquals(0, new RemoteJournal(dir, Runnable::run).size());
    }

    @Test public void keyEntryIsJson() {
        RemoteJournal j = new RemoteJournal(null, Runnable::run);
        RemoteJournal.Key k = key(5, 20, 7, false, "preIme", "pageFirst");
        k.devName = "Remote \"X\"\n"; k.source = 0x301;
        j.key(k);
        String s = j.lines().get(0);
        assertTrue(s, s.contains("\"code\":20") && s.contains("\"route\":\"pageFirst\"") && s.contains("\"source\":\"0x301\"")
                && s.contains("Remote \\\"X\\\"\\u000a") && s.contains("\"answer\":true"));
        assertTrue(j.json().startsWith("[{") && j.json().endsWith("}]"));
    }

    @Test public void softKeyboardOnlyWarns() {
        RemoteJournal j = new RemoteJournal(null, Runnable::run);
        int warns = 0;
        for (int i = 0; i < 14; i++) warns += j.key(key(1000 + i * 10, 20, -1, true, "preIme", "pageFirst")).size();
        assertEquals(1, warns);
        assertTrue(j.json().contains("\"code\":\"soft_only\""));
        RemoteJournal h = new RemoteJournal(null, Runnable::run);
        for (int i = 0; i < 14; i++) h.key(key(1000 + i * 10, 20, i == 3 ? 9 : -1, i != 3, "preIme", "pageFirst"));
        assertFalse(h.json().contains("soft_only"));
    }

    @Test public void silentPhysicalDeviceWarns() {
        RemoteJournal j = new RemoteJournal(null, Runnable::run);
        j.session(1, "resume", "{\"sdk\":30}", Collections.singletonList(new int[]{12}), Collections.singletonList("BT Remote"));
        for (int i = 0; i < 9; i++) j.key(key(100 + i * 10, 21, -1, false, "preIme", "pageFirst"));
        String s = j.json();
        assertTrue(s, s.contains("silent_dev_12") && s.contains("BT Remote") && s.contains("\"type\":\"session\""));
        RemoteJournal ok = new RemoteJournal(null, Runnable::run);
        ok.session(1, "resume", "{}", Collections.singletonList(new int[]{12}), Collections.singletonList("BT Remote"));
        ok.key(key(50, 21, 12, false, "preIme", "pageFirst"));
        for (int i = 0; i < 9; i++) ok.key(key(100 + i * 10, 21, -1, false, "preIme", "pageFirst"));
        assertFalse(ok.json().contains("silent_dev"));
    }

    @Test public void imeConsumedKeysWarn() {
        RemoteJournal j = new RemoteJournal(null, Runnable::run);
        // reached the activity after toIme: not eaten
        j.key(key(10, 20, 5, false, "preIme", "toIme"));
        j.key(key(10, 20, 5, false, "activity", "activity"));
        assertFalse(j.json().contains("ime-consumed"));
        for (int i = 0; i < 4; i++) j.key(key(100 + i, 19, 5, false, "preIme", "toIme"));
        String s = j.json();
        assertTrue(s, s.contains("\"type\":\"ime-consumed\"") && s.contains("\"code\":\"ime_ate\""));
    }
}
