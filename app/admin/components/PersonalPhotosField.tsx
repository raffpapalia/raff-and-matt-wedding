'use client';

import PhotoUpload, { type AspectOption } from './PhotoUpload';
import { MAX_PERSONAL_PHOTOS } from '@/lib/householdPhotos';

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
// An added slot that's never filled is dropped when the form is saved.
export default function PersonalPhotosField({
  photos,
  onChange,
}: {
  photos: string[];
  onChange: (photos: string[]) => void;
}) {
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
          onClick={() => onChange([...photos, ''])}
          className="rounded-full border border-admin-sand/40 bg-white px-4 py-2 text-sm text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green"
        >
          + Add photo
        </button>
      ) : null}
    </div>
  );
}
