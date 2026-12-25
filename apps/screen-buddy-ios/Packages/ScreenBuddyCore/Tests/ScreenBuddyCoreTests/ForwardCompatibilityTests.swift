import Foundation
import Testing

@testable import ScreenBuddyCore

@Suite("A newer Mac")
struct ForwardCompatibilityTests {
    @Test("Unknown fields anywhere change nothing")
    func unknownFields() throws {
        func check<T: Decodable & Equatable>(_ name: String, _: T.Type) throws {
            #expect(try Fixture.decode(name, as: T.self) { $0 = $0.withUnknownFields } == Fixture.decode(name, as: T.self), "\(name)")
        }
        try check("pair-request", PairRequest.self)
        try check("pair-response", PairResponse.self)
        try check("control-state", ControlState.self)
        try check("service-outline", ServiceOutline.self)
        try check("action-response", ActionResponse.self)
        try check("update-slide-text-request", ActionRequest<UpdateSlideTextArgs>.self)
        try check("update-slide-text-response", SlideTextActionResponse.self)
        try check("error-stale-slide", ErrorResponse.self)
        for name in Fixture.names where name.hasPrefix("ws-") && name != "ws-hello" { try check(name, WSFrame.self) }
        // These two hold capabilities, which are a list of names: a new one that is not a yes or no is dropped.
        let hello: HelloResponse = try Fixture.decode("hello") { $0 = $0.withUnknownFields }
        #expect(try hello == Fixture.decode("hello"))
        #expect(try Fixture.frame("ws-hello") { $0 = $0.withUnknownFields } == Fixture.frame("ws-hello"))
    }

    @Test("Unknown values in the state are kept as unknown")
    func unknownStateValues() throws {
        let state: ControlState = try Fixture.decode("control-state") {
            $0["hold"] = "countdown"
            $0["layers"][0]["kind"] = "captions"
            $0["layers"][3]["content"] = ["type": "poll", "question": "Ready?"]
            $0["screens"][0]["layout"] = "wall"
            $0["screens"][0]["status"] = "sleeping"
            $0["screens"][0]["preview"] = "blurred"
        }
        #expect(state.hold == .unknown("countdown"))
        #expect(state.layers[0].kind == .unknown("captions"))
        #expect(state.layers[3].content == .overlay(.unknown(type: "poll")))
        #expect(state.screens[0].layout == .unknown("wall"))
        #expect(state.screens[0].status == .unknown("sleeping"))
        #expect(state.screens[0].preview == .unknown("blurred"))
        #expect(state.live?.itemId == "amazing-grace")
        #expect(try JSONValue(encoding: state).decoded(as: ControlState.self) == state)

        let frame = try Fixture.frame("ws-state") {
            $0["data"]["video"]["kind"] = "hologram"
            $0["data"]["video"]["end"] = "rewind"
            $0["data"]["layers"][3]["content"]["placement"] = "ticker"
        }
        guard case .state(let other) = frame.event else { Issue.record("not a state"); return }
        #expect(other.video?.kind == .unknown("hologram"))
        #expect(other.video?.end == .unknown("rewind"))
        #expect(other.layers[3].content == .overlay(.message(text: "Please move the blue car", placement: .unknown("ticker"))))
    }

    @Test func unknownOutlineValues() throws {
        let outline: ServiceOutline = try Fixture.decode("service-outline") {
            $0["items"][2]["kind"] = "poll"
            $0["items"][3]["cues"][0]["media"] = "hologram"
        }
        #expect(outline.items[2].kind == .unknown("poll"))
        #expect(outline.items[3].cues[0].media == .unknown("hologram"))
    }

    @Test func unknownScopesCapabilitiesCodesAndReasons() throws {
        let pair: PairResponse = try Fixture.decode("pair-response") { $0["scopes"] = ["read", "design"] }
        #expect(pair.scopes == [.read, .unknown("design")])

        let hello: HelloResponse = try Fixture.decode("hello") {
            $0["capabilities"] = ["cues": true, "lasers": true, "video": "sometimes"]
        }
        #expect(hello.capabilities.has(.cues))
        #expect(hello.capabilities.has(.unknown("lasers")))
        #expect(!hello.capabilities.has(.video), "not a yes")
        #expect(!hello.capabilities.has(.music), "not mentioned")

        let error: ErrorResponse = try Fixture.decode("error-stale-slide") { $0["code"] = "too_sleepy" }
        #expect(error.code == .unknown("too_sleepy"))
        #expect(error.code.httpStatus == nil)

        #expect(try Fixture.frame("ws-revoked") { $0["data"]["reason"] = "expired" }.event == .revoked(.init(reason: .unknown("expired"))))
    }

    @Test func unknownFrames() throws {
        let new = try Fixture.frame("ws-access") { $0["type"] = "poll.started"; $0["data"] = [1, 2] }
        #expect(new.event == .unknown(type: "poll.started"))
        let otherMajor = try Fixture.frame("ws-state") { $0["v"] = 2; $0["data"] = "something else" }
        #expect(otherMajor.event == .unknown(type: "state"))
    }

    @Test("Known values are themselves, and every one is listed")
    func knownValuesRoundTrip() {
        func check<T: OpenEnum>(_: T.Type, _ count: Int) {
            #expect(T.known.count == count)
            #expect(Set(T.known.map(\.rawValue)).count == count)
            for value in T.known { #expect(T(rawValue: value.rawValue) == value && value.isKnown) }
            #expect(!T(rawValue: "fromTheFuture").isKnown)
        }
        check(TokenScope.self, 3)
        check(Capability.self, 11)
        check(ErrorCode.self, 18)
        check(Hold.self, 2)
        check(LayerKind.self, 4)
        check(ScreenLayout.self, 3)
        check(ScreenStatus.self, 7)
        check(ScreenPreview.self, 3)
        check(PlaybackKind.self, 2)
        check(VideoEnd.self, 4)
        check(MessagePlacement.self, 2)
        check(ItemKind.self, 5)
        check(CueMedia.self, 3)
        check(RevokedReason.self, 2)
        for code in ErrorCode.known { #expect(code.httpStatus != nil) }
    }

    @Test("A refusal never passes for a success, nor broken JSON for anything")
    func wrongAnswers() {
        #expect(throws: DecodingError.self) { try Fixture.decode("action-response", as: ActionResponse.self) { $0["ok"] = false } }
        #expect(throws: DecodingError.self) { try Fixture.decode("error-stale-slide", as: ErrorResponse.self) { $0["ok"] = true } }
        #expect(throws: DecodingError.self) { try Fixture.decode("control-state", as: ControlState.self) { $0["revision"] = "soon" } }
    }
}
