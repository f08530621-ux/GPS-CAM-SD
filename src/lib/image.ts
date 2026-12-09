import * as exifr from 'exifr';
import piexif from 'piexifjs';
import type { CropRect, ExifSummary, GeoLocation } from '../types';

export interface WatermarkOptions {
  template: 'classic' | 'minimal' | 'field';
  position: 'left' | 'right';
  opacity: number;
  textScale: number;
  color: string;
  showAddress: boolean;
  showCoordinates: boolean;
  showBrand: boolean;
  dateTime: string;
  dateTimeExif: string;
  timeZone: string;
  timeLabel: string;
  locationLabel: string;
  location: GeoLocation;
  quality: number;
}

export async function readExif(file: Blob): Promise<ExifSummary> {
  try {
    const data = await exifr.parse(file, { gps: true, exif: true, tiff: true });
    if (!data) return {};
    const dateValue = data.DateTimeOriginal ?? data.CreateDate ?? data.ModifyDate;
    const dateTimeOriginal = dateValue instanceof Date ? dateValue.toISOString() : typeof dateValue === 'string' ? dateValue : undefined;
    return {
      dateTimeOriginal,
      latitude: typeof data.latitude === 'number' ? data.latitude : undefined,
      longitude: typeof data.longitude === 'number' ? data.longitude : undefined,
      make: typeof data.Make === 'string' ? data.Make : undefined,
      model: typeof data.Model === 'string' ? data.Model : undefined,
      orientation: typeof data.Orientation === 'number' ? data.Orientation : undefined
    };
  } catch {
    return {};
  }
}

export async function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return image;
  } catch (error) {
    throw new Error(`This image could not be decoded by this browser. ${String(error)}`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawBrand(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, size * 0.075);
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + size * 0.5, y + size * 0.94);
  ctx.bezierCurveTo(x + size * 0.37, y + size * 0.72, x + size * 0.12, y + size * 0.48, x + size * 0.12, y + size * 0.31);
  ctx.arc(x + size * 0.5, y + size * 0.31, size * 0.38, Math.PI, 0, false);
  ctx.bezierCurveTo(x + size * 0.88, y + size * 0.48, x + size * 0.63, y + size * 0.72, x + size * 0.5, y + size * 0.94);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + size * 0.5, y + size * 0.31, size * 0.13, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

function formatCoordinatePair(location: GeoLocation) {
  if (location.latitude === null || location.longitude === null) return 'GPS COORDINATES NOT AVAILABLE';
  const latDir = location.latitude >= 0 ? 'N' : 'S';
  const lonDir = location.longitude >= 0 ? 'E' : 'W';
  return `${Math.abs(location.latitude).toFixed(5)}° ${latDir}  ·  ${Math.abs(location.longitude).toFixed(5)}° ${lonDir}`;
}

function drawWatermark(ctx: CanvasRenderingContext2D, width: number, height: number, options: WatermarkOptions) {
  const scale = Math.max(0.72, Math.min(1.5, options.textScale));
  const compact = options.template === 'minimal';
  const field = options.template === 'field';
  const fontSize = Math.max(12, Math.round(Math.min(width, height) * 0.022 * scale));
  const pad = Math.round(fontSize * 0.95);
  const brandHeight = options.showBrand ? fontSize * 1.8 : 0;
  const title = options.location.name || (options.location.latitude !== null ? 'Selected location' : 'LOCATION NOT VERIFIED');
  const address = options.showAddress ? options.location.address || [options.location.city, options.location.country].filter(Boolean).join(', ') : '';
  const lines = [
    title,
    ...(address ? [address] : []),
    ...(options.showCoordinates ? [formatCoordinatePair(options.location)] : []),
    ...(options.dateTime ? [options.dateTime] : []),
    ...(options.locationLabel ? [options.locationLabel] : []),
    ...(options.timeLabel ? [options.timeLabel] : [])
  ];
  const lineHeight = Math.round(fontSize * 1.42);
  const maxTextWidth = width * (field ? 0.74 : 0.7);
  ctx.save();
  ctx.font = `600 ${fontSize}px Inter, Arial, sans-serif`;
  const measuredWidth = Math.max(...lines.map((line) => ctx.measureText(line).width), fontSize * 7);
  const panelWidth = Math.min(width - pad * 2, Math.max(width * 0.32, measuredWidth + pad * 2 + brandHeight));
  const panelHeight = pad * 2 + lines.length * lineHeight + (options.showBrand ? fontSize * 1.8 : 0);
  const x = options.position === 'right' ? width - panelWidth - width * 0.035 : width * 0.035;
  const y = height - panelHeight - height * 0.035;
  roundedRect(ctx, x, y, panelWidth, panelHeight, Math.max(8, fontSize * 0.55));
  ctx.fillStyle = `rgba(5, 13, 16, ${Math.max(0.28, Math.min(0.9, options.opacity))})`;
  ctx.fill();
  if (!compact) {
    ctx.fillStyle = '#6dd6b4';
    roundedRect(ctx, x, y, Math.max(3, fontSize * 0.25), panelHeight, 4);
    ctx.fill();
  }
  const contentX = x + pad + (options.showBrand ? brandHeight : 0);
  const textAlign = options.position === 'right' ? 'right' : 'left';
  ctx.textAlign = textAlign;
  const textX = options.position === 'right' ? x + panelWidth - pad : contentX;
  ctx.fillStyle = options.color;
  ctx.font = `700 ${fontSize * 1.13}px Inter, Arial, sans-serif`;
  ctx.fillText(lines[0].slice(0, 100), textX, y + pad + fontSize, maxTextWidth);
  ctx.font = `500 ${fontSize * 0.82}px Inter, Arial, sans-serif`;
  let lineY = y + pad + fontSize + lineHeight;
  for (const line of lines.slice(1)) {
    ctx.globalAlpha = line === options.timeLabel ? 0.72 : 0.92;
    ctx.fillText(line.slice(0, 160), textX, lineY, maxTextWidth);
    lineY += lineHeight;
  }
  ctx.globalAlpha = 1;
  if (options.showBrand) {
    const brandX = options.position === 'right' ? x + pad : x + pad;
    drawBrand(ctx, brandX, y + panelHeight / 2 - brandHeight / 2, brandHeight, '#7ce0bd');
    ctx.textAlign = 'left';
    ctx.font = `700 ${fontSize * 0.58}px Inter, Arial, sans-serif`;
    ctx.fillStyle = '#c8f6e7';
    ctx.fillText('GPS CAMERA SD', brandX, y + panelHeight - pad * 0.75);
  }
  ctx.restore();
}

function rational(value: number): [number, number] {
  const denominator = 100000;
  return [Math.round(value * denominator), denominator];
}

function degreesToExif(value: number): Array<number | [number, number]> {
  const absolute = Math.abs(value);
  const degrees = Math.floor(absolute);
  const minutesFloat = (absolute - degrees) * 60;
  const minutes = Math.floor(minutesFloat);
  const seconds = (minutesFloat - minutes) * 60;
  return [degrees, minutes, rational(seconds)];
}

function parseDisplayDate(dateString: string, timezone: string) {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (value: number) => String(value).padStart(2, '0');
  let offset = '+00:00';
  try {
    const zonePart = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'longOffset' }).formatToParts(date).find((part) => part.type === 'timeZoneName')?.value;
    if (zonePart) offset = zonePart === 'GMT' ? '+00:00' : zonePart.replace('GMT', '');
  } catch { /* Keep UTC offset fallback if the timezone is unsupported. */ }
  let parts: Record<string, string> = {};
  try {
    for (const part of new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date)) parts[part.type] = part.value;
  } catch {
    parts = { year: String(date.getFullYear()), month: pad(date.getMonth() + 1), day: pad(date.getDate()), hour: pad(date.getHours()), minute: pad(date.getMinutes()), second: pad(date.getSeconds()) };
  }
  return {
    date: `${parts.year}:${parts.month}:${parts.day}`,
    dateTime: `${parts.year}:${parts.month}:${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`,
    gpsDate: `${date.getUTCFullYear()}:${pad(date.getUTCMonth() + 1)}:${pad(date.getUTCDate())}`,
    offset,
    gpsTime: [rational(date.getUTCHours()), rational(date.getUTCMinutes()), rational(date.getUTCSeconds())]
  };
}

function blobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read original photo metadata.'));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read original photo metadata.'));
    reader.readAsDataURL(blob);
  });
}

export async function renderStampedImage(
  originalBlob: Blob,
  crop: CropRect,
  rotation: number,
  options: WatermarkOptions
): Promise<{ blob: Blob; exifWritten: boolean }> {
  const image = await blobToImage(originalBlob);
  const radians = ((rotation % 360) * Math.PI) / 180;
  const swapped = Math.abs(rotation % 180) === 90;
  const orientedWidth = swapped ? image.naturalHeight : image.naturalWidth;
  const orientedHeight = swapped ? image.naturalWidth : image.naturalHeight;
  const orientedCanvas = document.createElement('canvas');
  orientedCanvas.width = orientedWidth;
  orientedCanvas.height = orientedHeight;
  const orientedCtx = orientedCanvas.getContext('2d');
  if (!orientedCtx) throw new Error('Canvas is not available in this browser.');
  orientedCtx.translate(orientedWidth / 2, orientedHeight / 2);
  orientedCtx.rotate(radians);
  orientedCtx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);

  const sx = Math.max(0, Math.min(orientedWidth - 1, orientedWidth * crop.x / 100));
  const sy = Math.max(0, Math.min(orientedHeight - 1, orientedHeight * crop.y / 100));
  const sw = Math.max(1, Math.min(orientedWidth - sx, orientedWidth * crop.width / 100));
  const sh = Math.max(1, Math.min(orientedHeight - sy, orientedHeight * crop.height / 100));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw);
  canvas.height = Math.round(sh);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');
  ctx.drawImage(orientedCanvas, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  drawWatermark(ctx, canvas.width, canvas.height, options);

  const jpegUrl = canvas.toDataURL('image/jpeg', options.quality);
  try {
    const metadata = piexif.load(jpegUrl);
    metadata['0th'] = metadata['0th'] ?? {};
    metadata.Exif = metadata.Exif ?? {};
    metadata.GPS = metadata.GPS ?? {};
    if (originalBlob.type === 'image/jpeg' || originalBlob.type === 'image/jpg') {
      try {
        const sourceMetadata = piexif.load(await blobAsDataUrl(originalBlob));
        metadata['0th'] = { ...sourceMetadata['0th'], ...metadata['0th'] };
        metadata.Exif = { ...sourceMetadata.Exif, ...metadata.Exif };
        metadata.GPS = options.location.source === 'manual' ? {} : { ...sourceMetadata.GPS, ...metadata.GPS };
        metadata['1st'] = {};
        delete metadata.thumbnail;
        delete metadata['0th'][piexif.ImageIFD.Orientation];
        delete metadata['0th'][piexif.ImageIFD.ImageWidth];
        delete metadata['0th'][piexif.ImageIFD.ImageLength];
        delete metadata.Exif[piexif.ExifIFD.PixelXDimension];
        delete metadata.Exif[piexif.ExifIFD.PixelYDimension];
      } catch { /* A damaged or unsupported EXIF block does not block JPEG export. */ }
    }
    if (options.location.latitude !== null && options.location.longitude !== null) {
      metadata.GPS[piexif.GPSIFD.GPSVersionID] = [2, 3, 0, 0];
      metadata.GPS[piexif.GPSIFD.GPSLatitudeRef] = options.location.latitude >= 0 ? 'N' : 'S';
      metadata.GPS[piexif.GPSIFD.GPSLatitude] = degreesToExif(options.location.latitude);
      metadata.GPS[piexif.GPSIFD.GPSLongitudeRef] = options.location.longitude >= 0 ? 'E' : 'W';
      metadata.GPS[piexif.GPSIFD.GPSLongitude] = degreesToExif(options.location.longitude);
      const dateData = parseDisplayDate(options.dateTimeExif, options.timeZone);
      if (dateData) {
        metadata.Exif[piexif.ExifIFD.DateTimeOriginal] = dateData.dateTime;
        metadata.Exif[36881] = dateData.offset;
        metadata.Exif[36882] = dateData.offset;
        metadata['0th'][piexif.ImageIFD.DateTime] = dateData.dateTime;
        metadata.GPS[piexif.GPSIFD.GPSDateStamp] = dateData.gpsDate;
        metadata.GPS[piexif.GPSIFD.GPSTimeStamp] = dateData.gpsTime;
      }
    } else {
      const dateData = parseDisplayDate(options.dateTimeExif, options.timeZone);
      if (dateData) {
        metadata.Exif[piexif.ExifIFD.DateTimeOriginal] = dateData.dateTime;
        metadata.Exif[36881] = dateData.offset;
        metadata.Exif[36882] = dateData.offset;
      }
    }
    const exifBytes = piexif.dump(metadata);
    const stampedUrl = piexif.insert(exifBytes, jpegUrl);
    const response = await fetch(stampedUrl);
    return { blob: await response.blob(), exifWritten: true };
  } catch {
    const response = await fetch(jpegUrl);
    return { blob: await response.blob(), exifWritten: false };
  }
}
