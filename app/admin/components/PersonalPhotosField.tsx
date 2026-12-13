'use client';

import { useCallback, useRef, useState } from 'react';
import PhotoUpload, { type AspectOption } from './PhotoUpload';
import { MAX_PERSONAL_PHOTOS } from '@/lib/householdPhotos';
import { PHOTO_ALLOWED_TYPES, UploadIcon, usePhotoDrop, validatePhotoFile } from '@/lib/photo/useCropUpload';

// Module-level so the reference is stable (PhotoUpload keys an effect on it).
const PERSONAL_PHOTO_SHAPES: AspectOption[] = [
  { label: 'Landscape', ratio: 4 / 3 },
  { label: 'Portrait', ratio: 3 / 4 },
];

const smallButton =
  'rounded-full border border-admin-sand/40 px-3 py-1 text-xs text-admin-ink/70 transition hover:border-admin-green/40 disabled:cursor-not-allowed disabled:opacity-40';

// The household's "A note for you" photos: an ordered list of crop-and-upload
// slots, the same pattern as the registry's travel photos. Each slot crops to
// landscape or portrait (it starts on whichever suits the photo, with zoom), and
// the invitation shows them as a swipeable carousel at their own shapes.
//
// "+ Add photo" takes a photo either way: click it to pick one, or drag one onto
// it (e.g. straight out of Apple Photos). Both make a new slot and go straight
// to its crop step; cancelling the crop takes the empty slot away again.
export default function PersonalPhotosField({
  photos,
  onChange,
}: {
  photos: string[];
  onChange: (photos: string[]) => void;
}) {
  const [pending, setPending] = useState<{ index: number; file: File } | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const clearPending = useCallback(() => setPending(null), []);

  const addFromFile = (file: File) => {
    const problem = validatePhotoFile(file);
    if (problem) {
      setAddError(problem);
      return;
    }
    setAddError(null);
    setPending({ index: photos.length, file });
    onChange([...photos, '']);
  };
  const { isDragging, dropProps } = usePhotoDrop(addFromFile, setAddError);

  const update = (i: number, url: string | null) => onChange(photos.map((p, idx) => (idx === i ? url ?? '' : p)));
  const remove = (i: number) => onChange(photos.filter((_, idx) => idx !== i));
  const move = (i: number, direction: -1 | 1) => {
    const target = i + direction;
    if (target < 0 || target >= photos.length) return;
    const reordered = [...photos];
    [reordered[i], reordered[target]] = [reordered[target], reordered[i]];
    onChange(reordered);
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-admin-ink/60">
        Shown with their personal message in &ldquo;A note for you&rdquo; on the invitation. Add as many as you like
        (up to {MAX_PERSONAL_PHOTOS}); guests swipe through them in this order. Choose landscape or portrait when you
        crop, and zoom to frame it. Each photo shows at its own shape.
      </p>
      {photos.map((photo, i) => (
        <div key={i} className="flex items-start gap-3 rounded-2xl border border-admin-sand/30 bg-white p-3">
          <div className="w-40 shrink-0">
            <PhotoUpload
              value={photo || null}
              onChange={url => update(i, url)}
              aspectRatio={4 / 3}
              aspectOptions={PERSONAL_PHOTO_SHAPES}
              label={`Photo ${i + 1}`}
              uploadPathPrefix="households/personal"
              pendingFile={pending?.index === i ? pending.file : null}
              onPendingFileHandled={clearPending}
              onCropCancel={() => {
                if (!photo) remove(i);
              }}
            />
          </div>
          <div className="flex flex-col gap-2 pt-6">
            <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className={smallButton} aria-label={`Move photo ${i + 1} up`}>
              ↑
            </button>
            <button
              type="button"
              onClick={() => move(i, 1)}
              disabled={i === photos.length - 1}
              className={smallButton}
              aria-label={`Move photo ${i + 1} down`}
            >
              ↓
            </button>
            <button
              type="button"
              onClick={() => remove(i)}
              className="rounded-full border border-admin-persimmon/40 px-3 py-1 text-xs text-admin-persimmon transition hover:bg-admin-persimmon/10"
            >
              Remove
            </button>
          </div>
        </div>
      ))}
      {photos.length < MAX_PERSONAL_PHOTOS ? (
        <button
          type="button"
          {...dropProps}
          onClick={() => fileInputRef.current?.click()}
          className={`flex w-full max-w-md items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-4 py-5 text-sm transition ${
            isDragging
              ? 'border-admin-green bg-admin-green/10 text-admin-green'
              : 'border-admin-ink/25 bg-white text-admin-ink/70 hover:border-admin-green/60 hover:text-admin-green'
          }`}
        >
          <UploadIcon />
          <span className="text-left">
            {isDragging ? (
              'Drop to add this photo'
            ) : (
              <>
                + Add photo
                <span className="block text-xs text-admin-ink/45">or drag one here from Photos or Finder</span>
              </>
            )}
          </span>
        </button>
      ) : null}
      <input
        ref={fileInputRef}
        type="file"
        accept={PHOTO_ALLOWED_TYPES.join(',')}
        className="hidden"
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) addFromFile(file);
        }}
      />
      {addError ? <p className="text-xs text-admin-persimmon">{addError}</p> : null}
    </div>
  );
}
