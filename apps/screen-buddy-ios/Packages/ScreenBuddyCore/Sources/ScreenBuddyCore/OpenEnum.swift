/// A string on the wire that later versions may add values to. A value this version does not know becomes
/// `unknown(value)` and is sent back unchanged; it never fails the message it is in.
public protocol OpenEnum: Codable, Hashable, Sendable, CustomStringConvertible {
    static var known: [Self] { get }
    static func unknown(_ value: String) -> Self
    var rawValue: String { get }
}

extension OpenEnum {
    public init(rawValue: String) {
        self = Self.known.first { $0.rawValue == rawValue } ?? .unknown(rawValue)
    }

    public var isKnown: Bool { Self.known.contains(self) }
    public var description: String { rawValue }

    public init(from decoder: any Decoder) throws {
        let value = try decoder.singleValueContainer().decode(String.self)
        self.init(rawValue: value)
        if !isKnown { CoreLog.unknownValue(value, of: "\(Self.self)") }
    }

    public func encode(to encoder: any Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(rawValue)
    }
}
