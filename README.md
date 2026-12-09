# GPS Camera

A mobile-first GPS Camera application built with React, TypeScript, Vite, Tailwind CSS 4, IndexedDB, Canvas, EXIF tooling and Capacitor 8 for Android packaging.

**Repository:** https://github.com/f08530621-ux/GPS-CAM-SD  
**App ID:** `com.sudiptadas.gpscamsd`

## Workflows

### 1. Direct camera

- Opens the rear camera by default using `navigator.mediaDevices.getUserMedia()`.
- Supports front/rear switching, resolution presets, and torch/zoom when the active camera track exposes those controls.
- Records a device capture timestamp and requests device GPS after capture. If GPS is denied or unavailable, the photograph is still captured.
- Keeps the actual capture record separate from any later displayed/edited timestamp or location.
- Uses a 1440p maximum camera stream, a 30 fps cap and asynchronous JPEG encoding for more responsive Android capture.
- Newly captured photos skip unnecessary EXIF parsing; imported photos still read available EXIF values.

### 2. Camera with custom location

- Captures from the same live camera.
- Accepts manual latitude/longitude, OpenStreetMap place search and map-pin selection.
- Supports a manually selected date/time and a display timezone.
- Labels manual values in the watermark and keeps an available original capture GPS/time record separately.

### 3. Upload photo

- Supports JPEG, PNG and WebP uploads.
- Reads available EXIF date, camera and GPS values before editing.
- Keeps the source image unchanged during editing. My Photos stores the stamped JPEG; when local storage is tight, the app removes duplicate saved source blobs and retains the finished export.
- HEIC/HEIF is detected and reported with a conversion instruction; browser HEIC decoding is not assumed.

## Photo editor

- Crop by percentage edges, rotate in 90-degree steps, choose one of three overlays, switch between horizontal/landscape and vertical/portrait, set bottom-left/right positioning, opacity, text scale, text colour, displayed address/coordinates, GPS Camera logo visibility, mini-map inset and JPEG quality.
- Generates a new JPEG through Canvas; the original input is never overwritten.
- Uses the supplied GPS Map Camera sample layout: a full-width translucent bottom band, large left map inset and red pin, place title with India flag when applicable, address, decimal latitude/longitude, weekday/date/time/timezone and a compact top-right GPS Map Camera signature. Map tiles remain OpenStreetMap with visible attribution; the app does not fabricate Google Maps branding.
- Writes GPS latitude/longitude, reference directions and date/time EXIF fields when the browser library can encode them. For JPEG uploads it attempts to carry forward compatible source EXIF fields, removes stale image dimensions/orientation after rendering, and explicitly replaces GPS values when the selected location is manual.
- Manual values remain identified in the editing interface and metadata. The exported label stays uncluttered and does not print source-status banners.

## Local data and offline behaviour

- IndexedDB stores and verifies the finished stamped JPEGs and favourite locations. The app does not duplicate every source image in the photo library, reducing WebView storage use.
- In the Android APK, the same save action also writes a JPEG to Android MediaStore under `Pictures/GPS Camera`, so it appears in device Gallery/Photos apps. Android 10+ uses scoped MediaStore insertion; Android 9 and earlier request legacy write permission.
- Recent locations are stored in local storage.
- Core camera capture, manual coordinate entry, crop/rotate, watermark rendering, JPEG export, local photo history and saved locations work without a backend. A previously installed PWA can load its cached application shell offline.
- Search, reverse geocoding and live mini-map tiles are online-only. Place search and reverse geocoding use OpenStreetMap Nominatim; mini-map tiles use OpenStreetMap tiles with attribution embedded in the exported photo. When enabled, tile requests disclose the approximate map area requested to OpenStreetMap; the photograph itself is not uploaded. The mini-map is omitted when offline or when tile loading fails; map data is not fabricated or bundled.
- No analytics, accounts, cloud upload or app backend are included.

## Technology

The dependency ranges are recorded in `package.json`; npm resolves compatible stable patch releases at install time. Main stack at project creation:

| Component | Version line | Purpose |
|---|---:|---|
| React | 19.3 | UI |
| TypeScript | 5.9 | Type checking |
| Vite | 8.4 | Build tooling |
| Tailwind CSS | 4.3 | Utility CSS integration |
| Capacitor | 8.6 | Android WebView package |
| vite-plugin-pwa | 2.0 | Manifest and Workbox service worker |
| idb | 8.x | IndexedDB helpers |
| exifr | 7.x | EXIF reading |
| piexifjs | 1.x | JPEG EXIF writing |
| Leaflet | 1.9 | Optional online map picker |
| lucide-react | 1.x | UI icons |

The app uses `base: './'` and hash-free in-app state navigation so the same build can run from a GitHub Pages project path and Capacitor's local web assets.

## Run locally

Requirements: Node.js 22.12+ (Node 22 LTS recommended) and npm.

```bash
git clone https://github.com/f08530621-ux/GPS-CAM-SD.git
cd GPS-CAM-SD
npm install
npm run dev
```

Open the local HTTPS-capable environment or Vite's localhost URL shown in the terminal. Browsers normally treat `localhost` as a secure context. Camera and geolocation permissions are required; grant them only when prompted.

Production build and checks:

```bash
npm run typecheck
npm run build
npm run preview
```

## Publish to GitHub Pages

1. Create or use the public repository `f08530621-ux/GPS-CAM-SD`.
2. Upload or push the repository files to the `main` branch. Do not upload `node_modules`, `dist` or generated `android` folders.
3. In GitHub, open **Settings → Pages**.
4. Under **Build and deployment**, select **GitHub Actions** as the source.
5. Push to `main`. The workflow `.github/workflows/deploy-pages.yml` installs npm dependencies, type-checks, builds the PWA and deploys `dist` to GitHub Pages.
6. Open `https://f08530621-ux.github.io/GPS-CAM-SD/` on Android Chrome.
7. In Chrome, open the browser menu and select **Install app** or **Add to Home screen**. The exact menu text varies by Chrome version/device.

The site is served over HTTPS by GitHub Pages. Do not test camera permissions from an insecure non-localhost HTTP origin.

## Build an Android APK on GitHub

The repository includes `.github/workflows/android-apk.yml`.

- Every push to `main` and every pull request runs the Android build.
- On GitHub, open **Actions → Android APK → latest successful run → Artifacts → gps-camera-sd-android-debug** and download the ZIP. It contains `app-debug.apk`.
- The workflow also supports **Run workflow** from the Actions tab.
- The dedicated **Publish Android release** workflow publishes a permanent GitHub Release when `.github/release-version.txt` changes on `main`. The current release target is **v1.1.3**.
- The release workflow uses a privately signed `app-release.apk` when all four Android signing secrets are configured. Otherwise, it publishes an installable debug-signed APK and marks it clearly as a test/sideload build.
- For a stable signing identity and in-place upgrades, create a private Android keystore and add these GitHub repository Actions secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Do not commit the keystore or passwords to the repository. On Windows, generate the Base64 secret with `[Convert]::ToBase64String([IO.File]::ReadAllBytes("release-key.jks"))`; on Linux/macOS use `base64 -w 0 release-key.jks`.
- For a future release, update both `package.json`'s version and `.github/release-version.txt` (for example, `v1.1.4`) in one commit to `main`. The release workflow validates the version, builds Android and creates the GitHub Release automatically.

### Android installation

1. Download the APK from the workflow artifact or GitHub Release and extract it from the ZIP if applicable.
2. Open the APK on Android and allow installation from that source when Android asks.
3. Open GPS Camera and grant camera/location permissions only when needed.
4. For updates, install builds signed with the same signing key. Debug signing keys generated on different CI runners may differ, in which case Android requires uninstalling the prior test build first.

## Android build locally (optional)

Install Android Studio and the Android SDK, then run:

```bash
npm install
npm run build
npx cap add android
npx cap sync android
npx cap open android
```

In Android Studio, build **Build → Build Bundle(s) / APK(s) → Build APK(s)**, or use `cd android && ./gradlew assembleDebug` on Linux/macOS.

The CI workflow adds the camera and location permissions to the generated Android manifest before Gradle assembles the debug APK.

## Optional online services

- **Nominatim / OpenStreetMap:** address and place search, reverse geocoding, interactive map tiles. These features require internet. Use responsibly and retain OpenStreetMap attribution; public Nominatim is rate-limited and is not a high-volume production geocoder.
- **Weather:** not enabled. The app does not fabricate weather values; a weather provider/API and attribution would be needed before adding this feature.
- **Cloud backup:** not implemented. Images remain on the device.

## Important browser and device limitations

- Camera and geolocation require a secure context (HTTPS, or localhost during development), browser permission and hardware availability.
- Flash and zoom are optional browser track capabilities; their presence depends on the camera, Android WebView and device vendor.
- Browser camera resolution constraints are requests, not guarantees. The actual capture dimensions are taken from the returned video stream.
- Some Android browsers/WebViews may not expose every camera lens or torch control. Upload-photo remains an alternative.
- EXIF editing is JPEG-oriented. PNG/WebP input is rendered to JPEG for a broadly compatible EXIF output. HEIC/HEIF must be converted first.
- EXIF libraries cannot guarantee preservation of every proprietary maker note, depth map, motion photo segment, HDR gain map or vendor-specific field. The original upload is retained untouched in local history.
- Browser/device clocks and user-entered metadata can be inaccurate. The watermark and metadata are descriptive records, not a cryptographic proof of where or when a photo was taken.
- IndexedDB storage may be cleared by the user, browser cleanup or device storage policy. Download important exports for durable backup.
- Map tiles may not load offline; previously downloaded tile caching is best-effort only.

## Manual QA checklist

After deployment, test on a physical Android phone and a desktop browser:

- [ ] Allow and deny camera permissions; verify the error state and retry button.
- [ ] Capture with rear/front camera, switch lens, test flash and zoom where available.
- [ ] Deny GPS and verify capture still works; then allow GPS and confirm coordinates.
- [ ] Set manual coordinates, search a place, select a map pin and save a favourite.
- [ ] Edit displayed date/time and timezone; verify the manual-source label.
- [ ] Upload JPEG/PNG/WebP; verify HEIC warning and original-photo metadata display.
- [ ] Crop, rotate, select each watermark template, change size/opacity/position and generate preview.
- [ ] Download the JPEG and inspect the overlay and EXIF GPS/date fields with an EXIF viewer.
- [ ] Save to My Photos, reopen the history and delete a saved photo/location.
- [ ] Install the PWA, enable airplane mode and test the cached shell, manual locations and local export.
- [ ] Run **Settings → Delete all** and verify local history/favourites are removed.

## License and attribution

This project is released under the MIT License. It uses OpenStreetMap data/tiles for online location tools; OpenStreetMap attribution is shown in the map. Third-party package licenses remain those published by their respective maintainers.
