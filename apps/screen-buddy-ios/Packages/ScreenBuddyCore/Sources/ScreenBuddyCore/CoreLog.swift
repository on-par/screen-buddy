import Foundation

/// One line per caught error or fallback: an event, what it was about, and a code. Never a body, token, PIN or key.
public enum CoreLog {
    public enum Level: String, Sendable { case debug, warn }

    public static func debug(_ event: String, id: String, code: String) { write(.debug, event, id: id, code: code) }
    public static func warn(_ event: String, id: String, code: String) { write(.warn, event, id: id, code: code) }

    /// A state frame can arrive 20 times a second, so a value this version does not know is logged only the first time.
    static func unknownValue(_ value: String, of type: String) {
        switch seen.insert("\(type).\(value)") {
        case .new: debug("unknown value", id: "\(type).\(value)", code: "unknown_value")
        case .full: warn("too many unknown values, logging no more", id: type, code: "unknown_value_limit")
        case .old: break
        }
    }

    private static func write(_ level: Level, _ event: String, id: String, code: String) {
        NSLog("%@", "[ScreenBuddyCore] \(level.rawValue): \(event) id=\(identifier(id)) code=\(identifier(code))")
    }

    /// Ids and codes come from the network: keep them short, on one line, and only what an identifier is made of.
    static func identifier(_ text: String) -> String {
        let allowed = text.unicodeScalars.prefix(64).map { scalar -> Character in
            let isPlain = scalar.isASCII && (scalar.properties.isAlphabetic || (48...57).contains(scalar.value))
            return isPlain || "._-:/".unicodeScalars.contains(scalar) ? Character(scalar) : "?"
        }
        return String(allowed)
    }

    private static let seen = SeenValues()
}

/// Safe across threads: `values` is only touched while `lock` is held.
private final class SeenValues: @unchecked Sendable {
    private let lock = NSLock()
    private var values: Set<String> = []
    private var isFull = false

    /// `full` is said once.
    enum Outcome { case new, old, full }

    /// Stops adding at a limit, so a peer can't grow it without end.
    func insert(_ value: String) -> Outcome {
        lock.lock()
        defer { lock.unlock() }
        if isFull || values.contains(value) { return .old }
        guard values.count < 256 else {
            isFull = true
            return .full
        }
        values.insert(value)
        return .new
    }
}
