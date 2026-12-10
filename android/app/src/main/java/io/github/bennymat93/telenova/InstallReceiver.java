package io.github.bennymat93.telenova;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

/** 10.0.2: the answer of a PackageInstaller session started by Updater: the system's confirm screen, or why it failed. */
public final class InstallReceiver extends BroadcastReceiver {
    static final String ACTION = "io.github.bennymat93.telenova.INSTALL_RESULT";

    @SuppressWarnings("deprecation")
    @Override public void onReceive(Context c, Intent i) {
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                try {
                    c.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    // the app is closed by the system while it is replaced and is not opened again by itself: say so
                    Toast.makeText(c, R.string.upd_installing, Toast.LENGTH_LONG).show();
                    return;
                } catch (Exception e) { /* no confirm screen here: the installer screen below */ }
            }
            fallback(c);
        } else if (st != PackageInstaller.STATUS_SUCCESS && st != PackageInstaller.STATUS_FAILURE_ABORTED) {   // aborted by the person is not an error worth a message
            // a session the system would not take (some TV / box / head-unit images): the installer screen as before 10.0.2.
            // Not for an answer the installer screen would only repeat (another key, an older version, no room).
            boolean again = st == PackageInstaller.STATUS_FAILURE || st == PackageInstaller.STATUS_FAILURE_BLOCKED || st == PackageInstaller.STATUS_FAILURE_INVALID;
            if (again) fallback(c); else Toast.makeText(c, R.string.upd_failed, Toast.LENGTH_LONG).show();
        }
    }

    private static void fallback(Context c) {
        java.io.File f = Updater.cached(c);
        if (f == null || !Updater.view(c, f)) Toast.makeText(c, R.string.upd_failed, Toast.LENGTH_LONG).show();
    }
}
