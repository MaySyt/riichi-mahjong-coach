package com.dshgo.mahjongcoach;

import android.app.Activity;
import android.os.Bundle;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * 日麻教练 —— 本地 WebView 壳。
 * 把 file:///android_asset 映射到 https 虚拟源，保证 ES module、相对路径都能加载。
 */
public class MainActivity extends Activity {

    private static final String BASE = "https://appassets.androidplatform.net/";
    private static final String ENTRY = "index.html";
    private static final Map<String, String> MIME = new HashMap<>();

    static {
        MIME.put("html", "text/html");
        MIME.put("js", "application/javascript");
        MIME.put("mjs", "application/javascript");
        MIME.put("css", "text/css");
        MIME.put("png", "image/png");
        MIME.put("svg", "image/svg+xml");
        MIME.put("json", "application/json");
        MIME.put("woff", "font/woff");
        MIME.put("woff2", "font/woff2");
    }

    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setSupportZoom(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (!url.startsWith(BASE)) return null;
                String path = url.substring(BASE.length());
                int q = path.indexOf('?');
                if (q >= 0) path = path.substring(0, q);
                int h = path.indexOf('#');
                if (h >= 0) path = path.substring(0, h);
                if (path.isEmpty()) path = ENTRY;
                WebResourceResponse r = serveAsset(path);
                if (r == null || r.getStatusCode() >= 400) Log.w("RMC", "miss " + path);
                return r;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                Log.i("RMC", "finished " + url);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, android.webkit.WebResourceError error) {
                Log.e("RMC", "error " + request.getUrl() + " " + error.getDescription());
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.i("RMC", "console " + m.message() + " @" + m.sourceId() + ":" + m.lineNumber());
                return true;
            }
        });

        FrameLayout root = new FrameLayout(this);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        webView.loadUrl(BASE + ENTRY);
    }

    /**
     * aapt2 在 Windows 上会把 assets 子目录写成反斜杠（APK 里的条目名是
     * "assets/engine\agari.js"），而网页请求的是 "engine/agari.js"。
     * 先按正斜杠找，找不到再按反斜杠找一次，避免整包重写压缩包
     * （重写会破坏 resources.arsc 的 STORED 状态，导致 targetSdk >= 30 装不上）。
     */
    private InputStream openAsset(String clean) throws Exception {
        try {
            return getAssets().open(clean);
        } catch (Exception first) {
            return getAssets().open(clean.replace('/', '\\'));
        }
    }

    private WebResourceResponse serveAsset(String path) {
        String clean = path.startsWith("/") ? path.substring(1) : path;
        try {
            InputStream in = openAsset(clean);
            String mime = "application/octet-stream";
            int dot = clean.lastIndexOf('.');
            if (dot >= 0) {
                String ext = clean.substring(dot + 1).toLowerCase();
                if (MIME.containsKey(ext)) mime = MIME.get(ext);
            }
            Map<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            headers.put("Cache-Control", "no-cache");
            return new WebResourceResponse(mime, "utf-8", 200, "OK", headers, in);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null,
                    new ByteArrayInputStream("".getBytes()));
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }
}
