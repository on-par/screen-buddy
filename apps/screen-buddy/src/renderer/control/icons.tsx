// Small line icons, drawn inline (no icon font, nothing from the web).
const base = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

/** The Screen Buddy mark, drawn to the same shape and colors as build/icon-1024.png. Its size and colors are tokens. */
export const Logo = () => (
  <svg className="logo" viewBox="190 261 644 502" fill="none" strokeWidth={31} strokeLinecap="round" aria-hidden="true">
    <rect x="205.5" y="276.5" width="613" height="471" rx="91" stroke="var(--logo-frame)" />
    <path d="M337.5 410.5h269" stroke="var(--logo-line-1)" />
    <path d="M337.5 511.5h349" stroke="var(--logo-line-2)" />
    <path d="M337.5 612.5h199" stroke="var(--logo-line-3)" />
  </svg>
)

export const MonitorIcon = ({ size = 16 }: { size?: number }) => (
  <svg {...base} width={size} height={size} aria-hidden="true">
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M8 20h8M12 16v4" />
  </svg>
)

export const MusicIcon = () => (
  <svg {...base} width={13} height={13} aria-hidden="true">
    <path d="M9 18V5l12-2v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="18" cy="16" r="3" />
  </svg>
)
