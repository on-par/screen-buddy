import Foundation

public struct HostInfo: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String

    public init(id: String, name: String) {
        self.id = id
        self.name = name
    }
}

/// The only answer an unpaired device gets.
public struct HelloResponse: Codable, Hashable, Sendable {
    public var app: String
    public var appVersion: String
    public var api: String
    public var host: HostInfo
    /// Whether the Mac is showing a pairing code now.
    public var pairing: Bool
    public var capabilities: Capabilities
}

public struct PairRequest: Codable, Hashable, Sendable {
    /// The six digits on the Mac.
    public var code: SecretText
    public var deviceName: String
    /// What the device would like. Nil: all the operator allows.
    public var scopes: [TokenScope]?

    /// Nil when the Mac would refuse it anyway: a code that is not six digits, or a name that is blank or over 100 long.
    public init?(code: SecretText, deviceName: String, scopes: [TokenScope]? = nil) {
        let name = deviceName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard PairingLink.isPairingCode(code.value) else {
            CoreLog.debug("pair request not made", id: "pair", code: "invalid_code")
            return nil
        }
        guard !name.isEmpty, name.utf16.count <= 100 else {
            CoreLog.debug("pair request not made", id: "pair", code: "invalid_deviceName")
            return nil
        }
        self.code = code
        self.deviceName = name
        self.scopes = scopes
    }
}

public struct PairResponse: Codable, Hashable, Sendable {
    public var clientId: String
    /// Sent this once. It belongs in the Keychain and nowhere else.
    public var token: SecretText
    public var scopes: [TokenScope]
    public var host: HostInfo
}

public struct ActionRequest<Args: Codable & Hashable & Sendable>: Codable, Hashable, Sendable {
    /// New for each press, the same for each retry of it.
    public var commandId: String
    /// The newest revision the person had seen.
    public var baseRevision: Int
    public var args: Args
}

public struct ActionResponse: Codable, Hashable, Sendable {
    public var revision: Int
    public var liveRevision: Int
    public var serviceRevision: Int

    public var revisions: Revisions {
        Revisions(revision: revision, liveRevision: liveRevision, serviceRevision: serviceRevision)
    }

    private enum CodingKeys: String, CodingKey { case ok, revision, liveRevision, serviceRevision }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        try container.expect(ok: true, forKey: .ok)
        revision = try container.decode(Int.self, forKey: .revision)
        liveRevision = try container.decode(Int.self, forKey: .liveRevision)
        serviceRevision = try container.decode(Int.self, forKey: .serviceRevision)
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(true, forKey: .ok)
        try container.encode(revision, forKey: .revision)
        try container.encode(liveRevision, forKey: .liveRevision)
        try container.encode(serviceRevision, forKey: .serviceRevision)
    }
}

public struct UpdateSlideTextArgs: Codable, Hashable, Sendable {
    public var itemId: String
    public var slideId: String
    public var lines: [String]
    /// The `stateRevision` of the words the person started from.
    public var stateRevision: String
}

public struct SlideTextActionResponse: Codable, Hashable, Sendable {
    public var action: ActionResponse
    /// The slide as kept, with its new `stateRevision`.
    public var slide: SlideText
    /// Whether a live audience could see that slide change.
    public var onScreen: Bool

    private enum CodingKeys: String, CodingKey { case slide, onScreen }

    public init(from decoder: any Decoder) throws {
        action = try ActionResponse(from: decoder)
        let container = try decoder.container(keyedBy: CodingKeys.self)
        slide = try container.decode(SlideText.self, forKey: .slide)
        onScreen = try container.decode(Bool.self, forKey: .onScreen)
    }

    public func encode(to encoder: any Encoder) throws {
        try action.encode(to: encoder)
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(slide, forKey: .slide)
        try container.encode(onScreen, forKey: .onScreen)
    }
}

/// Any refusal. Decide by `code`; `error` is a sentence to show.
public struct ErrorResponse: Error, Codable, Hashable, Sendable {
    public var code: ErrorCode
    public var error: String
    /// On `stale_command` and `stale_slide`: how far the show has moved on.
    public var revision: Int?
    /// On `stale_slide`: what the slide says now.
    public var current: SlideText?

    private enum CodingKeys: String, CodingKey { case ok, code, error, revision, current }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        try container.expect(ok: false, forKey: .ok)
        code = try container.decode(ErrorCode.self, forKey: .code)
        error = try container.decode(String.self, forKey: .error)
        revision = try container.decodeIfPresent(Int.self, forKey: .revision)
        current = try container.decodeIfPresent(SlideText.self, forKey: .current)
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(false, forKey: .ok)
        try container.encode(code, forKey: .code)
        try container.encode(error, forKey: .error)
        try container.encodeIfPresent(revision, forKey: .revision)
        try container.encodeIfPresent(current, forKey: .current)
    }
}

/// Prints its code only: the rest is a sentence for the person and a slide's words, which don't belong in a log.
extension ErrorResponse: CustomStringConvertible, CustomDebugStringConvertible, CustomReflectable {
    public var description: String { "ErrorResponse(\(CoreLog.identifier(code.rawValue)))" }
    public var debugDescription: String { description }
    public var customMirror: Mirror { Mirror(self, children: ["code": CoreLog.identifier(code.rawValue)]) }
}

extension KeyedDecodingContainer {
    /// A refusal must never pass for a success, or the other way round.
    fileprivate func expect(ok expected: Bool, forKey key: Key) throws {
        guard try decode(Bool.self, forKey: key) == expected else {
            throw DecodingError.dataCorruptedError(forKey: key, in: self, debugDescription: "ok is not \(expected)")
        }
    }
}
