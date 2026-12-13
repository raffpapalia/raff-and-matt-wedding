import Reveal from './Reveal';
import { formatDisplayTime } from '@/lib/date';
import { tokens } from '../tokens';

interface RunningOrderItem {
  num: string;
  name: string;
  note?: string;
  time: string;
}

interface RunningOrderProps {
  items: RunningOrderItem[];
}

// Running order on Deep Green — one .mr-act row per item. The heading reads
// TIME · LABEL as one line of text, so on a narrow screen the label wraps word
// by word instead of the dot being left dangling. On wide screens (.mr-act-grid,
// design.css) the note sits in a second column beside the heading so the row
// fills the width; on phones it stacks underneath.
export default function RunningOrder({ items }: RunningOrderProps) {
  return (
    <div>
      {items.map((item, i) => (
        <Reveal key={i} className="mr-act">
          <div className="mr-act-grid">
            <h3
              style={{
                margin: 0,
                fontFamily: tokens.display,
                fontVariationSettings: '"opsz" 144',
                fontWeight: 600,
                fontSize: 'clamp(1.6rem, 5.4vw, 2.6rem)',
                lineHeight: 1.08,
                color: tokens.sand,
              }}
            >
              <span style={{ whiteSpace: 'nowrap' }}>
                <span style={{ fontWeight: 900, color: tokens.persimmon }}>{formatDisplayTime(item.time)}</span>
                <span aria-hidden="true" style={{ fontWeight: 900, color: tokens.violet }}>&nbsp;·&nbsp;</span>
              </span>
              {item.name}
            </h3>
            {item.note && (
              <p
                style={{
                  margin: 0,
                  fontFamily: tokens.body,
                  fontWeight: 300,
                  fontSize: 'clamp(1rem, 1.25vw, 1.125rem)',
                  lineHeight: 1.6,
                  color: tokens.boneSoft,
                  maxWidth: '54ch',
                  // Keep the line breaks typed into the admin schedule description.
                  whiteSpace: 'pre-line',
                }}
              >
                {item.note}
              </p>
            )}
          </div>
        </Reveal>
      ))}
    </div>
  );
}
