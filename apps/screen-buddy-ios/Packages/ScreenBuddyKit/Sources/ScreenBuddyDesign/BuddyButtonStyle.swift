import SwiftUI

/// Every button in the app: `Button("Next") {}.buttonStyle(.buddy(.primary))`.
public struct BuddyButtonStyle: ButtonStyle {
    public enum Role: Sendable {
        /// The one main action of a view.
        case primary
        case secondary
        /// Changes what the audience sees now, or can't be taken back.
        case live
    }

    let role: Role

    public func makeBody(configuration: Configuration) -> some View {
        BuddyButtonBody(configuration: configuration, role: role)
    }
}

extension ButtonStyle where Self == BuddyButtonStyle {
    public static func buddy(_ role: BuddyButtonStyle.Role = .secondary) -> BuddyButtonStyle { BuddyButtonStyle(role: role) }
}

private struct BuddyButtonBody: View {
    let configuration: ButtonStyleConfiguration
    let role: BuddyButtonStyle.Role

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: BuddyRadius.control)
        configuration.label
            .font(BuddyFont.subheading)
            .foregroundStyle(text)
            .padding(.horizontal, BuddySpace.s16)
            .padding(.vertical, BuddySpace.s10)
            .frame(minWidth: BuddySpace.touchTarget, minHeight: BuddySpace.touchTarget)
            .background(fill, in: shape)
            .overlay(shape.strokeBorder(edge))
            .contentShape(shape)
            .opacity(isEnabled ? 1 : 0.45)
            .animation(reduceMotion ? nil : .easeOut(duration: BuddyMotion.spring), value: configuration.isPressed)
    }

    private var text: Color {
        switch role {
        case .primary: BuddyColor.onAccent
        case .secondary: BuddyColor.text
        case .live: BuddyColor.liveText
        }
    }

    private var fill: Color {
        switch role {
        case .primary: configuration.isPressed ? BuddyColor.accentHover : BuddyColor.accent
        case .secondary: configuration.isPressed ? BuddyColor.controlPressed : BuddyColor.control
        case .live: configuration.isPressed ? BuddyColor.liveEdge : BuddyColor.liveTint
        }
    }

    private var edge: Color {
        switch role {
        case .primary: .clear
        case .secondary: BuddyColor.edge
        case .live: BuddyColor.liveEdge
        }
    }
}

#Preview {
    VStack(spacing: BuddySpace.s12) {
        Button("Next") {}.buttonStyle(.buddy(.primary))
        Button("Previous") {}.buttonStyle(.buddy())
        Button("Clear all") {}.buttonStyle(.buddy(.live))
        Button("Next") {}.buttonStyle(.buddy(.primary)).disabled(true)
    }
    .padding(BuddySpace.s40)
    .background(BuddyColor.canvas)
}
