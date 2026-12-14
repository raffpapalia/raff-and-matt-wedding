'use client';

import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type TouchEvent } from 'react';

interface PhotoLightboxProps {
  photos: string[];
  // The photo being shown, or null when closed.
  index: number | null;
  // Accessible name for the viewer, e.g. "Photos for you".
  label: string;
  onNavigate: (index: number) => void;
  // Called however it closes: the ✕, the backdrop, Esc or the back gesture.
  onClose: () => void;
}

// Full-screen viewer for PhotoCarousel: tap a photo to see it bigger. A native
// <dialog> (showModal), so Esc, Android's back gesture and focus trapping come
// from the browser. Photos show at their own shape and are never stretched past
// their real size, so small originals don't go blurry. Styles are .mr-lightbox*
// in design.css: an Ink surface, so Bone controls and a Bone focus ring.
export default function PhotoLightbox({ photos, index, label, onNavigate, onClose }: PhotoLightboxProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const open = index !== null;
  const count = photos.length;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // Warm the neighbours so swiping on doesn't wait for a download.
  useEffect(() => {
    if (index === null) return;
    for (const i of [index - 1, index + 1]) {
      if (i >= 0 && i < count) new Image().src = photos[i];
    }
  }, [index, count, photos]);

  const hasPrev = index !== null && index > 0;
  const hasNext = index !== null && index < count - 1;
  const goPrev = () => hasPrev && onNavigate(index! - 1);
  const goNext = () => hasNext && onNavigate(index! + 1);

  // Anywhere that isn't the photo or a control closes it.
  function closeOnBackdrop(e: MouseEvent<HTMLDialogElement>) {
    const target = e.target as HTMLElement;
    if (target.closest('button, img')) return;
    dialogRef.current?.close();
  }

  function onKeyDown(e: KeyboardEvent<HTMLDialogElement>) {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goPrev();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      goNext();
    }
  }

  function onTouchStart(e: TouchEvent<HTMLDialogElement>) {
    const t = e.touches[0];
    touchStart.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
  }

  // A mostly-sideways swipe of 40px or more moves to the next or previous photo.
  function onTouchEnd(e: TouchEvent<HTMLDialogElement>) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
    if (dx < 0) goNext();
    else goPrev();
  }

  return (
    <dialog
      ref={dialogRef}
      className="mr-lightbox"
      aria-label={label}
      onClose={onClose}
      onClick={closeOnBackdrop}
      onKeyDown={onKeyDown}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      {index !== null && (
        <>
          {/* First in the dialog, so it takes focus when the viewer opens. */}
          <button
            type="button"
            className="mr-lightbox__btn mr-lightbox__close"
            aria-label="Close"
            onClick={() => dialogRef.current?.close()}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>

          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={photos[index]} className="mr-lightbox__img" src={photos[index]} alt="" />

          {count > 1 && (
            <div className="mr-lightbox__bar">
              <button type="button" className="mr-lightbox__btn" aria-label="Previous photo" onClick={goPrev} disabled={!hasPrev}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M15 6l-6 6 6 6" />
                </svg>
              </button>
              <p className="mr-lightbox__count" aria-live="polite">
                {index + 1} / {count}
              </p>
              <button type="button" className="mr-lightbox__btn" aria-label="Next photo" onClick={goNext} disabled={!hasNext}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9 6l6 6-6 6" />
                </svg>
              </button>
            </div>
          )}
        </>
      )}
    </dialog>
  );
}
