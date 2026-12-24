package io.github.asifsiddique64.folio;

import ai.onnxruntime.OnnxTensor;
import ai.onnxruntime.OrtEnvironment;
import ai.onnxruntime.OrtException;
import ai.onnxruntime.OrtSession;
import android.content.res.AssetFileDescriptor;
import android.util.Log;
import io.github.asifsiddique64.folio.Folio.Problem;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.LongBuffer;
import java.nio.channels.FileChannel.MapMode;
import java.util.HashMap;
import java.util.Map;

/** The voice models: LJ comes with the app, the US voices are downloaded, see VoicePack.java. */
final class Voices {
    private static final int STYLE = 256;
    private final Folio app;
    private final Map<String, FloatBuffer> styles = new HashMap<>();
    // Only one model is in memory.
    private OrtSession session;
    private boolean natural;

    Voices(Folio app) {
        this.app = app;
    }

    synchronized byte[] classic(long[] ids, float[] scales) throws IOException, OrtException, Problem {
        OrtSession model = model(false);
        OrtEnvironment machine = OrtEnvironment.getEnvironment();
        long[] length = {ids.length};
        try (OnnxTensor input = whole(ids);
                OnnxTensor lengths = OnnxTensor.createTensor(machine, LongBuffer.wrap(length), new long[] {1});
                OnnxTensor scale = numbers(FloatBuffer.wrap(scales), scales.length)) {
            return run(model, Map.of("input", input, "input_lengths", lengths, "scales", scale), 22050);
        }
    }

    synchronized byte[] natural(long[] ids, String style, int row, float speed)
            throws IOException, OrtException, Problem {
        OrtSession model = model(true);
        FloatBuffer line = style(style);
        line.position(row * STYLE).limit(row * STYLE + STYLE);
        try (OnnxTensor input = whole(ids);
                OnnxTensor manner = numbers(line.slice(), 1, STYLE);
                OnnxTensor pace = numbers(FloatBuffer.wrap(new float[] {speed}), 1)) {
            return run(model, Map.of("input_ids", input, "style", manner, "speed", pace), 24000);
        }
    }

    /** Frees the memory of the model. The next sentence loads it again. */
    synchronized void rest() {
        try {
            if (session != null) session.close();
        } catch (OrtException e) {
            Log.w("Folio", "Could not close a voice", e);
        }
        session = null;
    }

    private static byte[] run(OrtSession model, Map<String, OnnxTensor> values, int hz) throws OrtException {
        try (OrtSession.Result result = model.run(values)) {
            return Speech.pack(hz, ((OnnxTensor) result.get(0)).getFloatBuffer());
        }
    }

    private static OnnxTensor whole(long[] values) throws OrtException {
        long[] shape = {1, values.length};
        return OnnxTensor.createTensor(OrtEnvironment.getEnvironment(), LongBuffer.wrap(values), shape);
    }

    private static OnnxTensor numbers(FloatBuffer values, long... shape) throws OrtException {
        return OnnxTensor.createTensor(OrtEnvironment.getEnvironment(), values, shape);
    }

    private OrtSession model(boolean wanted) throws IOException, OrtException, Problem {
        if (session != null && natural == wanted) return session;
        rest();
        OrtEnvironment machine = OrtEnvironment.getEnvironment();
        try (OrtSession.SessionOptions options = new OrtSession.SessionOptions()) {
            // Half of the cores are fast ones on most phones. More threads would wait for the others.
            int cores = Runtime.getRuntime().availableProcessors();
            options.setIntraOpNumThreads(Math.max(1, Math.min(4, cores / 2)));
            options.addConfigEntry("session.intra_op.allow_spinning", "0");
            options.setCPUArenaAllocator(false);
            if (wanted) {
                File file = app.pack.file();
                if (!file.exists()) throw new Problem("Download the US voice pack in Narrator settings.");
                session = machine.createSession(file.getPath(), options);
            } else {
                // The model is not compressed in the package, so it is read from there without a copy.
                try (AssetFileDescriptor asset = app.getAssets().openFd("voices/voice.onnx");
                        FileInputStream in = new FileInputStream(asset.getFileDescriptor())) {
                    ByteBuffer bytes = in.getChannel().map(MapMode.READ_ONLY, asset.getStartOffset(), asset.getLength());
                    session = machine.createSession(bytes, options);
                }
            }
        }
        natural = wanted;
        return session;
    }

    private FloatBuffer style(String name) throws IOException {
        FloatBuffer style = styles.get(name);
        if (style == null) {
            byte[] bytes = Papers.all(app.getAssets().open("voices/" + name + ".bin"));
            style = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer();
            styles.put(name, style);
        }
        style.clear();
        return style;
    }
}
