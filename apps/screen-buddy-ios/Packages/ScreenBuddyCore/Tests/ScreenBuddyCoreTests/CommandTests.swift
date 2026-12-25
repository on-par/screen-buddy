import Foundation
import Testing

@testable import ScreenBuddyCore

private let slide = SlideRef(itemId: "amazing-grace", slideId: "amazing-grace-s1-1")

/// Every live action, and the `args` the show asks for.
private let liveActions: [(LiveAction, String, JSONValue)] = [
    (.next, "next", [:]),
    (.prev, "prev", [:]),
    (.goToCue(CueRef(itemId: "a", cueIndex: 2)), "go_to_cue", ["itemId": "a", "cueIndex": 2]),
    (.clearLayer(.slide), "clear_layer", ["layer": "slide"]),
    (.restoreLayer(.lowerThird), "restore_layer", ["layer": "lowerThird"]),
    (.clearAll, "clear_all", [:]),
    (.setHold(.black), "set_hold", ["hold": "black"]),
    (.setHold(nil), "set_hold", ["hold": .null]),
    (.showLowerThird(LowerThird(title: "Sam", subtitle: "", hideAfter: 8)), "set_layer_content",
        ["layer": "lowerThird", "content": ["title": "Sam", "subtitle": "", "hideAfter": 8]]),
    (.showLowerThird(LowerThird(title: "Sam", subtitle: "Band")), "set_layer_content",
        ["layer": "lowerThird", "content": ["title": "Sam", "subtitle": "Band"]]),
    (.showOverlay(.countdownItem(itemId: "c")), "set_layer_content",
        ["layer": "overlay", "content": ["type": "countdown", "itemId": "c"]]),
    (.showOverlay(.countdownItem(itemId: "c", nextDay: true)), "set_layer_content",
        ["layer": "overlay", "content": ["type": "countdown", "itemId": "c", "nextDay": true]]),
    (.showOverlay(.countdown(seconds: 90)), "set_layer_content",
        ["layer": "overlay", "content": ["type": "countdown", "seconds": 90]]),
    (.showOverlay(.clock(hour24: true)), "set_layer_content", ["layer": "overlay", "content": ["type": "clock", "hour24": true]]),
    (.showOverlay(.message(text: "Hi", placement: .chip)), "set_layer_content",
        ["layer": "overlay", "content": ["type": "message", "text": "Hi", "placement": "chip"]]),
    (.setCountdownPaused(true), "set_countdown_paused", ["paused": true]),
    (.playVideo, "play_video", [:]),
    (.pauseVideo, "pause_video", [:]),
    (.restartVideo, "restart_video", [:]),
    (.seekVideo(seconds: 12.5, slide: SlideRef(itemId: "m", slideId: "m-1")), "seek_video",
        ["seconds": .double(12.5), "itemId": "m", "slideId": "m-1"]),
    (.fadeOutMusic, "fade_out_music", [:]),
    (.keepMusic, "keep_music", [:]),
    (.stopMusic, "stop_music", [:]),
    (.setStageMessage(text: "Two more", screenId: nil), "set_stage_message", ["text": "Two more", "screenId": .null]),
    (.setStageMessage(text: "Two more", screenId: "screen-2", seconds: 30), "set_stage_message",
        ["text": "Two more", "screenId": "screen-2", "seconds": 30]),
    (.clearStageMessage, "clear_stage_message", [:]),
    (.runMacro(id: "macro-1"), "run_macro", ["macroId": "macro-1"]),
    (.stopMacro, "stop_macro", [:]),
]

@Suite("CommandFactory")
struct CommandFactoryTests {
    let factory = CommandFactory()

    @Test func requestMatchesTheGoldenFile() throws {
        let factory = CommandFactory { "0d9f6a52-7c1e-4a83-8f0b-6b1d2e3c4a5f" }
        let command = try factory.command(.goToCue(CueRef(itemId: "amazing-grace", cueIndex: 1)), from: connectedStore())
        #expect(command.type.path == "/api/v1/actions/go_to_cue")
        #expect(try JSONValue(encoding: command.request) == Fixture.json("action-request"))
    }

    @Test func everyActionHasTheArgsTheShowTakes() throws {
        let store = try connectedStore()
        for (action, name, args) in liveActions {
            let command = try factory.command(action, from: store)
            #expect(command.type.rawValue == name)
            #expect(try JSONValue(encoding: command.request)["args"] == args, "\(name)")
            #expect(command.request.baseRevision == Rev.revision)
        }
        let covered = Set(liveActions.map(\.0.type))
        #expect(covered == Set(ActionType.allCases).subtracting([.updateSlideText]))
    }

    @Test("Starting and ending the show, and the stream, stay at the Mac", arguments: ["go_live", "end_show", "set_stream_running"])
    func macOnly(name: String) throws {
        let macOnly = try #require(MacOnlyAction(rawValue: name))
        #expect(throws: CommandError.macOnly(macOnly)) { try CommandFactory.actionType(named: name) }
        #expect(ActionType(rawValue: name) == nil, "no command can have this type")
        #expect(!liveActions.contains { $0.1 == name })
        #expect(!ActionType.allCases.contains { $0.capability == .stream })
    }

    @Test func namesOfActions() throws {
        #expect(MacOnlyAction.allCases.count == 3)
        #expect(try CommandFactory.actionType(named: "next") == .next)
        #expect(throws: CommandError.unknownAction) { try CommandFactory.actionType(named: "delete_item") }
    }

    @Test func onlySlideTextIsAnEdit() {
        #expect(ActionType.allCases.filter { $0.scope == .edit } == [.updateSlideText])
    }

    @Test func eachPressHasItsOwnId() throws {
        let store = try connectedStore()
        #expect(try factory.command(.next, from: store).request.commandId != factory.command(.next, from: store).request.commandId)
    }

    @Test func refusedWithoutAccess() throws {
        #expect(throws: CommandError.notConnected) { try factory.command(.next, from: ShowStore()) }
        var lost = try connectedStore()
        lost.closed(.timeout)
        #expect(throws: CommandError.notConnected) { try factory.command(.next, from: lost) }

        let watching = try connectedStore(scopes: ["read"])
        #expect(throws: CommandError.missingScope(.live)) { try factory.command(.next, from: watching) }

        var older = ShowStore()
        older.apply(try Fixture.frame("ws-hello") { $0["data"]["capabilities"]["macros"] = false })
        #expect(throws: CommandError.missingCapability(.macros)) { try factory.command(.stopMacro, from: older) }
    }

    @Test func refusesArgumentsTheShowWould() throws {
        let store = try connectedStore()
        let wrong: [(LiveAction, String)] = [
            (.goToCue(CueRef(itemId: "a", cueIndex: -1)), "cue"),
            (.clearLayer(.unknown("captions")), "layer"),
            (.setHold(.unknown("fog")), "hold"),
            (.showLowerThird(LowerThird(title: "Sam", subtitle: "", hideAfter: 0)), "hideAfter"),
            (.showOverlay(.countdown(seconds: .nan)), "seconds"),
            (.showOverlay(.message(text: "Hi", placement: .unknown("ticker"))), "placement"),
            (.seekVideo(seconds: .infinity, slide: slide), "seconds"),
            (.setStageMessage(text: " \n", screenId: nil), "text"),
            (.setStageMessage(text: "Hi", screenId: nil, seconds: 0), "seconds"),
            (.runMacro(id: ""), "macroId"),
        ]
        for (action, field) in wrong {
            #expect(throws: CommandError.invalidArgument(action.type, field: field)) { try factory.command(action, from: store) }
        }
    }

    // MARK: update_slide_text

    @Test func slideTextMatchesTheGoldenFile() throws {
        let store = try connectedStore()
        var draft = try #require(store.outline?.slideText(itemId: slide.itemId, slideId: slide.slideId))
        draft.lines[0] = "  Amazing grace, how sweet the sound "
        draft.lines.append("  ")
        let command = try CommandFactory { "9b1e4c70-3a5d-4f26-b8c4-1d7e0f9a2b3c" }.updateSlideText(draft, from: store)
        #expect(command.type.path == "/api/v1/actions/update_slide_text")
        #expect(try JSONValue(encoding: command.request) == Fixture.json("update-slide-text-request"))
    }

    @Test func slideTextNeedsTheEditScopeAndTheCapability() throws {
        let draft = SlideText(itemId: "a", slideId: "b", lines: ["c"], stateRevision: "d")
        #expect(throws: CommandError.missingScope(.edit)) {
            try factory.updateSlideText(draft, from: connectedStore(scopes: ["read", "live"]))
        }
        #expect(throws: CommandError.missingCapability(.slideText)) {
            try factory.updateSlideText(draft, from: connectedStore(slideText: false))
        }
    }

    @Test func slideTextNeedsWords() throws {
        let store = try connectedStore()
        for lines in [[], [" "], ["one\ntwo"], ["one\r\ntwo"]] {
            #expect(throws: CommandError.invalidArgument(.updateSlideText, field: "lines")) {
                try factory.updateSlideText(SlideText(itemId: "a", slideId: "b", lines: lines, stateRevision: "d"), from: store)
            }
        }
        #expect(throws: CommandError.invalidArgument(.updateSlideText, field: "stateRevision")) {
            try factory.updateSlideText(SlideText(itemId: "a", slideId: "b", lines: ["c"], stateRevision: ""), from: store)
        }
    }
}

@Suite("StaleGuard")
struct StaleGuardTests {
    let factory = CommandFactory()
    let cue = LiveAction.goToCue(CueRef(itemId: "amazing-grace", cueIndex: 1))

    @Test("A waiting Next is held back once the live cue moved")
    func liveGuard() throws {
        var store = try connectedStore()
        let next = try factory.command(.next, from: store)
        let clear = try factory.command(.clearAll, from: store)
        store.apply(try stateFrame(revision: Rev.revision + 1))
        try StaleGuard.check(next, in: store)
        store.apply(try stateFrame(revision: Rev.revision + 2, live: Rev.revision + 2))
        #expect(throws: CommandError.stale(.next)) { try StaleGuard.check(next, in: store) }
        try StaleGuard.check(clear, in: store)
        #expect(try factory.command(.next, from: store).request.baseRevision == Rev.revision + 2, "a new press is fine")
    }

    @Test("A cue is not picked from an old outline")
    func serviceGuard() throws {
        var store = try connectedStore()
        let waiting = try factory.command(cue, from: store)
        store.apply(try Fixture.frame("ws-service-changed") { $0["data"]["serviceRevision"] = .int(Rev.revision + 1) })
        #expect(throws: CommandError.stale(.goToCue)) { try StaleGuard.check(waiting, in: store) }
        #expect(throws: CommandError.stale(.goToCue)) { try factory.command(cue, from: store) }
        _ = try factory.command(.next, from: store)
    }

    @Test func nothingWaitsForALostConnection() throws {
        var store = try connectedStore()
        let next = try factory.command(.next, from: store)
        store.closed(.goingAway)
        #expect(throws: CommandError.notConnected) { try StaleGuard.check(next, in: store) }
    }

    @Test("The reply to a guarded command is the base of the next")
    func guardedReply() throws {
        var store = try connectedStore()
        let next = try factory.command(.next, from: store)
        store.apply(try Fixture.decode("action-response", as: ActionResponse.self), to: next)
        #expect(try factory.command(.next, from: store).request.baseRevision == Rev.revision + 1)
    }

    @Test("The reply to an unguarded one does not vouch for a live change nobody saw")
    func unguardedReply() throws {
        var store = try connectedStore()
        let clear = try factory.command(.clearAll, from: store)
        store.apply(try reply(revision: Rev.revision + 1), to: clear)
        #expect(store.seenRevision == Rev.revision + 1)
        store.apply(try reply(revision: Rev.revision + 3, live: Rev.revision + 2), to: clear)
        #expect(store.seenRevision == Rev.revision + 1)
        store.apply(try stateFrame(revision: Rev.revision + 3, live: Rev.revision + 2))
        #expect(store.seenRevision == Rev.revision + 3, "now it is on screen")
    }

    @Test("Nor does the reply to one the Mac checked against the service only")
    func serviceGuardedReply() throws {
        var store = try connectedStore()
        let title = try factory.command(.showLowerThird(LowerThird(title: "Sam", subtitle: "")), from: store)
        // A video moved on at +1, and its state frame is still on the way.
        store.apply(try reply(revision: Rev.revision + 2, live: Rev.revision + 1), to: title)
        #expect(try factory.command(.next, from: store).request.baseRevision == Rev.revision, "the Mac refuses this Next")
    }

    @Test("Going to a cue chooses what is live, so Next can follow at once")
    func goToCueReply() throws {
        var store = try connectedStore()
        let go = try factory.command(cue, from: store)
        store.apply(try reply(revision: Rev.revision + 1, live: Rev.revision + 1), to: go)
        #expect(try factory.command(.next, from: store).request.baseRevision == Rev.revision + 1)
    }

    @Test func staleCommandWaitsForThePerson() throws {
        let next = try factory.command(.next, from: connectedStore())
        let error: ErrorResponse = try Fixture.decode("error-stale-slide") {
            $0 = ["ok": false, "code": "stale_command", "error": "The show moved on.", "revision": 50]
        }
        #expect(StaleGuard.resolve(error, to: next) == .showNewState(revision: 50))
    }

    @Test func otherRefusalsAreNotStale() throws {
        let next = try factory.command(.next, from: connectedStore())
        let error: ErrorResponse = try JSONValue.object(["ok": false, "code": "refused", "error": "Nothing is next."]).decoded()
        #expect(StaleGuard.resolve(error, to: next) == .notStale)
    }

    @Test("After stale_slide the person chooses whose words to keep")
    func staleSlide() throws {
        var store = try connectedStore()
        var draft = try #require(store.outline?.slideText(itemId: slide.itemId, slideId: slide.slideId))
        draft.lines = ["My words"]
        let command = try factory.updateSlideText(draft, from: store)
        #expect(StaleGuard.check(command, in: store) == nil)

        let error: ErrorResponse = try Fixture.decode("error-stale-slide")
        guard case .chooseWords(let conflict) = StaleGuard.resolve(error, to: command) else { Issue.record("no choice"); return }
        #expect(conflict.mine == ["My words"])
        #expect(conflict.current.lines[1] == "That saved a soul like me!")

        store.apply(error)
        #expect(store.outline?.slideText(itemId: slide.itemId, slideId: slide.slideId) == error.current)
        #expect(StaleGuard.check(command, in: store) == conflict, "the first one may not go out again")
        let again = try factory.updateSlideText(conflict.keepingMine, from: store)
        #expect(again.request.args.stateRevision == "Wd8uE2pQm6hSy0Al")
        #expect(again.request.args.lines == ["My words"])
        #expect(again.request.commandId != command.request.commandId)
        #expect(StaleGuard.check(again, in: store) == nil)
    }

    @Test func staleSlideWithoutItsWordsShowsTheNewState() throws {
        let store = try connectedStore()
        let draft = try #require(store.outline?.slideText(itemId: slide.itemId, slideId: slide.slideId))
        let error: ErrorResponse = try Fixture.decode("error-stale-slide") { $0["current"] = .null }
        #expect(StaleGuard.resolve(error, to: try factory.updateSlideText(draft, from: store)) == .showNewState(revision: Rev.revision + 1))
    }

    @Test("An edit elsewhere does not block this one")
    func slideTextIgnoresOtherEdits() throws {
        var store = try connectedStore()
        let draft = try #require(store.outline?.slideText(itemId: slide.itemId, slideId: slide.slideId))
        store.apply(try Fixture.frame("ws-service-changed") { $0["data"]["serviceRevision"] = .int(Rev.revision + 1) })
        #expect(StaleGuard.check(try factory.updateSlideText(draft, from: store), in: store) == nil)
    }
}
