import Foundation
import Testing

@testable import ScreenBuddyCore

@Suite("ShowStore")
struct ShowStoreTests {
    @Test func helloConnects() throws {
        var store = ShowStore()
        #expect(store.connection == .idle)
        store.startSearching()
        store.startConnecting()
        #expect(store.connection == .connecting)
        store.apply(try Fixture.frame("ws-hello"))
        #expect(store.connection == .connected)
        #expect(store.clientId == "3f0c8a1e-2d3b-4d57-9a2e-0e5b6c8f1a11")
        #expect(store.scopes == [.read, .live])
        #expect(store.capabilities.has(.stream))
        #expect(store.liveRevision == Rev.live)
        #expect(store.seenRevision == Rev.revision)
        #expect(store.needsService, "no outline yet")
        #expect(store.state?.streams.map(\.status) == [.stopped], "stream status can be read")
    }

    @Test func anotherMajorVersionDoesNotConnect() throws {
        var store = ShowStore()
        store.apply(try Fixture.frame("ws-hello") { $0["data"]["api"] = "2.0" })
        #expect(store.connection == .failed(.unsupportedVersion))
        #expect(store.state == nil)
    }

    @Test func onlyHelloStartsAConnection() throws {
        var store = ShowStore()
        for name in ["ws-state", "ws-access", "ws-service-changed"] { store.apply(try Fixture.frame(name)) }
        #expect(store == ShowStore())
    }

    @Test func newestStateWins() throws {
        var store = try connectedStore()
        store.apply(try stateFrame(revision: Rev.revision + 2, live: Rev.revision + 2))
        #expect(store.state?.hold == .logo)
        #expect(store.liveRevision == Rev.revision + 2)
        store.apply(try stateFrame(revision: Rev.revision + 1, live: Rev.revision + 1))
        #expect(store.liveRevision == Rev.revision + 2, "a late one changes nothing")
        #expect(store.seenRevision == Rev.revision + 2)
    }

    @Test func serviceChangedAsksForTheServiceAgain() throws {
        var store = try connectedStore()
        #expect(!store.needsService)
        store.apply(try Fixture.frame("ws-service-changed"))
        #expect(!store.needsService, "the one we have")
        store.apply(try Fixture.frame("ws-service-changed") { $0["data"]["serviceRevision"] = .int(Rev.revision + 1) })
        #expect(store.needsService)
        #expect(store.outline != nil, "the old one stays to look at")
        #expect(store.seenRevision == Rev.revision, "hearing of a change is not seeing it")

        store.apply(try Fixture.decode("service-outline", as: ServiceOutline.self) {
            $0["revision"] = .int(Rev.revision + 1)
            $0["serviceRevision"] = .int(Rev.revision + 1)
        })
        #expect(!store.needsService)
        store.apply(try Fixture.decode("service-outline", as: ServiceOutline.self))
        #expect(store.outline?.revision == Rev.revision + 1, "an older answer that came late")
    }

    @Test func anotherServiceIsNoticedInTheState() throws {
        var store = try connectedStore()
        store.apply(try Fixture.frame("ws-state") {
            $0["data"]["revision"] = .int(Rev.revision + 1)
            $0["data"]["serviceRevision"] = .int(Rev.revision + 1)
            $0["data"]["documentId"] = 2
        })
        #expect(store.needsService)
    }

    @Test func accessCountsAtOnce() throws {
        var store = try connectedStore(scopes: ["read"])
        store.apply(try Fixture.frame("ws-access"))
        #expect(store.scopes == [.read, .live, .edit])
        store.apply(try Fixture.frame("ws-access") { $0["data"]["scopes"] = ["read"] })
        #expect(store.scopes == [.read])
    }

    @Test func revokedForgetsTheShow() throws {
        var store = try connectedStore()
        store.apply(try Fixture.frame("ws-revoked"))
        store.closed(WSCloseCode(rawValue: 4401))
        #expect(store.connection == .unpaired(.host))
        #expect(store.connection.mustForgetToken)
        #expect(store.state == nil && store.outline == nil && store.scopes.isEmpty)
        store.apply(try Fixture.frame("ws-state"))
        #expect(store.state == nil)
    }

    @Test(arguments: [
        (1001, ConnectionState.searching), (4400, .failed(.rejected)), (4401, .unpaired(nil)), (4408, .reconnecting),
        (1006, .reconnecting),
    ])
    func closeCodes(code: Int, expected: ConnectionState) throws {
        var store = try connectedStore()
        store.closed(WSCloseCode(rawValue: code))
        #expect(store.connection == expected)
        #expect((store.state == nil) == expected.mustForgetToken, "the last state stays unless the pairing ended")
    }

    @Test("A failure that trying again would not fix outlasts the socket's close")
    func failureOutlastsTheClose() throws {
        var store = ShowStore()
        store.apply(try Fixture.frame("ws-hello") { $0["data"]["api"] = "2.0" })
        store.closed(WSCloseCode(rawValue: 1006))
        #expect(store.connection == .failed(.unsupportedVersion))
        store.closed(.unauthorized)
        #expect(store.connection == .unpaired(nil), "the token goes all the same")
    }

    @Test("Refused before the socket opened", arguments: [
        ("unauthorized", ConnectionState.unpaired(nil)), ("unsupported_version", .failed(.unsupportedVersion)),
        ("rate_limited", .connecting),
    ])
    func refusedOverHTTP(code: String, expected: ConnectionState) throws {
        var store = try connectedStore()
        store.closed(.timeout)
        store.startConnecting()
        store.apply(try JSONValue.object(["ok": false, "code": .string(code), "error": "No."]).decoded(as: ErrorResponse.self))
        #expect(store.connection == expected)
        #expect((store.state == nil) == expected.mustForgetToken)
    }

    @Test func reconnectingStartsFromTheNewHello() throws {
        var store = try connectedStore()
        store.closed(.timeout)
        store.apply(try Fixture.frame("ws-hello") {
            $0["data"]["state"]["revision"] = 40
            $0["data"]["state"]["liveRevision"] = 30
            $0["data"]["state"]["serviceRevision"] = 20
        })
        #expect(store.connection == .connected)
        #expect(store.seenRevision == 40)
        #expect(store.outline == nil && store.needsService, "its numbers are from another clock")
    }

    @Test func unknownFramesAreIgnored() throws {
        var store = try connectedStore()
        let before = store
        store.apply(try Fixture.frame("ws-access") { $0["type"] = "poll.started" })
        #expect(store == before)
    }

    @Test func keptWordsShowOnEveryCueOfTheSlide() throws {
        var store = try connectedStore(outline: false)
        store.apply(try Fixture.decode("service-outline", as: ServiceOutline.self) {
            $0["items"][1]["cues"][1]["slideId"] = "amazing-grace-s1-1"
        })
        let reply: SlideTextActionResponse = try Fixture.decode("update-slide-text-response")
        store.apply(reply)
        let cues = try #require(store.outline?.items[1].cues)
        #expect(cues.map(\.edit?.stateRevision) == ["V5gXo1RtB7iNz3Ck", "V5gXo1RtB7iNz3Ck"])
        #expect(cues.map(\.lines) == [reply.slide.lines, reply.slide.lines])
        #expect(store.needsService, "the outline changed on the Mac too")
    }

    @Test func aLateReplyDoesNotUndoANewerOutline() throws {
        var store = try connectedStore()
        store.apply(try Fixture.decode("service-outline", as: ServiceOutline.self) {
            $0["revision"] = .int(Rev.revision + 5)
            $0["serviceRevision"] = .int(Rev.revision + 5)
        })
        store.apply(try Fixture.decode("update-slide-text-response", as: SlideTextActionResponse.self))
        #expect(store.outline?.slideText(itemId: "amazing-grace", slideId: "amazing-grace-s1-1")?.stateRevision == "q3Zr0mT1c9vLx7Pa")
        #expect(!store.needsService)
    }
}
