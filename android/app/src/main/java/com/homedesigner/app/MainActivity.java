package com.homedesigner.app;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final String KEY_PROJECT = "hd.fileWindow.project";
    private static final String KEY_REQUEST = "hd.fileWindow.request";

    /** What the file window answered to a start of the app that is gone. */
    static final class Returned {
        final String project;
        final Uri uri; // null: closed without a file

        Returned(String project, Uri uri) {
            this.project = project;
            this.uri = uri;
        }
    }

    // The import window's file request, while it is open. Android can close the app
    // behind the file window; these two then come back in savedInstanceState and
    // the answer has no page left to go to, so it is kept here (1.23.18).
    private volatile String expectedProject = null;
    private volatile boolean armed = false; // the next file window is the import's
    private volatile int fileRequest = -1;
    private volatile boolean askedBefore = false;
    private Returned returned = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PlayBillingPlugin.class);
        registerPlugin(InstallReferrerPlugin.class);
        registerPlugin(ReturnedFilePlugin.class);
        if (savedInstanceState != null && savedInstanceState.getString(KEY_PROJECT) != null) {
            expectedProject = savedInstanceState.getString(KEY_PROJECT);
            fileRequest = savedInstanceState.getInt(KEY_REQUEST, -1);
            askedBefore = true;
        }
        super.onCreate(savedInstanceState);
    }

    void expectFile(String project) {
        expectedProject = project == null ? "" : project;
        armed = true;
    }

    /** Restarted behind the file window, and that window has not answered yet. */
    boolean waitingForFile() {
        return askedBefore && fileRequest != -1;
    }

    synchronized Returned takeReturned() {
        Returned back = returned;
        returned = null;
        return back;
    }

    @Override
    @SuppressWarnings("deprecation")
    public void startActivityForResult(Intent intent, int requestCode, Bundle options) {
        String action = intent == null ? null : intent.getAction();
        if (Intent.ACTION_GET_CONTENT.equals(action) || Intent.ACTION_OPEN_DOCUMENT.equals(action)) {
            if (!armed) expectedProject = null; // another part of the app asks for a file
            armed = false;
            fileRequest = requestCode;
            askedBefore = false;
        }
        try {
            super.startActivityForResult(intent, requestCode, options);
        } catch (ActivityNotFoundException e) { // no app on this phone can choose a file
            fileRequest = -1;
            expectedProject = null;
            throw e; // Capacitor answers the page with "no file"
        }
    }

    @Override
    public void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (expectedProject != null && fileRequest != -1) {
            outState.putString(KEY_PROJECT, expectedProject);
            outState.putInt(KEY_REQUEST, fileRequest);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (fileRequest != -1 && requestCode == fileRequest) {
            if (askedBefore && expectedProject != null) {
                synchronized (this) {
                    returned = new Returned(expectedProject, resultCode == RESULT_OK ? chosen(data) : null);
                }
            }
            fileRequest = -1;
            expectedProject = null;
            askedBefore = false;
            armed = false;
        }
        super.onActivityResult(requestCode, resultCode, data);
    }

    /** Only a content address another app handed over: never a path of our own. */
    private static Uri chosen(Intent data) {
        if (data == null) return null;
        Uri uri = data.getData();
        ClipData clip = data.getClipData();
        if (uri == null && clip != null && clip.getItemCount() > 0) uri = clip.getItemAt(0).getUri();
        return uri != null && "content".equals(uri.getScheme()) ? uri : null;
    }
}
