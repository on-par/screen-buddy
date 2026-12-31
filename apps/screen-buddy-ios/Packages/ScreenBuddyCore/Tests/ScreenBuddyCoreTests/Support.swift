import Foundation
import Testing

@testable import ScreenBuddyCore

enum Fixture {
    static let names = [
        "action-request", "action-response", "control-state", "error-stale-slide", "hello", "pair-request", "pair-response",
        "service-outline", "update-slide-text-request", "update-slide-text-response", "ws-access", "ws-hello", "ws-revoked",
        "ws-service-changed", "ws-state",
    ]

    static var folder: URL {
        get throws { try #require(Bundle.module.url(forResource: "Fixtures", withExtension: nil)) }
    }

    static func data(_ name: String) throws -> Data {
        try Data(contentsOf: folder.appendingPathComponent("\(name).json"))
    }

    static func decode<T: Decodable>(_ name: String, as type: T.Type = T.self) throws -> T {
        try JSONDecoder().decode(type, from: data(name))
    }

    static func json(_ name: String) throws -> JSONValue { try decode(name) }

    /// Decodes a fixture with something changed first, as a newer or different Mac would send it.
    static func decode<T: Decodable>(_ name: String, as type: T.Type = T.self, changing change: (inout JSONValue) -> Void) throws -> T {
        var json = try json(name)
        change(&json)
        return try json.decoded()
    }

    static func frame(_ name: String, changing change: (inout JSONValue) -> Void = { _ in }) throws -> WSFrame {
        try decode(name, changing: change)
    }
}

extension JSONValue {
    init(encoding value: some Encodable) throws {
        self = try JSONDecoder().decode(JSONValue.self, from: JSONEncoder().encode(value))
    }

    func decoded<T: Decodable>(as type: T.Type = T.self) throws -> T {
        try JSONDecoder().decode(type, from: JSONEncoder().encode(self))
    }

    subscript(key: String) -> JSONValue {
        get { if case .object(let object) = self { object[key] ?? .null } else { .null } }
        set {
            guard case .object(var object) = self else { return }
            object[key] = newValue
            self = .object(object)
        }
    }

    subscript(index: Int) -> JSONValue {
        get { if case .array(let array) = self { array[index] } else { .null } }
        set {
            guard case .array(var array) = self else { return }
            array[index] = newValue
            self = .array(array)
        }
    }

    /// The same value with a field nobody knows in every object.
    var withUnknownFields: JSONValue {
        switch self {
        case .array(let array): return .array(array.map(\.withUnknownFields))
        case .object(let object):
            var object = object.mapValues(\.withUnknownFields)
            object["fromTheFuture"] = ["nested": [1, "two", .null]]
            return .object(object)
        default: return self
        }
    }
}

extension JSONValue: ExpressibleByDictionaryLiteral, ExpressibleByArrayLiteral, ExpressibleByIntegerLiteral {
    public init(dictionaryLiteral elements: (String, JSONValue)...) {
        self = .object(Dictionary(elements) { first, _ in first })
    }
    public init(arrayLiteral elements: JSONValue...) { self = .array(elements) }
    public init(integerLiteral value: Int) { self = .int(value) }
}

/// The revisions in the fixtures.
enum Rev {
    static let revision = 1_798_389_600_042
    static let live = 1_798_389_600_041
    static let service = 1_798_389_600_036
}

/// A device connected to the show of the fixtures, with everything allowed and the service loaded.
func connectedStore(scopes: JSONValue = ["read", "live", "edit"], slideText: Bool = true, outline: Bool = true) throws -> ShowStore {
    var store = ShowStore()
    store.apply(try Fixture.frame("ws-hello") {
        $0["data"]["scopes"] = scopes
        $0["data"]["capabilities"]["slideText"] = .bool(slideText)
    })
    if outline { store.apply(try Fixture.decode("service-outline", as: ServiceOutline.self)) }
    return store
}

func stateFrame(revision: Int, live: Int = Rev.live, service: Int = Rev.service) throws -> WSFrame {
    try Fixture.frame("ws-state") {
        $0["revision"] = .int(revision)
        $0["data"]["revision"] = .int(revision)
        $0["data"]["liveRevision"] = .int(live)
        $0["data"]["serviceRevision"] = .int(service)
    }
}

func reply(revision: Int, live: Int = Rev.live, service: Int = Rev.service) throws -> ActionResponse {
    let json: JSONValue = [
        "ok": true, "revision": .int(revision), "liveRevision": .int(live), "serviceRevision": .int(service),
    ]
    return try json.decoded()
}
