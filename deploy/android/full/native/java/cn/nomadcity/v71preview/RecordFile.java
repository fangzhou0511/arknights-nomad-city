package cn.nomadcity.v71preview;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;

/** 「导出记录 → 分享」时，对方 App 从这里读文件。只有最近导出的那一个。 */
public class RecordFile extends ContentProvider {
    static final String TYPE = "application/octet-stream";

    private static File folder(Context context) {
        return new File(context.getCacheDir(), "record");
    }

    static String typeOf(String name) {
        return name!=null&&name.endsWith(".png")?"image/png":name!=null&&name.endsWith(".json.gz")?"application/gzip":TYPE;
    }

    static Uri keep(Context context, String name, byte[] data) throws IOException {
        if(name==null||name.contains("/")||name.contains(".."))throw new IOException("无效文件名");
        File folder = folder(context);
        folder.mkdirs();
        File[] old = folder.listFiles();
        if (old != null) for (File file : old) file.delete();
        try (FileOutputStream out = new FileOutputStream(new File(folder, name))) {
            out.write(data);
        }
        return new Uri.Builder().scheme("content").authority(context.getPackageName()+".record").appendPath(name).build();
    }

    private File file(Uri uri) throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        File file = new File(folder(getContext()), name == null ? "" : name);
        // 名字里带斜杠的不认，只给这个文件夹里的。
        if (name == null || name.contains("/") || name.equals("..") || !file.isFile())
            throw new FileNotFoundException(String.valueOf(uri));
        return file;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("只能读");
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri uri, String[] wanted, String where, String[] args, String order) {
        String[] columns = wanted != null ? wanted
                : new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor answer = new MatrixCursor(columns, 1);
        try {
            File file = file(uri);
            MatrixCursor.RowBuilder row = answer.newRow();
            for (String column : columns)
                row.add(OpenableColumns.DISPLAY_NAME.equals(column) ? file.getName()
                        : OpenableColumns.SIZE.equals(column) ? (Object) file.length() : null);
        } catch (FileNotFoundException gone) {
            // 没有这个文件就回空表。
        }
        return answer;
    }

    @Override
    public String getType(Uri uri) {
        return typeOf(uri.getLastPathSegment());
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int delete(Uri uri, String where, String[] args) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int update(Uri uri, ContentValues values, String where, String[] args) {
        throw new UnsupportedOperationException();
    }
}
