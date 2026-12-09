import type { GeoLocation, SavedLocation } from '../types';

export function emptyLocation(): GeoLocation {
  return { latitude: null, longitude: null, name: '', address: '', city: '', country: '', source: 'none' };
}

export function getDeviceLocation(options?: PositionOptions): Promise<GeoLocation> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Location services are not available in this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        name: 'Device GPS location',
        address: '',
        city: '',
        country: '',
        source: 'current-gps',
        updatedAt: new Date().toISOString()
      }),
      (error) => {
        const messages: Record<number, string> = {
          1: 'Location permission was denied. You can enter coordinates manually.',
          2: 'The device could not determine a location. Try again outdoors or enter coordinates manually.',
          3: 'Location request timed out. Please try again.'
        };
        reject(new Error(messages[error.code] ?? 'Unable to read device location.'));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0, ...options }
    );
  });
}

export function decimalToDms(value: number, latitude: boolean) {
  const absolute = Math.abs(value);
  const degrees = Math.floor(absolute);
  const minuteFloat = (absolute - degrees) * 60;
  const minutes = Math.floor(minuteFloat);
  const seconds = (minuteFloat - minutes) * 60;
  const direction = latitude ? (value >= 0 ? 'N' : 'S') : (value >= 0 ? 'E' : 'W');
  return `${degrees}° ${minutes}' ${seconds.toFixed(2)}" ${direction}`;
}

export function coordinatesAreValid(latitude: number, longitude: number) {
  return Number.isFinite(latitude) && Number.isFinite(longitude) && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

export async function reverseGeocode(latitude: number, longitude: number): Promise<Partial<GeoLocation>> {
  const url = new URL('https://nominatim.openstreetmap.org/reverse');
  url.search = new URLSearchParams({ format: 'jsonv2', lat: String(latitude), lon: String(longitude), zoom: '18', addressdetails: '1' }).toString();
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Address lookup failed (${response.status}).`);
  const data = await response.json() as { display_name?: string; name?: string; address?: Record<string, string> };
  const a = data.address ?? {};
  const city = a.city || a.town || a.village || a.county || a.state_district || '';
  return {
    name: data.name || a.amenity || a.building || a.tourism || city || 'Selected location',
    address: data.display_name || '',
    city,
    state: a.state || a.region || '',
    country: a.country || ''
  };
}

export async function searchPlaces(query: string): Promise<SavedLocation[]> {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.search = new URLSearchParams({ format: 'jsonv2', q: query, limit: '6', addressdetails: '1' }).toString();
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Place search failed (${response.status}).`);
  const results = await response.json() as Array<{ place_id: number; lat: string; lon: string; display_name: string; name?: string; address?: Record<string, string> }>;
  return results.map((item) => {
    const a = item.address ?? {};
    return {
      id: `search-${item.place_id}`,
      name: item.name || a.amenity || a.building || a.tourism || a.city || a.town || 'Place result',
      address: item.display_name,
      city: a.city || a.town || a.village || a.county || '',
      state: a.state || a.region || '',
      country: a.country || '',
      latitude: Number(item.lat),
      longitude: Number(item.lon),
      updatedAt: new Date().toISOString()
    };
  });
}

export function formatCoordinates(latitude: number | null, longitude: number | null) {
  if (latitude === null || longitude === null) return 'Coordinates unavailable';
  return `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
}

export function currentTimezone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}
