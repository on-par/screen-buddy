public enum ConnectionState: Hashable, Sendable {
    /// Not looking for a Mac.
    case idle
    case searching
    case connecting
    /// The first frame arrived. The only state in which commands are made.
    case connected
    /// Lost for now. What is on screen may be old.
    case reconnecting
    /// Trying again by itself would not help.
    case failed(ConnectionFailure)
    /// This device is no longer paired. Forget its token.
    case unpaired(RevokedReason?)

    public var mustForgetToken: Bool {
        if case .unpaired = self { true } else { false }
    }
}

public enum ConnectionFailure: Hashable, Sendable {
    /// The Mac's key is not the pinned one. Never connect anyway.
    case wrongKey
    /// The Mac speaks another major version.
    case unsupportedVersion
    /// The Mac did not take what this app sent (4400).
    case rejected
}

/// Close codes of the events socket.
public enum WSCloseCode: Hashable, Sendable {
    /// Remote control was turned off, or the Mac app quit.
    case goingAway
    /// The device sent something this version does not take.
    case badRequest
    /// The device was removed or ended its session.
    case unauthorized
    /// The device stopped answering, or fell too far behind.
    case timeout
    /// Any other, also a connection that dropped without one.
    case other(Int)

    public init(rawValue: Int) {
        switch rawValue {
        case 1001: self = .goingAway
        case 4400: self = .badRequest
        case 4401: self = .unauthorized
        case 4408: self = .timeout
        default: self = .other(rawValue)
        }
    }

    public var rawValue: Int {
        switch self {
        case .goingAway: 1001
        case .badRequest: 4400
        case .unauthorized: 4401
        case .timeout: 4408
        case .other(let code): code
        }
    }

    /// What the device does next.
    public var nextState: ConnectionState {
        switch self {
        case .goingAway: .searching
        case .badRequest: .failed(.rejected)
        case .unauthorized: .unpaired(nil)
        case .timeout, .other: .reconnecting
        }
    }
}
