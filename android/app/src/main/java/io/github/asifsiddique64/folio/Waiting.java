package io.github.asifsiddique64.folio;

import android.app.Notification;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;

/** Keeps Folio awake for a few minutes while the reader signs in with the browser. */
public final class Waiting extends Service {
    private static final int NOTICE = 2;

    static void start(Context context) {
        try {
            context.startForegroundService(new Intent(context, Waiting.class));
        } catch (IllegalStateException e) {
            // Without it the answer may arrive only when the reader opens Folio again.
            Log.w("Folio", "Folio cannot stay awake for the sign-in", e);
        }
    }

    static void stop(Context context) {
        context.stopService(new Intent(context, Waiting.class));
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int number) {
        Notification notice =
                Folio.notice(this, "Sign-in")
                        .setContentTitle("Folio waits for your sign-in")
                        .setContentText("Finish it in the browser.")
                        .build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTICE, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
        else startForeground(NOTICE, notice);
        return START_NOT_STICKY;
    }

    /** Android allows three minutes. After them the answer arrives when the reader opens Folio again. */
    @Override
    public void onTimeout(int number) {
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
