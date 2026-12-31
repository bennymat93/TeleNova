package io.github.bennymat93.telenova;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.util.List;

/** 12.0: the new-episode reminders (Reminders) and the titles outside the app (Shelf): the plain rules. */
public class RemindersTest {
    private static final long NOW = 1_800_000_000_000L, H = 3600_000L;

    private static String one(String id, long at, String hash) {
        return "{\"id\":\"" + id + "\",\"title\":\"T\",\"body\":\"B\",\"at\":" + at + ",\"hash\":\"" + hash + "\"}";
    }

    @Test public void onlyWholeItemsAndTitlePages() {
        List<Reminders.Item> l = Reminders.parse("[" + one("ep-1-2-3", NOW, "#/title/tv/1") + "," + one("ep-2", NOW, "https://x.example/") + ","
                + one("bad id", NOW, "#/title/tv/1") + "," + one("ep-3", 0, "#/title/tv/1") + ",7,null]");
        assertEquals(1, l.size());
        assertEquals("ep-1-2-3", l.get(0).id);
        assertTrue(Reminders.parse("nonsense").isEmpty() && Reminders.parse(null).isEmpty() && Reminders.parse("null").isEmpty());
        assertFalse(Reminders.okHash("#/title/tv/1/../../settings"));
    }

    @Test public void dueLateAndNext() {
        List<Reminders.Item> l = Reminders.parse("[" + one("a", NOW - H, "#/title/tv/1") + "," + one("b", NOW + 2 * H, "#/title/tv/2") + ","
                + one("c", NOW + H, "#/title/tv/3") + "," + one("d", NOW - 40 * H, "#/title/tv/4") + "]");
        assertEquals(1, Reminders.due(l, NOW).size());
        assertEquals("a", Reminders.due(l, NOW).get(0).id);
        assertEquals(NOW + H, Reminders.next(l, NOW));
        assertEquals(0, Reminders.next(l, NOW + 9 * H));
        List<Reminders.Item> kept = Reminders.parse(Reminders.write(l, NOW));
        assertEquals(2, kept.size());                                   // what was shown is not shown again after a restart
        assertEquals("B", kept.get(0).body);
    }

    @Test public void shelfItems() throws Exception {
        JSONArray a = new JSONArray()
                .put(new JSONObject().put("id", "tv:5").put("type", "tv").put("title", "S").put("s", 2).put("e", 4).put("t", 100).put("d", 3000).put("hash", "#/title/tv/5").put("poster", "https://image.tmdb.org/t/p/w342/a.jpg"))
                .put(new JSONObject().put("id", "movie:6").put("type", "movie").put("title", "M").put("hash", "#/title/movie/6").put("poster", "http://10.0.0.1/a.jpg"))
                .put(new JSONObject().put("id", "x").put("title", "M").put("hash", "#/title/movie/6"));
        List<Shelf.Item> l = Shelf.parse(a);
        assertEquals(2, l.size());
        assertEquals("2.4.100", Shelf.mark(l.get(0)));
        assertEquals("", l.get(1).poster);
        assertTrue(Shelf.parse(null).isEmpty());
    }

    @Test public void aRowTheViewerRemovedStaysAwayUntilWatchedAgain() {
        assertEquals(Shelf.KEEP, Shelf.decide(false, "1.1.50", "1.1.50"));
        assertEquals(Shelf.RENEW, Shelf.decide(false, "1.1.50", "1.1.90"));
        assertEquals(Shelf.UPDATE, Shelf.decide(true, "1.1.50", "1.2.10"));
        assertEquals(Shelf.KEEP, Shelf.decide(true, "1.1.50", "1.1.50"));
    }
}
