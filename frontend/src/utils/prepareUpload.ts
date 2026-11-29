/**
 * Prepare image for upload by downscaling if needed.
 * Keeps small images unchanged, downscales large ones to <= 2048px.
 */

const MAX_UPLOAD_SIDE = 2048;
const MAX_FILE_SIZE = 1.5 * 1024 * 1024; // 1.5 MB
const JPEG_QUALITY = 0.88;

export async function prepareUploadImage(file: File): Promise<File> {
  // Skip if already small enough
  if (file.size <= MAX_FILE_SIZE) {
    try {
      const dimensions = await getImageDimensions(file);
      if (Math.max(dimensions.width, dimensions.height) <= MAX_UPLOAD_SIDE) {
        return file;
      }
    } catch {
      // If we can't read dimensions, proceed with downscale attempt
    }
  }

  // Downscale using createImageBitmap (modern browsers)
  try {
    return await downscaleWithBitmap(file);
  } catch (err) {
    console.warn('createImageBitmap failed, falling back to canvas:', err);
  }

  // Fallback: downscale using img element + canvas
  try {
    return await downscaleWithCanvas(file);
  } catch (err) {
    throw new Error("We couldn't read that photo. Try a different one.");
  }
}

async function getImageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image'));
    };
    
    img.src = url;
  });
}

async function downscaleWithBitmap(file: File): Promise<File> {
  const bitmap = await createImageBitmap(file, { 
    imageOrientation: 'from-image' 
  });

  try {
    const scale = Math.min(1, MAX_UPLOAD_SIDE / Math.max(bitmap.width, bitmap.height));
    const targetWidth = Math.round(bitmap.width * scale);
    const targetHeight = Math.round(bitmap.height * scale);

    // Use OffscreenCanvas if available for better performance
    const canvas = typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(targetWidth, targetHeight)
      : document.createElement('canvas');
    
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
    if (!ctx || !('drawImage' in ctx)) throw new Error('Failed to get 2d canvas context');

    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);

    const blob = await (canvas instanceof OffscreenCanvas 
      ? canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY })
      : new Promise<Blob>((resolve, reject) => {
          (canvas as HTMLCanvasElement).toBlob(
            (b) => b ? resolve(b) : reject(new Error('toBlob failed')),
            'image/jpeg',
            JPEG_QUALITY
          );
        })
    );

    return new File([blob], 'room.jpg', { type: 'image/jpeg' });
  } finally {
    bitmap.close();
  }
}

async function downscaleWithCanvas(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);

      const scale = Math.min(1, MAX_UPLOAD_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const targetWidth = Math.round(img.naturalWidth * scale);
      const targetHeight = Math.round(img.naturalHeight * scale);

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Failed to get canvas context'));
        return;
      }

      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(new File([blob], 'room.jpg', { type: 'image/jpeg' }));
          } else {
            reject(new Error('Canvas toBlob failed'));
          }
        },
        'image/jpeg',
        JPEG_QUALITY
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image'));
    };

    img.src = url;
  });
}
