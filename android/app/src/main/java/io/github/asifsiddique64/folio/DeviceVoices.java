package io.github.asifsiddique64.folio;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;
import io.github.asifsiddique64.folio.Folio.Problem;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The voices of the phone itself. They write their speech to a file, so the page can play it like that
 * of all others.
 */
final class DeviceVoices {
    private static final String NONE = "This phone has no English voice of its own. Choose the LJ voice.";
    private final Folio app;
    private TextToSpeech speech;
    private List<Voice> known = new ArrayList<>();
    private volatile CompletableFuture<Boolean> done = new CompletableFuture<>();

    DeviceVoices(Folio app) {
        this.app = app;
    }

    /** The English voices that work without internet, the US ones first. */
    synchronized JSONArray list() throws InterruptedException, JSONException {
        JSONArray list = new JSONArray();
        String before = null;
        int number = 0;
        known = voices();
        for (Voice voice : known) {
            String country = country(voice);
            number = country.equals(before) ? number + 1 : 1;
            before = country;
            String name = "Device voice " + number + " · " + country;
            list.put(new JSONObject().put("id", voice.getName()).put("name", name));
        }
        return list;
    }

    synchronized byte[] speak(String text, String id, float rate) throws Problem, InterruptedException, IOException {
        if (speech == null || known.isEmpty()) known = voices();
        if (known.isEmpty()) throw new Problem(NONE);
        Voice voice = known.get(0);
        for (Voice each : known) if (each.getName().equals(id)) voice = each;
        speech.setVoice(voice);
        speech.setSpeechRate(rate * 0.93f);
        String name = UUID.randomUUID().toString();
        File file = app.papers.passing(name);
        done = new CompletableFuture<>();
        try {
            boolean spoken =
                    speech.synthesizeToFile(text, new Bundle(), file, name) == TextToSpeech.SUCCESS
                            && done.get(60, TimeUnit.SECONDS);
            if (!spoken) throw new Problem("The device voice did not speak. Try another voice.");
            return sound(Papers.all(new FileInputStream(file)));
        } catch (ExecutionException | TimeoutException | Problem e) {
            // The speech service may have been updated or stopped. The next sentence starts it again.
            speech.shutdown();
            speech = null;
            throw new Problem("The device voice did not speak. Try another voice.");
        } finally {
            Papers.remove(file);
        }
    }

    private List<Voice> voices() throws InterruptedException {
        if (speech != null) return english();
        speech = open();
        List<Voice> list = english();
        // A speech service that has just started needs a moment until it knows its voices.
        for (int i = 0; i < 10 && speech != null && list.isEmpty(); i++) {
            Thread.sleep(200);
            list = english();
        }
        return list;
    }

    private List<Voice> english() {
        List<Voice> list = new ArrayList<>();
        Set<Voice> all = speech == null ? null : speech.getVoices();
        if (all == null) return list;
        for (Voice voice : all) {
            boolean missing = voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED);
            boolean english = voice.getLocale().getLanguage().startsWith("en");
            if (english && !missing && !voice.isNetworkConnectionRequired()) list.add(voice);
        }
        list.sort(
                Comparator.comparing((Voice voice) -> !voice.getLocale().getCountry().startsWith("US"))
                        .thenComparing(DeviceVoices::country)
                        .thenComparing(Voice::getName));
        return list;
    }

    private static String country(Voice voice) {
        String country = voice.getLocale().getDisplayCountry(Locale.US);
        return country.isEmpty() ? "English" : country;
    }

    private TextToSpeech open() throws InterruptedException {
        CompletableFuture<Boolean> started = new CompletableFuture<>();
        TextToSpeech next = new TextToSpeech(app, status -> started.complete(status == TextToSpeech.SUCCESS));
        next.setOnUtteranceProgressListener(
                new UtteranceProgressListener() {
                    @Override
                    public void onStart(String name) {}

                    @Override
                    public void onDone(String name) {
                        done.complete(true);
                    }

                    @Override
                    public void onError(String name) {
                        done.complete(false);
                    }

                    @Override
                    public void onError(String name, int code) {
                        done.complete(false);
                    }
                });
        try {
            if (started.get(20, TimeUnit.SECONDS)) return next;
        } catch (ExecutionException | TimeoutException e) {
            Log.w("Folio", "The speech service did not start", e);
        }
        next.shutdown();
        return null;
    }

    /** The sound of a WAV file. */
    static byte[] sound(byte[] wav) throws Problem {
        ByteBuffer bytes = ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN);
        int kind = 0, channels = 0, hz = 0, bits = 0;
        for (int at = 12; at + 8 <= wav.length; ) {
            int name = bytes.getInt(at), size = bytes.getInt(at + 4);
            at += 8;
            if (size < 0 || size > wav.length - at) size = wav.length - at;
            if (name == 0x20746d66 && size >= 16) { // "fmt "
                kind = bytes.getShort(at);
                channels = bytes.getShort(at + 2);
                hz = bytes.getInt(at + 4);
                bits = bytes.getShort(at + 14);
            } else if (name == 0x61746164 && hz > 0 && channels > 0 && bits >= 8) { // "data"
                int step = channels * bits / 8;
                FloatBuffer sound = FloatBuffer.allocate(size / step);
                for (int end = at + size - step; at <= end; at += step) {
                    if (kind == 3) sound.put(bytes.getFloat(at));
                    else if (bits == 16) sound.put(bytes.getShort(at) / 32768f);
                    else sound.put(((wav[at] & 255) - 128) / 128f);
                }
                sound.flip();
                return Speech.pack(hz, sound);
            }
            at += size + (size & 1);
        }
        throw new Problem("The device voice did not speak. Try another voice.");
    }
}
