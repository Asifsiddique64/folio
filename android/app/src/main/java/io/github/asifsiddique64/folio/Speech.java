package io.github.asifsiddique64.folio;

import ai.onnxruntime.OrtException;
import android.net.Uri;
import android.util.Log;
import io.github.asifsiddique64.folio.Folio.Problem;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.charset.StandardCharsets;

/**
 * One piece of speech as the content of an address, see web/engine.js. The work is done when the page
 * begins to read. Meanwhile other requests go on.
 */
final class Speech extends InputStream {
    private final Folio app;
    private final String kind;
    private final Uri address;
    private InputStream data;

    Speech(Folio app, String kind, Uri address) {
        this.app = app;
        this.kind = kind;
        this.address = address;
    }

    /** The sample rate and the sound as the page expects them. */
    static byte[] pack(int hz, FloatBuffer sound) {
        ByteBuffer bytes = ByteBuffer.allocate(4 + 4 * sound.remaining()).order(ByteOrder.LITTLE_ENDIAN);
        bytes.putInt(hz).asFloatBuffer().put(sound);
        return bytes.array();
    }

    private byte[] make() {
        String problem;
        try {
            return speak();
        } catch (Problem e) {
            problem = e.getMessage();
        } catch (IOException | OrtException | RuntimeException | OutOfMemoryError e) {
            Log.e("Folio", "No speech", e);
            problem = e.toString();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            problem = e.toString();
        }
        // 0 instead of a sample rate.
        byte[] text = problem.getBytes(StandardCharsets.UTF_8);
        return ByteBuffer.allocate(4 + text.length).putInt(0).put(text).array();
    }

    private byte[] speak() throws IOException, OrtException, Problem, InterruptedException {
        switch (kind) {
            case "classic":
                String[] scales = list("scales");
                float[] values = new float[scales.length];
                for (int i = 0; i < values.length; i++) values[i] = Float.parseFloat(scales[i]);
                return app.voices.classic(ids(), values);
            case "natural":
                int row = Integer.parseInt(value("row"));
                return app.voices.natural(ids(), value("style"), row, Float.parseFloat(value("speed")));
            case "device":
                return app.deviceVoices.speak(value("text"), value("voice"), Float.parseFloat(value("rate")));
            default:
                throw new Problem("Unknown voice.");
        }
    }

    private String value(String name) throws Problem {
        String value = address.getQueryParameter(name);
        if (value == null) throw new Problem("The voice needs " + name + ".");
        return value;
    }

    private String[] list(String name) throws Problem {
        return value(name).split(",");
    }

    private long[] ids() throws Problem {
        String[] list = list("ids");
        long[] ids = new long[list.length];
        for (int i = 0; i < ids.length; i++) ids[i] = Long.parseLong(list[i]);
        return ids;
    }

    @Override
    public int read() throws IOException {
        byte[] one = new byte[1];
        return read(one, 0, 1) < 0 ? -1 : one[0] & 255;
    }

    @Override
    public int read(byte[] to, int at, int length) throws IOException {
        if (data == null) data = new ByteArrayInputStream(make());
        return data.read(to, at, length);
    }
}
