interface ButtonProps {
  href: string;
  variant: 'solid' | 'ghost';
  size?: 'md' | 'sm';
  children: React.ReactNode;
}

// Pill button. Hover/focus states live in design.css (.mr-btn-solid / .mr-btn-ghost).
export default function Button({ href, variant, size = 'md', children }: ButtonProps) {
  return (
    <a href={href} className={`mr-btn mr-btn-${variant}${size === 'sm' ? ' mr-btn-sm' : ''}`}>
      {children}
    </a>
  );
}
