// The look all the Buddy apps share, transcribed by hand from on-par/screen-buddy at commit
// 94f0d9ed12b3c99f1675367631cc0ac8969010bd:
//   apps/screen-buddy/src/renderer/control/buddy-tokens.css (buddy-look 1.0.0)
//   apps/screen-buddy/src/renderer/control/tokens.css
// To change a color, change it there first, then here, and update the commit. Views use the roles, not `Palette`.
import SwiftUI

extension Color {
    /// `0xRRGGBB` in sRGB, as in CSS.
    init(hex: UInt32, opacity: Double = 1) {
        self.init(
            .sRGB, red: Double(hex >> 16 & 0xFF) / 255, green: Double(hex >> 8 & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255, opacity: opacity)
    }
}

/// buddy-tokens.css: `--buddy-*`.
enum Palette {
    static let neutral1000 = Color(hex: 0x08090B)
    static let neutral950 = Color(hex: 0x0B0C0F)
    static let neutral900 = Color(hex: 0x101217)
    static let neutral850 = Color(hex: 0x15181E)
    static let neutral800 = Color(hex: 0x1B1F26)
    static let neutral750 = Color(hex: 0x22262F)
    static let neutral700 = Color(hex: 0x2B303A)
    static let neutral400 = Color(hex: 0x7A828F)
    static let neutral300 = Color(hex: 0xA2AAB6)
    static let neutral100 = Color(hex: 0xE6E9EE)
    static let neutral50 = Color(hex: 0xF5F7FA)
    static let gold400 = Color(hex: 0xF3CA5E)
    static let gold500 = Color(hex: 0xEBB93C)
    static let textOnAccent = Color(hex: 0x1A1500)
    static let goodText = Color(hex: 0x57D77C)
    static let checkText = Color(hex: 0xF2A65A)
    static let issue500 = Color(hex: 0xE5484D)
    static let issueText = Color(hex: 0xF26D71)
    static let goldTint = Color(hex: 0xEBB93C, opacity: 0.14)
    static let goldLine = Color(hex: 0xEBB93C, opacity: 0.45)
    static let goodTint = Color(hex: 0x33B85A, opacity: 0.15)
    static let checkTint = Color(hex: 0xE8862E, opacity: 0.15)
    static let checkBorder = Color(hex: 0xE8862E, opacity: 0.35)
    static let issueTint = Color(hex: 0xE5484D, opacity: 0.15)
    static let issueBorder = Color(hex: 0xE5484D, opacity: 0.35)
}

/// tokens.css, 6.1 Color: `--color-*` and `--layer-*`.
public enum BuddyColor {
    public static let canvas = Palette.neutral950
    public static let panel = Palette.neutral900
    public static let raised = Palette.neutral850
    public static let control = Palette.neutral800
    public static let controlHover = Palette.neutral750
    /// `--buddy-surface-active`: a control while it is pressed.
    public static let controlPressed = Palette.neutral700
    public static let inset = Palette.neutral1000
    public static let edge = Color(hex: 0xFFFFFF, opacity: 0.09)
    public static let text = Palette.neutral100
    public static let mute = Palette.neutral300
    public static let faint = Palette.neutral400
    public static let live = Palette.issue500
    public static let liveText = Palette.issueText
    public static let liveTint = Palette.issueTint
    public static let liveEdge = Palette.issueBorder
    public static let warn = Palette.checkText
    public static let warnTint = Palette.checkTint
    public static let warnEdge = Palette.checkBorder
    public static let ok = Palette.goodText
    /// `--buddy-good-tint`.
    public static let okTint = Palette.goodTint
    public static let accent = Palette.gold500
    public static let accentHover = Palette.gold400
    public static let accentText = Palette.gold400
    public static let accentTint = Palette.goldTint
    public static let accentEdge = Palette.goldLine
    public static let onAccent = Palette.textOnAccent
    public static let ink = Palette.neutral1000
    public static let selected = Palette.neutral750
    public static let scrim = Color(hex: 0x000000, opacity: 0.6)
    /// The inner line of `--ring-live`; the outer one is `live`.
    public static let liveRing = Palette.neutral50

    public static let layerBackground = Color(hex: 0x5EEAD4)
    public static let layerSlide = Color(hex: 0xA5B4FC)
    public static let layerLowerThird = Color(hex: 0xFCD34D)
    public static let layerOverlay = Color(hex: 0xF9A8D4)
}

/// tokens.css, 6.2 Type. The roles and weights are the Mac's. The sizes are Apple's text styles, so they are right for
/// a hand-held screen and follow the person's text size; Geist is not in the app.
public enum BuddyFont {
    public static let display = Font.system(.title, weight: .bold)
    public static let heading = Font.system(.headline, weight: .semibold)
    public static let subheading = Font.system(.subheadline, weight: .semibold)
    public static let body = Font.system(.body, weight: .medium)
    public static let small = Font.system(.footnote, weight: .medium)
    public static let mono = Font.system(.caption, design: .monospaced, weight: .semibold)
}

/// tokens.css, 6.3: `--space-*`.
public enum BuddySpace {
    public static let s4: CGFloat = 4
    public static let s6: CGFloat = 6
    public static let s8: CGFloat = 8
    public static let s10: CGFloat = 10
    public static let s12: CGFloat = 12
    public static let s14: CGFloat = 14
    public static let s16: CGFloat = 16
    public static let s22: CGFloat = 22
    public static let s26: CGFloat = 26
    public static let s40: CGFloat = 40
    /// Not in the CSS: the smallest thing a finger can hit reliably.
    public static let touchTarget: CGFloat = 44
}

/// buddy-tokens.css: `--buddy-radius-*`, by the roles of tokens.css.
public enum BuddyRadius {
    /// `--radius-input`, `--radius-thumb`.
    public static let input: CGFloat = 6
    /// `--radius-control`, `--radius-preview`, `--radius-puck`.
    public static let control: CGFloat = 8
    /// `--radius-panel`, `--radius-card`, `--radius-rail`.
    public static let panel: CGFloat = 12
}

/// tokens.css, 6.3: `--motion-*`, in seconds. Leave motion out when the person asks for less.
public enum BuddyMotion {
    public static let spring = 0.15
    public static let hover = 0.2
}
