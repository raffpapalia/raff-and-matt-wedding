'use client';

import { useEffect, useState } from 'react';
import Cropper from 'react-easy-crop';
import { Spinner, UploadIcon, usePhotoCropper, usePhotoDrop, usePreventStrayFileDrop } from '@/lib/photo/useCropUpload';

export interface AspectOption {
  label: string;
  ratio: number;
}

interface PhotoUploadProps {
  value: string | null;
  onChange: (url: string | null) => void;
  aspectRatio: number;
  label: string;
  uploadPathPrefix?: string;
  // When set, the crop step offers these shapes (e.g. landscape / portrait) and starts on
  // whichever is closest to the chosen image. The saved photo is then shown at its own
  // shape instead of being boxed into `aspectRatio`, which only sizes the empty state.
  aspectOptions?: AspectOption[];
  // A file to open in the crop step straight away (e.g. one dropped on a list's
  // "+ Add photo"). Call onPendingFileHandled once it's been picked up.
  pendingFile?: File | null;
  onPendingFileHandled?: () => void;
  // Called when the crop step is cancelled (e.g. so a list can drop the empty
  // slot it made for a dropped photo).
  onCropCancel?: () => void;
  // Thumbnail-tile mode for photo grids: no visible label, a fixed-height
  // cover-cropped preview that fills its container, and no "Remove" link (the
  // grid supplies its own controls). Off by default; other callers are unchanged.
  compact?: boolean;
  // Replacing a photo normally deletes the old file as the new one uploads. A
  // caller that saves the new URL itself (and cleans up the old file once that
  // save succeeds) turns this off, so a failed save never leaves a dangling URL.
  deleteOldOnReplace?: boolean;
  // Extra line under the crop title, e.g. "2 of 5" when working through a batch.
  cropCaption?: string;
  // When set, the crop step's Cancel becomes "Skip" and a "Stop adding photos"
  // button appears, which calls this (after closing) instead of onCropCancel.
  onCropCancelRest?: () => void;
  // "Remove" asks once ("Delete this photo?") before calling onChange(null), for
  // callers where removing deletes the file straight away.
  confirmRemove?: boolean;
}

export default function PhotoUpload({ value, onChange, aspectRatio, label, uploadPathPrefix, aspectOptions, pendingFile, onPendingFileHandled, onCropCancel, compact = false, deleteOldOnReplace = true, cropCaption, onCropCancelRest, confirmRemove = false }: PhotoUploadProps) {
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const cropper = usePhotoCropper();
  // Click to pick a file, or drag a photo (from Photos, Finder, …) onto the box.
  const { isDragging, dropProps } = usePhotoDrop(cropper.loadFile, cropper.setError);
  usePreventStrayFileDrop();

  const { loadFile } = cropper;
  useEffect(() => {
    if (!pendingFile) return;
    loadFile(pendingFile);
    onPendingFileHandled?.();
  }, [pendingFile, loadFile, onPendingFileHandled]);

  const { imageSrc, crop, setCrop, zoom, setZoom, croppedAreaPixels, onCropComplete, uploading, error } = cropper;
  const [optionIndex, setOptionIndex] = useState(0);
  const cropAspect = aspectOptions ? aspectOptions[optionIndex].ratio : aspectRatio;
  const naturalPreview = Boolean(aspectOptions);

  useEffect(() => {
    if (!imageSrc || !aspectOptions) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled || !img.naturalWidth || !img.naturalHeight) return;
      const imageRatio = img.naturalWidth / img.naturalHeight;
      let best = 0;
      let bestDistance = Infinity;
      aspectOptions.forEach((opt, i) => {
        const distance = Math.abs(Math.log(opt.ratio / imageRatio));
        if (distance < bestDistance) {
          bestDistance = distance;
          best = i;
        }
      });
      setOptionIndex(best);
    };
    img.src = imageSrc;
    return () => {
      cancelled = true;
    };
  }, [imageSrc, aspectOptions]);

  function chooseOption(i: number) {
    setOptionIndex(i);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
  }

  const handleConfirmCrop = async () => {
    if (!imageSrc || !croppedAreaPixels) return;
    cropper.setUploading(true);
    cropper.setError(null);

    try {
      const blob = await cropper.getCroppedBlob({ quality: 0.85 });
      if (!blob) throw new Error('Failed to process image.');

      const body = new FormData();
      body.append('file', blob, 'photo.jpg');
      if (value && deleteOldOnReplace) body.append('oldUrl', value);
      if (uploadPathPrefix) body.append('pathPrefix', uploadPathPrefix);

      const res = await fetch('/admin/api/upload-photo', { method: 'POST', body });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Failed to upload photo.');

      onChange(json.url);
      cropper.closeCropModal();
    } catch (err: any) {
      cropper.setError(err?.message || 'Failed to upload photo.');
    } finally {
      cropper.setUploading(false);
    }
  };

  return (
    <div className={`${compact ? '' : 'space-y-3 '}text-sm text-admin-ink`}>
      {compact ? null : <p>{label}</p>}

      {value && compact ? (
        <div
          role="button"
          tabIndex={0}
          onClick={() => cropper.fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') cropper.fileInputRef.current?.click();
          }}
          {...dropProps}
          title="Click or drop a photo to replace"
          aria-label={`${label}: click to replace`}
          className={`group relative h-24 w-full cursor-pointer overflow-hidden rounded-xl border bg-admin-ink/5 ${
            isDragging ? 'border-admin-green ring-2 ring-admin-green/40' : 'border-admin-sand/30'
          }`}
        >
          <img src={value} alt={label} className="h-full w-full object-cover" />
          <div
            className={`absolute inset-0 flex items-center justify-center transition ${
              isDragging
                ? 'bg-black/50 opacity-100'
                : 'bg-black/0 opacity-0 group-hover:bg-black/50 group-hover:opacity-100'
            }`}
          >
            <span className="rounded-full bg-admin-green px-3 py-1 text-xs font-semibold text-admin-bone">
              {isDragging ? 'Drop' : 'Change'}
            </span>
          </div>
        </div>
      ) : value ? (
        <div className="space-y-2">
          <div
            role="button"
            tabIndex={0}
            onClick={() => cropper.fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') cropper.fileInputRef.current?.click();
            }}
            {...dropProps}
            title="Click or drop a photo to replace"
            className={`group relative cursor-pointer overflow-hidden rounded-2xl border bg-admin-ink/5 ${
              naturalPreview ? 'w-fit max-w-full' : 'w-full max-w-md'
            } ${isDragging ? 'border-admin-green ring-2 ring-admin-green/40' : 'border-admin-sand/30'}`}
            style={naturalPreview ? undefined : { aspectRatio }}
          >
            <img
              src={value}
              alt={label}
              className={naturalPreview ? 'block max-h-56 w-auto max-w-full' : 'h-full w-full object-cover'}
            />
            <div
              className={`absolute inset-0 flex items-center justify-center transition ${
                isDragging
                  ? 'bg-black/50 opacity-100'
                  : 'bg-black/0 opacity-0 group-hover:bg-black/50 group-hover:opacity-100 group-active:bg-black/50 group-active:opacity-100'
              }`}
            >
              <span className="rounded-full bg-admin-green px-4 py-2 text-center text-sm font-semibold text-admin-bone">
                {isDragging ? 'Drop to replace' : 'Change photo'}
              </span>
            </div>
          </div>
          {confirmingRemove ? (
            <p className="flex flex-wrap items-center gap-3 text-xs text-admin-ink/70">
              Delete this photo?
              <button
                type="button"
                onClick={() => {
                  setConfirmingRemove(false);
                  onChange(null);
                }}
                className="rounded-full bg-admin-persimmon px-3 py-1 font-semibold text-admin-ink transition hover:bg-admin-persimmon/90"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmingRemove(false)}
                className="underline transition hover:opacity-80"
              >
                Keep it
              </button>
            </p>
          ) : (
            <button
              type="button"
              onClick={() => (confirmRemove ? setConfirmingRemove(true) : onChange(null))}
              className="text-xs text-admin-ink/60 underline transition hover:opacity-80"
            >
              Remove
            </button>
          )}
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => cropper.fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') cropper.fileInputRef.current?.click();
          }}
          {...dropProps}
          aria-label={compact ? `${label}: upload` : undefined}
          className={`flex w-full cursor-pointer flex-col items-center justify-center gap-2 border-2 border-dashed px-3 text-center transition ${
            compact ? 'h-24 rounded-xl' : 'max-w-md rounded-2xl'
          } ${
            isDragging
              ? 'border-admin-green bg-admin-green/10 text-admin-green'
              : 'border-admin-ink/25 text-admin-ink/60 hover:border-admin-green/60'
          }`}
          style={compact ? undefined : { aspectRatio }}
        >
          <UploadIcon />
          <span className={compact ? 'text-xs' : 'text-sm'}>{isDragging ? 'Drop to upload' : 'Upload photo'}</span>
          {!isDragging && !compact ? <span className="text-xs text-admin-ink/45">or drag one here</span> : null}
        </div>
      )}

      {error && !imageSrc ? (
        <p className="text-xs text-admin-persimmon">{error}</p>
      ) : null}

      <input
        ref={cropper.fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={cropper.handleFileSelect}
        className="hidden"
      />

      {imageSrc ? (
        /* Crop modal deliberately stays dark — focused editing surface. */
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-white/10 bg-admin-ink p-6">
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <p className="text-sm font-semibold text-admin-bone">Crop {label.toLowerCase()}</p>
              {cropCaption ? <p className="text-xs text-admin-bone/60">{cropCaption}</p> : null}
            </div>
            <div className="relative h-80 w-full overflow-hidden rounded-xl bg-black">
              <Cropper
                image={imageSrc}
                crop={crop}
                zoom={zoom}
                aspect={cropAspect}
                onCropChange={setCrop}
                onZoomChange={setZoom}
                onCropComplete={onCropComplete}
              />
            </div>
            {aspectOptions && aspectOptions.length > 1 ? (
              <div className="mt-4 flex items-center gap-3">
                <span className="text-xs uppercase tracking-[0.25em] text-admin-bone/50">Shape</span>
                <div className="flex gap-2" role="radiogroup" aria-label="Crop shape">
                  {aspectOptions.map((opt, i) => (
                    <button
                      key={opt.label}
                      type="button"
                      role="radio"
                      aria-checked={optionIndex === i}
                      onClick={() => chooseOption(i)}
                      className={`rounded-full px-4 py-1.5 text-xs transition ${
                        optionIndex === i
                          ? 'bg-admin-green font-semibold text-admin-bone'
                          : 'border border-admin-bone/30 text-admin-bone hover:bg-white/5'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <div className="mt-4 flex items-center gap-3">
              <span className="text-xs uppercase tracking-[0.25em] text-admin-bone/50">Zoom</span>
              <input
                type="range"
                min={1}
                max={3}
                step={0.01}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="flex-1 accent-admin-green"
              />
            </div>
            {error ? (
              <div className="mt-4 rounded-xl bg-admin-persimmon/10 px-4 py-3 text-sm text-admin-persimmon">{error}</div>
            ) : null}
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={handleConfirmCrop}
                disabled={uploading}
                className="flex flex-1 items-center justify-center gap-2 rounded-full bg-admin-green px-5 py-3 text-sm font-semibold text-admin-bone transition disabled:cursor-not-allowed disabled:opacity-70"
              >
                {uploading ? (
                  <>
                    <Spinner />
                    Uploading...
                  </>
                ) : (
                  'Crop & Upload'
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  cropper.closeCropModal();
                  onCropCancel?.();
                }}
                disabled={uploading}
                className="rounded-full border border-admin-bone/30 px-5 py-3 text-sm text-admin-bone transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {onCropCancelRest ? 'Skip' : 'Cancel'}
              </button>
            </div>
            {onCropCancelRest ? (
              <button
                type="button"
                onClick={() => {
                  cropper.closeCropModal();
                  onCropCancelRest();
                }}
                disabled={uploading}
                className="mt-3 w-full text-center text-xs text-admin-bone/60 underline transition hover:text-admin-bone disabled:cursor-not-allowed disabled:opacity-70"
              >
                Stop adding photos (skip this and the rest)
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
