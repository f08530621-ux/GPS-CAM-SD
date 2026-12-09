export type Mode = 'direct' | 'custom' | 'upload';
export type Tab = 'camera' | 'custom' | 'upload' | 'photos' | 'locations' | 'settings';
export type LocationSource = 'device-gps' | 'current-gps' | 'photo-exif' | 'manual' | 'none';

export interface GeoLocation {
  latitude: number | null;
  longitude: number | null;
  name: string;
  address: string;
  city: string;
  state?: string;
  country: string;
  source: LocationSource;
  updatedAt?: string;
}

export interface SavedLocation {
  id: string;
  name: string;
  address: string;
  city: string;
  state?: string;
  country: string;
  latitude: number;
  longitude: number;
  updatedAt: string;
}

export interface PhotoRecord {
  id: string;
  createdAt: string;
  title: string;
  image: Blob;
  originalImage?: Blob;
  mimeType: string;
  captureMode: Mode;
  captureTime: string | null;
  timeSource: 'device' | 'photo-exif' | 'manual' | 'unknown';
  captureTimeSource: 'device' | 'photo-exif' | 'unknown';
  location: GeoLocation;
  originalLocation: GeoLocation;
  exportHasEditedExif: boolean;
}

export interface CropRect { x: number; y: number; width: number; height: number }

export interface ExifSummary {
  dateTimeOriginal?: string;
  latitude?: number;
  longitude?: number;
  make?: string;
  model?: string;
  orientation?: number;
}
