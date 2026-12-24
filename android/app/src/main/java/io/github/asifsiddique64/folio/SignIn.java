package io.github.asifsiddique64.folio;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import io.github.asifsiddique64.folio.Folio.Problem;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Google and Microsoft sign in only in a real browser. Their answer goes to an address that exists only
 * on this phone and only while Folio waits for it.
 */
final class SignIn {
    private static final String TOKENS = "https://login.microsoftonline.com/common/oauth2/v2.0/token";
    private static final long PATIENCE = 10 * 60_000;
    private static final String PAGE =
            "<!doctype html><html lang='en'><meta charset='utf-8'><title>Folio</title>"
                    + "<meta name='viewport' content='width=device-width'>"
                    + "<body style='font: 18px/1.5 system-ui; margin: 20vh auto; max-width: 26em; padding: 0 1em; text-align: center'>"
                    + "<h1 style='font-size: 26px'>Signed in</h1><p>Folio has the answer. You can close this page.</p>"
                    + "<p><a id='back' style='background: #0d7069; border-radius: 12px; color: #fff; display: inline-block; padding: 12px 24px; text-decoration: none' "
                    + "href='%s://back'>Go back to Folio</a></p>"
                    + "<script>location.href = document.getElementById('back').href</script>";

    private final Folio app;
    private final Runnable end = this::close;
    private List<ServerSocket> doors = new ArrayList<>();
    private String expected;

    SignIn(Folio app) {
        this.app = app;
    }

    /** Begins to wait and returns the address. */
    synchronized String listen(String host) throws IOException {
        close();
        ServerSocket door = new ServerSocket(0, 8, InetAddress.getByAddress(new byte[] {127, 0, 0, 1}));
        doors.add(door);
        if (host.equals("localhost")) {
            // A browser may try the newer kind of address first.
            byte[] newer = new byte[16];
            newer[15] = 1;
            try {
                doors.add(new ServerSocket(door.getLocalPort(), 8, InetAddress.getByAddress(newer)));
            } catch (IOException e) {
                Log.i("Folio", "Only one address for the sign-in", e);
            }
        }
        for (ServerSocket each : doors) app.work.execute(() -> serve(each));
        app.main.postDelayed(end, PATIENCE);
        return "http://" + host + ":" + door.getLocalPort();
    }

    /** Opens the sign-in. The browser shows it above Folio if it can. */
    void browse(Activity window, String address, String state) throws Problem {
        synchronized (this) {
            expected = state;
        }
        Bundle tab = new Bundle();
        tab.putBinder("android.support.customtabs.extra.SESSION", null);
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(address)).putExtras(tab);
        try {
            window.startActivity(intent);
        } catch (ActivityNotFoundException e) {
            close();
            throw new Problem("Install a browser first. The sign-in opens there.");
        }
        Waiting.start(window);
    }

    /** Ends the waiting, also when there was none. */
    synchronized void close() {
        app.main.removeCallbacks(end);
        for (ServerSocket door : doors) {
            try {
                door.close();
            } catch (IOException e) {
                Log.i("Folio", "Already closed", e);
            }
        }
        doors = new ArrayList<>();
        expected = null;
        Waiting.stop(app);
    }

    private void serve(ServerSocket door) {
        try {
            while (true) {
                Socket browser = door.accept();
                app.work.execute(() -> answer(browser));
            }
        } catch (IOException e) {
            Log.i("Folio", "No longer waiting for a sign-in");
        }
    }

    private void answer(Socket browser) {
        try (Socket socket = browser;
                OutputStream out = socket.getOutputStream()) {
            socket.setSoTimeout(10_000);
            // Such as GET /auth.html?state=…&code=… HTTP/1.1
            String[] request = head(socket.getInputStream()).split(" ", 3);
            Uri address = Uri.parse("http://localhost" + (request.length == 3 ? request[1] : ""));
            boolean right = request[0].equals("GET") && take(address.getQueryParameter("state"));
            if (right) app.tell("answer", address.getEncodedQuery());
            // The link leads to OpenActivity.
            String text = right ? PAGE.replace("%s", app.getPackageName()) : "Not found";
            byte[] page = text.getBytes(StandardCharsets.UTF_8);
            String head =
                    (right ? "HTTP/1.1 200 OK\r\nContent-Type: text/html" : "HTTP/1.1 404 Not Found\r\nContent-Type: text/plain")
                            + "\r\nContent-Length: " + page.length
                            + "\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n";
            out.write(head.getBytes(StandardCharsets.US_ASCII));
            out.write(page);
            out.flush();
            if (right) close();
        } catch (IOException | RuntimeException e) {
            Log.w("Folio", "A request to the sign-in address did not work", e);
        }
    }

    /** Whether this is the answer that Folio waits for. It counts once. */
    private synchronized boolean take(String state) {
        if (expected == null || !expected.equals(state)) return false;
        expected = null;
        return true;
    }

    /** The head of a request, up to its empty line. */
    private static String head(InputStream in) throws IOException {
        StringBuilder head = new StringBuilder();
        for (int c = in.read(); c >= 0 && head.length() < 65536; c = in.read()) {
            head.append((char) c);
            if (c == '\n' && head.indexOf("\r\n\r\n", head.length() - 4) >= 0) break;
        }
        return head.toString();
    }

    /** Asks Microsoft for tokens. It refuses such a request when it comes from a web page. */
    static JSONObject microsoft(String form) throws JSONException, Problem {
        try {
            HttpURLConnection request = (HttpURLConnection) new URL(TOKENS).openConnection();
            request.setConnectTimeout(20_000);
            request.setReadTimeout(20_000);
            request.setInstanceFollowRedirects(false);
            request.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");
            request.setRequestProperty("User-Agent", "Folio");
            request.setDoOutput(true);
            try (OutputStream out = request.getOutputStream()) {
                out.write(form.getBytes(StandardCharsets.UTF_8));
            }
            boolean fine = request.getResponseCode() < 400;
            byte[] reply = Papers.all(fine ? request.getInputStream() : request.getErrorStream());
            return new JSONObject(new String(reply, StandardCharsets.UTF_8));
        } catch (IOException e) {
            Log.i("Folio", "No answer from Microsoft", e);
            throw new Problem("Microsoft could not be reached. Check your internet connection.");
        }
    }
}
