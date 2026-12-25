import Foundation
import Testing

@testable import ScreenBuddyCore

private let spki = String(repeating: "0123456789abcdef", count: 4)

private func link(_ changes: [String: String?] = [:], start: String = "screenbuddy://pair") throws -> URL {
    var fields: [String: String?] = [
        "v": "1", "host": "192.168.1.20", "port": "7412", "id": "b7c1f0de", "spki": spki, "code": "048213",
    ]
    fields.merge(changes) { $1 }
    let query = fields.compactMap { name, value in value.map { "\(name)=\($0)" } }.joined(separator: "&")
    return try #require(URL(string: "\(start)?\(query)"))
}

@Suite("Pairing")
struct PairingTests {
    @Test func readsTheQRCode() throws {
        let parsed = try PairingLink(link(["spki": spki.uppercased(), "extra": "new"]))
        #expect(parsed.endpoint == HostEndpoint(host: "192.168.1.20", port: 7412))
        #expect(parsed.hostId == "b7c1f0de")
        #expect(parsed.pin.hex == spki)
        #expect(parsed.code.value == "048213")
    }

    @Test(arguments: ["https://pair", "screenbuddy://open", "screenbuddy://pair/more", "screenbuddy://me:pw@pair", "screenbuddy://pair:99"])
    func otherLinks(start: String) throws {
        let url = try link(start: start)
        #expect(throws: PairingLink.ParseError.notAPairingLink) { try PairingLink(url) }
    }

    @Test func anotherVersion() throws {
        let url = try link(["v": "2"])
        #expect(throws: PairingLink.ParseError.unsupportedVersion) { try PairingLink(url) }
    }

    @Test(arguments: [
        ("v", nil), ("host", nil), ("host", ""), ("host", "8.8.8.8"), ("host", "evil.example"), ("host", "172.32.0.1"),
        ("host", "192.168.1"), ("host", "192.168.001.2"), ("host", "127.0.0.1"), ("port", "0"), ("port", "65536"),
        ("port", "http"), ("port", "%2B7412"), ("port", "07412"), ("id", nil), ("id", "a%0Ab"), ("id", "b%E2%80%AE"),
        ("id", String(repeating: "a", count: 101)), ("spki", "abc"), ("spki", String(repeating: "g", count: 64)), ("code", "12345"),
        ("code", "12345a"), ("code", "%D9%A1%D9%A2%D9%A3%D9%A4%D9%A5%D9%A6"),
    ] as [(String, String?)])
    func wrongFields(field: String, value: String?) throws {
        let url = try link([field: value])
        #expect(throws: PairingLink.ParseError.invalid(field: field)) { try PairingLink(url) }
    }

    @Test func aRepeatedFieldIsRefused() throws {
        let url = try #require(URL(string: try link().absoluteString + "&host=10.0.0.9"))
        #expect(throws: PairingLink.ParseError.invalid(field: "host")) { try PairingLink(url) }
    }

    @Test(arguments: ["10.0.0.1", "172.16.4.4", "172.31.255.1", "192.168.0.2"])
    func privateAddresses(host: String) throws {
        #expect(try PairingLink(link(["host": host])).endpoint.host == host)
    }

    @Test func pinIsShownInGroupsToCompare() throws {
        let pin = try #require(KeyPin(hex: spki))
        #expect(pin.groups == ["0123", "4567", "89ab", "cdef", "0123", "4567"])
        #expect(try JSONValue(encoding: pin).decoded(as: KeyPin.self) == pin)
        #expect(throws: DecodingError.self) { try JSONValue.string("abc").decoded(as: KeyPin.self) }
    }

    @Test("Codes and tokens never print")
    func secretsAreRedacted() throws {
        let response: PairResponse = try Fixture.decode("pair-response")
        var dumped = ""
        dump(response, to: &dumped)
        for text in ["\(response)", String(reflecting: response), dumped] { #expect(!text.contains("EXAMPLE-ONLY")) }
        #expect(!"\(try PairingLink(link()))".contains("048213"))
    }

    @Test("A refusal prints its code, not the slide's words or the sentence")
    func refusalsAreRedacted() throws {
        let error: ErrorResponse = try Fixture.decode("error-stale-slide")
        let words = try #require(error.current?.lines.first)
        let wrapped = ClientError.refused(error, httpStatus: 409, retryAfter: nil)
        var dumped = ""
        dump(wrapped, to: &dumped)
        for text in ["\(error)", "\(wrapped)", String(reflecting: wrapped), dumped] {
            #expect(text.contains("stale_slide"))
            #expect(!text.contains(words) && !text.contains(error.error))
        }
    }

    @Test func aPairRequestTheMacWouldRefuseIsNotMade() {
        let code = SecretText("048213")
        #expect(PairRequest(code: code, deviceName: " Booth iPad\n")?.deviceName == "Booth iPad")
        #expect(PairRequest(code: SecretText("48213"), deviceName: "Booth iPad") == nil)
        #expect(PairRequest(code: code, deviceName: "  ") == nil)
        #expect(PairRequest(code: code, deviceName: String(repeating: "a", count: 101)) == nil)
    }

    @Test func logLinesHoldOnlyIdentifiers() {
        #expect(CoreLog.identifier("next_1") == "next_1")
        #expect(CoreLog.identifier("a\nwarn: b \u{202E}") == "a?warn:?b??")
        #expect(CoreLog.identifier(String(repeating: "a", count: 500)).count == 64)
    }

    @Test func discoveredHosts() throws {
        let endpoint = HostEndpoint(host: "192.168.1.20")
        let host = DiscoveredHost(name: "Studio Mac", endpoint: endpoint, txt: ["v": "1", "id": "b7c1", "path": "/api/v1"])
        #expect(host?.id == "b7c1")
        #expect(host?.endpoint.port == 7412)
        #expect(DiscoveredHost(name: "New", endpoint: endpoint, txt: ["v": "2", "id": "b7c1", "path": "/api/v2"]) == nil)
        #expect(DiscoveredHost(name: "Odd id", endpoint: endpoint, txt: ["v": "1", "id": "b7\nc1", "path": "/api/v1"]) == nil)
        #expect(DiscoveredHost(name: "No id", endpoint: endpoint, txt: ["v": "1", "path": "/api/v1"]) == nil)
    }

    @Test func clocks() {
        #expect(VideoClock.playing(startAt: 1000, loop: false).position(at: 61_000, duration: 40) == 40)
        #expect(VideoClock.playing(startAt: 1000, loop: true).position(at: 61_000, duration: 40) == 20)
        #expect(VideoClock.playing(startAt: 5000, loop: false).position(at: 1000, duration: 40) == 0)
        #expect(Overlay.Countdown(endsAt: 10_000, pausedAt: 4000).secondsLeft(at: 9000) == 6)
        #expect(Overlay.Countdown(endsAt: 10_000).secondsLeft(at: 12_000) == 0)
    }
}
