'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import PhotoUpload, { type AspectOption } from './PhotoUpload';
import { MAX_PERSONAL_PHOTOS } from '@/lib/householdPhotos';
import { PHOTO_ALLOWED_TYPES, UploadIcon, usePhotosDrop, validatePhotoFile } from '@/lib/photo/useCropUpload';

// Module-level so the reference is stable (PhotoUpload keys an effect on it).
const PERSONAL_PHOTO_SHAPES: AspectOption[] = [
  { label: 'Landscape', ratio: 4 / 3 },
  { label: 'Portrait', ratio: 3 / 4 },
];

// Photos shown before "Show all"; with "+ Add photo" they fill one row at the widest size.
const PREVIEW_COUNT = 5;

const smallButton =
  'rounded-full border border-admin-sand/40 px-2 py-0.5 text-xs text-admin-ink/70 transition hover:border-admin-green/40 disabled:cursor-not-allowed disabled:opacity-40';

type Batch = { index: number; remaining: File[]; position: number; total: number };
type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((url, i) => url === b[i]);

// The household's "Just for You" photos: an ordered list of crop-and-upload
// slots, the same pattern as the registry's travel photos. Each slot crops to
// landscape or portrait (it starts on whichever suits the photo, with zoom), and
// the invitation shows them as a swipeable carousel at their own shapes.
//
// "+ Add photo" takes one or several photos: click it to pick them, or drag them
// onto it (e.g. straight out of Apple Photos). They're cropped one after another,
// each in its own new slot; "Skip" drops one, "Stop adding photos" drops the rest.
//
// With a householdId (the edit page), every change to the list (add, replace,
// reorder, remove) is saved straight away, so nothing is lost if the household
// form isn't saved. Without one (a household that doesn't exist yet), the list
// is saved with the form.
export default function PersonalPhotosField({
  photos,
  onChange,
  householdId,
}: {
  photos: string[];
  onChange: (photos: string[]) => void;
  householdId?: string;
}) {
  const [pending, setPending] = useState<{ index: number; file: File } | null>(null);
  const [batch, setBatchState] = useState<Batch | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const clearPending = useCallback(() => setPending(null), []);

  // Uploads finish asynchronously and a batch makes several changes in a row, so
  // work from the newest list rather than whatever `photos` a callback closed over.
  const latest = useRef(photos);
  useEffect(() => {
    latest.current = photos;
  }, [photos]);
  const batchRef = useRef<Batch | null>(null);
  const setBatch = (next: Batch | null) => {
    batchRef.current = next;
    setBatchState(next);
  };

  // Saves run one at a time, in order, each sending the whole list.
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const saveSeq = useRef(0);
  const save = (list: string[]) => {
    if (!householdId) return;
    const seq = ++saveSeq.current;
    setSaveState('saving');
    saveChain.current = saveChain.current.then(async () => {
      try {
        const res = await fetch(`/admin/api/guests/${householdId}/photos`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ personal_photo_urls: list }),
        });
        if (!res.ok) throw new Error();
        if (seq === saveSeq.current) setSaveState('saved');
      } catch {
        if (seq === saveSeq.current) setSaveState('error');
      }
    });
  };

  const commit = (next: string[]) => {
    const before = latest.current.filter(Boolean);
    latest.current = next;
    onChange(next);
    const after = next.filter(Boolean);
    // Adding or dropping an empty slot (a photo still being cropped) isn't a change worth saving.
    if (!sameList(before, after)) save(after);
  };

  // Opens the crop step for `file` in a new empty slot at the end of the list.
  const openSlot = (file: File) => {
    const index = latest.current.length;
    setPending({ index, file });
    commit([...latest.current, '']);
    return index;
  };

  const addFiles = (files: File[]) => {
    if (batchRef.current) return;
    const valid: File[] = [];
    const problems: string[] = [];
    for (const file of files) {
      const problem = validatePhotoFile(file);
      if (problem) problems.push(problem);
      else valid.push(file);
    }
    const room = MAX_PERSONAL_PHOTOS - latest.current.length;
    const take = valid.slice(0, Math.max(0, room));

    const messages: string[] = [];
    if (problems.length === 1 && files.length === 1) messages.push(problems[0]);
    else if (problems.length > 0) messages.push(`Skipped ${problems.length} of ${files.length}: ${problems[0]}`);
    if (valid.length > take.length) {
      messages.push(
        `Only ${take.length} more fit (the limit is ${MAX_PERSONAL_PHOTOS}), so the last ${valid.length - take.length} weren’t added.`
      );
    }
    setAddError(messages.length > 0 ? messages.join(' ') : null);
    if (take.length === 0) return;

    // Expand so the new slot (and its crop step, which lives inside it) isn't hidden.
    setExpanded(true);
    const index = openSlot(take[0]);
    setBatch({ index, remaining: take.slice(1), position: 1, total: take.length });
  };
  const { isDragging, dropProps } = usePhotosDrop(addFiles, setAddError);

  // Moves the batch on to its next photo, or ends it.
  const advance = () => {
    const current = batchRef.current;
    if (!current || current.remaining.length === 0) {
      setBatch(null);
      return;
    }
    const [next, ...rest] = current.remaining;
    const index = openSlot(next);
    setBatch({ index, remaining: rest, position: current.position + 1, total: current.total });
  };

  const removeEmptySlot = (i: number) => {
    if (latest.current[i]) return;
    commit(latest.current.filter((_, idx) => idx !== i));
  };

  const update = (i: number, url: string | null) => {
    commit(latest.current.map((p, idx) => (idx === i ? url ?? '' : p)));
    if (batchRef.current?.index === i) advance();
  };
  const remove = (i: number) => {
    setConfirmRemove(null);
    commit(latest.current.filter((_, idx) => idx !== i));
  };
  const move = (i: number, direction: -1 | 1) => {
    const target = i + direction;
    const list = latest.current;
    if (target < 0 || target >= list.length) return;
    const reordered = [...list];
    [reordered[i], reordered[target]] = [reordered[target], reordered[i]];
    commit(reordered);
  };

  // A remove on the edit page deletes the file for good, so it asks once first.
  useEffect(() => {
    if (confirmRemove === null) return;
    const timer = window.setTimeout(() => setConfirmRemove(null), 4000);
    return () => window.clearTimeout(timer);
  }, [confirmRemove]);

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className="flex items-baseline gap-3">
          <p className="text-sm text-admin-ink/85">Photos</p>
          {householdId ? (
            <span
              aria-live="polite"
              className={`text-xs ${
                saveState === 'error'
                  ? 'text-admin-persimmon'
                  : saveState === 'saved'
                    ? 'text-admin-green'
                    : 'text-admin-ink/50'
              }`}
            >
              {saveState === 'saving'
                ? 'Saving photos…'
                : saveState === 'saved'
                  ? 'Photos saved'
                  : saveState === 'error'
                    ? 'Couldn’t save the photos just now. They’ll be saved when you save the household.'
                    : null}
            </span>
          ) : null}
        </div>
        <p className="text-xs text-admin-ink/60">
          Shown beside the personal message. Add as many as you like (up to {MAX_PERSONAL_PHOTOS}); guests swipe
          through them in this order. Pick or drag in several at once and you&rsquo;ll crop each in turn. Choose
          landscape or portrait when you crop, and zoom to frame it. Each photo shows at its own shape on the
          invitation; the thumbnails here are just trimmed to fit the grid. Click a photo to replace it.
          {householdId
            ? ' Photo changes save straight away; you don’t need to save the household for them.'
            : ' Photos are saved when you create the household.'}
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
              deleteOldOnReplace={!householdId}
              cropCaption={batch?.index === i && batch.total > 1 ? `${batch.position} of ${batch.total}` : undefined}
              onCropCancel={() => {
                removeEmptySlot(i);
                if (batchRef.current?.index === i) advance();
              }}
              onCropCancelRest={
                batch?.index === i && batch.remaining.length > 0
                  ? () => {
                      removeEmptySlot(i);
                      setBatch(null);
                    }
                  : undefined
              }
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
                onClick={() => (householdId && photo && confirmRemove !== i ? setConfirmRemove(i) : remove(i))}
                aria-label={confirmRemove === i ? `Confirm: delete photo ${i + 1}` : `Remove photo ${i + 1}`}
                className={`rounded-full border px-2 py-0.5 text-xs transition ${
                  confirmRemove === i
                    ? 'border-admin-persimmon bg-admin-persimmon text-admin-ink'
                    : 'border-admin-persimmon/40 text-admin-persimmon hover:bg-admin-persimmon/10'
                }`}
              >
                {confirmRemove === i ? 'Delete?' : '✕'}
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
                <span>+ Add photos</span>
                <span className="text-xs text-admin-ink/45">or drag some here</span>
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
        multiple
        accept={PHOTO_ALLOWED_TYPES.join(',')}
        className="hidden"
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length > 0) addFiles(files);
        }}
      />
      {addError ? <p className="text-xs text-admin-persimmon">{addError}</p> : null}
    </div>
  );
}
