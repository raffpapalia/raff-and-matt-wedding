import { tokens } from '../tokens';

interface BandQuoteProps {
  src: string;
  alt: string;
  children: React.ReactNode;
  className?: string;
}

// Full-bleed natural-colour photo with a centred italic quote — the mockup's ".band" moment.
export default function BandQuote({ src, alt, children, className }: BandQuoteProps) {
  return (
    <div
      className={className}
      style={{
        position: 'relative',
        // On phones a 64svh band turns a landscape photo into a tall sliver (people
        // cropped off the sides), so cap it relative to the width there.
        minHeight: 'max(300px, min(64svh, 56vw))',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        overflow: 'hidden',
      }}
    >
      <img
        src={src}
        alt={alt}
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
      />
      {/* Natural-colour photo: no overlays, no fades, no glow, no duotone. The only
          treatment is a minimal scrim behind the quote text itself for legibility. */}
      {children && (
      <q
        style={{
          position: 'relative',
          zIndex: 1,
          fontFamily: tokens.display,
          fontStyle: 'italic',
          fontWeight: 600,
          fontSize: 'clamp(1.8rem, 6vw, 4rem)',
          lineHeight: 1.1,
          maxWidth: '16ch',
          color: tokens.bone,
          quotes: 'none',
          // Deep Green at 55% — minimal scrim behind the text only (not the photo).
          background: 'rgba(15,67,49,.55)',
          padding: '0.6em 1.5rem',
          borderRadius: 6,
        }}
      >
        {children}
      </q>
      )}
    </div>
  );
}
