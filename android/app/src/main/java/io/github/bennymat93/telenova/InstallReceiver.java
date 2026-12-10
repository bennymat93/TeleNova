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
                try { c.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
                catch (Exception e) { Toast.makeText(c, R.string.upd_failed, Toast.LENGTH_LONG).show(); }
            }
        } else if (st != PackageInstaller.STATUS_SUCCESS) {
            // aborted by the person is not an error worth a message
            if (st != PackageInstaller.STATUS_FAILURE_ABORTED) Toast.makeText(c, R.string.upd_failed, Toast.LENGTH_LONG).show();
        }
    }
}
