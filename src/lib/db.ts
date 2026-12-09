import { openDB, type IDBPDatabase } from 'idb';
import type { PhotoRecord, SavedLocation } from '../types';

interface GpsCameraDb {
  photos: PhotoRecord;
  locations: SavedLocation;
}

let dbPromise: Promise<IDBPDatabase<GpsCameraDb>> | undefined;

function database() {
  dbPromise ??= openDB<GpsCameraDb>('gps-camera-sd', 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('photos')) {
        const photos = db.createObjectStore('photos', { keyPath: 'id' });
        photos.createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('locations')) {
        const locations = db.createObjectStore('locations', { keyPath: 'id' });
        locations.createIndex('updatedAt', 'updatedAt');
      }
    }
  });
  return dbPromise;
}

export async function savePhoto(record: PhotoRecord) {
  const db = await database();
  await db.put('photos', record);
}

export async function getPhotos() {
  const db = await database();
  const records = await db.getAll('photos');
  return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function deletePhoto(id: string) {
  const db = await database();
  await db.delete('photos', id);
}

export async function saveLocation(location: SavedLocation) {
  const db = await database();
  await db.put('locations', location);
}

export async function getLocations() {
  const db = await database();
  const records = await db.getAll('locations');
  return records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteLocation(id: string) {
  const db = await database();
  await db.delete('locations', id);
}

export async function clearAllLocalData() {
  const db = await database();
  const tx = db.transaction(['photos', 'locations'], 'readwrite');
  await Promise.all([tx.objectStore('photos').clear(), tx.objectStore('locations').clear()]);
  await tx.done;
}
