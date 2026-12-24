package io.github.asifsiddique64.folio;

import android.app.Application;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** What lives as long as the app, and the way from Java to the page. */
public final class Folio extends Application {
    /** Something that the reader can understand and that the page shows as it is. */
    static final class Problem extends Exception {
        Problem(String message) {
            super(message);
        }
    }

    final Handler main = new Handler(Looper.getMainLooper());
    final ExecutorService work = Executors.newCachedThreadPool();
    Papers papers;
    Voices voices;
    DeviceVoices deviceVoices;
    VoicePack pack;
    SignIn signIn;

    // Only used on the main thread. What happens before the page listens waits for it.
    private MainActivity window;
    private boolean listening;
    private final List<String> waiting = new ArrayList<>();

    static Folio of(Context context) {
        return (Folio) context.getApplicationContext();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        papers = new Papers(this);
        pack = new VoicePack(this);
        voices = new Voices(this);
        deviceVoices = new DeviceVoices(this);
        signIn = new SignIn(this);
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_BACKGROUND) work.execute(voices::rest);
    }

    /** A new page begins to load in this window. */
    void show(MainActivity next) {
        window = next;
        listening = false;
    }

    void hide(MainActivity old) {
        if (window != old) return;
        window = null;
        listening = false;
    }

    void pageReady() {
        main.post(() -> {
            listening = true;
            for (String script : waiting) run(script);
            waiting.clear();
        });
    }

    /** Tells the page something that may come before it listens. */
    void tell(String event, Object value) {
        String script = script("folioEvent", JSONObject.quote(event), json(value));
        main.post(() -> {
            if (listening) run(script);
            else waiting.add(script);
        });
    }

    /** Tells the page something that it can do without. */
    void mention(String event, Object value) {
        String script = script("folioEvent", JSONObject.quote(event), json(value));
        main.post(() -> run(script));
    }

    void answer(int number, Object value, String problem) {
        String script = script("folioAnswer", String.valueOf(number), json(value), json(problem));
        main.post(() -> run(script));
    }

    private void run(String script) {
        if (window != null) window.run(script);
    }

    private static String script(String name, String... values) {
        return "window." + name + "?.(" + String.join(",", values) + ")";
    }

    private static String json(Object value) {
        if (value == null) return "null";
        return value instanceof String ? JSONObject.quote((String) value) : value.toString();
    }

    /** Brings the window to the front as it is. */
    static PendingIntent window(Context context) {
        Intent intent =
                new Intent(context, MainActivity.class)
                        .setAction(Intent.ACTION_MAIN)
                        .addCategory(Intent.CATEGORY_LAUNCHER)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }

    /** A notification without sound. The name is also that of its group in the settings of Android. */
    static Notification.Builder notice(Context context, String name) {
        NotificationChannel channel = new NotificationChannel(name, name, NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        context.getSystemService(NotificationManager.class).createNotificationChannel(channel);
        Notification.Builder notice =
                new Notification.Builder(context, name)
                        .setSmallIcon(R.drawable.book)
                        .setColor(context.getColor(R.color.teal))
                        .setContentIntent(window(context))
                        .setShowWhen(false);
        if (Build.VERSION.SDK_INT >= 31) notice.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return notice;
    }
}
