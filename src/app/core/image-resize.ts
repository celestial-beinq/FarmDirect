/**
 * Shrinks a photo in the browser before it is uploaded, so produce photos
 * take up very little storage: at most MAX_SIDE pixels on the longest edge
 * and under MAX_UPLOAD_BYTES. The storage bucket enforces a hard limit too
 * (see supabase/migrations/20261130160000_product_images.sql).
 */

/** Largest photo a farmer may pick (before shrinking). */
export const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
/** Target size of the uploaded photo. The bucket refuses anything over 500 KB. */
export const MAX_UPLOAD_BYTES = 300 * 1024;
const MAX_SIDE = 1200;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];

export class ImageResizeError extends Error {}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      // Respects the phone camera's rotation (EXIF) so photos aren't sideways.
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // Fall back to an <img> below.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Returns a WebP (or JPEG, on older browsers) no bigger than MAX_UPLOAD_BYTES. */
export async function compressImage(file: File): Promise<Blob> {
  if (!ACCEPTED.includes(file.type)) {
    throw new ImageResizeError('Please choose a JPG, PNG or WebP photo.');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new ImageResizeError('That photo is too large. Please choose one under 10 MB.');
  }

  let source: ImageBitmap | HTMLImageElement;
  try {
    source = await loadBitmap(file);
  } catch {
    throw new ImageResizeError('That file could not be read as a photo.');
  }

  const width = 'naturalWidth' in source ? source.naturalWidth : source.width;
  const height = 'naturalHeight' in source ? source.naturalHeight : source.height;
  if (!width || !height) throw new ImageResizeError('That file could not be read as a photo.');

  let scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImageResizeError('Your browser could not process this photo.');

  // Shrink quality first, then size, until it fits.
  for (let round = 0; round < 6; round++) {
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    ctx.fillStyle = '#ffffff'; // transparent PNGs get a white background
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

    for (const quality of [0.82, 0.7, 0.6, 0.5]) {
      let blob = await canvasToBlob(canvas, 'image/webp', quality);
      if (!blob || blob.type !== 'image/webp') blob = await canvasToBlob(canvas, 'image/jpeg', quality);
      if (blob && blob.size <= MAX_UPLOAD_BYTES) {
        if ('close' in source) source.close();
        return blob;
      }
    }
    scale *= 0.75;
  }

  if ('close' in source) source.close();
  throw new ImageResizeError('We could not make this photo small enough. Please try a different one.');
}
