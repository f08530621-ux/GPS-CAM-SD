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

function isQuotaError(error: unknown) {
  return error instanceof DOMException && (
    error.name === 'QuotaExceededError' || error.name === 'NS_ERROR_DOM_QUOTA_REACHED'
  );
}

async function removeStoredOriginalCopies(db: IDBPDatabase<GpsCameraDb>) {
  const tx = db.transaction('photos', 'readwrite');
  let cursor = await tx.store.openCursor();
  while (cursor) {
    const stored = cursor.value;
    if (stored.originalImage) {
      const compact = { ...stored };
      delete compact.originalImage;
      await cursor.update(compact);
    }
    cursor = await cursor.continue();
  }
  await tx.done;
}

/**
 * First try to save both the finished JPEG and the source image.
 * If the device quota is full, remove duplicate source blobs from existing records
 * and retry with the finished stamped JPEG only. The export is never discarded.
 */
export async function savePhoto(record: PhotoRecord): Promise<void> {
  const db = await database();
  const compact = { ...record };
  delete compact.originalImage;
  try {
    await db.put('photos', compact);
  } catch (error) {
    if (!isQuotaError(error)) throw error;
    await removeStoredOriginalCopies(db);
    try {
      await db.put('photos', compact);
    } catch (retryError) {
      if (isQuotaError(retryError)) throw new Error('DEVICE_STORAGE_FULL');
      throw retryError;
    }
  }
  const verified = await db.get('photos', record.id);
  if (!verified || !verified.image || verified.image.size === 0) {
    throw new Error('PHOTO_SAVE_VERIFY_FAILED');
  }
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
