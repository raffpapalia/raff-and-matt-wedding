'use client';

import { useEffect, useRef, useState } from 'react';
import PhotoLightbox from './PhotoLightbox';

interface PhotoCarouselProps {
  photos: string[];
  // Accessible name for the dot scrubber, e.g. "Photos of us".
  label: string;
  // Centre the photos when they all fit (no scrolling needed), e.g. when the
  // carousel sits on its own rather than beside a message.
  centred?: boolean;
}

// Swipeable photo strip, same behaviour as the registry's travel photos: every
// photo is the same height at its own natural width (landscape and portrait
// both keep their shape), scroll-snapped, with dots that track the photo in
// view and double as a scrubber. Styles are .mr-carousel* in design.css.
//
// The active dot is whichever item's snap position (offsetLeft, clamped to the
// strip's max scroll) is nearest the current scrollLeft — the same reference
// scroll-snap-align: start uses — so it agrees with where the strip settles,
// including at the end where the last items can't scroll fully to the start.
export default function PhotoCarousel({ photos, label, centred = false }: PhotoCarouselProps) {
  const stripRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [active, setActive] = useState(0);
  // Dots only make sense when there is something to scroll to.
  const [overflows, setOverflows] = useState(false);
  // Images set the strip's width as they load, so each load re-measures too.
  const measureRef = useRef<() => void>(() => {});
  // The photo open in the full-screen viewer, or null.
  const [viewing, setViewing] = useState<number | null>(null);
  const lastViewed = useRef(0);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;

    function updateActive() {
      const maxScroll = strip!.scrollWidth - strip!.clientWidth;
      setOverflows(maxScroll > 1);
      let closest = 0;
      let closestDistance = Infinity;
      itemRefs.current.forEach((el, i) => {
        if (!el) return;
        // The strip is position: relative, so offsetLeft is measured from its edge.
        const target = Math.min(el.offsetLeft, maxScroll);
        const distance = Math.abs(target - strip!.scrollLeft);
        // <= so that at max scroll the later item (flush with the trailing edge) wins ties.
        if (distance <= closestDistance) {
          closestDistance = distance;
          closest = i;
        }
      });
      setActive(closest);
    }

    measureRef.current = updateActive;
    updateActive();
    strip.addEventListener('scroll', updateActive, { passive: true });
    window.addEventListener('resize', updateActive);
    return () => {
      strip.removeEventListener('scroll', updateActive);
      window.removeEventListener('resize', updateActive);
    };
  }, [photos]);

  if (photos.length === 0) return null;

  return (
    <div className={`mr-carousel${centred ? ' mr-carousel--centred' : ''}`}>
      <div className="mr-carousel-strip" ref={stripRef}>
        {photos.map((photo, i) => (
          <div
            className="mr-carousel-item"
            key={`${photo}-${i}`}
            ref={el => {
              itemRefs.current[i] = el;
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="" loading={i === 0 ? 'eager' : 'lazy'} onLoad={() => measureRef.current()} />
            {/* Covers the photo; swiping the strip still scrolls through it. */}
            <button
              type="button"
              className="mr-carousel-open"
              aria-haspopup="dialog"
              aria-label={`Enlarge photo ${i + 1} of ${photos.length}`}
              onClick={() => {
                lastViewed.current = i;
                setViewing(i);
              }}
            />
          </div>
        ))}
      </div>
      <PhotoLightbox
        photos={photos}
        index={viewing}
        label={label}
        onNavigate={i => {
          lastViewed.current = i;
          setViewing(i);
        }}
        onClose={() => {
          setViewing(null);
          // Leave the strip on the photo they were last looking at.
          itemRefs.current[lastViewed.current]?.scrollIntoView({ inline: 'start', block: 'nearest' });
        }}
      />
      {photos.length > 1 && overflows && (
        <div className="mr-carousel-dots" role="tablist" aria-label={label}>
          {photos.map((_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={active === i}
              aria-label={`Photo ${i + 1} of ${photos.length}`}
              className={`mr-carousel-dot${active === i ? ' is-active' : ''}`}
              onClick={() => itemRefs.current[i]?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' })}
            />
          ))}
        </div>
      )}
    </div>
  );
}
