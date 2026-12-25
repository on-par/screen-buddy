import Foundation

/// The SHA-256 of the Mac's public key (SPKI), as 64 hex digits. A device trusts this key only.
public struct KeyPin: Codable, Hashable, Sendable {
    public let hex: String

    public init?(hex: String) {
        guard hex.utf8.count == 64, hex.utf8.allSatisfy(Self.isHexDigit) else { return nil }
        self.hex = hex.lowercased()
    }

    /// The first 24 digits in groups of four, for a person to compare with the Mac before a typed code is sent.
    public var groups: [String] {
        let digits = Array(hex.prefix(24))
        return stride(from: 0, to: digits.count, by: 4).map { String(digits[$0..<$0 + 4]) }
    }

    public init(from decoder: any Decoder) throws {
        let container = try decoder.singleValueContainer()
        guard let pin = KeyPin(hex: try container.decode(String.self)) else {
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "not 64 hex digits")
        }
        self = pin
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(hex)
    }

    private static func isHexDigit(_ byte: UInt8) -> Bool {
        switch byte {
        case UInt8(ascii: "0")...UInt8(ascii: "9"), UInt8(ascii: "a")...UInt8(ascii: "f"),
            UInt8(ascii: "A")...UInt8(ascii: "F"): true
        default: false
        }
    }
}

/// Where a Mac listens.
public struct HostEndpoint: Codable, Hashable, Sendable {
    public var host: String
    public var port: Int

    public init(host: String, port: Int = ControlAPI.port) {
        self.host = host
        self.port = port
    }
}

/// What the Mac's QR code says: `screenbuddy://pair?v=1&host=…&port=7412&id=…&spki=…&code=…`.
public struct PairingLink: Hashable, Sendable {
    public static let scheme = "screenbuddy"

    public let endpoint: HostEndpoint
    public let hostId: String
    public let pin: KeyPin
    public let code: SecretText

    public enum ParseError: Error, Hashable, Sendable {
        /// Some other link.
        case notAPairingLink
        /// From a Mac with another major version.
        case unsupportedVersion
        /// `field` is missing, repeated or wrong. The value is left out on purpose.
        case invalid(field: String)

        /// For a log line.
        public var code: String {
            switch self {
            case .notAPairingLink: "not_a_pairing_link"
            case .unsupportedVersion: "unsupported_version"
            case .invalid(let field): "invalid_\(field)"
            }
        }
    }

    public init(_ url: URL) throws(ParseError) {
        do throws(ParseError) {
            try self.init(parsing: url)
        } catch {
            CoreLog.warn("pairing link refused", id: "pair", code: error.code)
            throw error
        }
    }

    private init(parsing url: URL) throws(ParseError) {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
            parts.scheme?.lowercased() == Self.scheme, parts.host?.lowercased() == "pair",
            parts.path.isEmpty || parts.path == "/",
            parts.user == nil, parts.password == nil, parts.port == nil, parts.fragment == nil
        else { throw .notAPairingLink }

        let items = parts.queryItems ?? []
        func value(_ name: String) throws(ParseError) -> String {
            let found = items.filter { $0.name == name }
            guard found.count == 1, let value = found[0].value, !value.isEmpty else { throw .invalid(field: name) }
            return value
        }

        guard try value("v") == String(ControlAPI.major) else { throw .unsupportedVersion }
        let host = try value("host")
        guard Self.isPrivateAddress(host) else { throw .invalid(field: "host") }
        let portText = try value("port")
        guard let port = Int(portText), String(port) == portText, (1...65_535).contains(port) else {
            throw .invalid(field: "port")
        }
        let id = try value("id")
        guard Self.isHostId(id) else { throw .invalid(field: "id") }
        guard let pin = KeyPin(hex: try value("spki")) else { throw .invalid(field: "spki") }
        let code = try value("code")
        guard Self.isPairingCode(code) else { throw .invalid(field: "code") }

        endpoint = HostEndpoint(host: host, port: port)
        hostId = id
        self.pin = pin
        self.code = SecretText(code)
    }

    /// Printable ASCII without spaces, so an id from the network can't hide or reorder text where it is shown or kept.
    static func isHostId(_ text: String) -> Bool {
        (1...100).contains(text.utf8.count) && text.utf8.allSatisfy { (0x21...0x7E).contains($0) }
    }

    /// Six digits, as the Mac shows them.
    public static func isPairingCode(_ text: String) -> Bool {
        text.utf8.count == 6 && text.utf8.allSatisfy { (UInt8(ascii: "0")...UInt8(ascii: "9")).contains($0) }
    }

    /// The Mac only ever listens on a private IPv4 address (`mcp-lan.ts`), so a link to anywhere else is not from one.
    static func isPrivateAddress(_ host: String) -> Bool {
        let parts = host.split(separator: ".", omittingEmptySubsequences: false)
        let bytes = parts.compactMap { part in UInt8(part).flatMap { String($0) == part ? $0 : nil } }
        guard parts.count == 4, bytes.count == 4 else { return false }
        return switch (bytes[0], bytes[1]) {
        case (10, _), (172, 16...31), (192, 168): true
        default: false
        }
    }
}
