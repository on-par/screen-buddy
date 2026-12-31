public enum RevokedReason: OpenEnum {
    /// Removed at the Mac.
    case host
    /// The device ended its own session.
    case device
    case unknown(String)

    public static let known: [RevokedReason] = [.host, .device]
    public var rawValue: String {
        switch self {
        case .host: "host"
        case .device: "device"
        case .unknown(let value): value
        }
    }
}

/// One message on `GET /api/v1/events`. Only the Mac sends them.
public struct WSFrame: Codable, Hashable, Sendable {
    public struct Hello: Codable, Hashable, Sendable {
        public var api: String
        public var clientId: String
        public var scopes: [TokenScope]
        public var capabilities: Capabilities
        public var state: ControlState
    }

    public struct ServiceChanged: Codable, Hashable, Sendable {
        public var serviceRevision: Int
        public var documentId: Int
    }

    public struct Access: Codable, Hashable, Sendable {
        public var scopes: [TokenScope]
    }

    public struct Revoked: Codable, Hashable, Sendable {
        public var reason: RevokedReason
    }

    public enum Event: Hashable, Sendable {
        case hello(Hello)
        case state(ControlState)
        case serviceChanged(ServiceChanged)
        case access(Access)
        case revoked(Revoked)
        /// A frame from a newer Mac. It is ignored.
        case unknown(type: String)
    }

    public var v: Int
    public var revision: Int
    /// When it was sent, on the Mac's clock.
    public var ts: Milliseconds
    public var event: Event

    public init(v: Int = ControlAPI.major, revision: Int, ts: Milliseconds, event: Event) {
        self.v = v
        self.revision = revision
        self.ts = ts
        self.event = event
    }

    public var type: String {
        switch event {
        case .hello: "hello"
        case .state: "state"
        case .serviceChanged: "service.changed"
        case .access: "access"
        case .revoked: "revoked"
        case .unknown(let type): type
        }
    }

    private enum CodingKeys: String, CodingKey { case v, type, revision, ts, data }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        v = try container.decode(Int.self, forKey: .v)
        revision = try container.decode(Int.self, forKey: .revision)
        ts = try container.decode(Milliseconds.self, forKey: .ts)
        let type = try container.decode(String.self, forKey: .type)
        // Another major may give the same names another shape.
        switch v == ControlAPI.major ? type : "" {
        case "hello": event = .hello(try container.decode(Hello.self, forKey: .data))
        case "state": event = .state(try container.decode(ControlState.self, forKey: .data))
        case "service.changed": event = .serviceChanged(try container.decode(ServiceChanged.self, forKey: .data))
        case "access": event = .access(try container.decode(Access.self, forKey: .data))
        case "revoked": event = .revoked(try container.decode(Revoked.self, forKey: .data))
        default:
            CoreLog.unknownValue(type, of: "WSFrame.v\(v)")
            event = .unknown(type: type)
        }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(v, forKey: .v)
        try container.encode(type, forKey: .type)
        try container.encode(revision, forKey: .revision)
        try container.encode(ts, forKey: .ts)
        switch event {
        case .hello(let data): try container.encode(data, forKey: .data)
        case .state(let data): try container.encode(data, forKey: .data)
        case .serviceChanged(let data): try container.encode(data, forKey: .data)
        case .access(let data): try container.encode(data, forKey: .data)
        case .revoked(let data): try container.encode(data, forKey: .data)
        case .unknown: break
        }
    }
}
