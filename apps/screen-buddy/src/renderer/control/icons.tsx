// Small line icons, drawn inline (no icon font, nothing from the web).
const base = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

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

export const CheckIcon = () => (
  <svg {...base} aria-hidden="true">
    <path d="M4 6h9M4 12h6M4 18h5M13 16l3 3 5-6" />
  </svg>
)

export const GearIcon = () => (
  <svg {...base} aria-hidden="true">
    <circle cx="12" cy="12" r="3.2" />
    <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M5.6 18.4l2.2-2.2M16.2 7.8l2.2-2.2" />
  </svg>
)

/** The app icon's mark: a slide with three lines, in the colors all the Buddy icons share. */
export const BrandMark = () => (
  <svg width={26} height={26} viewBox="0 0 26 26" fill="none" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
    <rect x="3" y="5" width="20" height="16" rx="4" stroke="var(--buddy-gold-400)" />
    <path d="M7.5 9.5h8" stroke="var(--buddy-issue-text)" />
    <path d="M7.5 13h10.5" stroke="var(--buddy-good-text)" />
    <path d="M7.5 16.5h6" stroke="var(--buddy-check-text)" />
  </svg>
)
