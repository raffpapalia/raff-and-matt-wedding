'use client';

import { useState } from 'react';
import RSVPPhase from './RSVPPhase';
import type { Household, Guest, Settings, CustomQuestion, CustomAnswer, Faq, Phase, ScheduleItem, SectionOrderItem } from '@/lib/supabase';
import { DEFAULT_SECTION_ORDER } from '@/lib/sharedConstants';
import { parseIsoDate, formatLongDate, formatShortWeekday, formatDayMonthYear, formatDisplayTime, deriveSerial } from '@/lib/date';
import Section from './v4/components/Section';
import Reveal from './v4/components/Reveal';
import StickyBar from './v4/components/StickyBar';
import Ticket from './v4/components/Ticket';
import RunningOrder from './v4/components/RunningOrder';
import CalendarControl from './v4/components/CalendarControl';
import BandQuote from './v4/components/BandQuote';
import TreatedPhoto from './v4/components/TreatedPhoto';
import PhotoCarousel from './v4/components/PhotoCarousel';
import Names from './v4/components/Names';
import { BLOOM_HERO, BLOOM_GRAIN_URL } from './v4/bloom';
import { tokens } from './v4/tokens';

interface InvitationPhaseV4Props {
  household: Household;
  guests: Guest[];
  settings: Settings;
  questions: CustomQuestion[];
  existingAnswers: CustomAnswer[];
  faqs: Faq[];
  coupleNames: string;
  couplePhotoUrl?: string;
  weddingSchedule: ScheduleItem[];
  sectionOrder: SectionOrderItem[];
  currentPhase: Phase['current_phase'];
  guestName?: string;
}

const ADMIT_WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

// Normalises a schedule time — legacy "H:MM AM/PM" (e.g. "3:00 PM") or already-24h
// "HH:MM" — to the 24h "HH:MM" string formatDisplayTime expects, so RunningOrder
// can render it as "3 PM" / "3.30 PM" regardless of which format was typed into
// the admin schedule field.
function scheduleTimeTo24h(time: string): string {
  const trimmed = time.trim();
  const legacy = trimmed.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!legacy) return trimmed;
  let hours = parseInt(legacy[1], 10);
  const minutes = legacy[2];
  const meridiem = legacy[3].toUpperCase();
  if (meridiem === 'PM' && hours !== 12) hours += 12;
  if (meridiem === 'AM' && hours === 12) hours = 0;
  return `${String(hours).padStart(2, '0')}:${minutes}`;
}

function formatGuestNames(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

// Unified section-headline system (item 2): Fraunces 700, ~38px, lh 1.02, colour
// adapts to the section background — bone on green sections, ink on sand sections.
const headlineBase: React.CSSProperties = {
  fontFamily: tokens.display,
  fontWeight: 700,
  // opsz pinned high so these read as the same display cut as the hero names.
  fontVariationSettings: '"opsz" 144',
  fontSize: 'clamp(2.2rem, 5.5vw, 2.875rem)',
  lineHeight: 1.0,
  letterSpacing: '-0.005em',
  margin: '14px 0 0',
};
const headlineOnGreen: React.CSSProperties = { ...headlineBase, color: tokens.bone };
const headlineOnSand: React.CSSProperties = { ...headlineBase, color: tokens.ink };

// Body copy size shared by the story, running-order notes, dress code and FAQ
// answers (BRAND §4 body: DM Sans 300, lh 1.6), nudged up on wide screens.
const BODY_SIZE = 'clamp(1rem, 1.3vw, 1.125rem)';

// Admin text arrives with hard line breaks typed mid-sentence. Blank lines mark
// paragraphs; a single line break inside a paragraph becomes a space, so the text
// reflows to the column instead of leaving orphaned words at line ends.
function Prose({ text, style }: { text: string; style?: React.CSSProperties }) {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map(p => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(Boolean);
  return (
    <div className="mr-prose" style={style}>
      {paragraphs.map((p, i) => (
        <p key={i}>{p}</p>
      ))}
    </div>
  );
}

// The kicker pill on every content section (BRAND §4): DM Mono 400, uppercase.
// Persimmon with on-persimmon text on Deep Green; on Sand it flips to Deep Green
// with Bone text, because Persimmon has no luminance contrast against Sand.
// `num` (the zero-padded section number) renders softer ahead of the label;
// omit it for unnumbered sections (e.g. the personal note).
function SectionPill({ num, label, surface = 'deep' }: { num?: string; label: string; surface?: 'deep' | 'sand' }) {
  const onSand = surface === 'sand';
  return (
    <Reveal>
      <span
        style={{
          display: 'inline-block',
          fontFamily: tokens.mono,
          fontWeight: 400,
          fontSize: '0.78rem',
          lineHeight: 1.4,
          letterSpacing: '0.2em',
          textTransform: 'uppercase',
          color: onSand ? tokens.bone : tokens.onPersimmon,
          background: onSand ? tokens.greenDeep : tokens.persimmon,
          borderRadius: 999,
          padding: '8px 18px',
        }}
      >
        {num && <span style={{ opacity: 0.7 }}>{num}&nbsp;&nbsp;</span>}
        {label}
      </span>
    </Reveal>
  );
}

// Collapsible FAQ row on Sand — answer hidden by default, toggled by the question
// button. The "+" rotates 45° into an "×" when open. Everything is Ink: Deep Green
// and Persimmon both fail contrast on Sand at this size.
function FaqItem({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ borderTop: `1px solid ${tokens.inkHairline}` }}>
      <button
        type="button"
        className="mr-faq-btn"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          padding: 'clamp(16px, 2.4vw, 22px) 0',
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <span style={{ fontFamily: tokens.display, fontSize: 'clamp(1.1rem, 1.6vw, 1.25rem)', fontWeight: 600, lineHeight: 1.3, color: tokens.ink }}>
          {question}
        </span>
        <span
          aria-hidden="true"
          style={{
            flex: '0 0 auto',
            fontFamily: tokens.body,
            fontWeight: 300,
            fontSize: 28,
            lineHeight: 1,
            color: tokens.ink,
            transform: open ? 'rotate(45deg)' : 'rotate(0deg)',
            transition: 'transform 0.2s ease',
          }}
        >
          +
        </span>
      </button>
      {open && (
        <Prose
          text={answer}
          style={{
            margin: '0 0 clamp(18px, 2.6vw, 26px)',
            paddingRight: 40,
            maxWidth: '64ch',
            fontFamily: tokens.body,
            fontWeight: 300,
            fontSize: BODY_SIZE,
            lineHeight: 1.6,
            color: tokens.ink,
          }}
        />
      )}
    </div>
  );
}

function ConciergeCard({
  num,
  category,
  title,
  body,
  ctaLabel,
  href,
  newTab = true,
}: {
  num: string;
  category: string;
  title: string;
  body: string;
  ctaLabel: string;
  href: string;
  // The stay page is part of this site, so it opens in the same tab; external links open a new one.
  newTab?: boolean;
}) {
  return (
    // On Deep Green: words are Bone (small labels Bone 75%); Sand and Violet only
    // pass contrast at display sizes, so they're not used for this small text.
    <div style={{ background: tokens.greenDeep, color: tokens.bone, padding: 'clamp(26px, 3vw, 34px) clamp(22px, 3vw, 30px)' }}>
      <div style={{ fontFamily: tokens.mono, fontWeight: 500, textTransform: 'uppercase', fontSize: '0.68rem', letterSpacing: '0.16em', color: tokens.boneSoft }}>
        {num} / {category}
      </div>
      <h3 style={{ fontFamily: tokens.display, fontVariationSettings: '"opsz" 144', fontWeight: 600, fontSize: '1.3rem', lineHeight: 1.2, margin: '12px 0 10px', color: tokens.bone }}>{title}</h3>
      <p style={{ fontFamily: tokens.body, fontWeight: 300, color: tokens.boneSoft, fontSize: '1rem', lineHeight: 1.6, margin: 0 }}>{body}</p>
      <a
        href={href}
        {...(newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        className="mr-conc-link"
        style={{
          display: 'inline-block',
          marginTop: 18,
          fontFamily: tokens.grotesque,
          fontWeight: 700,
          fontSize: '0.74rem',
          letterSpacing: '0.16em',
          textTransform: 'uppercase',
          color: tokens.bone,
          textDecoration: 'none',
          borderBottom: `1.5px solid ${tokens.persimmon}`,
          paddingBottom: 3,
        }}
      >
        {ctaLabel}
      </a>
    </div>
  );
}

export default function InvitationPhaseV4({
  household,
  guests,
  settings,
  questions,
  existingAnswers,
  faqs,
  coupleNames,
  couplePhotoUrl,
  weddingSchedule,
  sectionOrder,
  currentPhase,
  guestName,
}: InvitationPhaseV4Props) {
  const [name1, name2] = coupleNames.includes(' & ') ? coupleNames.split(' & ') : [coupleNames, ''];
  const hasPhoto = Boolean(couplePhotoUrl);
  const personalPhotos = (household.personal_photo_urls ?? []).filter(Boolean);
  const hasPersonalPhotos = personalPhotos.length > 0;

  const orderList = sectionOrder.length > 0 ? sectionOrder : DEFAULT_SECTION_ORDER;
  const isVisible = (id: string) => {
    const item = orderList.find(s => s.id === id);
    return item ? item.visible_phases?.includes(currentPhase) ?? true : true;
  };
  // Gated on data too, not just the admin toggle — an empty schedule would otherwise
  // render the heading + "Doors {time}" with zero rows underneath.
  const showRunningOrder = isVisible('on_the_day') && weddingSchedule.length > 0;
  const showDressCode = isVisible('dress_code');
  // Same idea — don't render an empty .mr-conc grid when every link is unset.
  const hasGoodToKnowContent = Boolean(settings.stay_page_enabled || settings.accommodation_url || settings.photos_upload_url || settings.registry_enabled);
  const showGoodToKnow = isVisible('practicalities') && hasGoodToKnowContent;
  // Gated on data too — an empty faqs table renders nothing on the guest-facing invite
  // (no "coming soon" placeholder, unlike PreWeddingPhase).
  const showFaqs = isVisible('faqs') && faqs.length > 0;

  // Sequential pill numbers, computed in render order so optional/hidden sections
  // leave no gaps. The personal "note" gets a pill but no number (per request), so
  // numbering starts at "How we got here". Each `next()` is only called when the
  // section actually renders, keeping the sequence contiguous for this household.
  let sectionCounter = 0;
  const next = () => String(++sectionCounter).padStart(2, '0');
  const storyNum = next();
  const detailsNum = next();
  const orderNum = showRunningOrder ? next() : '';
  const dressNum = showDressCode ? next() : '';
  const goodToKnowNum = showGoodToKnow ? next() : '';
  const faqsNum = showFaqs ? next() : '';
  const replyNum = next();

  // RSVP form is revealed by the ticket-stub CTA, not shown by default. The stub
  // label and the status summary below the ticket both key off whether anyone in
  // the household has already responded.
  const hasResponded = guests.some(g => g.rsvp_status === 'attending' || g.rsvp_status === 'declined');
  const [rsvpOpen, setRsvpOpen] = useState(false);
  const openRsvp = () => {
    setRsvpOpen(true);
    // Defer the scroll until the form has mounted into #rsvp-form.
    requestAnimationFrame(() =>
      document.getElementById('rsvp-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    );
  };

  const headingLastSpace = settings.dress_code_heading.lastIndexOf(' ');
  const dressHeadingFirst =
    headingLastSpace === -1 ? '' : settings.dress_code_heading.slice(0, headingLastSpace);
  const dressHeadingLast =
    headingLastSpace === -1 ? settings.dress_code_heading : settings.dress_code_heading.slice(headingLastSpace + 1);

  const runningOrderItems = weddingSchedule.map((item, i) => ({
    num: String(i + 1).padStart(2, '0'),
    name: item.label,
    note: item.description,
    time: scheduleTimeTo24h(item.time),
  }));

  const weddingYear = parseIsoDate(settings.wedding_date)?.y ?? new Date().getFullYear();
  // ADMIT_WORDS[0] ('Zero') is intentionally unused — a 0-guest household renders the
  // ticket as "ADMIT" alone (Ticket.tsx) rather than the nonsensical "ADMIT ZERO".
  const admitsWord =
    guests.length === 0
      ? ''
      : guests.length < ADMIT_WORDS.length
        ? ADMIT_WORDS[guests.length]
        : String(guests.length);
  const ticketHousehold = formatGuestNames(guests.map(g => g.first_name)) || household.name;

  return (
    <div style={{ fontFamily: tokens.body, fontWeight: 300, lineHeight: 1.6 }}>
      <StickyBar coupleNames={coupleNames} rightHref="#pass" rightLabel="RSVP" rightVariant="solid" hideUntilScroll compactCta />

      {/* ── HERO — green text panel (left) + couple photo (right); stacks photo-on-top
          on mobile. The canonical bloom field + grain (BRAND §3) sits on the whole
          header, and the photo fades into it with a mask, so there's no colour seam
          where the photo meets the panel. ── */}
      <style>{`
        .mr-inv-hero-inner { position: relative; overflow: hidden; display: flex; flex-direction: column; background: ${BLOOM_HERO}; }
        .mr-inv-hero-grain { position: absolute; inset: 0; pointer-events: none; opacity: .08; mix-blend-mode: overlay; background-image: ${BLOOM_GRAIN_URL}; background-repeat: repeat; background-size: 180px 180px; }
        .mr-inv-hero-photo { order: 1; position: relative; z-index: 1; overflow: hidden; aspect-ratio: 4 / 3; flex: 0 0 auto;
          -webkit-mask-image: linear-gradient(180deg, #000 72%, transparent); mask-image: linear-gradient(180deg, #000 72%, transparent); }
        .mr-inv-hero-photo img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: center top; }
        .mr-inv-hero-panel { order: 2; position: relative; z-index: 2; display: flex; flex-direction: column; justify-content: center; padding: clamp(40px, 9vw, 90px) clamp(24px, 6vw, 64px) clamp(56px, 11vw, 90px); flex: 1 1 auto; }
        @media (min-width: 760px) {
          .mr-inv-hero-inner { display: grid; grid-template-columns: 1fr; min-height: 100svh; }
          .mr-inv-hero-inner--photo { grid-template-columns: 52% 48%; }
          .mr-inv-hero-panel { order: 1; padding-top: clamp(56px, 11vw, 90px); }
          .mr-inv-hero-photo { order: 2; aspect-ratio: auto;
            -webkit-mask-image: linear-gradient(90deg, transparent 0%, #000 26%); mask-image: linear-gradient(90deg, transparent 0%, #000 26%); }
          .mr-inv-hero-photo img { object-position: center 20%; }
        }
        .mr-v4 .mr-faq-btn:focus-visible,
        .mr-v4 [data-surface='sand'] a:focus-visible { outline: 2px solid ${tokens.ink}; outline-offset: 3px; }
        .mr-v4 .mr-conc-link:focus-visible { outline: 2px solid ${tokens.bone}; outline-offset: 3px; }
      `}</style>
      <header className={`mr-inv-hero-inner${hasPhoto ? ' mr-inv-hero-inner--photo' : ''}`}>
        <div className="mr-inv-hero-grain" aria-hidden="true" />
        <div className="mr-inv-hero-panel" style={{ color: tokens.bone }}>
          <Reveal style={{ position: 'relative', zIndex: 2 }}>
            <div>
              {guestName && (
                // Guest names are Fraunces italic 400 (BRAND §4).
                <p
                  style={{
                    fontFamily: tokens.display,
                    fontStyle: 'italic',
                    fontWeight: 400,
                    fontSize: 'clamp(1.8rem, 4.6vw, 2.6rem)',
                    lineHeight: 1.1,
                    color: tokens.persimmon,
                    margin: 0,
                  }}
                >
                  {guestName}
                </p>
              )}
              {/* Display caps in Sand: kept at ≥ 19px bold so it passes as large text on Deep Green. */}
              <p
                style={{
                  fontFamily: tokens.grotesque,
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.15em',
                  fontSize: 'clamp(1.2rem, 3vw, 1.4rem)',
                  lineHeight: 1.35,
                  textWrap: 'balance',
                  color: tokens.sand,
                  margin: `${guestName ? 10 : 0}px 0 clamp(34px, 8vw, 52px)`,
                }}
              >
                You&apos;re invited to the wedding of
              </p>
              <h1 style={{ fontFamily: tokens.display, fontWeight: 900, fontVariationSettings: '"opsz" 144', lineHeight: 0.82, letterSpacing: '-0.01em', margin: 0 }}>
                <span style={{ display: 'block', fontSize: 'clamp(3.8rem, 17vw, 8rem)', color: tokens.violet }}>{name1}</span>
                <span style={{ display: 'block', fontSize: 'clamp(3.8rem, 17vw, 8rem)', color: tokens.violet }}>
                  <em style={{ fontStyle: 'italic', fontWeight: 600, color: tokens.persimmon }}>&amp;</em> {name2}
                </span>
              </h1>
              {/* Tagline: Fraunces italic 400, read from settings (BRAND §6). */}
              <p
                style={{
                  fontFamily: tokens.display,
                  fontStyle: 'italic',
                  fontWeight: 400,
                  fontSize: 'clamp(1.15rem, 2.4vw, 1.5rem)',
                  lineHeight: 1.45,
                  textWrap: 'balance',
                  margin: '26px 0 0',
                  color: tokens.boneSoft,
                }}
              >
                {settings.tagline}
              </p>
            </div>
          </Reveal>
        </div>

        {hasPhoto && (
          <div className="mr-inv-hero-photo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={couplePhotoUrl} alt="" />
          </div>
        )}
      </header>

      {/* ── A NOTE FOR YOU — household-driven, optional ── */}
      {(household.personal_message || hasPersonalPhotos) && (
        <div data-surface="sand">
          <Section variant="sand" id="note">
            <SectionPill label="A note for you" surface="sand" />
            {household.personal_message && hasPersonalPhotos && (
              <Reveal className="mr-note-grid mr-note-grid--carousel">
                <PhotoCarousel photos={personalPhotos} label="Photos for you" />
                <div className="mr-note-message">
                  <p style={{ whiteSpace: 'pre-line', color: tokens.ink }}>{household.personal_message}</p>
                </div>
              </Reveal>
            )}
            {household.personal_message && !hasPersonalPhotos && (
              <Reveal className="mr-note-solo">
                <p style={{ whiteSpace: 'pre-line', color: tokens.ink }}>{household.personal_message}</p>
                <p className="mr-note-sign">— {coupleNames}</p>
              </Reveal>
            )}
            {!household.personal_message && hasPersonalPhotos && (
              <Reveal className="mr-note-photo-solo">
                <PhotoCarousel photos={personalPhotos} label="Photos for you" centred />
              </Reveal>
            )}
          </Section>
        </div>
      )}

      {/* ── HOW WE GOT HERE — pill straight into the story (no heading) ── */}
      <Section variant="deep">
        <SectionPill num={storyNum} label="You’re invited" />
        <div className={`mr-story-grid${settings.story_photo_url ? '' : ' mr-story-grid--solo'}`}>
          <Prose
            text={settings.story_body}
            style={{
              maxWidth: '58ch',
              fontFamily: tokens.body,
              fontWeight: 300,
              fontSize: BODY_SIZE,
              lineHeight: 1.7,
              color: tokens.bone,
            }}
          />
          {settings.story_photo_url && (
            <div className="mr-story-photo">
              <TreatedPhoto src={settings.story_photo_url} alt="" ratio={4 / 5} shape="arch" />
            </div>
          )}
        </div>
      </Section>

      {/* ── THE DETAILS — Kicker header + persimmon spine, matching Save the Date ── */}
      <div data-surface="sand">
        <Section variant="sand" id="inv-details">
          <SectionPill num={detailsNum} label="The Details" surface="sand" />
          <div
            style={{
              borderLeft: `5px solid ${tokens.persimmon}`,
              paddingLeft: 'clamp(18px, 5vw, 30px)',
              marginTop: 'clamp(20px, 4vw, 30px)',
            }}
          >
            <div
              style={{
                fontFamily: tokens.display,
                fontWeight: 850,
                fontSize: 'clamp(2.1rem, 9vw, 6.6rem)',
                lineHeight: 0.9,
                color: tokens.ink,
              }}
            >
              ten 7 twenty 7
            </div>
            {/* Ink, not Deep Green: Deep Green on Sand is display-size only (BRAND §2). */}
            <p style={{ fontFamily: tokens.grotesque, fontWeight: 700, fontSize: 'clamp(1.05rem, 2.4vw, 1.5rem)', color: tokens.ink, margin: '10px 0 0' }}>
              {formatDisplayTime(settings.wedding_time)} · {formatLongDate(settings.wedding_date)}
            </p>
            <p
              style={{
                fontFamily: tokens.grotesque,
                fontWeight: 600,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
                fontSize: 'clamp(.95rem, 2vw, 1.2rem)',
                color: tokens.ink,
                margin: 'clamp(12px, 2.4vw, 18px) 0 0',
              }}
            >
              {settings.venue_name}
            </p>
          </div>
          <div style={{ marginTop: 'clamp(30px, 5vw, 44px)' }}>
            <div style={{ display: 'inline-block' }}>
              <CalendarControl mode="invitation" settings={settings} />
            </div>
          </div>
        </Section>
      </div>

      {/* ── RUNNING ORDER — pill straight into the lineup (no heading) ── */}
      {showRunningOrder && (
        <Section variant="deep" id="order">
          <SectionPill num={orderNum} label="The running order" />
          <div style={{ marginTop: 'clamp(26px, 4vw, 44px)' }}>
            <RunningOrder items={runningOrderItems} />
          </div>
        </Section>
      )}

      {/* ── DRESS CODE ── */}
      {showDressCode && (
        <div data-surface="sand">
          <Section variant="sand" id="dress">
            <SectionPill num={dressNum} label="Dress code" surface="sand" />
            <div className="mr-dress-grid">
              <h2 style={{ ...headlineOnSand, margin: 0 }}>
                {dressHeadingFirst && (
                  <>
                    {dressHeadingFirst}
                    <br />
                  </>
                )}
                {dressHeadingLast}
              </h2>
              <Prose
                text={settings.dress_code_description}
                style={{
                  maxWidth: '58ch',
                  fontFamily: tokens.body,
                  fontWeight: 300,
                  fontSize: BODY_SIZE,
                  lineHeight: 1.7,
                  color: tokens.ink,
                }}
              />
            </div>
          </Section>
        </div>
      )}

      {/* ── BAND ── */}
      {settings.band_photo_url && (
        <BandQuote src={settings.band_photo_url} alt="">
          {settings.band_quote}
        </BandQuote>
      )}

      {/* ── GOOD TO KNOW ── */}
      {showGoodToKnow && (
        <Section variant="deep" id="good-to-know">
          <SectionPill num={goodToKnowNum} label="Good to know" />
          <div className="mr-conc">
              {(settings.stay_page_enabled || settings.accommodation_url) && (
                <ConciergeCard
                  num="01"
                  category="Stay"
                  title="Where to stay"
                  body="We’ve got a discount code for QT, plus a list of other hotels close by."
                  ctaLabel="Get the code"
                  href={settings.stay_page_enabled ? `/invite/${household.slug}/stay` : settings.accommodation_url}
                  newTab={!settings.stay_page_enabled}
                />
              )}
              {settings.registry_enabled && (
                <ConciergeCard
                  num="02"
                  category="Gifts"
                  title="The registry"
                  body="Your presence is the gift. If you'd like to give more, we've made a small list."
                  ctaLabel="View registry"
                  href={`/invite/${household.slug}/registry`}
                  newTab={false}
                />
              )}
              {settings.photos_upload_url && (
                <ConciergeCard
                  num="03"
                  category="Photos"
                  title="Share the night"
                  body={`Snap away and tag us. Everything lands in one place with ${settings.hashtag}.`}
                  ctaLabel="Upload yours"
                  href={settings.photos_upload_url}
                />
              )}
          </div>
        </Section>
      )}

      {/* ── FAQs — sand section, pill-only heading, collapsible accordion (all collapsed) ── */}
      {showFaqs && (
        <div data-surface="sand">
          <Section variant="sand" id="faqs">
            <SectionPill num={faqsNum} label="FAQs" surface="sand" />
            <div style={{ margin: 'clamp(28px, 4vw, 44px) 0 0', borderBottom: `1px solid ${tokens.inkHairline}` }}>
              {faqs.map(f => (
                <FaqItem key={f.id} question={f.question} answer={f.answer} />
              ))}
            </div>
          </Section>
        </div>
      )}

      {/* ── THE PASS ── */}
      <Section variant="deep" id="pass">
        <div style={{ marginBottom: 'clamp(34px, 5vw, 52px)' }}>
          <SectionPill num={replyNum} label="The reply" />
          <h2 style={{ ...headlineOnGreen, marginTop: 14 }}>Will you join us?</h2>
          <div
            style={{
              fontFamily: tokens.mono,
              fontWeight: 400,
              fontSize: '0.78rem',
              letterSpacing: '0.16em',
              textTransform: 'uppercase',
              color: tokens.boneSoft,
              marginTop: 14,
            }}
          >
            Please reply by {formatDayMonthYear(settings.rsvp_cutoff_date)}
          </div>
        </div>
        <Ticket
          serial={deriveSerial(household.id, weddingYear)}
          admits={admitsWord}
          household={ticketHousehold}
          date={formatShortWeekday(settings.wedding_date)}
          time={formatDisplayTime(settings.wedding_time)}
          venue={settings.venue_name}
          ctaLabel={hasResponded ? 'Update RSVP' : 'Confirm your seats'}
          onCta={openRsvp}
          hideStub={rsvpOpen}
        />
        {/* Compact response summary — only for households who've already replied,
            shown until they open the form to edit. Sits directly on the green
            section (bone text); attending = green dot with a bone ring, declined =
            sand dot. */}
        {hasResponded && !rsvpOpen && (
          <div style={{ maxWidth: 560, margin: 'clamp(28px, 4vw, 40px) auto 0' }}>
            {guests.map(g => {
              const attending = g.rsvp_status === 'attending';
              return (
                <div
                  key={g.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '10px 0',
                    borderTop: `1px solid ${tokens.boneHairline}`,
                    color: tokens.bone,
                    fontFamily: tokens.body,
                  }}
                >
                  <span
                    aria-hidden="true"
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: '50%',
                      flex: '0 0 auto',
                      background: attending ? tokens.greenDeep : tokens.sand,
                      border: attending ? `1.5px solid ${tokens.bone}` : 'none',
                    }}
                  />
                  <span style={{ fontWeight: 400 }}>{g.first_name}</span>
                  <span
                    style={{
                      marginLeft: 'auto',
                      fontFamily: tokens.mono,
                      fontSize: '0.7rem',
                      letterSpacing: '0.14em',
                      textTransform: 'uppercase',
                      color: attending ? tokens.bone : tokens.boneSoft,
                    }}
                  >
                    {attending ? 'Attending' : "Can't make it"}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        <div id="rsvp-form">
          {rsvpOpen && (
            <div style={{ marginTop: 'clamp(28px, 4vw, 40px)' }}>
              <RSVPPhase
                household={household}
                guests={guests}
                questions={questions}
                existingAnswers={existingAnswers}
                dietaryOptions={settings.dietary_options}
                rsvpCutoffDate={settings.rsvp_cutoff_date}
                weddingDate={settings.wedding_date}
              />
            </div>
          )}
        </div>
      </Section>

      {/* ── FOOTER — horizontal wordmark on the canonical footer bloom ── */}
      <Section variant="deep" id="inv-footer" bloom="footer">
        <div style={{ textAlign: 'center' }}>
          <Names fontSize="clamp(2rem, 9vw, 4rem)" />
        </div>
      </Section>
    </div>
  );
}
