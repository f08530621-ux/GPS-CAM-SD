import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import {
  Aperture, ArrowLeftRight, Camera, Check, ChevronDown, Clock3,
  Copy, Crosshair, Download, FileImage, Focus, ImagePlus, Info, LocateFixed, Pencil,
  MapPin, MapPinned, Menu, Minus, Plus, RotateCcw, RotateCw, Save, Search,
  Settings2, ShieldCheck, Smartphone, Trash2, Upload, X
} from 'lucide-react';
import MapPicker from './components/MapPicker';
import { clearAllLocalData, deleteLocation, deletePhoto, getLocations, getPhotos, saveLocation, savePhoto } from './lib/db';
import { blobToImage, readExif, renderStampedImage, type WatermarkOptions } from './lib/image';
import { coordinatesAreValid, currentTimezone, decimalToDms, emptyLocation, formatCoordinates, getDeviceLocation, reverseGeocode, searchPlaces } from './lib/location';
import type { CropRect, ExifSummary, GeoLocation, Mode, PhotoRecord, SavedLocation, Tab } from './types';

const NAV_ITEMS: Array<{ id: Tab; label: string; icon: typeof Camera }> = [
  { id: 'camera', label: 'Camera', icon: Camera },
  { id: 'custom', label: 'Custom camera', icon: Settings2 },
  { id: 'upload', label: 'Upload photo', icon: Upload },
  { id: 'photos', label: 'My photos', icon: FileImage },
  { id: 'locations', label: 'Locations', icon: MapPinned },
  { id: 'settings', label: 'Settings', icon: Settings2 }
];

const TIMEZONES = ['Local device', 'Asia/Kolkata', 'UTC', 'Asia/Dubai', 'Asia/Singapore', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney'];

interface NativeGalleryPlugin {
  saveImage(options: { data: string; fileName: string }): Promise<{ uri: string; fileName: string; relativePath: string }>;
}
const NativeGallery = registerPlugin<NativeGalleryPlugin>('Gallery');
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === 'string' ? reader.result : '';
      const comma = value.indexOf(',');
      if (comma < 0) reject(new Error('Could not prepare the JPEG for Android Gallery.'));
      else resolve(value.slice(comma + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the finished JPEG.'));
    reader.readAsDataURL(blob);
  });
}
async function saveBlobToAndroidGallery(blob: Blob, fileName: string) {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Gallery')) {
    throw new Error('The Android Gallery writer is unavailable. Install the latest GPS Camera APK.');
  }
  return NativeGallery.saveImage({ data: await blobToBase64(blob), fileName });
}

function toLocalInputValue(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function dateInputFromExif(value?: string) {
  if (!value) return '';
  const clean = value.replace(/^(\d{4}):(\d{2}):(\d{2})\s/, '$1-$2-$3T');
  const date = new Date(clean);
  return Number.isNaN(date.getTime()) ? '' : toLocalInputValue(date);
}

function displayDate(value: string, timezone: string, use24h: boolean) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const timeZone = timezone === 'Local device' ? currentTimezone() : timezone;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: !use24h, timeZone
    }).formatToParts(date);
    const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
    const dateText = part('weekday') + ', ' + part('day') + '/' + part('month') + '/' + part('year');
    const timeText = part('hour') + ':' + part('minute') + (use24h ? '' : ' ' + part('dayPeriod').toUpperCase());
    const zoneName = new Intl.DateTimeFormat('en-US', {
      timeZone, timeZoneName: 'longOffset'
    }).formatToParts(date).find((entry) => entry.type === 'timeZoneName')?.value ?? 'GMT';
    const zoneText = zoneName === 'GMT' ? 'GMT +00:00' : 'GMT ' + zoneName.replace(/^GMT/, '');
    return dateText + ' ' + timeText + ' ' + zoneText;
  } catch {
    return date.toLocaleString('en-GB') + ' GMT';
  }
}

function sourceLabel(source: GeoLocation['source']) {
  if (source === 'device-gps') return 'GPS AT CAPTURE';
  if (source === 'current-gps') return 'CURRENT GPS FIX';
  if (source === 'photo-exif') return 'PHOTO EXIF';
  if (source === 'manual') return 'MANUALLY SET';
  return 'NOT VERIFIED';
}


export default function App() {
  const [tab, setTab] = useState<Tab>('camera');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [resolution, setResolution] = useState<'high' | 'standard'>('high');
  const [torch, setTorch] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [zoomRange, setZoomRange] = useState({ min: 1, max: 1, supported: false });
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [captureTime, setCaptureTime] = useState<string | null>(null);
  const [timeSource, setTimeSource] = useState<'device' | 'photo-exif' | 'manual' | 'unknown'>('unknown');
  const [captureTimeSource, setCaptureTimeSource] = useState<'device' | 'photo-exif' | 'unknown'>('unknown');
  const [displayDateTime, setDisplayDateTime] = useState('');
  const [timeEdited, setTimeEdited] = useState(false);
  const [timeZone, setTimeZone] = useState('Local device');
  const [use24h, setUse24h] = useState(false);
  const [location, setLocation] = useState<GeoLocation>(emptyLocation());
  const [actualLocation, setActualLocation] = useState<GeoLocation>(emptyLocation());
  const [latitudeInput, setLatitudeInput] = useState('');
  const [longitudeInput, setLongitudeInput] = useState('');
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<SavedLocation[]>([]);
  const [placeLoading, setPlaceLoading] = useState(false);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [favorites, setFavorites] = useState<SavedLocation[]>([]);
  const [recent, setRecent] = useState<SavedLocation[]>([]);
  const [showMap, setShowMap] = useState(false);
  const [savedPhotos, setSavedPhotos] = useState<PhotoRecord[]>([]);
  const [exif, setExif] = useState<ExifSummary>({});
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [crop, setCrop] = useState<CropRect>({ x: 0, y: 0, width: 100, height: 100 });
  const [rotation, setRotation] = useState(0);
  const [template, setTemplate] = useState<WatermarkOptions['template']>('classic');
  const [position, setPosition] = useState<'left' | 'right'>('left');
  const [orientation, setOrientation] = useState<WatermarkOptions['orientation']>('horizontal');
  const [opacity, setOpacity] = useState(0.72);
  const [textScale, setTextScale] = useState(1);
  const [textColor, setTextColor] = useState('#ffffff');
  const [showAddress, setShowAddress] = useState(true);
  const [showCoordinates, setShowCoordinates] = useState(true);
  const [showBrand, setShowBrand] = useState(true);
  const [showMapPreview, setShowMapPreview] = useState(true);
  const [quality, setQuality] = useState(0.92);
  const [exportBlob, setExportBlob] = useState<Blob | null>(null);
  const [exportUrl, setExportUrl] = useState('');
  const [exportExif, setExportExif] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [savedToDevice, setSavedToDevice] = useState(false);
  const [showFinal, setShowFinal] = useState(false);
  const [savedPhotoId, setSavedPhotoId] = useState('');
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const mode: Mode = tab === 'custom' ? 'custom' : tab === 'upload' ? 'upload' : 'direct';
  const isCameraTab = tab === 'camera' || tab === 'custom';
  const hasImage = Boolean(sourceBlob);
  const deviceGalleryAvailable = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Gallery');

  const invalidateExport = () => {
    setExportBlob(null);
    setExportUrl('');
    setExportExif(false);
    setSavedPhotoId('');
    setSavedToDevice(false);
    setShowFinal(false);
  };

  const refreshLocalData = useCallback(async () => {
    try {
      const [photos, locations] = await Promise.all([getPhotos(), getLocations()]);
      setSavedPhotos(photos);
      setFavorites(locations);
    } catch {
      setError('Local storage is unavailable. Check this browser’s site storage settings.');
    }
  }, []);

  useEffect(() => { void refreshLocalData(); }, [refreshLocalData]);

  useEffect(() => {
    try {
      const cached = localStorage.getItem('gps-camera-recent-locations');
      if (cached) {
        const parsed: unknown = JSON.parse(cached);
        if (Array.isArray(parsed)) setRecent(parsed as SavedLocation[]);
        else localStorage.removeItem('gps-camera-recent-locations');
      }
    } catch {
      try { localStorage.removeItem('gps-camera-recent-locations'); } catch { /* Browser storage may be disabled. */ }
    }
    const handlePrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handlePrompt);
    return () => window.removeEventListener('beforeinstallprompt', handlePrompt);
  }, []);

  useEffect(() => {
    if (!cameraOpen || !isCameraTab || sourceBlob) return;
    if (!window.isSecureContext && window.location.hostname !== 'localhost') {
      setCameraError('Camera access requires HTTPS. Open the published GitHub Pages site or use localhost.');
      return;
    }
    let cancelled = false;
    const start = async () => {
      try {
        setCameraError('');
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is not available in this browser or WebView. Use a supported Android Chrome/WebView version, or upload a photograph.');
        streamRef.current?.getTracks().forEach((track) => track.stop());
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: facing },
            width: { ideal: resolution === 'high' ? 2560 : 1920, max: resolution === 'high' ? 2560 : 1920 },
            height: { ideal: resolution === 'high' ? 1440 : 1080, max: resolution === 'high' ? 1440 : 1080 },
            frameRate: { ideal: 30, max: 30 }
          }
        });
        if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return; }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        const track = stream.getVideoTracks()[0];
        const capabilities = track.getCapabilities() as MediaTrackCapabilities & { zoom?: { min: number; max: number }; torch?: boolean };
        if (capabilities.zoom) {
          setZoomRange({ min: capabilities.zoom.min, max: capabilities.zoom.max, supported: capabilities.zoom.max > capabilities.zoom.min });
          setZoom(capabilities.zoom.min);
        } else setZoomRange({ min: 1, max: 1, supported: false });
        setTorch(false);
      } catch (cameraFailure) {
        const message = cameraFailure instanceof DOMException && cameraFailure.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access in your browser or Android app settings, then retry.'
          : cameraFailure instanceof DOMException && cameraFailure.name === 'NotFoundError'
            ? 'No camera was found on this device. You can still use Upload Photo.'
            : cameraFailure instanceof Error ? cameraFailure.message : 'The camera could not be opened.';
        setCameraError(message);
      }
    };
    void start();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [cameraOpen, isCameraTab, sourceBlob, facing, resolution]);

  useEffect(() => () => {
    if (sourceUrl) URL.revokeObjectURL(sourceUrl);
  }, [sourceUrl]);

  useEffect(() => () => {
    if (exportUrl) URL.revokeObjectURL(exportUrl);
  }, [exportUrl]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    setLatitudeInput(location.latitude === null ? '' : String(location.latitude));
    setLongitudeInput(location.longitude === null ? '' : String(location.longitude));
  }, [location.latitude, location.longitude]);

  const setTabAndCloseMenu = (next: Tab) => {
    setTab(next);
    setMenuOpen(false);
    setError('');
    setNotice('');
    if (next !== 'camera' && next !== 'custom') {
      setCameraOpen(false);
      streamRef.current?.getTracks().forEach((track) => track.stop());
    }
  };

  const rememberRecent = (next: GeoLocation) => {
    if (next.latitude === null || next.longitude === null) return;
    const item: SavedLocation = {
      id: `recent-${next.latitude.toFixed(5)}-${next.longitude.toFixed(5)}`,
      name: next.name || 'Selected location', address: next.address, city: next.city, state: next.state, country: next.country,
      latitude: next.latitude, longitude: next.longitude, updatedAt: new Date().toISOString()
    };
    setRecent((current) => {
      const nextList = [item, ...current.filter((entry) => entry.id !== item.id)].slice(0, 12);
      try { localStorage.setItem('gps-camera-recent-locations', JSON.stringify(nextList)); }
      catch { /* Keep recent locations in memory when persistent storage is unavailable. */ }
      return nextList;
    });
  };

  const applyLocation = (next: GeoLocation) => {
    setLocation(next);
    setLatitudeInput(next.latitude === null ? '' : String(next.latitude));
    setLongitudeInput(next.longitude === null ? '' : String(next.longitude));
    rememberRecent(next);
    invalidateExport();
    setNotice(next.source === 'manual' ? 'Custom location selected. It will be labelled as manually set.' : 'Location information updated.');
  };

  const loadBlob = async (blob: Blob, name: string, imported: boolean, scanExif = true) => {
    const nextUrl = URL.createObjectURL(blob);
    setSourceBlob(blob);
    setSourceName(name);
    setSourceUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return nextUrl; });
    setExportBlob(null);
    setExportUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return ''; });
    setSavedPhotoId('');
    setSavedToDevice(false);
    setShowFinal(false);
    setCrop({ x: 0, y: 0, width: 100, height: 100 });
    setRotation(0);
    const metadata = scanExif ? await readExif(blob) : {};
    setExif(metadata);
    if (imported) {
      if (metadata.latitude !== undefined && metadata.longitude !== undefined && coordinatesAreValid(metadata.latitude, metadata.longitude)) {
        const fromFile: GeoLocation = {
          latitude: metadata.latitude, longitude: metadata.longitude, name: 'Original photo GPS', address: '', city: '', country: '', source: 'photo-exif'
        };
        setLocation(fromFile);
        setActualLocation(fromFile);
        setLatitudeInput(String(metadata.latitude));
        setLongitudeInput(String(metadata.longitude));
        void reverseGeocode(metadata.latitude, metadata.longitude).then((address) => {
          setLocation((current) => current.source === 'photo-exif'
            && current.latitude === metadata.latitude && current.longitude === metadata.longitude
            ? { ...fromFile, ...address, source: 'photo-exif' }
            : current);
          setActualLocation((current) => current.latitude === metadata.latitude && current.longitude === metadata.longitude
            ? { ...fromFile, ...address, source: 'photo-exif' }
            : current);
        }).catch(() => { /* Keep original EXIF coordinates if reverse geocoding is offline. */ });
      } else {
        setLocation(emptyLocation());
        setActualLocation(emptyLocation());
      }
      if (metadata.dateTimeOriginal) {
        const parsed = dateInputFromExif(metadata.dateTimeOriginal);
        setDisplayDateTime(parsed);
        setTimeSource(parsed ? 'photo-exif' : 'unknown');
        setCaptureTimeSource(parsed ? 'photo-exif' : 'unknown');
        setCaptureTime(parsed ? new Date(parsed).toISOString() : null);
      } else {
        setDisplayDateTime('');
        setCaptureTime(null);
        setTimeSource('unknown');
        setCaptureTimeSource('unknown');
      }
      setTimeEdited(false);
    }
    setNotice(imported ? 'Original photo loaded. The source file remains unchanged; edits will create a separate JPEG.' : 'Photo ready. Review the location and time before exporting.');
  };

  const startCamera = () => {
    setTab(tab === 'custom' ? 'custom' : 'camera');
    setCameraError('');
    setCameraOpen(true);
  };

  const capturePhoto = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError('The camera is not ready yet. Wait for the preview, then capture again.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) { setError('Could not prepare the camera image.'); return; }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.93));
    if (!blob) { setError('The camera could not encode this photograph.'); return; }
    const now = new Date();
    const captureIso = now.toISOString();
    setCaptureTime(captureIso);
    setTimeSource('device');
    setCaptureTimeSource('device');
    setDisplayDateTime(toLocalInputValue(now));
    setTimeEdited(false);
    setActualLocation(emptyLocation());
    if (tab === 'camera' || location.source !== 'manual') {
      setLocation(emptyLocation());
      setLatitudeInput('');
      setLongitudeInput('');
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
    await loadBlob(blob, `GPS-CAM-${now.toISOString().replace(/[:.]/g, '-')}.jpg`, false, false);
    if (tab === 'camera' || tab === 'custom') {
      void getDeviceLocation().then(async (gps) => {
        const capturedGps: GeoLocation = { ...gps, source: 'device-gps' };
        setActualLocation(capturedGps);
        setLocation((current) => current.source === 'manual' ? current : capturedGps);
        if (gps.latitude !== null && gps.longitude !== null) {
          try {
            const address = await reverseGeocode(gps.latitude, gps.longitude);
            setLocation((current) => current.source === 'manual' ? current : { ...capturedGps, ...address, source: 'device-gps' });
            setActualLocation({ ...capturedGps, ...address });
          } catch { /* GPS coordinates remain available without address lookup. */ }
        }
      }).catch((locationFailure: Error) => {
        setNotice(`Photo captured. ${locationFailure.message}`);
      });
    }
  };

  const retake = () => {
    if (tab === 'upload') {
      // Preserve the current photo if the user cancels the gallery picker.
      fileInputRef.current?.click();
      return;
    }
    setSourceBlob(null);
    setSourceName('');
    setSourceUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return ''; });
    setExportBlob(null);
    setExportUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return ''; });
    setSavedPhotoId('');
    setExif({});
    setShowFinal(false);
    setCameraOpen(true);
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const capabilities = track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean };
    if (!capabilities.torch) { setNotice('Flash is not supported by this camera/browser.'); return; }
    try {
      const next = !torch;
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorch(next);
    } catch { setNotice('Flash could not be changed on this device.'); }
  };

  const changeZoom = async (value: number) => {
    setZoom(value);
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try { await track.applyConstraints({ advanced: [{ zoom: value } as MediaTrackConstraintSet] }); }
    catch { setNotice('Zoom is unavailable for this camera lens.'); }
  };

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const type = file.type.toLowerCase();
    const ext = file.name.split('.').pop()?.toLowerCase();
    if (type === 'image/heic' || type === 'image/heif' || ext === 'heic' || ext === 'heif') {
      setError('HEIC/HEIF is not decoded consistently by mobile browsers. Convert it to JPEG or PNG on your device, then upload the converted copy. The original file is not changed.');
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(type)) {
      setError('Supported uploads are JPEG, PNG and WebP. HEIC/HEIF needs conversion before upload.');
      return;
    }
    try {
      await blobToImage(file);
      await loadBlob(file, file.name, true);
      setTab('upload');
      setCameraOpen(false);
      setError('');
    } catch (loadFailure) {
      setError(loadFailure instanceof Error ? loadFailure.message : 'This image could not be opened.');
    }
  };

  const useDeviceGps = async () => {
    setReverseLoading(true);
    setError('');
    try {
      const gps = await getDeviceLocation();
      let resolved = gps;
      try { resolved = { ...gps, ...(await reverseGeocode(gps.latitude!, gps.longitude!)) }; }
      catch { setNotice('GPS coordinates retrieved. Address lookup is unavailable offline.'); }
      applyLocation({ ...resolved, source: 'current-gps' });
    } catch (gpsFailure) {
      setError(gpsFailure instanceof Error ? gpsFailure.message : 'Unable to retrieve GPS location.');
    } finally { setReverseLoading(false); }
  };

  const useManualCoordinates = async () => {
    const latitude = Number(latitudeInput);
    const longitude = Number(longitudeInput);
    if (!latitudeInput.trim() || !longitudeInput.trim() || !coordinatesAreValid(latitude, longitude)) {
      setError('Enter a valid latitude (−90 to 90) and longitude (−180 to 180).');
      return;
    }
    const manual: GeoLocation = { ...location, latitude, longitude, name: location.name || 'Custom location', source: 'manual', updatedAt: new Date().toISOString() };
    setError('');
    try {
      const address = await reverseGeocode(latitude, longitude);
      applyLocation({ ...manual, ...address, source: 'manual' });
    } catch {
      applyLocation(manual);
      setNotice('Coordinates saved. Address lookup is unavailable offline; you can enter the place name manually.');
    }
  };

  const searchForPlace = async () => {
    if (!placeQuery.trim()) return;
    setPlaceLoading(true);
    setPlaceResults([]);
    setError('');
    try { setPlaceResults(await searchPlaces(placeQuery.trim())); }
    catch (searchFailure) { setError(searchFailure instanceof Error ? searchFailure.message : 'Place search failed. Check your connection.'); }
    finally { setPlaceLoading(false); }
  };

  const selectPlace = (place: SavedLocation) => {
    applyLocation({
      latitude: place.latitude, longitude: place.longitude, name: place.name, address: place.address,
      city: place.city, state: place.state, country: place.country, source: 'manual', updatedAt: new Date().toISOString()
    });
    setPlaceResults([]);
    setPlaceQuery(place.name);
  };

  const saveCurrentLocation = async () => {
    if (location.latitude === null || location.longitude === null) { setError('Choose a location before saving it.'); return; }
    const item: SavedLocation = {
      id: crypto.randomUUID(), name: location.name || 'Saved location', address: location.address,
      city: location.city, state: location.state, country: location.country, latitude: location.latitude, longitude: location.longitude,
      updatedAt: new Date().toISOString()
    };
    try {
      await saveLocation(item);
      await refreshLocalData();
      setNotice('Location saved on this device.');
    } catch { setError('Could not save this location. Check available device storage.'); }
  };

  const applySavedLocation = (item: SavedLocation) => {
    applyLocation({ latitude: item.latitude, longitude: item.longitude, name: item.name, address: item.address, city: item.city, state: item.state, country: item.country, source: 'manual' });
  };

  const handleMapPick = async (latitude: number, longitude: number) => {
    setShowMap(false);
    const next: GeoLocation = { latitude, longitude, name: 'Map-selected location', address: '', city: '', country: '', source: 'manual' };
    try { applyLocation({ ...next, ...(await reverseGeocode(latitude, longitude)), source: 'manual' }); }
    catch { applyLocation(next); }
  };

  const updateDateTime = (value: string) => {
    setDisplayDateTime(value);
    setTimeEdited(true);
    setTimeSource('manual');
    invalidateExport();
  };

  const makeWatermarkOptions = (): WatermarkOptions => ({
    template, position, orientation, opacity, textScale, color: textColor, showAddress, showCoordinates, showBrand, showMapPreview,
    dateTime: displayDate(displayDateTime, timeZone, use24h),
    dateTimeExif: displayDateTime,
    timeZone: timeZone === 'Local device' ? currentTimezone() : timeZone,
    location, quality
  });

  const generatePreview = async () => {
    if (!sourceBlob) return;
    setRendering(true);
    setError('');
    try {
      const generated = await renderStampedImage(sourceBlob, crop, rotation, makeWatermarkOptions());
      setExportBlob(generated.blob);
      setExportUrl((previous) => { if (previous) URL.revokeObjectURL(previous); return URL.createObjectURL(generated.blob); });
      setExportExif(generated.exifWritten);
      setShowFinal(true);
      setNotice('Stamped JPEG generated. Review it before saving or downloading.');
    } catch (renderFailure) {
      setError(renderFailure instanceof Error ? renderFailure.message : 'Could not render the GPS Camera watermark.');
    } finally { setRendering(false); }
  };

  const downloadExport = async () => {
    if (!exportBlob) return;
    const safeBaseName = (sourceName.replace(/\.[^.]+$/, '') || 'gps-camera-photo').replace(/[^a-z0-9._-]+/gi, '_');
    const fileName = safeBaseName + '-gps.jpg';
    const file = new File([exportBlob], fileName, { type: 'image/jpeg', lastModified: Date.now() });

    if (typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ title: 'GPS Camera photo', files: [file] });
        setNotice('Photo shared. Choose Save to device or your preferred destination in the share sheet.');
        return;
      } catch (shareFailure) {
        if (shareFailure instanceof DOMException && shareFailure.name === 'AbortError') return;
        // Fall back to a browser download when the system share sheet is unavailable.
      }
    }

    const url = URL.createObjectURL(exportBlob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setNotice('JPEG export started. Check your Downloads folder.');
  };

  const persistExport = async () => {
    if (!sourceBlob || !exportBlob || savingPhoto) return;
    const canSaveLocally = !savedPhotoId;
    const canSaveToGallery = deviceGalleryAvailable && !savedToDevice;
    if (!canSaveLocally && !canSaveToGallery) return;
    setSavingPhoto(true);
    setError('');
    setNotice('');

    const recordId = savedPhotoId || crypto.randomUUID();
    const safeBaseName = (sourceName.replace(/\\.[^.]+$/, '') || 'gps-camera-photo').replace(/[^a-z0-9._-]+/gi, '_');
    const fileName = `${safeBaseName}-gps-${new Date().toISOString().replace(/[:.]/g, '-')}.jpg`;
    const record: PhotoRecord = {
      id: recordId, createdAt: new Date().toISOString(),
      title: sourceName.replace(/\\.[^.]+$/, '') || 'GPS Camera photo',
      image: exportBlob, mimeType: exportBlob.type || 'image/jpeg',
      captureMode: mode, captureTime, timeSource: timeEdited ? 'manual' : timeSource, captureTimeSource,
      location: { ...location }, originalLocation: { ...actualLocation },
      exportHasEditedExif: exportExif
    };
    let localSaved = Boolean(savedPhotoId);
    let gallerySaved = savedToDevice;
    let localFailure = '';
    let galleryFailure = '';
    try {
      if (deviceGalleryAvailable && !gallerySaved) {
        await saveBlobToAndroidGallery(exportBlob, fileName);
        gallerySaved = true;
        setSavedToDevice(true);
      }
    } catch (failure) {
      galleryFailure = failure instanceof Error ? failure.message : 'Android could not write this photo to the shared Pictures folder.';
    }
    try {
      if (!localSaved) {
        await savePhoto(record);
        localSaved = true;
        setSavedPhotoId(record.id);
      }
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : '';
      localFailure = message === 'DEVICE_STORAGE_FULL'
        ? 'The app photo library is full. Delete older photos from My Photos and retry.'
        : 'The app could not confirm the saved photo in My Photos. Check app storage and retry.';
    }

    await refreshLocalData();
    if (localSaved && (!deviceGalleryAvailable || gallerySaved)) {
      setNotice(deviceGalleryAvailable
        ? 'Saved successfully to Android Gallery → Pictures/GPS Camera and to GPS Camera → My Photos.'
        : 'Saved successfully to GPS Camera → My Photos. Use Save / Share JPEG to export a copy to your device.');
    } else if (localSaved && galleryFailure) {
      setError(`Saved in GPS Camera → My Photos, but Android Gallery could not save the device copy: ${galleryFailure} Tap the save button again to retry.`);
    } else if (gallerySaved && localFailure) {
      setError(`The JPEG is saved in Android Gallery → Pictures/GPS Camera, but the app library copy failed: ${localFailure}`);
    } else {
      setError(localFailure || galleryFailure || 'The photo could not be saved. Your current export remains open; retry the save.');
    }
    setSavingPhoto(false);
  };

  const deleteLocalPhoto = async (id: string) => {
    try {
      await deletePhoto(id);
      await refreshLocalData();
      setNotice('Photo removed from local history.');
    } catch {
      setError('Could not delete this photo from local storage.');
    }
  };

  const deleteSavedLocation = async (id: string) => {
    try {
      await deleteLocation(id);
      await refreshLocalData();
      setNotice('Saved location removed from this device.');
    } catch {
      setError('Could not delete this saved location.');
    }
  };

  const editSavedLocation = async (item: SavedLocation) => {
    const name = window.prompt('Location name', item.name);
    if (name === null) return;
    const latitudeText = window.prompt('Latitude (−90 to 90)', String(item.latitude));
    if (latitudeText === null) return;
    const longitudeText = window.prompt('Longitude (−180 to 180)', String(item.longitude));
    if (longitudeText === null) return;
    const latitude = Number(latitudeText);
    const longitude = Number(longitudeText);
    if (!coordinatesAreValid(latitude, longitude)) {
      setError('Saved location was not changed: latitude or longitude is invalid.');
      return;
    }
    const address = window.prompt('Address (optional)', item.address);
    if (address === null) return;
    const updated: SavedLocation = { ...item, name: name.trim() || 'Saved location', latitude, longitude, address, updatedAt: new Date().toISOString() };
    try {
      await saveLocation(updated);
      await refreshLocalData();
      setNotice('Saved location updated on this device.');
    } catch {
      setError('Could not update this saved location. Check available device storage.');
    }
  };

  const clearData = async () => {
    if (!window.confirm('Delete all saved photos and favourite locations on this device? This cannot be undone.')) return;
    try {
      await clearAllLocalData();
      try { localStorage.removeItem('gps-camera-recent-locations'); } catch { /* IndexedDB cleanup has completed. */ }
      setRecent([]);
      setLocation(emptyLocation());
      setActualLocation(emptyLocation());
      await refreshLocalData();
      setNotice('All GPS Camera local data has been deleted.');
    } catch {
      setError('Could not delete local data. Check app storage and try again.');
    }
  };

  const previewImageUrl = showFinal && exportUrl ? exportUrl : sourceUrl;
  const hasCoordinates = location.latitude !== null && location.longitude !== null;
  const activeTitle = tab === 'camera' ? 'Direct camera' : tab === 'custom' ? 'Custom camera' : tab === 'upload' ? 'Upload photograph' : tab === 'photos' ? 'My photos' : tab === 'locations' ? 'Saved locations' : 'Settings';

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={() => setTabAndCloseMenu('camera')} aria-label="GPS Camera home">
          <img src="./icons/gps-cam-sd.svg" alt="" />
          <span><b>GPS CAMERA</b><small>LOCATION PHOTO STUDIO</small></span>
        </button>
        <div className="topbar-right">
          <span className="offline-indicator"><span className="status-dot" /> {navigator.onLine ? 'READY' : 'OFFLINE'}</span>
          {installPrompt && <button className="button button-small button-outline install-button" onClick={() => void installPrompt.prompt() }><Smartphone size={15} /> Install app</button>}
          <button className="menu-toggle" onClick={() => setMenuOpen((open) => !open)} aria-label="Toggle navigation"><Menu size={21} /></button>
        </div>
      </header>

      <div className={`app-layout ${menuOpen ? 'menu-open' : ''}`}>
        <aside className="sidebar">
          <div className="sidebar-caption">WORKSPACE</div>
          <nav>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const selected = tab === item.id;
              return <button key={item.id} className={`nav-item ${selected ? 'active' : ''}`} onClick={() => setTabAndCloseMenu(item.id)}>
                <Icon size={18} strokeWidth={1.8} /><span>{item.label}</span>{item.id === 'photos' && savedPhotos.length > 0 && <small>{savedPhotos.length}</small>}
              </button>;
            })}
          </nav>
          <div className="sidebar-bottom">
            <div className="privacy-card"><ShieldCheck size={19} /><div><b>Private by design</b><span>Photos stay on this device.</span></div></div>
            <div className="version-note">GPS CAMERA <span>v1.1.1</span></div>
          </div>
        </aside>

        <main className="main-content">
          <div className="page-heading">
            <div><span className="eyebrow">GPS CAMERA / {tab.toUpperCase()}</span><h1>{activeTitle}</h1><p>{tab === 'camera' ? 'Capture a photograph with device-recorded location and time.' : tab === 'custom' ? 'Capture a photo, then choose the exact place and displayed timestamp.' : tab === 'upload' ? 'Stamp an existing image without changing the original file.' : tab === 'photos' ? 'Your exported photographs, saved locally.' : tab === 'locations' ? 'Keep frequently used places ready for your next photo.' : 'Control storage, privacy and display preferences.'}</p></div>
            {hasImage && <span className="editing-pill"><span className="status-dot" /> EDITING PHOTO</span>}
          </div>

          {notice && <div className="notice-banner"><Check size={16} /> <span>{notice}</span><button onClick={() => setNotice('')} aria-label="Dismiss notice"><X size={15} /></button></div>}
          {error && <div className="error-banner"><Info size={16} /> <span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss error"><X size={15} /></button></div>}

          {(tab === 'camera' || tab === 'custom' || tab === 'upload') && (
            <>
              <div className="mode-switcher" role="tablist" aria-label="Photo workflow">
                <button className={tab === 'camera' ? 'selected' : ''} onClick={() => { setTab('camera'); setShowFinal(false); }}><Camera size={16} /> Direct camera</button>
                <button className={tab === 'custom' ? 'selected' : ''} onClick={() => { setTab('custom'); setShowFinal(false); }}><MapPinned size={16} /> Custom location</button>
                <button className={tab === 'upload' ? 'selected' : ''} onClick={() => { setTab('upload'); setCameraOpen(false); setShowFinal(false); }}><ImagePlus size={16} /> Upload photo</button>
              </div>

              <div className="studio-grid">
                <section className="preview-column">
                  <div className="panel preview-panel">
                    <div className="panel-topline"><div><span className="eyebrow">LIVE VIEW / OUTPUT</span><h2>{hasImage ? 'Photo preview' : 'Camera viewfinder'}</h2></div>
                      {hasImage && <span className="source-chip">{sourceName}</span>}
                    </div>
                    <div className={`viewfinder ${hasImage ? 'has-photo' : ''}`}>
                      {hasImage ? <img src={previewImageUrl} alt="Photo preview" /> : cameraOpen ? <video ref={videoRef} autoPlay muted playsInline /> : <div className="camera-placeholder"><div className="camera-placeholder-icon"><Aperture size={34} strokeWidth={1.4} /></div><b>Ready when you are</b><span>Open the camera to start a live preview.</span><button className="button button-primary" onClick={startCamera}><Camera size={17} /> Open camera</button></div>}
                      {!hasImage && cameraOpen && <div className="viewfinder-corners"><i /><i /><i /><i /></div>}
                      {hasImage && <div className="image-view-toggle"><button className={!showFinal ? 'active' : ''} onClick={() => setShowFinal(false)}>Original</button><button className={showFinal ? 'active' : ''} onClick={() => setShowFinal(true)} disabled={!exportUrl}>Stamped</button></div>}
                      {!hasImage && cameraOpen && <div className="viewfinder-badge"><span className="live-dot" /> LIVE</div>}
                    </div>
                    {!hasImage && cameraOpen && (
                      <div className="camera-toolbar">
                        <button className="icon-button" onClick={() => setFacing((current) => current === 'environment' ? 'user' : 'environment')} title="Switch camera"><ArrowLeftRight size={18} /></button>
                        <button className={`icon-button ${torch ? 'active' : ''}`} onClick={() => void toggleTorch()} title="Toggle flash"><Aperture size={18} /></button>
                        <label className="select-compact"><span>Quality</span><select value={resolution} onChange={(event) => setResolution(event.target.value as 'high' | 'standard')}><option value="high">High</option><option value="standard">Standard</option></select><ChevronDown size={13} /></label>
                        <button className="capture-button" onClick={() => void capturePhoto()} aria-label="Capture photograph"><span /></button>
                        <button className="icon-button" onClick={() => { setCameraOpen(false); setTab('upload'); fileInputRef.current?.click(); }} title="Choose from gallery"><ImagePlus size={19} /></button>
                      </div>
                    )}
                    {!hasImage && cameraOpen && zoomRange.supported && <div className="zoom-control"><Minus size={14} /><input type="range" min={zoomRange.min} max={zoomRange.max} step="0.1" value={zoom} onChange={(event) => void changeZoom(Number(event.target.value))} /><Plus size={14} /><span>{zoom.toFixed(1)}×</span></div>}
                    {cameraError && !hasImage && <div className="camera-error">{cameraError}<button className="text-button" onClick={startCamera}>Try again</button></div>}
                    {hasImage && <div className="after-capture-bar"><div><Check size={16} /><span>Original preserved · edits create a new JPEG</span></div><button className="text-button" onClick={retake}><RotateCcw size={15} /> {tab === 'upload' ? 'Choose another' : 'Retake'}</button></div>}
                  </div>

                  {hasImage && <div className="panel crop-panel">
                    <div className="panel-heading-row"><div><span className="eyebrow">IMAGE ADJUSTMENTS</span><h2>Crop & rotate</h2></div><button className="text-button" onClick={() => { invalidateExport(); setCrop({ x: 0, y: 0, width: 100, height: 100 }); setRotation(0); }}><RotateCcw size={14} /> Reset</button></div>
                    <div className="crop-sliders">
                      <label><span>Left edge <b>{crop.x}%</b></span><input type="range" min="0" max="80" value={crop.x} onChange={(event) => { invalidateExport(); setCrop((value) => ({ ...value, x: Math.min(Number(event.target.value), 100 - value.width) })); }} /></label>
                      <label><span>Top edge <b>{crop.y}%</b></span><input type="range" min="0" max="80" value={crop.y} onChange={(event) => { invalidateExport(); setCrop((value) => ({ ...value, y: Math.min(Number(event.target.value), 100 - value.height) })); }} /></label>
                      <label><span>Width <b>{crop.width}%</b></span><input type="range" min="20" max={100 - crop.x} value={crop.width} onChange={(event) => { invalidateExport(); setCrop((value) => ({ ...value, width: Number(event.target.value) })); }} /></label>
                      <label><span>Height <b>{crop.height}%</b></span><input type="range" min="20" max={100 - crop.y} value={crop.height} onChange={(event) => { invalidateExport(); setCrop((value) => ({ ...value, height: Number(event.target.value) })); }} /></label>
                    </div>
                    <div className="rotate-actions"><button className="button button-outline" onClick={() => { invalidateExport(); setRotation((value) => (value + 270) % 360); }}><RotateCcw size={15} /> Rotate left</button><button className="button button-outline" onClick={() => { invalidateExport(); setRotation((value) => (value + 90) % 360); }}><RotateCw size={15} /> Rotate right</button><span>{rotation}°</span></div>
                  </div>}
                </section>

                <section className="controls-column">
                  {tab === 'upload' && !hasImage && <div className="panel upload-panel">
                    <div className="upload-icon"><ImagePlus size={26} /></div><h2>Bring in a photograph</h2><p>Choose a JPEG, PNG or WebP image from your device. The original file is kept unchanged.</p>
                    <button className="button button-primary button-wide" onClick={() => fileInputRef.current?.click()}><Upload size={17} /> Browse gallery</button>
                    <span className="upload-support">JPEG · PNG · WEBP <b>·</b> HEIC needs conversion</span>
                  </div>}

                  {!hasImage && tab !== 'upload' && <div className="panel capture-info-panel">
                    <span className="eyebrow">CAPTURE MODE</span><h2>{tab === 'custom' ? 'Custom camera' : 'Direct capture'}</h2>
                    <p>{tab === 'custom' ? 'Use the camera as usual, then set a custom place or timestamp in the editor.' : 'The app records the device capture time and requests GPS location when available.'}</p>
                    {!cameraOpen && <button className="button button-primary button-wide" onClick={startCamera}><Camera size={17} /> Start camera</button>}
                    <div className="capture-checks"><div><Crosshair size={15} /><span>Device GPS permission</span><b>Optional</b></div><div><Clock3 size={15} /><span>Device date & time</span><b>Automatic</b></div><div><ShieldCheck size={15} /><span>Local image processing</span><b>On device</b></div></div>
                  </div>}

                  <div className="panel location-panel">
                    <div className="panel-heading-row"><div><span className="eyebrow">LOCATION DATA</span><h2>Photo location</h2></div><span className={`source-badge ${location.source === 'manual' ? 'manual' : ''}`}>{sourceLabel(location.source)}</span></div>
                    <div className="location-readout">
                      <div className="location-pin"><MapPin size={17} /></div>
                      <div className="location-readout-text"><b>{location.name || 'No location selected'}</b><span>{location.address || (hasCoordinates ? formatCoordinates(location.latitude, location.longitude) : 'Add GPS coordinates or search for a place')}</span></div>
                    </div>
                    {actualLocation.latitude !== null && (location.source === 'manual' || location.source === 'none') && <div className="original-data-note"><Info size={13} /><span>Original capture GPS: {formatCoordinates(actualLocation.latitude, actualLocation.longitude)} ({sourceLabel(actualLocation.source)}). The displayed location below is separate.</span></div>}
                    {(exif.make || exif.model) && <div className="original-data-note"><FileImage size={13} /><span>Original camera metadata: {[exif.make, exif.model].filter(Boolean).join(' ')}</span></div>}
                    <button className="button button-outline button-wide" onClick={() => void useDeviceGps()} disabled={reverseLoading}><LocateFixed size={16} /> {reverseLoading ? 'Getting location…' : 'Use device GPS'}</button>
                    <div className="field-separator"><span>OR ENTER COORDINATES</span></div>
                    <div className="coordinate-fields"><label>Latitude<input inputMode="decimal" placeholder="e.g. 21.6234" value={latitudeInput} onChange={(event) => setLatitudeInput(event.target.value)} /></label><label>Longitude<input inputMode="decimal" placeholder="e.g. 87.5087" value={longitudeInput} onChange={(event) => setLongitudeInput(event.target.value)} /></label></div>
                    <div className="coordinate-actions"><button className="text-button" onClick={() => void useManualCoordinates()}>Apply coordinates</button><button className="text-button" onClick={() => setShowMap(true)}><MapPinned size={14} /> Pick on map</button></div>
                    {hasCoordinates && <div className="dms-block"><div><span>LATITUDE · DMS</span><b>{decimalToDms(location.latitude!, true)}</b></div><div><span>LONGITUDE · DMS</span><b>{decimalToDms(location.longitude!, false)}</b></div><button className="copy-button" onClick={() => { void navigator.clipboard?.writeText(formatCoordinates(location.latitude, location.longitude)); setNotice('Coordinates copied.'); }} title="Copy coordinates"><Copy size={15} /></button></div>}
                    <div className="place-search"><label>Search address or place</label><div className="search-row"><input placeholder="Search a place or address" value={placeQuery} onChange={(event) => setPlaceQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void searchForPlace(); }} /><button className="button button-dark" onClick={() => void searchForPlace()} disabled={placeLoading}><Search size={15} /> Search</button></div>
                      {placeLoading && <span className="inline-muted">Searching OpenStreetMap…</span>}
                      {placeResults.length > 0 && <div className="search-results">{placeResults.map((item) => <button key={item.id} onClick={() => selectPlace(item)}><MapPin size={15} /><span><b>{item.name}</b><small>{item.address}</small></span></button>)}</div>}
                    </div>
                    <div className="location-panel-footer"><span>Place search and address lookup need internet.</span><button className="text-button" onClick={() => void saveCurrentLocation()} disabled={!hasCoordinates}><Save size={14} /> Save location</button></div>
                  </div>

                  <div className="panel time-panel">
                    <div className="panel-heading-row"><div><span className="eyebrow">DATE & TIME</span><h2>Displayed timestamp</h2></div><span className={`source-badge ${timeEdited ? 'manual' : ''}`}>{timeEdited ? 'MANUALLY SET' : timeSource === 'device' ? 'DEVICE TIME' : timeSource === 'photo-exif' ? 'PHOTO EXIF' : 'NOT VERIFIED'}</span></div>
                    <label className="field-label">Date and time<input type="datetime-local" value={displayDateTime} onChange={(event) => updateDateTime(event.target.value)} /></label>
                    <div className="timezone-row"><label className="field-label">Timezone<select value={timeZone} onChange={(event) => { invalidateExport(); setTimeZone(event.target.value); }}>{TIMEZONES.map((zone) => <option key={zone} value={zone}>{zone}</option>)}</select></label><button className="time-format-toggle" onClick={() => { invalidateExport(); setUse24h((value) => !value); }}>{use24h ? '24-HOUR' : '12-HOUR'}</button></div>
                    <div className="time-source-note"><Clock3 size={14} /><span>{captureTime ? `Actual capture record: ${new Date(captureTime).toLocaleString()}` : 'No independently recorded capture timestamp is available.'}</span></div>
                    {timeEdited && <div className="manual-note">This displayed time is manually adjusted. The original capture time remains separate.</div>}
                  </div>

                  {hasImage && <div className="panel watermark-panel">
                    <div className="panel-heading-row"><div><span className="eyebrow">PHOTO OVERLAY</span><h2>Watermark design</h2></div><span className="live-preview-label">LIVE SETTINGS</span></div>
                    <div className="template-grid">
                      <button className={template === 'classic' ? 'active' : ''} onClick={() => { invalidateExport(); setTemplate('classic'); }}><span className="template-swatch classic-swatch"><i /><i /><i /></span><b>Classic</b><small>GPS camera</small></button>
                      <button className={template === 'minimal' ? 'active' : ''} onClick={() => { invalidateExport(); setTemplate('minimal'); }}><span className="template-swatch minimal-swatch"><i /><i /></span><b>Minimal</b><small>Clean and subtle</small></button>
                      <button className={template === 'field' ? 'active' : ''} onClick={() => { invalidateExport(); setTemplate('field'); }}><span className="template-swatch field-swatch"><i /><i /><i /><i /></span><b>Field note</b><small>Source-labelled</small></button>
                    </div>
                    <div className="watermark-controls">
                      <label><span>Panel opacity <b>{Math.round(opacity * 100)}%</b></span><input type="range" min="0.3" max="0.92" step="0.02" value={opacity} onChange={(event) => { invalidateExport(); setOpacity(Number(event.target.value)); }} /></label>
                      <label><span>Text size <b>{textScale.toFixed(1)}×</b></span><input type="range" min="0.75" max="1.5" step="0.05" value={textScale} onChange={(event) => { invalidateExport(); setTextScale(Number(event.target.value)); }} /></label>
                    </div>
                    <div className="toggle-list">
                      <label><span>Show address</span><input type="checkbox" checked={showAddress} onChange={(event) => { invalidateExport(); setShowAddress(event.target.checked); }} /></label>
                      <label><span>Show coordinates</span><input type="checkbox" checked={showCoordinates} onChange={(event) => { invalidateExport(); setShowCoordinates(event.target.checked); }} /></label>
                      <label><span>GPS Camera logo</span><input type="checkbox" checked={showBrand} onChange={(event) => { invalidateExport(); setShowBrand(event.target.checked); }} /></label>
                      <label><span>Mini map inset (online)</span><input type="checkbox" checked={showMapPreview} onChange={(event) => { invalidateExport(); setShowMapPreview(event.target.checked); }} /></label>
                    </div>
                    <div className="position-row"><span>Position</span><div><button className={position === 'left' ? 'active' : ''} onClick={() => { invalidateExport(); setPosition('left'); }}>Bottom left</button><button className={position === 'right' ? 'active' : ''} onClick={() => { invalidateExport(); setPosition('right'); }}>Bottom right</button></div></div>
                    <div className="position-row orientation-row">
                       <span>Label layout</span>
                       <div aria-label="Label layout">
                         <button type="button" className={orientation === 'horizontal' ? 'active' : ''} aria-pressed={orientation === 'horizontal'} onClick={() => { invalidateExport(); setOrientation('horizontal'); }}>Horizontal / landscape</button>
                         <button type="button" className={orientation === 'vertical' ? 'active' : ''} aria-pressed={orientation === 'vertical'} onClick={() => { invalidateExport(); setOrientation('vertical'); }}>Vertical / portrait</button>
                       </div>
                     </div>
                     <div className="quality-row"><label className="field-label">JPEG quality<select value={quality} onChange={(event) => { invalidateExport(); setQuality(Number(event.target.value)); }}><option value="0.98">Maximum</option><option value="0.92">High (recommended)</option><option value="0.82">Balanced</option><option value="0.7">Smaller file</option></select></label><label className="field-label">Text colour<select value={textColor} onChange={(event) => { invalidateExport(); setTextColor(event.target.value); }}><option value="#ffffff">White</option><option value="#e5f4ef">Soft white</option><option value="#d6f5ff">Cool white</option></select></label></div>
                    <button className="button button-primary button-wide generate-button" onClick={() => void generatePreview()} disabled={rendering}><Focus size={17} /> {rendering ? 'Rendering photo…' : exportBlob ? 'Regenerate stamped photo' : 'Generate stamped photo'}</button>
                    {exportBlob && <div className="export-actions">
                      <button className="button button-outline" onClick={() => void downloadExport()}><Download size={16} /> Save / Share JPEG</button>
                      <button className="button button-dark" onClick={() => void persistExport()} disabled={savingPhoto || (Boolean(savedPhotoId) && (!deviceGalleryAvailable || savedToDevice))}><Save size={16} /> {savingPhoto ? 'Saving photo…' : deviceGalleryAvailable ? savedPhotoId && savedToDevice ? 'Saved to Device & My Photos' : savedToDevice ? 'Retry My Photos Save' : savedPhotoId ? 'Retry Device Gallery Save' : 'Save to Device & My Photos' : savedPhotoId ? 'Saved to My Photos' : 'Save to My Photos'}</button>
                    </div>}
                    <div className="metadata-note"><Info size={14} /><span>Manually selected values are labelled. EXIF GPS and date fields are written to the new JPEG when supported; the original upload is retained unchanged. The sample-style bottom label uses a map inset when online. The stamped date/time comes only from photo capture data, EXIF or a value you enter.</span></div>
                  </div>}
                </section>
              </div>
              <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif" hidden onChange={(event) => void handleUpload(event)} />
            </>
          )}

          {tab === 'photos' && <section className="library-section">
            <div className="library-toolbar"><div><b>{savedPhotos.length} saved {savedPhotos.length === 1 ? 'photo' : 'photos'}</b><span>App library copy is stored here; Android Gallery copies go to Pictures/GPS Camera.</span></div><button className="button button-primary" onClick={() => setTabAndCloseMenu('camera')}><Camera size={16} /> New photo</button></div>
            {savedPhotos.length === 0 ? <div className="empty-state"><div><FileImage size={30} /></div><h2>No saved photos yet</h2><p>Capture or upload an image, generate its GPS Camera watermark, then save it here.</p><button className="button button-outline" onClick={() => setTabAndCloseMenu('camera')}>Open camera</button></div> : <div className="photo-grid">{savedPhotos.map((photo) => <PhotoCard key={photo.id} photo={photo} onDelete={() => void deleteLocalPhoto(photo.id)} />)}</div>}
          </section>}

          {tab === 'locations' && <section className="library-section">
            <div className="library-toolbar"><div><b>{favorites.length} favourite locations</b><span>Saved locally for quick reuse.</span></div><button className="button button-primary" onClick={() => setTabAndCloseMenu('custom')}><MapPin size={16} /> Add location</button></div>
            {favorites.length === 0 ? <div className="empty-state"><div><MapPinned size={30} /></div><h2>No saved locations</h2><p>Use device GPS, enter coordinates or search a place, then save it from the editor.</p><button className="button button-outline" onClick={() => setTabAndCloseMenu('custom')}>Choose a location</button></div> : <div className="location-list">{favorites.map((item) => <div className="saved-location" key={item.id}><div className="saved-location-icon"><MapPin size={18} /></div><div><b>{item.name}</b><span>{item.address || formatCoordinates(item.latitude, item.longitude)}</span><small>{item.latitude.toFixed(6)}, {item.longitude.toFixed(6)}</small></div><button className="button button-outline" onClick={() => { applySavedLocation(item); setTab('custom'); }}>Use</button><button className="icon-button" onClick={() => void editSavedLocation(item)} aria-label="Edit saved location"><Pencil size={15} /></button><button className="icon-button danger" onClick={() => void deleteSavedLocation(item.id)} aria-label="Delete saved location"><Trash2 size={16} /></button></div>)}</div>}
            {recent.length > 0 && <><div className="section-subheading"><span className="eyebrow">RECENT LOCATIONS</span><h2>Recently used</h2></div><div className="location-list">{recent.slice(0, 8).map((item) => <div className="saved-location" key={item.id}><div className="saved-location-icon muted"><Clock3 size={17} /></div><div><b>{item.name}</b><span>{item.address || formatCoordinates(item.latitude, item.longitude)}</span><small>{item.latitude.toFixed(6)}, {item.longitude.toFixed(6)}</small></div><button className="button button-outline" onClick={() => { applySavedLocation(item); setTab('custom'); }}>Use</button></div>)}</div></>}
          </section>}

          {tab === 'settings' && <section className="settings-section">
            <div className="panel settings-panel"><span className="eyebrow">PREFERENCES</span><h2>Application settings</h2>
              <div className="setting-row"><div><b>24-hour time display</b><span>Use 24-hour formatting for the photo overlay.</span></div><input type="checkbox" checked={use24h} onChange={(event) => setUse24h(event.target.checked)} /></div>
              <div className="setting-row"><div><b>Default timezone</b><span>Used to format the timestamp on the exported image.</span></div><select value={timeZone} onChange={(event) => { invalidateExport(); setTimeZone(event.target.value); }}>{TIMEZONES.map((zone) => <option key={zone}>{zone}</option>)}</select></div>
              <div className="setting-row"><div><b>Local storage</b><span>{savedPhotos.length} photo records and {favorites.length} favourite locations. Device exports use Pictures/GPS Camera.</span></div><span className="storage-badge"><ShieldCheck size={14} /> ON DEVICE</span></div>
            </div>
            <div className="panel settings-panel"><span className="eyebrow">PRIVACY & DATA</span><h2>Your photos stay yours</h2><p>Camera images are processed in this browser/app. The app does not upload photos to a server. Online place/address lookup uses OpenStreetMap Nominatim. Map tiles are requested from OpenStreetMap when you open the map or generate a stamped photo with the mini-map enabled; those tile requests reveal the map area being displayed. The photo itself is not uploaded.</p><div className="setting-row"><div><b>Delete all local data</b><span>Removes saved exports, stored originals and favourite locations from this device.</span></div><button className="button button-danger" onClick={() => void clearData()}><Trash2 size={15} /> Delete all</button></div></div>
            <div className="panel settings-panel"><span className="eyebrow">DEVICE CAPABILITIES</span><h2>Browser compatibility</h2><div className="capability-list"><div><span>Secure context</span><b>{window.isSecureContext ? 'Available' : 'HTTPS required'}</b></div><div><span>Camera API</span><b>{'getUserMedia' in (navigator.mediaDevices ?? {}) ? 'Available' : 'Not available'}</b></div><div><span>Geolocation</span><b>{'geolocation' in navigator ? 'Available' : 'Not available'}</b></div><div><span>Offline storage</span><b>{'indexedDB' in window ? 'Available' : 'Not available'}</b></div></div></div>
          </section>}

          <footer className="app-footer"><span>GPS CAMERA</span><span>LOCAL PROCESSING · TRANSPARENT METADATA · NO PHOTO UPLOADS</span></footer>
        </main>
      </div>

      {showMap && <MapPicker initialLatitude={location.latitude ?? 20.5937} initialLongitude={location.longitude ?? 78.9629} onUse={(latitude, longitude) => void handleMapPick(latitude, longitude)} onClose={() => setShowMap(false)} />}
    </div>
  );
}

interface BeforeInstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }> }

function PhotoCard({ photo, onDelete }: { photo: PhotoRecord; onDelete: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => { const next = URL.createObjectURL(photo.image); setUrl(next); return () => URL.revokeObjectURL(next); }, [photo.image]);
  const [expanded, setExpanded] = useState(false);
  return <article className="photo-card">
    <button className="photo-thumb" onClick={() => setExpanded((value) => !value)} aria-label="Toggle photo details">{url && <img src={url} alt={photo.title} />}<span className="photo-open"><Focus size={16} /></span></button>
    <div className="photo-card-info"><b title={photo.title}>{photo.title}</b><span>{new Date(photo.createdAt).toLocaleString()}</span><small>{sourceLabel(photo.location.source)} · {photo.mimeType.replace('image/', '').toUpperCase()}</small></div>
    {expanded && <div className="photo-expanded"><p>Displayed location: {photo.location.address || formatCoordinates(photo.location.latitude, photo.location.longitude)}</p><span>{photo.location.source === 'manual' ? 'Displayed location manually set' : sourceLabel(photo.location.source)}</span><p>Original capture GPS: {photo.originalLocation.latitude !== null ? formatCoordinates(photo.originalLocation.latitude, photo.originalLocation.longitude) : 'Not available'}</p><p>Actual capture time: {photo.captureTime ? new Date(photo.captureTime).toLocaleString() : 'Not available'}</p><span>Actual time source: {photo.captureTimeSource === 'device' ? 'Device capture time' : photo.captureTimeSource === 'photo-exif' ? 'Original photo EXIF time' : 'Not verified'}</span><span>Displayed time: {photo.timeSource === 'manual' ? 'Manually adjusted' : photo.timeSource === 'device' ? 'Device time' : photo.timeSource === 'photo-exif' ? 'Original photo EXIF' : 'Not verified'}</span><a href={url} download={`${photo.title}-gps.jpg`}>Download again</a></div>}
    <button className="icon-button danger photo-delete" onClick={onDelete} aria-label="Delete photo"><Trash2 size={15} /></button>
  </article>;
}
