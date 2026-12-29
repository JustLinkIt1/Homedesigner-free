package com.homedesigner.app;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * The web side of MainActivity's kept file-window answer (src/lib/importReturn.ts).
 * Every failure resolves: this must never crash the app or leave a call pending.
 */
@CapacitorPlugin(name = "ReturnedFile")
public class ReturnedFilePlugin extends Plugin {
    @PluginMethod
    public void expect(PluginCall call) {
        if (getActivity() instanceof MainActivity) {
            ((MainActivity) getActivity()).expectFile(call.getString("project", ""));
        }
        call.resolve();
    }

    /** Answers at once: reading the file (a cloud copy can be slow) is read()'s work. */
    @PluginMethod
    public void take(PluginCall call) {
        JSObject result = new JSObject();
        MainActivity activity = getActivity() instanceof MainActivity ? (MainActivity) getActivity() : null;
        boolean pending = activity != null && activity.waitingForFile();
        MainActivity.Returned back = activity == null ? null : activity.takeReturned();
        result.put("returned", back != null);
        result.put("pending", back == null && pending);
        if (back != null) {
            result.put("project", back.project);
            result.put("file", back.uri != null);
            chosen = back.uri;
        } else {
            deleteCopy();
        }
        call.resolve(result);
    }

    /**
     * Copies the chosen file into our own cache, off the thread the other plugins
     * share. Another app's file provider may throw anything (the cloud file is gone,
     * its account signed out); that must end in "no path", never in a crash.
     */
    @PluginMethod
    public void read(final PluginCall call) {
        final Uri uri = chosen;
        chosen = null;
        Thread worker = new Thread(() -> {
            JSObject result = new JSObject();
            if (uri != null) {
                try {
                    String name = null;
                    String type = null;
                    try {
                        name = displayName(getContext(), uri);
                        type = getContext().getContentResolver().getType(uri);
                    } catch (Throwable ignored) { /* the file itself may still be readable */ }
                    File copy = copyFile();
                    try (InputStream in = getContext().getContentResolver().openInputStream(uri);
                         OutputStream out = new FileOutputStream(copy)) {
                        byte[] buffer = new byte[65536];
                        for (int n; in != null && (n = in.read(buffer)) != -1; ) out.write(buffer, 0, n);
                    }
                    result.put("path", Uri.fromFile(copy).toString());
                    result.put("name", name == null ? "" : name);
                    result.put("type", type == null ? "" : type);
                } catch (Throwable e) {
                    result = new JSObject();
                    deleteCopy();
                }
            }
            call.resolve(result);
        }, "hd-returned-file");
        worker.setDaemon(true);
        worker.start();
    }

    private volatile Uri chosen = null;

    private File copyFile() {
        return new File(getContext().getCacheDir(), "returned-import");
    }

    private void deleteCopy() {
        try { copyFile().delete(); } catch (Throwable ignored) { /* the next start tries again */ }
    }

    private static String displayName(Context context, Uri uri) {
        try (Cursor cursor = context.getContentResolver()
            .query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) return cursor.getString(0);
        }
        return uri.getLastPathSegment();
    }
}
