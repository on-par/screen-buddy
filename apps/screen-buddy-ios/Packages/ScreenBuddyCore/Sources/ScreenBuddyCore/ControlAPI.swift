// The Swift side of docs/adr/012-lan-control-api.md and apps/screen-buddy/src/shared/control-api.ts, API 1.1.
// Within v1 things are only added: unknown fields are ignored and unknown values are kept as `unknown`.

/// Milliseconds since 1970 on the Mac's clock, never this device's. The Mac may send fractions.
public typealias Milliseconds = Double

public enum ControlAPI {
    /// What a request says in `header`.
    public static let major = 1
    /// The contract this package was written against.
    public static let version = "1.1"
    public static let header = "X-ScreenBuddy-Api"
    public static let port = 7412
    public static let serviceType = "_screenbuddy._tcp"
    public static let basePath = "/api/v1"

    /// Whether a version the Mac names ("1.1") has the major this package speaks.
    public static func isCompatible(_ version: String) -> Bool {
        version.split(separator: ".", omittingEmptySubsequences: false).first.flatMap { Int($0) } == major
    }
}

/// `edit` is off when a device pairs; only the operator turns it on, at the Mac.
public enum TokenScope: OpenEnum {
    case read, live, edit
    case unknown(String)

    public static let known: [TokenScope] = [.read, .live, .edit]
    public var rawValue: String {
        switch self {
        case .read: "read"
        case .live: "live"
        case .edit: "edit"
        case .unknown(let value): value
        }
    }
}

public enum Capability: OpenEnum {
    case cues, layers, hold, graphics, countdownPause, video, music, stageMessage, stream, macros, slideText
    case unknown(String)

    public static let known: [Capability] = [
        .cues, .layers, .hold, .graphics, .countdownPause, .video, .music, .stageMessage, .stream, .macros, .slideText,
    ]
    public var rawValue: String {
        switch self {
        case .cues: "cues"
        case .layers: "layers"
        case .hold: "hold"
        case .graphics: "graphics"
        case .countdownPause: "countdownPause"
        case .video: "video"
        case .music: "music"
        case .stageMessage: "stageMessage"
        case .stream: "stream"
        case .macros: "macros"
        case .slideText: "slideText"
        case .unknown(let value): value
        }
    }
}

/// What the Mac can do for a device. One it does not mention is off, and the app hides it.
public struct Capabilities: Codable, Hashable, Sendable {
    private let values: [String: Bool]

    public init(_ enabled: Set<Capability> = []) {
        let known = Capability.known.map { ($0.rawValue, enabled.contains($0)) }
        let added = enabled.filter { !$0.isKnown }.map { ($0.rawValue, true) }
        values = Dictionary(known + added) { first, _ in first }
    }

    public func has(_ capability: Capability) -> Bool { values[capability.rawValue] ?? false }

    public init(from decoder: any Decoder) throws {
        let raw = try decoder.singleValueContainer().decode([String: JSONValue].self)
        var values: [String: Bool] = [:]
        for (name, value) in raw {
            if case .bool(let isOn) = value {
                values[name] = isOn
            } else {
                CoreLog.unknownValue(name, of: "Capabilities")
            }
        }
        self.values = values
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(values)
    }
}

public enum ErrorCode: OpenEnum {
    case badRequest, unsupportedVersion, unauthorized, wrongCode, pairingClosed, missingScope, actionNotAllowed
    case notFound, unknownAction, methodNotAllowed, staleCommand, staleSlide, tooLarge, unsupportedMediaType
    case refused, rateLimited, `internal`, noPicture
    case unknown(String)

    public static let known: [ErrorCode] = [
        .badRequest, .unsupportedVersion, .unauthorized, .wrongCode, .pairingClosed, .missingScope, .actionNotAllowed,
        .notFound, .unknownAction, .methodNotAllowed, .staleCommand, .staleSlide, .tooLarge, .unsupportedMediaType,
        .refused, .rateLimited, .internal, .noPicture,
    ]
    public var rawValue: String {
        switch self {
        case .badRequest: "bad_request"
        case .unsupportedVersion: "unsupported_version"
        case .unauthorized: "unauthorized"
        case .wrongCode: "wrong_code"
        case .pairingClosed: "pairing_closed"
        case .missingScope: "missing_scope"
        case .actionNotAllowed: "action_not_allowed"
        case .notFound: "not_found"
        case .unknownAction: "unknown_action"
        case .methodNotAllowed: "method_not_allowed"
        case .staleCommand: "stale_command"
        case .staleSlide: "stale_slide"
        case .tooLarge: "too_large"
        case .unsupportedMediaType: "unsupported_media_type"
        case .refused: "refused"
        case .rateLimited: "rate_limited"
        case .internal: "internal"
        case .noPicture: "no_picture"
        case .unknown(let value): value
        }
    }

    /// The HTTP status the contract gives it. Nil for a code this version does not know.
    public var httpStatus: Int? {
        switch self {
        case .badRequest, .unsupportedVersion: 400
        case .unauthorized, .wrongCode: 401
        case .pairingClosed, .missingScope, .actionNotAllowed: 403
        case .notFound, .unknownAction: 404
        case .methodNotAllowed: 405
        case .staleCommand, .staleSlide: 409
        case .tooLarge: 413
        case .unsupportedMediaType: 415
        case .refused: 422
        case .rateLimited: 429
        case .internal: 500
        case .noPicture: 503
        case .unknown: nil
        }
    }
}

/// Whole numbers that only go up, also across restarts of the Mac app.
public struct Revisions: Hashable, Sendable {
    public var revision: Int
    /// Last change of what Next, Prev and the video controls act on, or of the cues Next and Prev would take.
    public var liveRevision: Int
    /// Last change of anything in `ServiceOutline`.
    public var serviceRevision: Int

    public init(revision: Int, liveRevision: Int, serviceRevision: Int) {
        self.revision = revision
        self.liveRevision = liveRevision
        self.serviceRevision = serviceRevision
    }
}
