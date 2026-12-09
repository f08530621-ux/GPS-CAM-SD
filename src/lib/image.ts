import * as exifr from 'exifr';
import piexif from 'piexifjs';
import type { CropRect, ExifSummary, GeoLocation } from '../types';

export interface WatermarkOptions {
  template: 'classic' | 'minimal' | 'field';
  position: 'left' | 'right';
  orientation: 'horizontal' | 'vertical';
  opacity: number;
  textScale: number;
  color: string;
  showAddress: boolean;
  showCoordinates: boolean;
  showBrand: boolean;
  showMapPreview: boolean;
  dateTime: string;
  dateTimeExif: string;
  timeZone: string;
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
  const cx = x + size / 2;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = Math.max(1.5, size * 0.055);
  ctx.beginPath();
  ctx.moveTo(x + size * 0.08, y + size * 0.22);
  ctx.lineTo(x + size * 0.35, y + size * 0.12);
  ctx.lineTo(x + size * 0.64, y + size * 0.21);
  ctx.lineTo(x + size * 0.92, y + size * 0.1);
  ctx.lineTo(x + size * 0.92, y + size * 0.72);
  ctx.lineTo(x + size * 0.64, y + size * 0.83);
  ctx.lineTo(x + size * 0.35, y + size * 0.74);
  ctx.lineTo(x + size * 0.08, y + size * 0.84);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x + size * 0.35, y + size * 0.12);
  ctx.lineTo(x + size * 0.35, y + size * 0.74);
  ctx.moveTo(x + size * 0.64, y + size * 0.21);
  ctx.lineTo(x + size * 0.64, y + size * 0.83);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, y + size * 0.92);
  ctx.bezierCurveTo(x + size * 0.39, y + size * 0.68, x + size * 0.27, y + size * 0.53, x + size * 0.27, y + size * 0.39);
  ctx.arc(cx, y + size * 0.39, size * 0.23, Math.PI, 0, false);
  ctx.bezierCurveTo(x + size * 0.73, y + size * 0.53, x + size * 0.61, y + size * 0.68, cx, y + size * 0.92);
  ctx.fill();
  ctx.fillStyle = '#0b1519';
  roundedRect(ctx, x + size * 0.38, y + size * 0.34, size * 0.24, size * 0.15, size * 0.035);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, y + size * 0.415, size * 0.052, 0, Math.PI * 2);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.1, size * 0.025);
  ctx.stroke();
  ctx.restore();
}

function loadMapTile(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      image.src = '';
      reject(new Error('Map tile request timed out'));
    }, 1400);
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'strict-origin-when-cross-origin';
    image.onload = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      resolve(image);
    };
    image.onerror = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      reject(new Error('Map tile unavailable'));
    };
    image.src = url;
  });
}

async function createMapPreview(location: GeoLocation): Promise<HTMLCanvasElement | null> {
  if (!navigator.onLine || location.latitude === null || location.longitude === null) return null;
  const zoom = 15;
  const tileCount = 2 ** zoom;
  const latitude = Math.max(-85.05112878, Math.min(85.05112878, location.latitude));
  const longitude = Math.max(-180, Math.min(180, location.longitude));
  const x = ((longitude + 180) / 360) * tileCount;
  const latitudeRadians = (latitude * Math.PI) / 180;
  const y = ((1 - Math.asinh(Math.tan(latitudeRadians)) / Math.PI) / 2) * tileCount;
  const centerTileX = Math.floor(x);
  const centerTileY = Math.max(0, Math.min(tileCount - 1, Math.floor(y)));
  const fractionX = x - centerTileX;
  const fractionY = y - Math.floor(y);
  const mosaic = document.createElement('canvas');
  mosaic.width = 768;
  mosaic.height = 768;
  const mosaicContext = mosaic.getContext('2d');
  if (!mosaicContext) return null;
  mosaicContext.fillStyle = '#e6e8df';
  mosaicContext.fillRect(0, 0, mosaic.width, mosaic.height);

  const tileJobs: Array<Promise<{ image: HTMLImageElement; column: number; row: number }>> = [];
  for (let row = -1; row <= 1; row += 1) {
    for (let column = -1; column <= 1; column += 1) {
      const tileX = ((centerTileX + column) % tileCount + tileCount) % tileCount;
      const tileY = centerTileY + row;
      if (tileY < 0 || tileY >= tileCount) continue;
      const host = ['a', 'b', 'c'][(column + row + 6) % 3];
      const url = 'https://' + host + '.tile.openstreetmap.org/' + zoom + '/' + tileX + '/' + tileY + '.png';
      tileJobs.push(loadMapTile(url).then((image) => ({ image, column, row })));
    }
  }
  const loaded = await Promise.allSettled(tileJobs);
  const successful = loaded.filter((item): item is PromiseFulfilledResult<{ image: HTMLImageElement; column: number; row: number }> => item.status === 'fulfilled');
  if (successful.length < 4) return null;
  for (const item of successful) {
    const { image, column, row } = item.value;
    mosaicContext.drawImage(image, (column + 1) * 256, (row + 1) * 256, 256, 256);
  }

  const preview = document.createElement('canvas');
  preview.width = 512;
  preview.height = 512;
  const previewContext = preview.getContext('2d');
  if (!previewContext) return null;
  const sourceX = Math.max(0, Math.min(256, 256 + fractionX * 256 - preview.width / 2));
  const sourceY = Math.max(0, Math.min(256, 256 + fractionY * 256 - preview.height / 2));
  previewContext.drawImage(mosaic, sourceX, sourceY, preview.width, preview.height, 0, 0, preview.width, preview.height);
  return preview;
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? current + ' ' + word : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  const normalizedText = text.trim().replace(/\s+/g, ' ');
  const consumed = lines.join(' ').replace(/\s+/g, ' ').length;
  if (consumed < normalizedText.length && lines.length) {
    let last = lines[lines.length - 1];
    while (last.length > 2 && ctx.measureText(last + '…').width > maxWidth) last = last.slice(0, -1);
    lines[lines.length - 1] = last + '…';
  }
  return lines;
}

function fitText(ctx: CanvasRenderingContext2D, value: string, maxWidth: number): string {
  if (ctx.measureText(value).width <= maxWidth) return value;
  let text = value;
  while (text.length > 2 && ctx.measureText(text + '…').width > maxWidth) text = text.slice(0, -1);
  return text + '…';
}

function formatCoordinatePair(location: GeoLocation) {
  if (location.latitude === null || location.longitude === null) return 'GPS coordinates not available';
  const latDir = location.latitude >= 0 ? 'N' : 'S';
  const lonDir = location.longitude >= 0 ? 'E' : 'W';
  return Math.abs(location.latitude).toFixed(6) + '° ' + latDir + '   ' + Math.abs(location.longitude).toFixed(6) + '° ' + lonDir;
}

function drawMapPin(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save();
  ctx.fillStyle = '#df4743';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(2, size * 0.09);
  ctx.beginPath();
  ctx.moveTo(x, y + size * 0.78);
  ctx.bezierCurveTo(x - size * 0.1, y + size * 0.56, x - size * 0.42, y + size * 0.31, x - size * 0.42, y + size * 0.06);
  ctx.arc(x, y + size * 0.06, size * 0.42, Math.PI, 0, false);
  ctx.bezierCurveTo(x + size * 0.42, y + size * 0.31, x + size * 0.1, y + size * 0.56, x, y + size * 0.78);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y + size * 0.06, size * 0.15, 0, Math.PI * 2);
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.restore();
}

function drawWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: WatermarkOptions,
  mapPreview: HTMLCanvasElement | null
) {
  const scale = Math.max(0.8, Math.min(1.45, options.textScale));
  const shortSide = Math.min(width, height);
  const fontSize = Math.max(13, Math.round(shortSide * 0.017 * scale));
  const pad = Math.max(12, Math.round(fontSize * 0.78));
  const margin = Math.max(12, Math.round(shortSide * 0.026));
  const horizontal = options.orientation === 'horizontal';
  const panelWidth = Math.max(1, Math.min(width - margin * 2, width * (horizontal ? 0.94 : 0.84)));
  const gap = mapPreview ? Math.round(fontSize * 0.78) : 0;
  const mapSize = mapPreview
    ? Math.max(1, Math.min(
        panelWidth * (horizontal ? 0.235 : 0.68),
        shortSide * (horizontal ? 0.22 : 0.25)
      ))
    : 0;
  const infoWidth = Math.max(40, panelWidth - pad * 2 - (horizontal && mapPreview ? mapSize + gap : 0));
  const title = options.location.name && options.location.name !== 'Original photo GPS'
    ? options.location.name
    : [options.location.city, options.location.country].filter(Boolean).join(', ') || 'Photo location';
  const address = options.showAddress
    ? options.location.address || [options.location.city, options.location.country].filter(Boolean).join(', ')
    : '';
  const coordinateLine = options.showCoordinates && options.location.latitude !== null && options.location.longitude !== null
    ? formatCoordinatePair(options.location)
    : '';
  const hasTime = Boolean(options.dateTime);
  const titleFont = Math.max(12, Math.round(fontSize * 1.04));
  const bodyFont = Math.max(10, Math.round(fontSize * 0.82));
  const coordinateFont = Math.max(9, Math.round(fontSize * 0.73));
  const timeFont = Math.max(10, Math.round(fontSize * 0.82));
  const titleHeight = Math.round(titleFont * 1.35);

  ctx.save();
  ctx.font = '500 ' + bodyFont + 'px Inter, Arial, sans-serif';
  const addressLines = address ? wrapText(ctx, address, infoWidth, 2) : [];
  const detailsHeight = titleHeight
    + addressLines.length * Math.round(bodyFont * 1.34)
    + (coordinateLine ? Math.round(coordinateFont * 1.48) : 0)
    + (hasTime ? Math.round(timeFont * 1.5) : 0);
  const panelHeight = pad * 2 + (horizontal
    ? Math.max(mapSize, detailsHeight)
    : mapSize + (mapPreview ? gap : 0) + detailsHeight);
  const x = options.position === 'right' ? width - panelWidth - margin : margin;
  const y = height - panelHeight - margin;

  // Broad translucent bar, aligned to the lower edge of the photograph.
  roundedRect(ctx, x, y, panelWidth, panelHeight, Math.max(10, fontSize * 0.38));
  ctx.fillStyle = 'rgba(5, 9, 12, ' + Math.max(0.42, Math.min(0.94, options.opacity)) + ')';
  ctx.fill();
  if (options.template !== 'minimal') {
    ctx.fillStyle = '#75dcb2';
    roundedRect(ctx, x, y, Math.max(3, fontSize * 0.19), panelHeight, 3);
    ctx.fill();
  }

  if (mapPreview) {
    const mapX = horizontal ? x + pad : x + (panelWidth - mapSize) / 2;
    const mapY = horizontal ? y + (panelHeight - mapSize) / 2 : y + pad;
    ctx.save();
    roundedRect(ctx, mapX, mapY, mapSize, mapSize, Math.max(7, fontSize * 0.28));
    ctx.clip();
    ctx.drawImage(mapPreview, mapX, mapY, mapSize, mapSize);
    drawMapPin(ctx, mapX + mapSize / 2, mapY + mapSize / 2 - fontSize * 0.25, fontSize * 1.35);
    const attributionHeight = Math.max(14, Math.round(fontSize * 0.68));
    ctx.fillStyle = 'rgba(5, 11, 14, 0.82)';
    ctx.fillRect(mapX, mapY + mapSize - attributionHeight, mapSize, attributionHeight);
    ctx.fillStyle = '#ffffff';
    ctx.font = '500 ' + Math.max(6, fontSize * 0.32) + 'px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('© OpenStreetMap contributors', mapX + 5, mapY + mapSize - attributionHeight * 0.27, mapSize - 10);
    ctx.restore();
  }

  const infoX = x + pad + (horizontal && mapPreview ? mapSize + gap : 0);
  const textMax = Math.max(40, x + panelWidth - pad - infoX);
  let cursorY = y + pad + (!horizontal && mapPreview ? mapSize + gap : 0);

  // Location name is the primary line; source labels are intentionally not overprinted.
  ctx.textAlign = 'left';
  ctx.fillStyle = options.color;
  ctx.font = '800 ' + titleFont + 'px Inter, Arial, sans-serif';
  ctx.fillText(fitText(ctx, title, textMax), infoX, cursorY + titleFont * 0.92, textMax);
  cursorY += titleHeight;

  if (addressLines.length) {
    ctx.fillStyle = '#f0f4f2';
    ctx.font = '500 ' + bodyFont + 'px Inter, Arial, sans-serif';
    for (const line of addressLines) {
      ctx.fillText(line, infoX, cursorY + bodyFont * 0.92, textMax);
      cursorY += Math.round(bodyFont * 1.34);
    }
  }
  if (coordinateLine) {
    ctx.fillStyle = '#d7e1dc';
    ctx.font = '600 ' + coordinateFont + 'px ui-monospace, SFMono-Regular, Consolas, monospace';
    ctx.fillText(fitText(ctx, coordinateLine, textMax), infoX, cursorY + coordinateFont * 0.95, textMax);
    cursorY += Math.round(coordinateFont * 1.48);
  }
  if (hasTime) {
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 ' + timeFont + 'px Inter, Arial, sans-serif';
    ctx.fillText(fitText(ctx, options.dateTime, textMax), infoX, cursorY + timeFont * 0.95, textMax);
  }

  // Small brand signature sits at the lower right, separate from the date/time.
  if (options.showBrand) {
    const brandSize = Math.max(fontSize * 0.82, 14);
    const brandWidth = Math.min(textMax * 0.34, fontSize * 7.4);
    const brandX = x + panelWidth - pad - brandWidth;
    const brandY = y + panelHeight - pad - brandSize;
    ctx.save();
    ctx.globalAlpha = 0.9;
    drawBrand(ctx, brandX, brandY + brandSize * 0.03, brandSize, '#8ddfc0');
    ctx.fillStyle = '#dff8eb';
    ctx.font = '800 ' + Math.max(8, fontSize * 0.58) + 'px Inter, Arial, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('GPS CAMERA', x + panelWidth - pad, brandY + brandSize * 0.75, brandWidth - brandSize - 6);
    ctx.restore();
  }

  if (options.template === 'field') {
    ctx.strokeStyle = 'rgba(139, 220, 183, 0.58)';
    ctx.lineWidth = Math.max(1, fontSize * 0.04);
    roundedRect(ctx, x, y, panelWidth, panelHeight, Math.max(10, fontSize * 0.38));
    ctx.stroke();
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
  const normalizedRotation = ((rotation % 360) + 360) % 360;
  const radians = (normalizedRotation * Math.PI) / 180;
  const swapped = normalizedRotation === 90 || normalizedRotation === 270;
  const orientedWidth = swapped ? image.naturalHeight : image.naturalWidth;
  const orientedHeight = swapped ? image.naturalWidth : image.naturalHeight;
  const sx = Math.max(0, Math.min(orientedWidth - 1, orientedWidth * crop.x / 100));
  const sy = Math.max(0, Math.min(orientedHeight - 1, orientedHeight * crop.y / 100));
  const sw = Math.max(1, Math.min(orientedWidth - sx, orientedWidth * crop.width / 100));
  const sh = Math.max(1, Math.min(orientedHeight - sy, orientedHeight * crop.height / 100));
  let orientedCanvas: HTMLCanvasElement | null = null;
  if (normalizedRotation !== 0) {
    orientedCanvas = document.createElement('canvas');
    orientedCanvas.width = orientedWidth;
    orientedCanvas.height = orientedHeight;
    const orientedCtx = orientedCanvas.getContext('2d', { alpha: false });
    if (!orientedCtx) throw new Error('Canvas is not available in this browser.');
    orientedCtx.translate(orientedWidth / 2, orientedHeight / 2);
    orientedCtx.rotate(radians);
    orientedCtx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2);
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw));
  canvas.height = Math.max(1, Math.round(sh));
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  if (!ctx) throw new Error('Canvas is not available in this browser.');
  if (orientedCanvas) ctx.drawImage(orientedCanvas, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  else ctx.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  const mapPreview = options.showMapPreview ? await createMapPreview(options.location).catch(() => null) : null;
  drawWatermark(ctx, canvas.width, canvas.height, options, mapPreview);
  const jpegBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', options.quality));
  if (!jpegBlob) throw new Error('The JPEG encoder could not create the stamped photograph.');
  const jpegUrl = await blobAsDataUrl(jpegBlob);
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
    return { blob: jpegBlob, exifWritten: false };
  }
}
