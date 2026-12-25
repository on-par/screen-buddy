import ScreenBuddyCore
import ScreenBuddyDesign
import SwiftUI

@main
struct ScreenBuddyApp: App {
    @State private var store = ShowStore()
    @State private var link: LinkResult?

    var body: some Scene {
        WindowGroup {
            StartView(connection: store.connection, link: link)
                .preferredColorScheme(.dark)
                .onOpenURL { link = LinkResult($0) }
        }
    }
}

/// What came of opening a pairing link. Connecting is not built yet, so the code is dropped here.
enum LinkResult: Equatable {
    case read(address: String)
    case otherVersion
    case unreadable

    init(_ url: URL) {
        do throws(PairingLink.ParseError) {
            self = .read(address: try PairingLink(url).endpoint.host)
        } catch {
            // PairingLink has logged why.
            self = error == .unsupportedVersion ? .otherVersion : .unreadable
        }
    }

    var message: LocalizedStringKey {
        switch self {
        case .read(let address): "Found the Mac at \(address). This version can't connect to it yet."
        case .otherVersion: "That Mac has a different version of Screen Buddy. Update both, then scan the code again."
        case .unreadable: "That isn't a Screen Buddy pairing code. Scan the one on your Mac."
        }
    }
}

struct StartView: View {
    let connection: ConnectionState
    let link: LinkResult?

    var body: some View {
        ScrollView {
            VStack(spacing: BuddySpace.s16) {
                BuddyBadge(status.title, tone: status.tone)
                Text("Screen Buddy")
                    .font(BuddyFont.display)
                    .foregroundStyle(BuddyColor.text)
                    .accessibilityAddTraits(.isHeader)
                Text(link?.message ?? "Run your screens from here once this device is paired with your Mac.")
                    .font(BuddyFont.body)
                    .foregroundStyle(BuddyColor.mute)
                    .multilineTextAlignment(.center)
            }
            .padding(BuddySpace.s26)
            .frame(maxWidth: 480)
            .background(BuddyColor.panel, in: RoundedRectangle(cornerRadius: BuddyRadius.panel))
            .overlay(RoundedRectangle(cornerRadius: BuddyRadius.panel).strokeBorder(BuddyColor.edge))
            .padding(BuddySpace.s26)
            .frame(maxWidth: .infinity)
            .containerRelativeFrame(.vertical, alignment: .center) { height, _ in height }
        }
        .scrollBounceBehavior(.basedOnSize)
        .background(BuddyColor.canvas)
    }

    private var status: (title: LocalizedStringKey, tone: BuddyBadge.Tone) {
        switch connection {
        case .idle: ("Not connected", .neutral)
        case .searching: ("Looking for your Mac", .neutral)
        case .connecting: ("Connecting", .neutral)
        case .connected: ("Connected", .ok)
        case .reconnecting: ("Reconnecting", .warn)
        case .failed: ("Can't connect", .warn)
        case .unpaired: ("Not paired", .warn)
        }
    }
}

#Preview {
    StartView(connection: .idle, link: nil)
}
