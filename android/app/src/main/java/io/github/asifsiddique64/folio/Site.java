package io.github.asifsiddique64.folio;

import android.net.Uri;
import android.util.Log;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import io.github.asifsiddique64.folio.Folio.Problem;
import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.List;
import java.util.Map;

/**
 * Gives the page its files out of the app. The address is one that Google keeps free for this. It
 * must never change, because Android keeps the highlights and settings under it.
 */
final class Site extends WebViewClient {
    static final String HOST = "appassets.androidplatform.net";
    static final String HOME = "https://" + HOST + "/";
    // The page may ask cloud services, but it cannot load code or show pages from anywhere else.
    private static final String POLICY =
            "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; "
                    + "style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; "
                    + "connect-src 'self' https: blob: data:; base-uri 'none'; form-action 'none'";
    private static final Map<String, String> TYPES =
            Map.of(
                    "html", "text/html",
                    "js", "text/javascript",
                    "mjs", "text/javascript",
                    "css", "text/css",
                    "txt", "text/plain",
                    "svg", "image/svg+xml",
                    "png", "image/png",
                    "pdf", "application/pdf",
                    "woff2", "font/woff2",
                    "wasm", "application/wasm");

    private final MainActivity window;
    private final Folio app;

    Site(MainActivity window) {
        this.window = window;
        app = Folio.of(window);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri address = request.getUrl();
        if (!HOST.equals(address.getHost())) return null;
        List<String> path = address.getPathSegments();
        String folder = path.size() == 2 ? path.get(0) : "";
        try {
            switch (folder) {
                case "voice":
                    return found("application/octet-stream", new Speech(app, path.get(1), address));
                case "papers":
                    return found("application/pdf", new FileInputStream(app.papers.paper(path.get(1))));
                case "passing":
                    return found("application/pdf", new FileInputStream(app.papers.passing(path.get(1))));
                default:
                    String name = path.isEmpty() ? "index.html" : String.join("/", path);
                    String type = TYPES.get(name.substring(name.lastIndexOf('.') + 1));
                    return found(type == null ? "application/octet-stream" : type, app.getAssets().open("web/" + name));
            }
        } catch (IOException | Problem e) {
            Log.i("Folio", "Not here: " + address.getPath());
            return answer("text/plain", 404, "Not Found", new ByteArrayInputStream(new byte[0]));
        }
    }

    private static WebResourceResponse found(String type, InputStream data) {
        return answer(type, 200, "OK", data);
    }

    private static WebResourceResponse answer(String type, int code, String reason, InputStream data) {
        String encoding = type.startsWith("text/") ? "utf-8" : null;
        Map<String, String> headers =
                Map.of(
                        "Content-Security-Policy", POLICY,
                        "X-Content-Type-Options", "nosniff",
                        "Cache-Control", "no-store");
        return new WebResourceResponse(type, encoding, code, reason, headers, data);
    }

    /** Links open in the browser. */
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        if (HOME.equals(request.getUrl().toString())) return false;
        window.open(request.getUrl());
        return true;
    }

    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
        Log.w("Folio", "The page has stopped, crashed: " + detail.didCrash());
        window.restart();
        return true;
    }
}
