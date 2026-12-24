package io.github.asifsiddique64.folio;

import android.database.Cursor;
import android.net.Uri;
import android.os.FileUtils;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import io.github.asifsiddique64.folio.Folio.Problem;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The PDFs of the library, named by the SHA-256 digest of their content, and files on their way in or
 * out.
 */
final class Papers {
    private static final Pattern DIGEST = Pattern.compile("[0-9a-f]{64}");
    private static final Pattern NAME = Pattern.compile("[0-9a-f-]{36}");
    private static final long DAY = 24 * 60 * 60_000;
    private final Folio app;
    private final File library;
    private final File passing;

    Papers(Folio app) {
        this.app = app;
        library = folder(new File(app.getFilesDir(), "papers"));
        passing = folder(new File(app.getCacheDir(), "passing"));
        // Another app may still read what was shared with it a moment ago.
        File[] files = passing.listFiles();
        if (files == null) return;
        for (File file : files) if (file.lastModified() < System.currentTimeMillis() - DAY) remove(file);
    }

    static File folder(File place) {
        if (!place.isDirectory() && !place.mkdirs()) Log.w("Folio", "No folder " + place);
        return place;
    }

    static void remove(File file) {
        if (file.exists() && !file.delete()) Log.w("Folio", "Could not remove " + file);
    }

    static byte[] all(InputStream from) throws IOException {
        try (InputStream in = from) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            FileUtils.copy(in, out);
            return out.toByteArray();
        }
    }

    File passing(String name) throws Problem {
        if (!NAME.matcher(name).matches()) throw new Problem("Unknown file.");
        return new File(passing, name);
    }

    File paper(String key) throws Problem {
        if (!DIGEST.matcher(key).matches()) throw new Problem("Unknown paper.");
        return new File(library, key + ".pdf");
    }

    /** Adds one piece to a file from the page. */
    boolean append(String name, String data) {
        try (FileOutputStream out = new FileOutputStream(passing(name), true)) {
            out.write(Base64.decode(data, Base64.NO_WRAP));
            return true;
        } catch (IOException | Problem e) {
            Log.w("Folio", "Could not take a file from the page", e);
            return false;
        }
    }

    /** Moves a file from the page to the library, where it is complete or not at all. */
    void keep(String name, String key) throws IOException, Problem {
        File file = passing(name);
        try (FileOutputStream out = new FileOutputStream(file, true)) {
            out.getFD().sync();
        }
        if (!file.renameTo(paper(key))) throw new IOException("Could not save " + key);
    }

    /** Copies a PDF from another app and tells the page about it. */
    void receive(Uri from) {
        app.work.execute(() -> {
            JSONObject paper = new JSONObject();
            try {
                try {
                    String name = UUID.randomUUID().toString();
                    copy(from, passing(name));
                    paper.put("url", "/passing/" + name).put("name", nameOf(from));
                } catch (IOException | RuntimeException e) {
                    Log.w("Folio", "Could not read a PDF from another app", e);
                    paper.put("problem", "Folio could not read this PDF. Save it on your phone and open it from there.");
                } catch (Problem e) {
                    paper.put("problem", e.getMessage());
                }
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
            app.tell("paper", paper);
        });
    }

    private void copy(Uri from, File to) throws IOException, Problem {
        try (InputStream in = app.getContentResolver().openInputStream(from)) {
            if (in == null) throw new IOException("Nothing at " + from);
            try (OutputStream out = new FileOutputStream(to)) {
                FileUtils.copy(in, out);
            }
        }
        // A few other bytes may come before the beginning of a PDF.
        byte[] head = new byte[1024];
        try (InputStream in = new FileInputStream(to)) {
            int length = Math.max(0, in.read(head));
            if (new String(head, 0, length, StandardCharsets.ISO_8859_1).contains("%PDF-")) return;
        }
        remove(to);
        throw new Problem("This file is not a PDF.");
    }

    private String nameOf(Uri from) {
        String[] wanted = {OpenableColumns.DISPLAY_NAME};
        try (Cursor found = app.getContentResolver().query(from, wanted, null, null, null)) {
            if (found != null && found.moveToFirst() && found.getString(0) != null) return found.getString(0);
        } catch (RuntimeException e) {
            Log.i("Folio", "A PDF without a name", e);
        }
        return "Paper.pdf";
    }

    /** Copies a file from the page to a place that the reader has chosen. */
    void saveTo(String name, Uri to) throws IOException, Problem {
        File file = passing(name);
        try (InputStream in = new FileInputStream(file);
                OutputStream out = app.getContentResolver().openOutputStream(to, "wt")) {
            if (out == null) throw new IOException("Nothing at " + to);
            FileUtils.copy(in, out);
        } finally {
            remove(file);
        }
    }
}
