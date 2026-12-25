import Foundation
import Testing

@testable import ScreenBuddyCore

@Suite("Golden files")
struct FixtureTests {
    @Test("Every golden file has a test here")
    func allFixturesAreListed() throws {
        let files = try FileManager.default.contentsOfDirectory(atPath: Fixture.folder.path)
        #expect(files.filter { $0.hasSuffix(".json") }.sorted() == Fixture.names.map { "\($0).json" })
        #expect(Fixture.names.count == 15)
    }

    @Test func helloResponse() throws {
        let hello: HelloResponse = try Fixture.decode("hello")
        #expect(hello.app == "Screen Buddy")
        #expect(hello.appVersion == "0.0.0")
        #expect(hello.api == ControlAPI.version)
        #expect(ControlAPI.isCompatible(hello.api))
        #expect(hello.host == HostInfo(id: "b7c1f0de-5a34-4c1b-9b7e-2f6d1c0a8e55", name: "Studio Mac"))
        #expect(hello.pairing)
        for capability in Capability.known { #expect(hello.capabilities.has(capability) == (capability != .slideText)) }
    }

    @Test func pairRequest() throws {
        let request: PairRequest = try Fixture.decode("pair-request")
        #expect(request.code.value == "048213")
        #expect(request.deviceName == "Booth iPad")
        #expect(request.scopes == [.read, .live, .edit])
        let made = try #require(PairRequest(code: SecretText("048213"), deviceName: "Booth iPad", scopes: [.read, .live, .edit]))
        #expect(try JSONValue(encoding: made) == Fixture.json("pair-request"))
    }

    @Test func pairResponse() throws {
        let response: PairResponse = try Fixture.decode("pair-response")
        #expect(response.clientId == "3f0c8a1e-2d3b-4d57-9a2e-0e5b6c8f1a11")
        #expect(response.token.value == "EXAMPLE-ONLY-not-a-real-token-0123456789abc")
        #expect(response.scopes == [.read, .live])
        #expect(response.host.name == "Studio Mac")
    }

    @Test func controlState() throws {
        let state: ControlState = try Fixture.decode("control-state")
        #expect(state.revisions == Revisions(revision: Rev.revision, liveRevision: Rev.live, serviceRevision: Rev.service))
        #expect(state.now == 1_798_390_800_000)
        #expect(state.documentId == 1)
        #expect(state.serviceName == "Sunday 10 AM")
        #expect(state.onAir)
        #expect(state.hold == nil)
        #expect(state.hasLogo)
        #expect(state.live == CueRef(itemId: "amazing-grace", cueIndex: 0))
        #expect(state.onScreen == SlideRef(itemId: "amazing-grace", slideId: "amazing-grace-s1-1"))
        #expect(state.next == CueRef(itemId: "amazing-grace", cueIndex: 1))

        #expect(state.layers.map(\.kind) == [.background, .slide, .lowerThird, .overlay])
        #expect(state.layers.map(\.cleared) == [false, false, true, false])
        #expect(state.layers.map(\.opacity) == [1, 1, 1, 0.8])
        #expect(state.layers[0].content == .background(name: "Aurora"))
        #expect(state.layers[1].content == .slide(name: "Amazing Grace"))
        #expect(state.layers[2].content == .lowerThird(LowerThird(title: "Sam Rivera", subtitle: "Worship leader", hideAfter: 8)))
        let countdown = Overlay.Countdown(itemId: "countdown-1", endsAt: 1_798_391_040_000, startedAt: 1_798_390_740_000)
        #expect(state.layers[3].content == .overlay(.countdown(countdown)))
        #expect(countdown.secondsLeft(at: state.now) == 240)

        #expect(state.screens.map(\.layout) == [.full, .stage, .stream])
        #expect(state.screens.map(\.status) == [.live, .live, .stopped])
        #expect(state.screens.map(\.preview) == [.live, .private, .off])
        #expect(state.screens[0].label == "Amazing grace! How sweet the sound\nThat saved a wretch like me!")

        #expect(state.video == nil)
        let music = try #require(state.music)
        #expect(music.title == "Walk-in music")
        #expect(music.duration == 184.5)
        #expect(!music.queued)
        #expect(music.clock == .playing(startAt: 1_798_390_710_000, loop: true))
        #expect(music.clock.position(at: state.now, duration: music.duration) == 90)
        #expect(music.fadeAt == 1_798_390_799_000)
        #expect(state.stageMessage == StageMessage(text: "Two more minutes", screenId: "screen-2", until: 1_798_390_830_000))
        #expect(state.macroRun == MacroRun(macroId: "macro-1", name: "Start the sermon", resumeAt: 1_798_390_805_000, next: "Clear the overlay"))
    }

    @Test func serviceOutline() throws {
        let outline: ServiceOutline = try Fixture.decode("service-outline")
        #expect(outline.revision == Rev.revision)
        #expect(outline.serviceRevision == Rev.service)
        #expect(outline.documentId == 1)
        #expect(outline.name == "Sunday 10 AM")
        #expect(outline.groups == [OutlineGroup(id: "group-1", name: "Worship")])
        #expect(outline.items.map(\.kind) == [.countdown, .song, .slot, .media])
        #expect(outline.items.map(\.groupId) == [nil, "group-1", "group-1", "group-1"])
        #expect(outline.items[0].countdown == "5:00")

        let song = outline.items[1]
        #expect(song.title == "Amazing Grace")
        #expect(song.cues.map(\.cueIndex) == [0, 1])
        #expect(song.cues.map(\.unverified) == [false, true])
        #expect(song.cues[0].section == "Verse 1")
        #expect(song.cues[0].edit?.lines == ["Amazing grace! How sweet the sound", "That saved a wretch like me!"])
        #expect(song.cues[0].edit?.stateRevision == "q3Zr0mT1c9vLx7Pa")

        let audio = outline.items[3].cues[0]
        #expect(audio.media == .audio)
        #expect(audio.duration == 184.5)
        #expect(audio.edit == nil)

        #expect(outline.macros.map(\.problem) == [nil, "There is no Stage screen called Choir."])
        #expect(outline.lowerThirds[0].id == "lower-third-1")
        #expect(outline.lowerThirds[0].content == LowerThird(title: "Sam Rivera", subtitle: "Worship leader", hideAfter: 8))
    }

    @Test func actionRequest() throws {
        let request: ActionRequest<[String: JSONValue]> = try Fixture.decode("action-request")
        #expect(request.commandId == "0d9f6a52-7c1e-4a83-8f0b-6b1d2e3c4a5f")
        #expect(request.baseRevision == Rev.revision)
        #expect(request.args == ["itemId": "amazing-grace", "cueIndex": 1])
    }

    @Test func actionResponse() throws {
        let response: ActionResponse = try Fixture.decode("action-response")
        #expect(response.revisions == Revisions(revision: Rev.revision + 1, liveRevision: Rev.revision + 1, serviceRevision: Rev.service))
    }

    @Test func updateSlideTextRequest() throws {
        let request: ActionRequest<UpdateSlideTextArgs> = try Fixture.decode("update-slide-text-request")
        #expect(request.baseRevision == Rev.revision)
        #expect(request.args.itemId == "amazing-grace")
        #expect(request.args.slideId == "amazing-grace-s1-1")
        #expect(request.args.lines == ["Amazing grace, how sweet the sound", "That saved a wretch like me!"])
        #expect(request.args.stateRevision == "q3Zr0mT1c9vLx7Pa")
    }

    @Test func updateSlideTextResponse() throws {
        let response: SlideTextActionResponse = try Fixture.decode("update-slide-text-response")
        #expect(response.action.revision == Rev.revision + 1)
        #expect(response.action.liveRevision == Rev.live)
        #expect(response.action.serviceRevision == Rev.revision + 1)
        #expect(response.slide.stateRevision == "V5gXo1RtB7iNz3Ck")
        #expect(response.slide.lines[0] == "Amazing grace, how sweet the sound")
        #expect(response.onScreen)
    }

    @Test func staleSlideError() throws {
        let error: ErrorResponse = try Fixture.decode("error-stale-slide")
        #expect(error.code == .staleSlide)
        #expect(error.code.httpStatus == 409)
        #expect(error.error == "Someone changed this slide. Look at the new words and try again.")
        #expect(error.revision == Rev.revision + 1)
        #expect(error.current?.stateRevision == "Wd8uE2pQm6hSy0Al")
        #expect(error.current?.lines == ["Amazing grace, how sweet the sound", "That saved a soul like me!"])
    }

    @Test func helloFrame() throws {
        let frame = try Fixture.frame("ws-hello")
        #expect(frame.v == 1)
        #expect(frame.revision == Rev.revision)
        #expect(frame.ts == 1_798_390_800_000)
        guard case .hello(let hello) = frame.event else { Issue.record("not a hello"); return }
        #expect(hello.api == "1.1")
        #expect(hello.clientId == "3f0c8a1e-2d3b-4d57-9a2e-0e5b6c8f1a11")
        #expect(hello.scopes == [.read, .live])
        #expect(hello.capabilities.has(.cues) && !hello.capabilities.has(.slideText))
        #expect(try hello.state == Fixture.decode("control-state"))
    }

    @Test func stateFrame() throws {
        guard case .state(let state) = try Fixture.frame("ws-state").event else { Issue.record("not a state"); return }
        #expect(!state.onAir)
        #expect(state.hold == .logo)
        #expect(state.next == nil)
        #expect(state.layers[0].content == .background(name: nil))
        #expect(state.layers[2].content == .lowerThird(nil))
        #expect(state.layers[3].content == .overlay(.message(text: "Please move the blue car", placement: .banner)))
        #expect(state.screens[0].status == .ready)
        let video = try #require(state.video)
        #expect(video.kind == .video)
        #expect(video.end == .advance)
        #expect(video.duration == 92.4)
        #expect(video.clock == .paused(position: 12.5))
        #expect(state.music == nil && state.stageMessage == nil && state.macroRun == nil)
    }

    @Test func serviceChangedFrame() throws {
        #expect(try Fixture.frame("ws-service-changed").event == .serviceChanged(.init(serviceRevision: Rev.service, documentId: 1)))
    }

    @Test func accessFrame() throws {
        #expect(try Fixture.frame("ws-access").event == .access(.init(scopes: [.read, .live, .edit])))
    }

    @Test func revokedFrame() throws {
        #expect(try Fixture.frame("ws-revoked").event == .revoked(.init(reason: .host)))
    }

    @Test("What is read can be written and read again")
    func roundTrips() throws {
        func check<T: Codable & Equatable>(_ name: String, _: T.Type) throws {
            let value: T = try Fixture.decode(name)
            #expect(try JSONValue(encoding: value).decoded(as: T.self) == value, "\(name)")
        }
        try check("hello", HelloResponse.self)
        try check("pair-response", PairResponse.self)
        try check("control-state", ControlState.self)
        try check("service-outline", ServiceOutline.self)
        try check("action-response", ActionResponse.self)
        try check("update-slide-text-response", SlideTextActionResponse.self)
        try check("error-stale-slide", ErrorResponse.self)
        for name in Fixture.names where name.hasPrefix("ws-") { try check(name, WSFrame.self) }
    }
}
