package io.github.asifsiddique64.folio;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

/**
 * Takes a PDF from another app, or the link back from the page of a sign-in, and brings the only window
 * of Folio to the front with it.
 */
public final class OpenActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Intent given = getIntent();
        Uri paper = given.getData();
        if (Intent.ACTION_SEND.equals(given.getAction())) paper = given.getParcelableExtra(Intent.EXTRA_STREAM);
        Intent next = new Intent(this, MainActivity.class);
        next.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        // A path to a file could also lead to the files of Folio itself.
        if (paper != null && "content".equals(paper.getScheme())) next.setAction(Intent.ACTION_VIEW).setData(paper);
        try {
            startActivity(new Intent(next).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
        } catch (SecurityException e) {
            Log.i("Folio", "The permission to read the PDF cannot be passed on", e);
            startActivity(next);
        }
        finish();
    }
}
