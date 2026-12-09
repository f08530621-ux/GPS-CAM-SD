from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "com.sudiptadas.gpscamsd"
JAVA_DIR = ROOT / "android" / "app" / "src" / "main" / "java" / Path(*PACKAGE.split("."))
JAVA_DIR.mkdir(parents=True, exist_ok=True)
SOURCE = ROOT / "native" / "android" / "GalleryPlugin.java"
if not SOURCE.is_file():
    raise SystemExit("Missing native/android/GalleryPlugin.java")
(JAVA_DIR / "GalleryPlugin.java").write_text(SOURCE.read_text(encoding="utf-8"), encoding="utf-8")
(JAVA_DIR / "MainActivity.java").write_text(
    """package com.sudiptadas.gpscamsd;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GalleryPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
""",
    encoding="utf-8",
)
manifest = ROOT / "android" / "app" / "src" / "main" / "AndroidManifest.xml"
content = manifest.read_text(encoding="utf-8")
permission = '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />'
if "android.permission.WRITE_EXTERNAL_STORAGE" not in content:
    start = content.find("<manifest")
    end = content.find(">", start)
    if start < 0 or end < 0:
        raise SystemExit("Could not locate Android manifest root.")
    content = content[:end + 1] + "\\n    " + permission + content[end + 1:]
    manifest.write_text(content, encoding="utf-8")
print("Installed native Android Gallery plugin.")
