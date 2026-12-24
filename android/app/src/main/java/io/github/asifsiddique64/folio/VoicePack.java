package io.github.asifsiddique64.folio;

import android.app.DownloadManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.util.Log;
import io.github.asifsiddique64.folio.Folio.Problem;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * The file of the US voices, the same one as in voices.js of the iPhone app. Android downloads it, also
 * while Folio is closed.
 */
final class VoicePack {
    private static final String ADDRESS =
            "https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/onnx/model_uint8.onnx";
    private static final String DIGEST = "6607a397d77b8514065420b7c1e7320117f7aabfdb45ce15f0050c5b0fe75aea";
    private static final long SIZE = 177464632;
    private static final long PATIENCE = 90_000;

    private final Folio app;
    private final DownloadManager downloads;
    // Remembers a download that has begun.
    private final SharedPreferences memory;
    private final Object taking = new Object();

    VoicePack(Folio app) {
        this.app = app;
        downloads = app.getSystemService(DownloadManager.class);
        memory = app.getSharedPreferences("voices", Context.MODE_PRIVATE);
    }

    File file() {
        return new File(Papers.folder(new File(app.getFilesDir(), "voices")), "us-" + DIGEST.substring(0, 12) + ".onnx");
    }

    /** Whether the voices are here. A download may have ended while Folio was closed. */
    boolean ready() {
        if (file().exists()) return true;
        long id = memory.getLong("download", -1);
        long[] state = id < 0 ? null : look(id);
        if (state == null || state[0] != DownloadManager.STATUS_SUCCESSFUL) return false;
        try {
            take(id);
            return true;
        } catch (IOException | Problem e) {
            Log.w("Folio", "Could not take the voices", e);
            return false;
        }
    }

    synchronized void install() throws IOException, InterruptedException, Problem {
        if (ready()) return;
        long id = memory.getLong("download", -1);
        if (id < 0 || look(id) == null) id = begin();
        long most = -1, since = SystemClock.elapsedRealtime();
        while (true) {
            long[] state = look(id);
            if (state == null || state[0] == DownloadManager.STATUS_FAILED) {
                forget();
                throw new Problem("The voices could not be downloaded.");
            }
            if (state[0] == DownloadManager.STATUS_SUCCESSFUL) break;
            if (state[1] > most) {
                most = state[1];
                since = SystemClock.elapsedRealtime();
                app.mention("pack", Math.max(0, most * 96 / SIZE));
            } else if (SystemClock.elapsedRealtime() - since > PATIENCE) {
                // Android goes on with it as soon as there is a connection.
                throw new Problem("The download waits for the internet.");
            }
            Thread.sleep(400);
        }
        take(id);
        app.mention("pack", 100);
    }

    void remove() {
        forget();
        Papers.remove(file());
    }

    private long begin() {
        forget();
        DownloadManager.Request request =
                new DownloadManager.Request(Uri.parse(ADDRESS))
                        .addRequestHeader("User-Agent", "Folio")
                        .setTitle("US voices for Folio")
                        .setDestinationInExternalFilesDir(app, null, "us-voices.onnx");
        long id = downloads.enqueue(request);
        memory.edit().putLong("download", id).apply();
        return id;
    }

    private void forget() {
        long id = memory.getLong("download", -1);
        // Android deletes its file with it.
        if (id >= 0) downloads.remove(id);
        memory.edit().remove("download").apply();
    }

    /** The status and the bytes so far, or null for an unknown download. */
    private long[] look(long id) {
        try (Cursor found = downloads.query(new DownloadManager.Query().setFilterById(id))) {
            if (found == null || !found.moveToFirst()) return null;
            int status = found.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS);
            int bytes = found.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR);
            return new long[] {found.getInt(status), found.getLong(bytes)};
        }
    }

    /** Copies the file to a place that only Folio can change, and compares it with its digest. */
    private void take(long id) throws IOException, Problem {
        synchronized (taking) {
            File target = file();
            if (target.exists()) return;
            File part = new File(target.getPath() + ".part");
            StringBuilder hex = new StringBuilder();
            try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(downloads.openDownloadedFile(id));
                    FileOutputStream out = new FileOutputStream(part)) {
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                byte[] piece = new byte[1 << 18];
                for (int n = in.read(piece); n > 0; n = in.read(piece)) {
                    digest.update(piece, 0, n);
                    out.write(piece, 0, n);
                }
                out.getFD().sync();
                for (byte each : digest.digest()) hex.append(String.format("%02x", each));
            } catch (NoSuchAlgorithmException e) {
                throw new IllegalStateException(e);
            }
            boolean right = DIGEST.contentEquals(hex);
            if (right && !part.renameTo(target)) throw new IOException("Could not save the voices");
            Papers.remove(part);
            forget();
            if (!right) throw new Problem("The download was interrupted. Please try again.");
        }
    }
}
