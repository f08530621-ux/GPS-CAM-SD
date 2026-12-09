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
  if (location.latitude === null || location.longitude === null) return '';
  return 'Lat ' + location.latitude.toFixed(6) + '° Long ' + location.longitude.toFixed(6) + '°';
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

function drawIndianFlag(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = Math.max(1, height * 0.08);
  ctx.fillStyle = '#FF9933';
  ctx.fillRect(x, y, width, height / 3);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y + height / 3, width, height / 3);
  ctx.fillStyle = '#138808';
  ctx.fillRect(x, y + (height * 2) / 3, width, height / 3);
  ctx.shadowBlur = 0;
  const cx = x + width / 2;
  const cy = y + height / 2;
  const radius = height * 0.145;
  ctx.strokeStyle = '#000080';
  ctx.lineWidth = Math.max(0.8, height * 0.018);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = Math.max(0.55, height * 0.009);
  for (let spoke = 0; spoke < 24; spoke += 1) {
    const angle = (Math.PI * 2 * spoke) / 24;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * radius * 0.12, cy + Math.sin(angle) * radius * 0.12);
    ctx.lineTo(cx + Math.cos(angle) * radius * 0.92, cy + Math.sin(angle) * radius * 0.92);
    ctx.stroke();
  }
  ctx.restore();
}

function drawWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: WatermarkOptions,
  mapPreview: HTMLCanvasElement | null
) {
  const scale = Math.max(0.75, Math.min(1.5, options.textScale));
  const shortSide = Math.min(width, height);
  const sidePad = Math.max(8, Math.round(width * 0.013));
  const verticalPad = Math.max(7, Math.round(shortSide * 0.031));
  const mapWidth = mapPreview ? Math.min(width * 0.25, shortSide * 1.02) : 0;
  const mapHeight = mapPreview ? Math.min(mapWidth * 0.86, shortSide * 0.89) : 0;
  const mapGap = mapPreview ? Math.max(18, Math.round(width * 0.036)) : 0;
  const infoX = sidePad + mapWidth + mapGap;
  const rightPad = Math.max(12, Math.round(width * 0.018));
  const infoWidth = Math.max(40, width - infoX - rightPad);

  const rawName = options.location.name && options.location.name !== 'Original photo GPS'
    ? options.location.name.trim()
    : '';
  const titleParts = [rawName, options.location.city, options.location.state, options.location.country]
    .map((part) => (part || '').trim())
    .filter(Boolean)
    .filter((part, index, all) => !all.slice(0, index).some((previous) =>
      previous.toLocaleLowerCase() === part.toLocaleLowerCase()
    ));
  const title = titleParts.join(', ') || 'Photo location';
  const address = options.showAddress
    ? options.location.address || [options.location.city, options.location.state, options.location.country].filter(Boolean).join(', ')
    : '';
  const coordinates = options.showCoordinates ? formatCoordinatePair(options.location) : '';
  const timestamp = options.dateTime || '';

  const sampleMapHeight = mapHeight || Math.min(shortSide * 0.89, Math.max(110, infoWidth * 0.29));
  const titleFont = Math.max(18, Math.round(sampleMapHeight * 0.155 * scale));
  const addressFont = Math.max(13, Math.round(sampleMapHeight * 0.118 * scale));
  const coordinateFont = Math.max(12, Math.round(sampleMapHeight * 0.108 * scale));
  const timeFont = Math.max(12, Math.round(sampleMapHeight * 0.108 * scale));
  const lineHeights = [
    titleFont * 1.16,
    ...(address ? [addressFont * 1.2] : []),
    ...(coordinates ? [coordinateFont * 1.2] : []),
    ...(timestamp ? [timeFont * 1.2] : [])
  ];
  const informationHeight = lineHeights.reduce((sum, line) => sum + line, 0);
  const panelHeight = Math.max(mapHeight + verticalPad * 2, informationHeight + verticalPad * 2);
  const panelTop = Math.max(0, height - panelHeight);

  ctx.save();
  ctx.fillStyle = 'rgba(5, 7, 10, ' + Math.max(0.48, Math.min(0.94, options.opacity)) + ')';
  ctx.fillRect(0, panelTop, width, panelHeight);

  if (mapPreview) {
    const mapX = sidePad;
    const mapY = panelTop + (panelHeight - mapHeight) / 2;
    ctx.save();
    roundedRect(ctx, mapX, mapY, mapWidth, mapHeight, Math.max(5, mapHeight * 0.045));
    ctx.clip();
    ctx.drawImage(mapPreview, mapX, mapY, mapWidth, mapHeight);
    drawMapPin(ctx, mapX + mapWidth / 2, mapY + mapHeight * 0.40, Math.min(mapWidth, mapHeight) * 0.23);
    const attributionHeight = Math.max(12, Math.round(mapHeight * 0.09));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.68)';
    ctx.fillRect(mapX, mapY + mapHeight - attributionHeight, mapWidth, attributionHeight);
    ctx.fillStyle = '#ffffff';
    ctx.font = '500 ' + Math.max(7, attributionHeight * 0.52) + 'px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('© OpenStreetMap', mapX + Math.max(4, mapWidth * 0.035), mapY + mapHeight - attributionHeight / 2);
    ctx.restore();
  }

  const hasIndiaFlag = /india/i.test(options.location.country || '');
  const flagWidth = hasIndiaFlag ? titleFont * 1.42 : 0;
  const flagHeight = hasIndiaFlag ? titleFont * 0.92 : 0;
  const titleTextWidth = Math.max(30, infoWidth - flagWidth - (hasIndiaFlag ? titleFont * 0.42 : 0));
  const titleFontString = '500 ' + titleFont + 'px Arial, sans-serif';
  const addressFontString = '400 ' + addressFont + 'px Arial, sans-serif';
  const coordinateFontString = '400 ' + coordinateFont + 'px Arial, sans-serif';
  const timeFontString = '400 ' + timeFont + 'px Arial, sans-serif';
  const startY = panelTop + (panelHeight - informationHeight) / 2;
  let cursor = startY;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = titleFontString;
  ctx.fillStyle = '#ffffff';
  const titleY = cursor + titleFont * 0.88;
  const fittedTitle = fitText(ctx, title, titleTextWidth);
  ctx.fillText(fittedTitle, infoX, titleY, titleTextWidth);
  if (hasIndiaFlag) {
    const measuredTitle = Math.min(ctx.measureText(fittedTitle).width, titleTextWidth);
    const flagX = Math.min(infoX + measuredTitle + titleFont * 0.30, width - rightPad - flagWidth);
    drawIndianFlag(ctx, flagX, cursor + (titleFont - flagHeight) * 0.48, flagWidth, flagHeight);
  }
  cursor += titleFont * 1.16;

  if (address) {
    ctx.font = addressFontString;
    ctx.fillStyle = '#f4f4f4';
    ctx.fillText(fitText(ctx, address, infoWidth), infoX, cursor + addressFont * 0.9, infoWidth);
    cursor += addressFont * 1.2;
  }
  if (coordinates) {
    ctx.font = coordinateFontString;
    ctx.fillStyle = '#f4f4f4';
    ctx.fillText(fitText(ctx, coordinates, infoWidth), infoX, cursor + coordinateFont * 0.9, infoWidth);
    cursor += coordinateFont * 1.2;
  }
  if (timestamp) {
    ctx.font = timeFontString;
    ctx.fillStyle = '#f4f4f4';
    ctx.fillText(fitText(ctx, timestamp, infoWidth), infoX, cursor + timeFont * 0.9, infoWidth);
  }

  if (options.showBrand) {
    const brandFont = Math.max(9, Math.min(16, shortSide * 0.047 * scale));
    const iconSize = brandFont * 1.35;
    const brandText = 'GPS Map Camera';
    ctx.font = '600 ' + brandFont + 'px Arial, sans-serif';
    const textWidth = ctx.measureText(brandText).width;
    const badgePad = Math.max(5, brandFont * 0.45);
    const badgeWidth = iconSize + textWidth + badgePad * 3;
    const badgeHeight = brandFont * 1.95;
    const badgeX = Math.max(0, width - badgeWidth - sidePad * 0.65);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.52)';
    roundedRect(ctx, badgeX, 0, badgeWidth, badgeHeight, Math.max(3, brandFont * 0.25));
    ctx.fill();
    drawBrand(ctx, badgeX + badgePad, (badgeHeight - iconSize) / 2, iconSize, '#ffffff');
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(brandText, badgeX + badgePad * 2 + iconSize, badgeHeight / 2);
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
