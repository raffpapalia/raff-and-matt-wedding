'use client';

import { ChangeEvent, DragEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { Area, Point } from 'react-easy-crop';

export const PHOTO_ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// Limit on the file you pick or drop, not on what gets uploaded: every photo is
// cropped and re-encoded in the browser (max 1600px JPEG) before upload, so a
// full-size phone photo is fine here.
export const PHOTO_MAX_SIZE_BYTES = 25 * 1024 * 1024;

// Chrome can't decode HEIC, so it can't be cropped. Catch it with a useful message.
function isHeic(file: File) {
  return /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

// Returns an error message, or null if the file can go to the crop step.
export function validatePhotoFile(file: File): string | null {
  if (isHeic(file)) {
    return 'That photo is HEIC, which Chrome can’t open. In Photos, use File › Export › Export 1 Photo as JPEG, then drop that in.';
  }
  if (!PHOTO_ALLOWED_TYPES.includes(file.type)) {
    return 'Invalid file type. Please upload a JPG, PNG or WebP image.';
  }
  if (file.size > PHOTO_MAX_SIZE_BYTES) {
    return 'File too large. Maximum size is 25MB.';
  }
  return null;
}

function hasFiles(event: DragEvent | globalThis.DragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

// Drag-and-drop target for a photo. Spread `dropProps` onto the element that
// should accept the drop; `isDragging` is true while a file is held over it.
// Takes the first file dropped. A drop with no file in it (e.g. an image
// dragged out of a web page, which arrives as a link) reports an error instead.
export function usePhotoDrop(onFile: (file: File) => void, onError: (message: string) => void) {
  return usePhotosDrop((files) => onFile(files[0]), onError);
}

// Same as usePhotoDrop, but hands over every file dropped at once (in the order
// they arrive), for lists that take several photos in one go.
export function usePhotosDrop(onFiles: (files: File[]) => void, onError: (message: string) => void) {
  const [isDragging, setIsDragging] = useState(false);
  const depth = useRef(0);

  const dropProps = {
    onDragEnter: (event: DragEvent) => {
      event.preventDefault();
      depth.current += 1;
      setIsDragging(true);
    },
    onDragOver: (event: DragEvent) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    },
    onDragLeave: (event: DragEvent) => {
      event.preventDefault();
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setIsDragging(false);
    },
    onDrop: (event: DragEvent) => {
      event.preventDefault();
      event.stopPropagation();
      depth.current = 0;
      setIsDragging(false);
      const files = Array.from(event.dataTransfer.files ?? []);
      if (files.length > 0) onFiles(files);
      else onError('Couldn’t read a photo from that. Drag the photo itself from Photos or Finder.');
    },
  };

  return { isDragging, dropProps };
}

// While an uploader is on the page, a photo dropped anywhere that isn't a drop
// target would make Chrome navigate to the image and lose unsaved form changes.
// This swallows those stray drops.
export function usePreventStrayFileDrop() {
  useEffect(() => {
    const guard = (event: globalThis.DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    window.addEventListener('dragover', guard);
    window.addEventListener('drop', guard);
    return () => {
      window.removeEventListener('dragover', guard);
      window.removeEventListener('drop', guard);
    };
  }, []);
}
export const PHOTO_DEFAULT_MAX_OUTPUT_DIMENSION = 1600;

function createImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = (err) => reject(err);
    image.src = url;
  });
}

export async function cropImageToBlob(
  imageSrc: string,
  cropArea: Area,
  options: { maxOutputDimension?: number; quality?: number } = {}
): Promise<Blob | null> {
  const { maxOutputDimension = PHOTO_DEFAULT_MAX_OUTPUT_DIMENSION, quality = 0.85 } = options;
  const image = await createImage(imageSrc);
  const canvas = document.createElement('canvas');

  let outputWidth = cropArea.width;
  let outputHeight = cropArea.height;
  if (outputWidth > maxOutputDimension || outputHeight > maxOutputDimension) {
    const scale = maxOutputDimension / Math.max(outputWidth, outputHeight);
    outputWidth = Math.round(outputWidth * scale);
    outputHeight = Math.round(outputHeight * scale);
  }

  canvas.width = outputWidth;
  canvas.height = outputHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(
    image,
    cropArea.x,
    cropArea.y,
    cropArea.width,
    cropArea.height,
    0,
    0,
    outputWidth,
    outputHeight
  );

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality));
}

export function UploadIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 16V4M12 4l-4 4M12 4l4 4" />
      <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  );
}

export function Spinner() {
  return (
    <span
      className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      aria-hidden="true"
    />
  );
}

// Shared crop-modal mechanics (image load, file-select/validation, crop state, blob encode)
// used by both PhotoUpload (onChange-batched) and ImmediatePhotoUpload (immediate-PATCH).
// This hook produces a cropped blob — it has no opinion on how the result is saved.
export function usePhotoCropper() {
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const onCropComplete = useCallback((_area: Area, areaPixels: Area) => {
    setCroppedAreaPixels(areaPixels);
  }, []);

  // Opens the crop step for a file, whether it came from the picker or a drop.
  const loadFile = useCallback((file: File) => {
    const problem = validatePhotoFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    setImageSrc(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  }, []);

  const handleFileSelect = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) loadFile(file);
  }, [loadFile]);

  const closeCropModal = useCallback(() => {
    setImageSrc(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  const getCroppedBlob = useCallback(
    (options?: { maxOutputDimension?: number; quality?: number }) => {
      if (!imageSrc || !croppedAreaPixels) return Promise.resolve(null);
      return cropImageToBlob(imageSrc, croppedAreaPixels, options);
    },
    [imageSrc, croppedAreaPixels]
  );

  return {
    imageSrc,
    crop,
    setCrop,
    zoom,
    setZoom,
    croppedAreaPixels,
    onCropComplete,
    uploading,
    setUploading,
    error,
    setError,
    fileInputRef,
    handleFileSelect,
    loadFile,
    closeCropModal,
    getCroppedBlob,
  };
}
