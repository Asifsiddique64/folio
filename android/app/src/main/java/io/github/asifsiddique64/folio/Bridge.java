package io.github.asifsiddique64.folio;

import android.util.Log;
import android.webkit.JavascriptInterface;
import io.github.asifsiddique64.folio.Folio.Problem;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/** What the page can ask for, see web/native.js. Only the page of the app itself has this. */
final class Bridge {
    /** Stands for an answer that comes later. */
    static final Object LATER = new Object();

    private final Folio app;
    private final MainActivity window;

    Bridge(MainActivity window) {
        this.window = window;
        app = Folio.of(window);
    }

    /** The space that belongs to the bars of the system. */
    @JavascriptInterface
    public String insets() {
        return window.insets();
    }

    /** Whether another app has started Folio with a PDF that the page has not seen yet. */
    @JavascriptInterface
    public boolean givenPaper() {
        return window.takeGiven();
    }

    @JavascriptInterface
    public boolean troubled() {
        return window.isTroubled();
    }

    @JavascriptInterface
    public void ready() {
        app.pageReady();
    }

    @JavascriptInterface
    public void theme(boolean dark) {
        app.main.post(() -> window.theme(dark));
    }

    @JavascriptInterface
    public void fullScreen(boolean active) {
        app.main.post(() -> window.fullScreen(active));
    }

    /** Whether the back button has something to close in the page. */
    @JavascriptInterface
    public void layers(boolean open) {
        app.main.post(() -> window.layers(open));
    }

    @JavascriptInterface
    public void narration(String state) {
        if (state.equals("null")) app.work.execute(app.voices::rest);
        app.main.post(() -> Narration.update(window, state));
    }

    @JavascriptInterface
    public boolean append(String name, String data) {
        return app.papers.append(name, data);
    }

    @JavascriptInterface
    public void ask(int number, String what, String value) {
        app.work.execute(() -> {
            try {
                Object result = handle(number, what, new JSONTokener(value).nextValue());
                if (result != LATER) app.answer(number, result, null);
            } catch (Problem e) {
                app.answer(number, null, e.getMessage());
            } catch (Exception e) {
                Log.e("Folio", "Could not " + what, e);
                app.answer(number, null, "Folio could not do this. Try again.");
            }
        });
    }

    private Object handle(int number, String what, Object value) throws Exception {
        switch (what) {
            case "keep":
                app.papers.keep(text(value, "file"), text(value, "key"));
                return null;
            case "delete":
                Papers.remove(app.papers.paper((String) value));
                return null;
            case "save":
                app.main.post(() -> window.save(number, (JSONObject) value));
                return LATER;
            case "share":
                Outgoing.share(window, text(value, "file"), text(value, "name"), text(value, "type"));
                return null;
            case "voices":
                return app.deviceVoices.list();
            case "hasPack":
                return app.pack.ready();
            case "getPack":
                app.pack.install();
                return null;
            case "removePack":
                app.voices.rest();
                app.pack.remove();
                return null;
            case "listen":
                return app.signIn.listen((String) value);
            case "unlisten":
                app.signIn.close();
                return null;
            case "browse":
                app.signIn.browse(window, text(value, "address"), text(value, "state"));
                return null;
            case "microsoft":
                return SignIn.microsoft((String) value);
            default:
                throw new IllegalArgumentException(what);
        }
    }

    private static String text(Object value, String name) throws JSONException {
        return ((JSONObject) value).getString(name);
    }
}
