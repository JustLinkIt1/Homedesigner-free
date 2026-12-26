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

    @PluginMethod
    public void take(PluginCall call) {
        JSObject result = new JSObject();
        MainActivity.Returned back = getActivity() instanceof MainActivity
            ? ((MainActivity) getActivity()).takeReturned() : null;
        result.put("returned", back != null);
        if (back != null) {
            result.put("project", back.project);
            if (back.uri != null) {
                result.put("uri", back.uri.toString());
                String name = null;
                String type = null;
                try {
                    name = displayName(getContext(), back.uri);
                    type = getContext().getContentResolver().getType(back.uri);
                } catch (Throwable ignored) { /* the file can still be read */ }
                result.put("name", name == null ? "" : name);
                result.put("type", type == null ? "" : type);
            }
        }
        call.resolve(result);
    }

    private static String displayName(Context context, Uri uri) {
        try (Cursor cursor = context.getContentResolver()
            .query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && !cursor.isNull(0)) return cursor.getString(0);
        }
        return uri.getLastPathSegment();
    }
}
