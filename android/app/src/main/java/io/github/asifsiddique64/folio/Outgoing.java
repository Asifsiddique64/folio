package io.github.asifsiddique64.folio;

import android.app.Activity;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import io.github.asifsiddique64.folio.Folio.Problem;
import java.io.File;
import java.io.FileNotFoundException;
import java.util.List;

/** Lets another app read a file that the reader shares with it, and no other file. */
public final class Outgoing extends ContentProvider {
    private static final String[] COLUMNS = {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};

    static void share(Activity window, String file, String name, String type) {
        Uri address =
                new Uri.Builder()
                        .scheme("content")
                        .authority(window.getPackageName() + ".outgoing")
                        .appendPath(file)
                        .appendPath(name)
                        .appendQueryParameter("type", type)
                        .build();
        Intent intent = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, address);
        intent.setClipData(ClipData.newRawUri(name, address));
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        ComponentName[] self = {new ComponentName(window, OpenActivity.class)};
        window.startActivity(Intent.createChooser(intent, null).putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, self));
    }

    private File file(Uri address) throws FileNotFoundException {
        List<String> path = address.getPathSegments();
        try {
            if (path.size() == 2 && getContext() != null) return Folio.of(getContext()).papers.passing(path.get(0));
        } catch (Problem e) {
            // It is not one of these files.
        }
        throw new FileNotFoundException(address.getPath());
    }

    @Override
    public ParcelFileDescriptor openFile(Uri address, String mode) throws FileNotFoundException {
        if (!mode.equals("r")) throw new FileNotFoundException("Only for reading");
        return ParcelFileDescriptor.open(file(address), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri address, String[] wanted, String where, String[] values, String order) {
        MatrixCursor found = new MatrixCursor(wanted == null ? COLUMNS : wanted);
        try {
            long size = file(address).length();
            MatrixCursor.RowBuilder row = found.newRow();
            row.add(OpenableColumns.DISPLAY_NAME, address.getLastPathSegment());
            row.add(OpenableColumns.SIZE, size);
        } catch (FileNotFoundException e) {
            // An empty answer says so.
        }
        return found;
    }

    @Override
    public String getType(Uri address) {
        return address.getQueryParameter("type");
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Uri insert(Uri address, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int delete(Uri address, String where, String[] values) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int update(Uri address, ContentValues values, String where, String[] args) {
        throw new UnsupportedOperationException();
    }
}
