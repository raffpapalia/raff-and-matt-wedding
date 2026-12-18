'use client';

import { useState } from 'react';

// Copies prepared text to the clipboard, with a short "Copied" confirmation.
export default function CopyTextButton({
  text,
  label,
  className = '',
}: {
  text: string | (() => string);
  label: string;
  className?: string;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  async function copy() {
    try {
      await navigator.clipboard.writeText(typeof text === 'function' ? text() : text);
      setState('copied');
    } catch {
      setState('failed');
    }
    window.setTimeout(() => setState('idle'), 1600);
  }

  return (
    <button
      type="button"
      onClick={copy}
      className={`rounded-full border border-admin-sand/40 bg-white px-3 py-1.5 text-xs font-medium text-admin-ink/80 transition hover:border-admin-green/40 hover:text-admin-green ${className}`}
    >
      {state === 'copied' ? 'Copied' : state === 'failed' ? 'Couldn’t copy' : label}
    </button>
  );
}
