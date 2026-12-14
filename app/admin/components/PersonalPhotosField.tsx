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

// Photos shown before "Show all"; with "+ Add photo" they fill one row at the widest size.
const PREVIEW_COUNT = 5;

const smallButton =
  'rounded-full border border-admin-sand/40 px-2 py-0.5 text-xs text-admin-ink/70 transition hover:border-admin-green/40 disabled:cursor-not-allowed disabled:opacity-40';

// The household's "Just for You" photos: an ordered list of crop-and-upload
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
  const [expanded, setExpanded] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const clearPending = useCallback(() => setPending(null), []);

  const addFromFile = (file: File) => {
    const problem = validatePhotoFile(file);
    if (problem) {
      setAddError(problem);
      return;
    }
    setAddError(null);
    // Expand so the new slot (and its crop step, which lives inside it) isn't hidden.
    setExpanded(true);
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
      <div className="space-y-1">
        <p className="text-sm text-admin-ink/85">Photos</p>
        <p className="text-xs text-admin-ink/60">
          Shown beside the personal message. Add as many as you like (up to {MAX_PERSONAL_PHOTOS}); guests swipe
          through them in this order. Choose landscape or portrait when you crop, and zoom to frame it. Each photo
          shows at its own shape on the invitation; the thumbnails here are just trimmed to fit the grid. Click a photo
          to replace it.
        </p>
      </div>
      {/* Compact grid (same as the registry's travel photos) rather than one
          row per photo, collapsed to the first few so the form stays short. */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {photos.map((photo, i) => (
          <div
            key={i}
            className={`rounded-2xl border border-admin-sand/30 bg-white p-2 ${
              !expanded && i >= PREVIEW_COUNT ? 'hidden' : ''
            }`}
          >
            <PhotoUpload
              compact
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
            <div className="mt-2 flex items-center gap-1">
              <span className="mr-auto pl-1 text-xs text-admin-ink/50">{i + 1}</span>
              <button
                type="button"
                onClick={() => move(i, -1)}
                disabled={i === 0}
                className={smallButton}
                aria-label={`Move photo ${i + 1} earlier`}
              >
                ←
              </button>
              <button
                type="button"
                onClick={() => move(i, 1)}
                disabled={i === photos.length - 1}
                className={smallButton}
                aria-label={`Move photo ${i + 1} later`}
              >
                →
              </button>
              <button
                type="button"
                onClick={() => remove(i)}
                aria-label={`Remove photo ${i + 1}`}
                className="rounded-full border border-admin-persimmon/40 px-2 py-0.5 text-xs text-admin-persimmon transition hover:bg-admin-persimmon/10"
              >
                ✕
              </button>
            </div>
          </div>
        ))}
        {photos.length < MAX_PERSONAL_PHOTOS ? (
          <button
            type="button"
            {...dropProps}
            onClick={() => fileInputRef.current?.click()}
            className={`flex min-h-24 flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed px-2 py-3 text-center text-sm transition ${
              isDragging
                ? 'border-admin-green bg-admin-green/10 text-admin-green'
                : 'border-admin-ink/25 bg-white text-admin-ink/70 hover:border-admin-green/60 hover:text-admin-green'
            }`}
          >
            <UploadIcon />
            {isDragging ? (
              <span>Drop to add</span>
            ) : (
              <>
                <span>+ Add photo</span>
                <span className="text-xs text-admin-ink/45">or drag one here</span>
              </>
            )}
          </button>
        ) : null}
      </div>
      {photos.length > PREVIEW_COUNT ? (
        <button
          type="button"
          onClick={() => setExpanded(v => !v)}
          className="rounded-full border border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green"
        >
          {expanded ? 'Show fewer photos' : `Show all ${photos.length} photos`}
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
