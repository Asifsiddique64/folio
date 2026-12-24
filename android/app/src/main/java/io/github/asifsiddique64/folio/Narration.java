package io.github.asifsiddique64.folio;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Lets the narrator go on when the screen is off or another app is in front. Shows its buttons in the
 * notification and on the lock screen, and listens to headsets and calls. The page plays the sound and
 * reports what it does.
 */
public final class Narration extends Service {
    private static final int NOTICE = 1;
    // Android 17 lets a paused app play again in the background for ten minutes.
    private static final long PATIENCE = 9 * 60_000;

    // Everything here is used on the main thread only.
    private static Narration running;
    private static JSONObject state;

    private Folio app;
    private MediaSession session;
    private PowerManager.WakeLock awake;
    private AudioManager audio;
    private AudioFocusRequest focus;
    private boolean focused;
    private boolean interrupted;
    private boolean active;
    private final Runnable end = this::stopSelf;
    private final BroadcastReceiver unplugged =
            new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    command("pause");
                }
            };

    /** What the page says about its narrator, or null after a paper was closed. */
    static void update(Context context, String json) {
        try {
            state = json.equals("null") ? null : new JSONObject(json);
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
        if (running != null) running.show();
        else if (playing()) {
            try {
                context.startForegroundService(new Intent(context, Narration.class));
            } catch (IllegalStateException e) {
                Log.w("Folio", "The narrator plays only while Folio is open", e);
            }
        }
    }

    private static boolean playing() {
        return state != null && state.optBoolean("playing");
    }

    @Override
    public void onCreate() {
        super.onCreate();
        running = this;
        app = Folio.of(this);
        audio = getSystemService(AudioManager.class);
        AudioAttributes speech =
                new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build();
        focus =
                new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                        .setAudioAttributes(speech)
                        .setWillPauseWhenDucked(true)
                        .setOnAudioFocusChangeListener(this::focus, app.main)
                        .build();
        awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Folio:narrator");
        awake.setReferenceCounted(false);
        session = new MediaSession(this, "Folio");
        session.setPlaybackToLocal(speech);
        session.setCallback(
                new MediaSession.Callback() {
                    @Override
                    public void onPlay() {
                        command("play");
                    }

                    @Override
                    public void onPause() {
                        command("pause");
                    }

                    @Override
                    public void onStop() {
                        command("pause");
                    }

                    @Override
                    public void onSkipToNext() {
                        command("next");
                    }

                    @Override
                    public void onSkipToPrevious() {
                        command("previous");
                    }

                    @Override
                    public void onSeekTo(long ms) {
                        command("seek", ms / 1000.0);
                    }
                },
                app.main);
        session.setSessionActivity(Folio.window(this));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int number) {
        String action = intent == null ? null : intent.getAction();
        if (action != null) command(action);
        else {
            startForeground(NOTICE, notice(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            // The page may have paused again before this began.
            app.main.postDelayed(end, PATIENCE);
            show();
        }
        return START_NOT_STICKY;
    }

    private void command(String action) {
        command(action, 0);
    }

    private void command(String action, double at) {
        if (!action.equals("next") && !action.equals("previous")) interrupted = false;
        try {
            app.mention("media", new JSONObject().put("action", action).put("at", at));
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    /**
     * Brings the buttons and everything else into line with the page. Buttons for sound need no permission
     * for notifications.
     */
    @SuppressLint("NotificationPermission")
    private void show() {
        if (state == null) {
            stopSelf();
            return;
        }
        boolean playing = playing();
        long total = (long) (state.optDouble("total", 0) * 1000);
        session.setMetadata(
                new MediaMetadata.Builder()
                        .putString(MediaMetadata.METADATA_KEY_TITLE, state.optString("name"))
                        .putString(MediaMetadata.METADATA_KEY_ARTIST, state.optString("section"))
                        .putLong(MediaMetadata.METADATA_KEY_DURATION, total)
                        .build());
        int now =
                !playing
                        ? PlaybackState.STATE_PAUSED
                        : state.optBoolean("loading") ? PlaybackState.STATE_BUFFERING : PlaybackState.STATE_PLAYING;
        long time = (long) (state.optDouble("time", 0) * 1000);
        session.setPlaybackState(
                new PlaybackState.Builder()
                        .setActions(
                                PlaybackState.ACTION_PLAY
                                        | PlaybackState.ACTION_PAUSE
                                        | PlaybackState.ACTION_PLAY_PAUSE
                                        | PlaybackState.ACTION_STOP
                                        | PlaybackState.ACTION_SKIP_TO_NEXT
                                        | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                                        | PlaybackState.ACTION_SEEK_TO)
                        .setState(now, time, now == PlaybackState.STATE_PLAYING ? 1 : 0)
                        .build());
        session.setActive(true);
        getSystemService(NotificationManager.class).notify(NOTICE, notice());
        if (playing) begin();
        else pause();
    }

    private void begin() {
        // The page reports at every sentence, long before this ends.
        awake.acquire(PATIENCE);
        app.main.removeCallbacks(end);
        if (!active) registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        active = true;
        interrupted = false;
        if (focused) return;
        focused = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        // For example during a call.
        if (!focused) command("pause");
    }

    private void pause() {
        if (active) {
            unregisterReceiver(unplugged);
            app.main.postDelayed(end, PATIENCE);
        }
        active = false;
        awake.release();
        // After an interruption Android still has to say when it is over.
        if (interrupted) return;
        audio.abandonAudioFocusRequest(focus);
        focused = false;
    }

    private void focus(int change) {
        focused = change == AudioManager.AUDIOFOCUS_GAIN;
        if (focused) {
            if (interrupted) command("play");
        } else if (playing()) {
            command("pause");
            interrupted = change != AudioManager.AUDIOFOCUS_LOSS;
        }
    }

    private Notification notice() {
        boolean playing = playing();
        return Folio.notice(this, "Narrator")
                .setContentTitle(state == null ? "Folio" : state.optString("name"))
                .setContentText(state == null ? "" : state.optString("section"))
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(button("previous", "Previous sentence", android.R.drawable.ic_media_previous))
                .addAction(
                        playing
                                ? button("pause", "Pause", android.R.drawable.ic_media_pause)
                                : button("play", "Play", android.R.drawable.ic_media_play))
                .addAction(button("next", "Next sentence", android.R.drawable.ic_media_next))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
                .build();
    }

    private Notification.Action button(String action, String name, int icon) {
        Intent intent = new Intent(this, Narration.class).setAction(action);
        PendingIntent press = PendingIntent.getService(this, 0, intent, PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(Icon.createWithResource(this, icon), name, press).build();
    }

    /** The reader has swiped Folio away. */
    @Override
    public void onTaskRemoved(Intent intent) {
        command("pause");
        stopSelf();
    }

    @Override
    public void onDestroy() {
        interrupted = false;
        pause();
        app.main.removeCallbacks(end);
        session.release();
        running = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
