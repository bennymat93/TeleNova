package io.github.bennymat93.telenova;

import android.app.Activity;
import android.content.Context;

import com.google.android.gms.common.ConnectionResult;
import com.google.android.gms.common.GoogleApiAvailability;
import com.google.mlkit.vision.barcode.common.Barcode;
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions;
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning;

/** 7.0.1: a QR code -> its text, through Google Play services' own scanner screen (the app asks for no camera). */
final class Scanner {
    interface Done { void got(String text); }

    static boolean available(Context c) {
        // V10: and a camera (TV boxes and head units often have Play services but no camera: no "Scan" button there)
        try { return c.getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_CAMERA_ANY)
                && GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(c) == ConnectionResult.SUCCESS; }
        catch (Throwable t) { return false; }
    }

    static void scan(Activity a, Done done) {
        try {
            GmsBarcodeScannerOptions opt = new GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build();
            GmsBarcodeScanning.getClient(a, opt).startScan()
                    .addOnSuccessListener(b -> done.got(b.getRawValue()))
                    .addOnCanceledListener(() -> done.got(null))
                    .addOnFailureListener(e -> done.got(null));
        } catch (Throwable t) { done.got(null); }
    }
}
