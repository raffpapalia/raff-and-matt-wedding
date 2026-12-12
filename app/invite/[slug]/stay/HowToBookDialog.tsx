'use client';

import Image, { type StaticImageData } from 'next/image';
import { useRef, type MouseEvent, type ReactNode } from 'react';
import qtBook from './qt-steps/qt-book.webp';
import qtDates from './qt-steps/qt-dates.webp';
import qtCodeToggle from './qt-steps/qt-code-toggle.webp';
import qtCorporateId from './qt-steps/qt-corporate-id.webp';
import qtRate from './qt-steps/qt-rate.webp';

// Screenshots of QT's own booking panel (captured Dec 2026 for 9–11 July 2027),
// each with a Persimmon ring on the control that matters. If QT redesigns its
// site, retake them. The pictures show the code EVENTQTME, so the alt text does too.
type Shot = { src: StaticImageData; alt: string };
type Step = { text: ReactNode; note?: string; shots: Shot[] };

const TITLE_ID = 'stay-howto-title';
const IMAGE_SIZES = '(min-width: 640px) 496px, calc(100vw - 40px)';

function steps(code: string): Step[] {
  return [
    {
      text: 'Go to the QT Hotel Melbourne website and click Book.',
      shots: [{ src: qtBook, alt: 'The top of QT Melbourne’s website, with the Book button in the top-left corner.' }],
    },
    {
      text: 'Pick your dates and tick “I have a code”.',
      shots: [
        { src: qtDates, alt: 'QT’s booking panel with Room selected and the dates 9 to 11 July 2027 picked on the calendar.' },
        { src: qtCodeToggle, alt: 'The “I have a code” switch turned on, showing three empty boxes: Promo Code, Corporate ID and Block Code.' },
      ],
    },
    {
      text: (
        <>
          Type <strong>{code}</strong> into the Corporate ID box.
        </>
      ),
      note: 'The box’s label disappears as you type, so check the code isn’t in the first box, Promo Code.',
      shots: [{ src: qtCorporateId, alt: 'EVENTQTME typed into the second box, Corporate ID. The Promo Code box above it is empty.' }],
    },
    {
      text: 'Click Check Rooms. The discounted rate will be shown as “Events at QT Melbourne Rate”.',
      note: 'Skip the member rates listed under it.',
      shots: [{ src: qtRate, alt: 'A room result showing the Events at QT Melbourne Rate, marked 30% off, with a Book Now button.' }],
    },
  ];
}

export default function HowToBookDialog({ code, bookingUrl }: { code: string; bookingUrl: string | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = steps(code);

  // The sheet's children fill it edge to edge, so a click whose target is the
  // <dialog> itself landed on the backdrop.
  function closeOnBackdrop(e: MouseEvent<HTMLDialogElement>) {
    if (e.target === e.currentTarget) e.currentTarget.close();
  }

  return (
    <>
      <button
        type="button"
        className="stay-howto__trigger"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <path d="M3 15l5-5 4 4 3-3 6 6" />
        </svg>
        Show me how
      </button>

      <dialog ref={dialog} className="stay-howto" aria-labelledby={TITLE_ID} onClick={closeOnBackdrop}>
        <div className="stay-howto__head">
          <h3 className="stay-howto__title" id={TITLE_ID}>How to use our code</h3>
          <button type="button" className="stay-howto__close" aria-label="Close" onClick={() => dialog.current?.close()}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <div className="stay-howto__body">
          <ol className="stay-howto__list">
            {list.map((step, i) => (
              <li key={i}>
                <div className="stay-howto__cap">
                  <span className="stay-num" aria-hidden="true">{i + 1}</span>
                  <span className="stay-steps__text">
                    {step.text}
                    {step.note && <span className="stay-steps__note">{step.note}</span>}
                  </span>
                </div>
                {step.shots.map((shot) => (
                  <Image key={shot.src.src} className="stay-howto__shot" src={shot.src} alt={shot.alt} sizes={IMAGE_SIZES} />
                ))}
              </li>
            ))}
          </ol>
        </div>

        {bookingUrl && (
          <div className="stay-howto__foot">
            <a className="stay-btn stay-btn--solid" href={bookingUrl} target="_blank" rel="noopener">
              Book at QT
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 17L17 7M9 7h8v8" />
              </svg>
              <span className="stay-sr"> (opens in a new tab)</span>
            </a>
          </div>
        )}
      </dialog>
    </>
  );
}
