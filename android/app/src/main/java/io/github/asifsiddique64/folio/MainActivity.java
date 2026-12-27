package io.github.asifsiddique64.folio;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.UiModeManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.Log;
import android.view.DisplayCutout;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ConsoleMessage;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import android.window.SystemOnBackInvokedCallbacks;
import io.github.asifsiddique64.folio.Folio.Problem;
import java.io.IOException;
import java.util.ArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/** The only window. It shows the page of the reader, which is part of the app. */
public final class MainActivity extends Activity {
    private static final int CHOOSE = 1;
    private static final int SAVE = 2;
    // PDF.js needs this version of Chromium. Android updates its WebView like an app.
    private static final int OLDEST = 118;
    private static final Pattern VERSION = Pattern.compile("Chrome/(\\d+)");

    private Folio app;
    private SharedPreferences memory;
    private FrameLayout frame;
    private WebView page;
    private AlertDialog question;
    private long built;
    private boolean visible;
    private boolean layered;
    private boolean immersive;
    private int barBehavior;
    private Object back;
    private ValueCallback<Uri[]> chosen;
    private int saving;
    private String outgoing;
    // The page reads these on a thread of its own.
    private volatile boolean given;
    private volatile boolean troubled;
    private volatile String insets = "{\"top\":0,\"right\":0,\"bottom\":0,\"left\":0}";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        app = Folio.of(this);
        memory = getPreferences(MODE_PRIVATE);
        frame = new FrameLayout(this);
        frame.setOnApplyWindowInsetsListener(this::fit);
        setContentView(frame);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        theme(memory.getBoolean("dark", false));
        // The back button leaves Folio but does not end it. The narrator may still be reading.
        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher()
                    .registerOnBackInvokedCallback(
                            OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                            Build.VERSION.SDK_INT >= 36
                                    ? SystemOnBackInvokedCallbacks.moveTaskToBackCallback(this)
                                    : () -> moveTaskToBack(true));
        given = state == null && receive(getIntent());
    }

    @Override
    protected void onStart() {
        super.onStart();
        visible = true;
        if (page == null) build();
        else app.mention("covered", false);
    }

    // A slow browser may not have covered Folio yet when the reader comes back. Then only these two know.
    @Override
    protected void onResume() {
        super.onResume();
        app.mention("front", true);
    }

    @Override
    protected void onPause() {
        app.mention("front", false);
        super.onPause();
    }

    @Override
    protected void onStop() {
        visible = false;
        app.mention("covered", true);
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        Narration.update(this, "null");
        app.hide(this);
        if (page != null) page.destroy();
        page = null;
        super.onDestroy();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        receive(intent);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void build() {
        if (question != null) question.dismiss();
        question = null;
        WebView next = null;
        int version = 0;
        try {
            next = new WebView(this);
            Matcher found = VERSION.matcher(next.getSettings().getUserAgentString());
            if (found.find()) version = Integer.parseInt(found.group(1));
        } catch (RuntimeException e) {
            Log.e("Folio", "This phone has no WebView", e);
        }
        if (version < OLDEST) {
            if (next != null) next.destroy();
            askForUpdate(version);
            return;
        }
        WebSettings settings = next.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setSafeBrowsingEnabled(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        // The page has its own text size and its own zoom.
        settings.setTextZoom(100);
        settings.setSupportZoom(false);
        boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debug);
        next.setWebChromeClient(new Around(debug));
        next.setWebViewClient(new Site(this));
        next.addJavascriptInterface(new Bridge(this), "folioNative");
        // The page also does the work of the narrator while nobody sees it.
        next.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        next.setOverScrollMode(View.OVER_SCROLL_NEVER);
        next.setBackgroundColor(0);
        page = next;
        built = SystemClock.elapsedRealtime();
        app.show(this);
        frame.addView(page);
        page.loadUrl(Site.HOME);
    }

    /** Android has ended the process of the page, for example because it needed the memory. */
    void restart() {
        Narration.update(this, "null");
        if (immersive) fullScreen(false);
        layers(false);
        frame.removeAllViews();
        if (page != null) page.destroy();
        page = null;
        // Right after a start, the last paper may be the reason. The page then begins without it. If even
        // that does not help, the next try waits until the reader comes back to Folio.
        boolean soon = SystemClock.elapsedRealtime() - built < 10_000;
        boolean again = soon && troubled;
        troubled = soon;
        if (visible && !again) build();
    }

    private void askForUpdate(int version) {
        PackageInfo part = WebView.getCurrentWebViewPackage();
        String name = part == null ? "com.google.android.webview" : part.packageName;
        String has = version > 0 ? "This phone has version " + version + ". " : "";
        question =
                new AlertDialog.Builder(this)
                        .setTitle("Update Android System WebView")
                        .setMessage(has + "Folio needs version " + OLDEST + " or newer to show papers. Update it, then open Folio again.")
                        .setPositiveButton("Update", null)
                        .setNegativeButton("Close", (dialog, button) -> finish())
                        .setCancelable(false)
                        .show();
        // The message stays until Folio can show papers.
        question.getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(button -> open(Uri.parse("market://details?id=" + name)));
    }

    void run(String script) {
        if (page != null) page.evaluateJavascript(script, null);
    }

    String insets() {
        return insets;
    }

    /** Whether Folio was started with a PDF. The page asks once. */
    boolean takeGiven() {
        boolean was = given;
        given = false;
        return was;
    }

    /** Whether the page stopped twice in a row, so it should not begin with the same paper again. */
    boolean isTroubled() {
        return troubled;
    }

    private boolean receive(Intent intent) {
        Uri paper = intent.getData();
        boolean again = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (again || paper == null || !"content".equals(paper.getScheme())) return false;
        app.papers.receive(paper);
        return true;
    }

    /** The page reaches below the bars of the system and keeps its own distance from them. */
    private WindowInsets fit(View view, WindowInsets all) {
        Insets bars;
        int keyboard;
        if (Build.VERSION.SDK_INT >= 30) {
            bars = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            keyboard = all.getInsets(WindowInsets.Type.ime()).bottom;
        } else {
            // The views around this one have already taken these numbers out of what arrives here.
            bars = view.getRootWindowInsets().getStableInsets();
            keyboard = all.getSystemWindowInsetBottom();
            if (keyboard <= bars.bottom) keyboard = 0;
            if (immersive) {
                DisplayCutout cutout = view.getRootWindowInsets().getDisplayCutout();
                bars = cutout == null ? Insets.NONE : Insets.of(
                        cutout.getSafeInsetLeft(), cutout.getSafeInsetTop(),
                        cutout.getSafeInsetRight(), cutout.getSafeInsetBottom());
            }
        }
        frame.setPadding(0, 0, 0, keyboard);
        float scale = getResources().getDisplayMetrics().density;
        try {
            JSONObject next =
                    new JSONObject()
                            .put("top", bars.top / scale)
                            .put("right", bars.right / scale)
                            .put("bottom", keyboard > 0 ? 0 : bars.bottom / scale)
                            .put("left", bars.left / scale);
            if (!next.toString().equals(insets)) app.mention("insets", next);
            insets = next.toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        return all.consumeSystemWindowInsets();
    }

    void theme(boolean dark) {
        memory.edit().putBoolean("dark", dark).apply();
        frame.setBackgroundColor(getColor(dark ? R.color.night : R.color.day));
        if (Build.VERSION.SDK_INT >= 31)
            // The next start begins with the right colour.
            getSystemService(UiModeManager.class)
                    .setApplicationNightMode(dark ? UiModeManager.MODE_NIGHT_YES : UiModeManager.MODE_NIGHT_NO);
        if (Build.VERSION.SDK_INT >= 30) {
            int light =
                    WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                            | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            frame.getWindowInsetsController().setSystemBarsAppearance(dark ? 0 : light, light);
        } else {
            int light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            // The flags of all views are put together, and this one has those of the theme.
            getWindow().getDecorView()
                    .setSystemUiVisibility(
                            View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                                    | (dark ? 0 : light));
        }
    }

    /** Swiping from an edge can temporarily show the system bars over the PDF. */
    void fullScreen(boolean active) {
        if (immersive == active) return;
        immersive = active;
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (active) barBehavior = controller.getSystemBarsBehavior();
            controller.setSystemBarsBehavior(active
                    ? WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    : barBehavior);
            if (active) controller.hide(WindowInsets.Type.systemBars());
            else controller.show(WindowInsets.Type.systemBars());
        } else {
            int hide = View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;
            frame.setSystemUiVisibility(active ? hide : 0);
            frame.requestApplyInsets();
        }
    }

    /** The back button first closes what lies on top in the page. */
    void layers(boolean open) {
        if (Build.VERSION.SDK_INT >= 33 && open != layered) {
            if (back == null) back = (OnBackInvokedCallback) () -> app.mention("back", null);
            OnBackInvokedDispatcher dispatcher = getOnBackInvokedDispatcher();
            if (open) dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, (OnBackInvokedCallback) back);
            else dispatcher.unregisterOnBackInvokedCallback((OnBackInvokedCallback) back);
        }
        layered = open;
    }

    /** Only called before Android 13. */
    @SuppressLint("GestureBackNavigation")
    @Override
    public void onBackPressed() {
        if (layered) app.mention("back", null);
        else moveTaskToBack(true);
    }

    /** Opens a link outside of Folio. */
    void open(Uri address) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, address).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "This phone has no app for " + address, Toast.LENGTH_LONG).show();
        }
    }

    /** Asks for a place and saves a file of the page there. */
    void save(int number, JSONObject file) {
        saving = number;
        outgoing = file.optString("file");
        Intent intent =
                new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(file.optString("type"))
                        .putExtra(Intent.EXTRA_TITLE, file.optString("name"));
        try {
            startActivityForResult(intent, SAVE);
        } catch (ActivityNotFoundException e) {
            app.answer(number, null, "This phone has no app that saves files.");
        }
    }

    private void saveTo(int number, String name, Uri place) {
        app.work.execute(() -> {
            String problem = null;
            try {
                app.papers.saveTo(name, place);
            } catch (IOException | RuntimeException | Problem e) {
                Log.w("Folio", "Could not save a file", e);
                problem = "The file could not be saved there.";
            }
            app.answer(number, problem == null, problem);
        });
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri place = result == RESULT_OK && data != null ? data.getData() : null;
        if (request == CHOOSE && chosen != null) {
            ArrayList<Uri> files = new ArrayList<>();
            ClipData clips = result == RESULT_OK && data != null ? data.getClipData() : null;
            if (clips == null) {
                if (place != null) files.add(place);
            } else {
                for (int i = 0; i < clips.getItemCount(); i++) {
                    Uri uri = clips.getItemAt(i).getUri();
                    if (uri != null) files.add(uri);
                }
            }
            chosen.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
            chosen = null;
        } else if (request == SAVE && outgoing != null) {
            if (place == null) app.answer(saving, false, null);
            else saveTo(saving, outgoing, place);
            outgoing = null;
        }
    }

    /** What the page needs around it. */
    private final class Around extends WebChromeClient {
        private final boolean debug;

        Around(boolean debug) {
            this.debug = debug;
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams wanted) {
            if (chosen != null) chosen.onReceiveValue(null);
            chosen = callback;
            Intent intent =
                    new Intent(Intent.ACTION_OPEN_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, wanted.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE)
                            .setType("application/pdf");
            try {
                startActivityForResult(intent, CHOOSE);
            } catch (ActivityNotFoundException e) {
                chosen = null;
                Toast.makeText(MainActivity.this, "This phone has no app that opens files.", Toast.LENGTH_LONG).show();
                return false;
            }
            return true;
        }

        /** Messages may contain names of papers. They do not belong into the log of the phone. */
        @Override
        public boolean onConsoleMessage(ConsoleMessage message) {
            return !debug;
        }
    }
}
