'use client';

import { useRef, useState } from 'react';
import PhotoUpload from './PhotoUpload';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

// The household's thank-you photo ("Photo from the day"). On the edit page it
// saves the moment it's uploaded, replaced or removed, through the same
// photos-only endpoint as the "Just for You" photos, so it isn't lost if the
// household form isn't saved. The old file is deleted by that endpoint only
// after the new value is saved, never at upload time.
export default function ThankYouPhotoField({
  householdId,
  value,
  onChange,
}: {
  householdId: string;
  value: string | null;
  onChange: (url: string | null) => void;
}) {
  const [saveState, setSaveState] = useState<SaveState>('idle');
  // Saves run one at a time, in order; only the newest one sets the status.
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const saveSeq = useRef(0);

  const handleChange = (url: string | null) => {
    onChange(url);
    const seq = ++saveSeq.current;
    setSaveState('saving');
    saveChain.current = saveChain.current.then(async () => {
      try {
        const res = await fetch(`/admin/api/guests/${householdId}/photos`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ thank_you_photo_url: url }),
        });
        if (!res.ok) throw new Error();
        if (seq === saveSeq.current) setSaveState('saved');
      } catch {
        if (seq === saveSeq.current) setSaveState('error');
      }
    });
  };

  return (
    <div className="space-y-2">
      <PhotoUpload
        value={value}
        onChange={handleChange}
        aspectRatio={16 / 9}
        label="Photo from the day"
        deleteOldOnReplace={false}
        confirmRemove
      />
      {saveState !== 'idle' ? (
        <p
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
            ? 'Saving photo…'
            : saveState === 'saved'
              ? 'Photo saved'
              : 'Couldn’t save the photo just now. It’ll be saved when you save the household.'}
        </p>
      ) : null}
    </div>
  );
}
