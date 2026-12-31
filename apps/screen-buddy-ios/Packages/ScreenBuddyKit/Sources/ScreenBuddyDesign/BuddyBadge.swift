import SwiftUI

/// A short state, such as "On air". The words always say it; the color only helps.
public struct BuddyBadge: View {
    public enum Tone: Sendable {
        case neutral, live, ok, warn, accent
    }

    private let title: LocalizedStringKey
    private let tone: Tone

    public init(_ title: LocalizedStringKey, tone: Tone = .neutral) {
        self.title = title
        self.tone = tone
    }

    public var body: some View {
        HStack(spacing: BuddySpace.s6) {
            Circle().fill(colors.text).frame(width: 7, height: 7).accessibilityHidden(true)
            Text(title).font(BuddyFont.small)
        }
        .foregroundStyle(colors.text)
        .padding(.horizontal, BuddySpace.s10)
        .padding(.vertical, BuddySpace.s4)
        .background(colors.fill, in: Capsule())
        .accessibilityElement(children: .combine)
    }

    private var colors: (text: Color, fill: Color) {
        switch tone {
        case .neutral: (BuddyColor.mute, BuddyColor.control)
        case .live: (BuddyColor.liveText, BuddyColor.liveTint)
        case .ok: (BuddyColor.ok, BuddyColor.okTint)
        case .warn: (BuddyColor.warn, BuddyColor.warnTint)
        case .accent: (BuddyColor.accentText, BuddyColor.accentTint)
        }
    }
}

#Preview {
    VStack(spacing: BuddySpace.s12) {
        BuddyBadge("Not connected")
        BuddyBadge("On air", tone: .live)
        BuddyBadge("Connected", tone: .ok)
        BuddyBadge("Reconnecting", tone: .warn)
        BuddyBadge("Next", tone: .accent)
    }
    .padding(BuddySpace.s40)
    .background(BuddyColor.canvas)
}
