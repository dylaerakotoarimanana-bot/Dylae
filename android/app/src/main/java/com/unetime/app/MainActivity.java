package com.unetime.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import android.widget.EditText;

public class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> picker;
    private boolean asking;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setFitsSystemWindows(true);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) askServer();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (picker != null) picker.onReceiveValue(null);
                picker = cb;
                startActivityForResult(p.createIntent(), 1);
                return true;
            }
        });
        setContentView(web);
        String url = getPreferences(MODE_PRIVATE).getString("url", "");
        if (url.isEmpty()) askServer(); else web.loadUrl(url);
    }

    private void askServer() {
        if (asking) return;
        asking = true;
        EditText input = new EditText(this);
        input.setHint("http://192.168.1.10:3000");
        input.setText(getPreferences(MODE_PRIVATE).getString("url", ""));
        new AlertDialog.Builder(this).setTitle("Adresse du serveur UNETIME").setView(input).setCancelable(false)
            .setPositiveButton("Ouvrir", (d, w) -> {
                asking = false;
                String url = input.getText().toString().trim();
                if (!url.startsWith("http://") && !url.startsWith("https://")) { askServer(); return; }
                getPreferences(MODE_PRIVATE).edit().putString("url", url).apply();
                web.loadUrl(url);
            }).show();
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        if (request == 1 && picker != null) {
            picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            picker = null;
        }
    }
}
