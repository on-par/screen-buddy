public enum Hold: OpenEnum {
    case black, logo
    case unknown(String)

    public static let known: [Hold] = [.black, .logo]
    public var rawValue: String {
        switch self {
        case .black: "black"
        case .logo: "logo"
        case .unknown(let value): value
        }
    }
}

public enum LayerKind: OpenEnum {
    case background, slide, lowerThird, overlay
    case unknown(String)

    public static let known: [LayerKind] = [.background, .slide, .lowerThird, .overlay]
    public var rawValue: String {
        switch self {
        case .background: "background"
        case .slide: "slide"
        case .lowerThird: "lowerThird"
        case .overlay: "overlay"
        case .unknown(let value): value
        }
    }
}

public enum ScreenLayout: OpenEnum {
    case full, stage, stream
    case unknown(String)

    public static let known: [ScreenLayout] = [.full, .stage, .stream]
    public var rawValue: String {
        switch self {
        case .full: "full"
        case .stage: "stage"
        case .stream: "stream"
        case .unknown(let value): value
        }
    }
}

public enum ScreenStatus: OpenEnum {
    case stopped, opening, error, missing, ready, live, lost
    case unknown(String)

    public static let known: [ScreenStatus] = [.stopped, .opening, .error, .missing, .ready, .live, .lost]
    public var rawValue: String {
        switch self {
        case .stopped: "stopped"
        case .opening: "opening"
        case .error: "error"
        case .missing: "missing"
        case .ready: "ready"
        case .live: "live"
        case .lost: "lost"
        case .unknown(let value): value
        }
    }
}

/// Whether a screen has a picture to ask for. A Stage screen is always `private`.
public enum ScreenPreview: OpenEnum {
    case live, `private`, off
    case unknown(String)

    public static let known: [ScreenPreview] = [.live, .private, .off]
    public var rawValue: String {
        switch self {
        case .live: "live"
        case .private: "private"
        case .off: "off"
        case .unknown(let value): value
        }
    }
}

/// The live media cue.
public enum PlaybackKind: OpenEnum {
    case video, audio
    case unknown(String)

    public static let known: [PlaybackKind] = [.video, .audio]
    public var rawValue: String {
        switch self {
        case .video: "video"
        case .audio: "audio"
        case .unknown(let value): value
        }
    }
}

/// What a video does when it ends.
public enum VideoEnd: OpenEnum {
    case hold, loop, clear, advance
    case unknown(String)

    public static let known: [VideoEnd] = [.hold, .loop, .clear, .advance]
    public var rawValue: String {
        switch self {
        case .hold: "hold"
        case .loop: "loop"
        case .clear: "clear"
        case .advance: "advance"
        case .unknown(let value): value
        }
    }
}

public enum MessagePlacement: OpenEnum {
    case chip, banner
    case unknown(String)

    public static let known: [MessagePlacement] = [.chip, .banner]
    public var rawValue: String {
        switch self {
        case .chip: "chip"
        case .banner: "banner"
        case .unknown(let value): value
        }
    }
}

public struct CueRef: Codable, Hashable, Sendable {
    public var itemId: String
    public var cueIndex: Int

    public init(itemId: String, cueIndex: Int) {
        self.itemId = itemId
        self.cueIndex = cueIndex
    }
}

public struct SlideRef: Codable, Hashable, Sendable {
    public var itemId: String
    public var slideId: String

    public init(itemId: String, slideId: String) {
        self.itemId = itemId
        self.slideId = slideId
    }
}

public struct LowerThird: Codable, Hashable, Sendable {
    public var title: String
    public var subtitle: String
    /// Hides itself this many seconds after it shows. Nil: it stays until cleared.
    public var hideAfter: Int?

    public init(title: String, subtitle: String, hideAfter: Int? = nil) {
        self.title = title
        self.subtitle = subtitle
        self.hideAfter = hideAfter
    }
}

/// What is on the Overlay layer.
public enum Overlay: Codable, Hashable, Sendable {
    public struct Countdown: Codable, Hashable, Sendable {
        public var itemId: String?
        public var endsAt: Milliseconds
        public var startedAt: Milliseconds?
        public var pausedAt: Milliseconds?
        /// The time of day it counts to, for one that ends at a time.
        public var until: String?

        public init(
            itemId: String? = nil, endsAt: Milliseconds, startedAt: Milliseconds? = nil, pausedAt: Milliseconds? = nil,
            until: String? = nil
        ) {
            self.itemId = itemId
            self.endsAt = endsAt
            self.startedAt = startedAt
            self.pausedAt = pausedAt
            self.until = until
        }

        /// Seconds left at `now`, on the Mac's clock. A paused countdown stays where it stopped.
        public func secondsLeft(at now: Milliseconds) -> Double { max(0, (endsAt - (pausedAt ?? now)) / 1000) }
    }

    case countdown(Countdown)
    case clock(hour24: Bool)
    case message(text: String, placement: MessagePlacement)
    /// A type from a newer Mac.
    case unknown(type: String)

    private enum Keys: String, CodingKey { case type, hour24, text, placement }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: Keys.self)
        let type = try container.decode(String.self, forKey: .type)
        switch type {
        case "countdown": self = .countdown(try Countdown(from: decoder))
        case "clock": self = .clock(hour24: try container.decode(Bool.self, forKey: .hour24))
        case "message":
            self = .message(
                text: try container.decode(String.self, forKey: .text),
                placement: try container.decode(MessagePlacement.self, forKey: .placement))
        default:
            CoreLog.unknownValue(type, of: "Overlay")
            self = .unknown(type: type)
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: Keys.self)
        switch self {
        case .countdown(let countdown):
            try container.encode("countdown", forKey: .type)
            try countdown.encode(to: encoder)
        case .clock(let hour24):
            try container.encode("clock", forKey: .type)
            try container.encode(hour24, forKey: .hour24)
        case .message(let text, let placement):
            try container.encode("message", forKey: .type)
            try container.encode(text, forKey: .text)
            try container.encode(placement, forKey: .placement)
        case .unknown(let type):
            try container.encode(type, forKey: .type)
        }
    }
}

public struct ControlLayer: Codable, Hashable, Sendable {
    public enum Content: Hashable, Sendable {
        /// The background's name. Nil: the layer is empty.
        case background(name: String?)
        /// The item's name. Nil: the layer is empty.
        case slide(name: String?)
        case lowerThird(LowerThird?)
        case overlay(Overlay?)
        /// A layer from a newer Mac.
        case unknown(kind: String)
    }

    public var content: Content
    public var cleared: Bool
    public var opacity: Double

    public init(content: Content, cleared: Bool, opacity: Double) {
        self.content = content
        self.cleared = cleared
        self.opacity = opacity
    }

    public var kind: LayerKind {
        switch content {
        case .background: .background
        case .slide: .slide
        case .lowerThird: .lowerThird
        case .overlay: .overlay
        case .unknown(let kind): .unknown(kind)
        }
    }

    private enum Keys: String, CodingKey { case kind, name, content, cleared, opacity }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: Keys.self)
        switch try container.decode(LayerKind.self, forKey: .kind) {
        case .background: content = .background(name: try container.decodeIfPresent(String.self, forKey: .name))
        case .slide: content = .slide(name: try container.decodeIfPresent(String.self, forKey: .name))
        case .lowerThird: content = .lowerThird(try container.decodeIfPresent(LowerThird.self, forKey: .content))
        case .overlay: content = .overlay(try container.decodeIfPresent(Overlay.self, forKey: .content))
        case .unknown(let kind): content = .unknown(kind: kind)
        }
        cleared = try container.decode(Bool.self, forKey: .cleared)
        opacity = try container.decode(Double.self, forKey: .opacity)
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: Keys.self)
        try container.encode(kind, forKey: .kind)
        switch content {
        case .background(let name), .slide(let name): try container.encode(name, forKey: .name)
        case .lowerThird(let lowerThird): try container.encode(lowerThird, forKey: .content)
        case .overlay(let overlay): try container.encode(overlay, forKey: .content)
        case .unknown: break
        }
        try container.encode(cleared, forKey: .cleared)
        try container.encode(opacity, forKey: .opacity)
    }
}

public struct ControlScreen: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var layout: ScreenLayout
    public var status: ScreenStatus
    public var preview: ScreenPreview
    /// The words on it, or "Background only" and the like.
    public var label: String
}

public enum VideoClock: Codable, Hashable, Sendable {
    case playing(startAt: Milliseconds, loop: Bool)
    case paused(position: Double)

    private enum Keys: String, CodingKey { case playing, startAt, loop, position }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: Keys.self)
        if try container.decode(Bool.self, forKey: .playing) {
            self = .playing(
                startAt: try container.decode(Milliseconds.self, forKey: .startAt),
                loop: try container.decodeIfPresent(Bool.self, forKey: .loop) ?? false)
        } else {
            self = .paused(position: try container.decode(Double.self, forKey: .position))
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: Keys.self)
        switch self {
        case .playing(let startAt, let loop):
            try container.encode(true, forKey: .playing)
            try container.encode(startAt, forKey: .startAt)
            if loop { try container.encode(true, forKey: .loop) }
        case .paused(let position):
            try container.encode(false, forKey: .playing)
            try container.encode(position, forKey: .position)
        }
    }

    /// Seconds in at `now` on the Mac's clock, within the length.
    public func position(at now: Milliseconds, duration: Double) -> Double {
        switch self {
        case .paused(let position):
            return min(max(position, 0), duration)
        case .playing(let startAt, let loop):
            let elapsed = (now - startAt) / 1000
            let position = loop && duration > 0 && elapsed >= duration
                ? elapsed.truncatingRemainder(dividingBy: duration) : elapsed
            return min(max(position, 0), duration)
        }
    }
}

/// The live video or audio cue.
public struct ControlVideo: Codable, Hashable, Sendable {
    public var itemId: String
    public var slideId: String
    public var title: String
    public var kind: PlaybackKind
    public var duration: Double
    public var clock: VideoClock
    /// Waiting for Go Live.
    public var queued: Bool
    /// Nil for audio.
    public var end: VideoEnd?
}

/// The music bed.
public struct ControlMusic: Codable, Hashable, Sendable {
    public var itemId: String
    public var slideId: String
    public var title: String
    public var duration: Double
    public var clock: VideoClock
    public var queued: Bool
    /// When its fade out began.
    public var fadeAt: Milliseconds?
}

/// The private message on Stage screens.
public struct StageMessage: Codable, Hashable, Sendable {
    public var text: String
    /// Nil: all Stage screens.
    public var screenId: String?
    public var until: Milliseconds?
}

/// The macro waiting to go on.
public struct MacroRun: Codable, Hashable, Sendable {
    public var macroId: String
    public var name: String
    public var resumeAt: Milliseconds
    /// Its next step, in words.
    public var next: String
}

/// Everything that changes during a service.
public struct ControlState: Codable, Hashable, Sendable {
    public var revision: Int
    public var liveRevision: Int
    public var serviceRevision: Int
    /// The Mac's clock when this was made. Every other time here is on the same clock.
    public var now: Milliseconds
    /// Changes when another service replaces this one.
    public var documentId: Int
    public var serviceName: String
    public var onAir: Bool
    public var hold: Hold?
    public var hasLogo: Bool
    public var live: CueRef?
    /// The slide on the Slide layer, which can outlast its place in the arrangement (`live`).
    public var onScreen: SlideRef?
    public var next: CueRef?
    /// Bottom to top.
    public var layers: [ControlLayer]
    public var screens: [ControlScreen]
    public var video: ControlVideo?
    public var music: ControlMusic?
    public var stageMessage: StageMessage?
    public var macroRun: MacroRun?

    public var revisions: Revisions {
        Revisions(revision: revision, liveRevision: liveRevision, serviceRevision: serviceRevision)
    }

    /// Livestream outputs, to show only: starting and stopping one stays at the Mac.
    public var streams: [ControlScreen] { screens.filter { $0.layout == .stream } }
}
