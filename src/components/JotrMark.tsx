/**
 * The Jotr logo: a white "J." on a dark rounded square.
 * Drawn as shapes (not text) so it looks the same everywhere, at any size.
 * The same geometry is used for the app icon (app-icon.svg).
 */
export const JOTR_TAGLINE = "Your thoughts, one keystroke away.";

/** The "J." glyph in a 100 × 100 box. */
export function JotrGlyph({ color = "#F4F4F4" }: { color?: string }) {
  return (
    <g transform="translate(2.25 -1.25)">
      <path d="M53 27 V58 A12 12 0 0 1 29 58" fill="none" stroke={color} strokeWidth={11} />
      <circle cx={66} cy={69.5} r={6} fill={color} />
    </g>
  );
}

interface Props {
  size?: number;
  className?: string;
  title?: string;
}

export function JotrMark({ size = 28, className = "", title = "Jotr" }: Props) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={title} className={className}>
      <defs>
        <linearGradient id="jotr-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#262626" />
          <stop offset="1" stopColor="#161616" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="100" height="100" rx="22" fill="url(#jotr-bg)" />
      <rect x="0.5" y="0.5" width="99" height="99" rx="21.5" fill="none" stroke="#ffffff" strokeOpacity="0.08" />
      <JotrGlyph />
    </svg>
  );
}
