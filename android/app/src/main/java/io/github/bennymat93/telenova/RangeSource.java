package io.github.bennymat93.telenova;

import android.net.Uri;
import androidx.media3.common.C;
import androidx.media3.common.PlaybackException;
import androidx.media3.datasource.BaseDataSource;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSourceException;
import androidx.media3.datasource.DataSpec;
import androidx.media3.datasource.HttpDataSource;
import java.io.IOException;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** 12.0: RangeReader as a Media3 data source: a film that is one file (MP4, MKV ...) read over HTTP. */
final class RangeSource extends BaseDataSource {
    static final class Factory implements DataSource.Factory {
        private final Map<String, String> headers;
        Factory(Map<String, String> headers, String userAgent) {
            this.headers = new HashMap<>(headers);
            if (userAgent != null) this.headers.put("User-Agent", userAgent);
        }
        @Override public DataSource createDataSource() { return new RangeSource(headers); }
    }

    /** the size of the file read last (the player works out the film's rate from it); 0 = unknown */
    static volatile long lastSize;

    private final Map<String, String> headers;
    private RangeReader r;
    private DataSpec spec;
    private long left;
    private boolean opened;

    private RangeSource(Map<String, String> headers) { super(true); this.headers = headers; }

    @Override public long open(DataSpec d) throws IOException {
        spec = d;
        transferInitializing(d);
        Map<String, String> h = new HashMap<>(headers);
        h.putAll(d.httpRequestHeaders);
        r = new RangeReader(d.uri.toString(), h);
        long len;
        try { len = r.open(d.position); } catch (RangeReader.Status e) {
            if (e.code == 416) {
                if (d.position == RangeReader.total(first(e.headers, "Content-Range"))) { opened = true; left = 0; transferStarted(d); return d.length != C.LENGTH_UNSET ? d.length : 0; }
                throw new HttpDataSource.InvalidResponseCodeException(416, e.text, new DataSourceException(PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE), clean(e.headers), d, new byte[0]);
            }
            throw new HttpDataSource.InvalidResponseCodeException(e.code, e.text, null, clean(e.headers), d, new byte[0]);
        } catch (IOException e) {
            throw HttpDataSource.HttpDataSourceException.createForIOException(e, d, HttpDataSource.HttpDataSourceException.TYPE_OPEN);
        }
        if (r.size() > 0) lastSize = r.size();
        left = d.length != C.LENGTH_UNSET ? d.length : len < 0 ? C.LENGTH_UNSET : len;
        opened = true;
        transferStarted(d);
        return left;
    }

    @Override public int read(byte[] b, int off, int len) throws IOException {
        if (len == 0) return 0;
        if (left == 0) return C.RESULT_END_OF_INPUT;
        int n;
        try { n = r.read(b, off, left == C.LENGTH_UNSET ? len : (int) Math.min(len, left)); } catch (RangeReader.Status e) {
            throw new HttpDataSource.InvalidResponseCodeException(e.code, e.text, null, clean(e.headers), spec, new byte[0]);
        } catch (IOException e) {
            throw HttpDataSource.HttpDataSourceException.createForIOException(e, spec, HttpDataSource.HttpDataSourceException.TYPE_READ);
        }
        if (n < 0) return C.RESULT_END_OF_INPUT;
        if (left != C.LENGTH_UNSET) left -= n;
        bytesTransferred(n);
        return n;
    }

    private static String first(Map<String, List<String>> h, String k) {
        if (h != null) for (Map.Entry<String, List<String>> e : h.entrySet()) if (k.equalsIgnoreCase(e.getKey()) && !e.getValue().isEmpty()) return e.getValue().get(0);
        return null;
    }

    /** without the status line, which HttpURLConnection keeps under the key null */
    private static Map<String, List<String>> clean(Map<String, List<String>> h) {
        Map<String, List<String>> o = new HashMap<>();
        if (h != null) for (Map.Entry<String, List<String>> e : h.entrySet()) if (e.getKey() != null) o.put(e.getKey(), e.getValue());
        return o;
    }

    @Override public Uri getUri() { return r == null ? null : Uri.parse(r.url()); }
    @Override public Map<String, List<String>> getResponseHeaders() { return r == null || r.headers() == null ? Collections.emptyMap() : clean(r.headers()); }

    @Override public void close() {
        RangeReader x = r;
        r = null;
        if (x != null) x.close();
        if (opened) { opened = false; transferEnded(); }
    }
}
