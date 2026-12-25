import Foundation

// What the app needs from the network. The iOS transports (URLSession with the pinned key, NWBrowser, the Keychain)
// implement these; tests and previews use fakes.

/// A call that got no usable answer.
public enum ClientError: Error, Hashable, Sendable {
    /// The Mac refused, and said why.
    case refused(ErrorResponse, httpStatus: Int, retryAfter: TimeInterval?)
    /// An answer this app can't read.
    case badResponse(httpStatus: Int)
    /// The Mac's key is not the pinned one.
    case wrongKey
    /// No answer. `code` is the system's error code.
    case unreachable(code: Int)
}

/// A picture of a screen, or word that it has not changed.
public enum ScreenPicture: Hashable, Sendable {
    case jpeg(Data, number: Int)
    case unchanged
}

/// One paired Mac. Every request sends the token and `ControlAPI.header`.
public protocol ShowClient: Sendable {
    func state() async throws -> ControlState
    func service() async throws -> ServiceOutline
    /// Send guarded commands one at a time, and apply each reply to the store before making the next.
    func send(_ command: ControlCommand) async throws -> ActionResponse
    func send(_ command: SlideTextCommand) async throws -> SlideTextActionResponse
    /// `have`: the number of the picture this device already shows.
    func picture(ofScreen screenId: String, have: Int?) async throws -> ScreenPicture
    /// One connection's frames, in order.
    func events() -> AsyncStream<ConnectionEvent>
    /// Unpairs this device.
    func endSession() async throws
}

public enum ConnectionEvent: Hashable, Sendable {
    case frame(WSFrame)
    /// The last one: the Mac said no over HTTP, before the socket opened. For `ShowStore.apply`.
    case refused(ErrorResponse)
    /// The last one.
    case closed(WSCloseCode)
}

/// A Mac that advertises `ControlAPI.serviceType`.
public struct DiscoveredHost: Hashable, Sendable, Identifiable {
    public let id: String
    public let name: String
    public let endpoint: HostEndpoint

    /// Nil when its TXT record is not of this API version. Advertising proves nothing: the key is checked on connecting.
    public init?(name: String, endpoint: HostEndpoint, txt: [String: String]) {
        guard txt["v"] == String(ControlAPI.major), txt["path"] == ControlAPI.basePath, let id = txt["id"],
            PairingLink.isHostId(id)
        else {
            CoreLog.debug("host ignored", id: txt["id"] ?? "none", code: "txt_record")
            return nil
        }
        self.id = id
        self.name = name
        self.endpoint = endpoint
    }
}

public protocol Discovery: Sendable {
    /// The Macs on this network, whole each time. Ending the stream stops looking.
    func hosts() -> AsyncStream<[DiscoveredHost]>
}

/// A finished pairing, as the Keychain keeps it.
public struct PairedHost: Codable, Hashable, Sendable {
    public var host: HostInfo
    public var endpoint: HostEndpoint
    public var pin: KeyPin
    public var clientId: String
    public var token: SecretText

    public init(host: HostInfo, endpoint: HostEndpoint, pin: KeyPin, clientId: String, token: SecretText) {
        self.host = host
        self.endpoint = endpoint
        self.pin = pin
        self.clientId = clientId
        self.token = token
    }
}

public protocol PairingService: Sendable {
    /// Asks a Mac who it is, and which key it has. With `pin`, any other key is refused. Without one, show the person
    /// `KeyPin.groups` to compare with the Mac before `pair`.
    func hello(at endpoint: HostEndpoint, pin: KeyPin?) async throws -> (HelloResponse, KeyPin)
    /// Sends the code to that key only.
    func pair(_ request: PairRequest, at endpoint: HostEndpoint, pin: KeyPin) async throws -> PairedHost
}
