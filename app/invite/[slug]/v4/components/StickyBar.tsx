'use client';

import { useEffect, useState } from 'react';
import Button from './Button';
import { tokens } from '../tokens';

interface StickyBarProps {
  coupleNames: string;
  rightHref: string;
  rightLabel: string;
  rightVariant?: 'solid' | 'ghost';
  // Opt-in: the bar starts fully transparent and non-interactive, then fades
  // in (opacity + pointer-events) once the user scrolls past the hero. Stays
  // in the DOM from load for SEO/accessibility — only its visibility toggles.
  // Defaults to false so the bar's existing always-visible behaviour on the
  // pre-wedding and thank-you pages is unaffected.
  hideUntilScroll?: boolean;
  // Smaller CTA pill, so it sits inside the bar on phones.
  compactCta?: boolean;
}

// Fixed header bar shared by the invitation and pre-wedding pages — couple name
// on the left (fades to a solid backdrop after a small scroll), a single CTA on
// the right that each page configures for its own primary action.
export default function StickyBar({ coupleNames, rightHref, rightLabel, rightVariant = 'solid', hideUntilScroll = false, compactCta = false }: StickyBarProps) {
  const [name1, name2] = coupleNames.includes(' & ') ? coupleNames.split(' & ') : [coupleNames, ''];
  const [solid, setSolid] = useState(false);

  useEffect(() => {
    function onScroll() {
      setSolid(window.scrollY > (hideUntilScroll ? 80 : 40));
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [hideUntilScroll]);

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 40,
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 10,
        padding: '12px clamp(20px, 5.5vw, 90px)',
        // rgba(15,67,49,...) is tokens.greenDeep (#0F4331) decomposed for alpha compositing.
        background: solid ? 'rgba(15,67,49,.92)' : `linear-gradient(${tokens.greenDeep}, rgba(15,67,49,0))`,
        backdropFilter: solid ? 'blur(10px)' : undefined,
        boxShadow: solid ? `0 1px 0 ${tokens.boneHairline}` : undefined,
        opacity: hideUntilScroll ? (solid ? 1 : 0) : 1,
        pointerEvents: hideUntilScroll && !solid ? 'none' : 'auto',
        transition: 'opacity 0.3s ease, background-color 0.3s, backdrop-filter 0.3s',
      }}
    >
      <div
        style={{
          flex: '1 1 auto',
          minWidth: 0,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {/* Pin opsz to 144 (Fraunces display cut) and match the hero's weight 900 so the
            small-size bar initials read as the same dramatic letters as the hero/footer
            "Matt & Raff" — not the plainer text optical cut Fraunces auto-selects at 1rem.
            The "&" mirrors the hero's italic weight-600 treatment so it resolves to the
            true Fraunces italic swash ampersand. */}
        <span
          style={{
            fontFamily: tokens.display,
            fontWeight: 900,
            fontVariationSettings: '"opsz" 144',
            fontSize: '1rem',
            letterSpacing: '0.02em',
          }}
        >
          <span style={{ color: tokens.violet }}>{name1.charAt(0).toUpperCase()}</span>
          <span style={{ fontStyle: 'italic', fontWeight: 600, fontVariationSettings: '"opsz" 144', color: tokens.persimmon }}> &amp; </span>
          <span style={{ color: tokens.violet }}>{name2.charAt(0).toUpperCase()}</span>
        </span>
        <span aria-hidden="true" style={{ color: tokens.boneSoft, margin: '0 7px' }}>·</span>
        {/* Bone 75%, not Sand: Sand fails contrast on Deep Green at this size (BRAND §2). */}
        <span style={{ fontFamily: tokens.display, fontWeight: 400, fontSize: '0.85rem', color: tokens.boneSoft }}>
          ten 7 twenty 7
        </span>
      </div>
      <div style={{ flexShrink: 0 }}>
        <Button href={rightHref} variant={rightVariant} size={compactCta ? 'sm' : 'md'}>
          {rightLabel}
        </Button>
      </div>
    </div>
  );
}
