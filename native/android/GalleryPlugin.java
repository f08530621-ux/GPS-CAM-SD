package com.sudiptadas.gpscamsd;
import android.Manifest;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(name = "Gallery", permissions = {
    @Permission(alias = "legacyStorage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE })
})
public class GalleryPlugin extends Plugin {
    @PluginMethod
    public void saveImage(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
            && getPermissionState("legacyStorage") != PermissionState.GRANTED) {
            requestPermissionForAlias("legacyStorage", call, "legacyStoragePermissionCallback");
            return;
        }
        saveImageToGallery(call);
    }
    @PermissionCallback
    private void legacyStoragePermissionCallback(PluginCall call) {
        if (getPermissionState("legacyStorage") == PermissionState.GRANTED) saveImageToGallery(call);
        else call.reject("Storage permission was denied. Allow file access to save the image to Gallery.");
    }
    private void saveImageToGallery(PluginCall call) {
        String encoded = call.getString("data");
        String requestedName = call.getString("fileName");
        if (encoded == null || encoded.trim().isEmpty()) { call.reject("The JPEG data is empty."); return; }
        String fileName = requestedName == null ? "GPS-Camera.jpg" : requestedName.replaceAll("[^A-Za-z0-9._-]", "_");
        if (!fileName.toLowerCase().endsWith(".jpg") && !fileName.toLowerCase().endsWith(".jpeg")) fileName += ".jpg";
        byte[] bytes;
        try { bytes = Base64.decode(encoded, Base64.DEFAULT); }
        catch (IllegalArgumentException error) { call.reject("The JPEG data could not be decoded.", error); return; }
        if (bytes.length == 0) { call.reject("The JPEG data is empty."); return; }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) saveWithMediaStore(call, bytes, fileName);
        else saveWithLegacyStorage(call, bytes, fileName);
    }
    private void saveWithMediaStore(PluginCall call, byte[] bytes, String fileName) {
        Uri imageUri = null;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/GPS Camera");
            values.put(MediaStore.Images.Media.DATE_TAKEN, System.currentTimeMillis());
            values.put(MediaStore.Images.Media.IS_PENDING, 1);
            imageUri = getContext().getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (imageUri == null) { call.reject("Android could not create a Gallery image entry."); return; }
            try (OutputStream output = getContext().getContentResolver().openOutputStream(imageUri, "w")) {
                if (output == null) throw new IllegalStateException("Android could not open the Gallery image.");
                output.write(bytes);
                output.flush();
            }
            ContentValues published = new ContentValues();
            published.put(MediaStore.Images.Media.IS_PENDING, 0);
            getContext().getContentResolver().update(imageUri, published, null, null);
            JSObject result = new JSObject();
            result.put("uri", imageUri.toString());
            result.put("fileName", fileName);
            result.put("relativePath", "Pictures/GPS Camera");
            call.resolve(result);
        } catch (Exception error) {
            if (imageUri != null) {
                try { getContext().getContentResolver().delete(imageUri, null, null); }
                catch (Exception ignored) { /* Preserve the original failure. */ }
            }
            call.reject("Could not save the JPEG to Android Gallery: " + error.getMessage(), error);
        }
    }
    @SuppressWarnings("deprecation")
    private void saveWithLegacyStorage(PluginCall call, byte[] bytes, String fileName) {
        File pictures = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
        File album = new File(pictures, "GPS Camera");
        if (!album.exists() && !album.mkdirs()) { call.reject("Could not create Pictures/GPS Camera on this device."); return; }
        File image = new File(album, fileName);
        try (FileOutputStream output = new FileOutputStream(image)) {
            output.write(bytes);
            output.flush();
            Intent scan = new Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE);
            scan.setData(Uri.fromFile(image));
            getContext().sendBroadcast(scan);
            JSObject result = new JSObject();
            result.put("uri", Uri.fromFile(image).toString());
            result.put("fileName", fileName);
            result.put("relativePath", "Pictures/GPS Camera");
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not save the JPEG to Pictures/GPS Camera: " + error.getMessage(), error);
        }
    }
}
