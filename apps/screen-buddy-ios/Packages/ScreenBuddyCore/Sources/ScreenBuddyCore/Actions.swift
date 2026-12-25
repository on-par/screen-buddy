/// What must not have changed since the command's `baseRevision` (`guard` in the Mac's catalog.ts).
public enum ActionGuard: Hashable, Sendable {
    /// It means the same whenever it arrives.
    case none
    /// It acts on whatever is live now.
    case live
    /// It names something in the service.
    case service
}

/// Actions that belong to the person at the Mac. No command for one can be made here.
///
/// The Mac refuses `go_live` and `end_show` from any device. It would accept `set_stream_running`; this app is stricter
/// on purpose and only shows whether a stream runs (`ControlState.streams`).
public enum MacOnlyAction: String, CaseIterable, Sendable {
    case goLive = "go_live"
    case endShow = "end_show"
    case setStreamRunning = "set_stream_running"
}

/// Every action this app may send. Closed on purpose: one that is not here has no command.
public enum ActionType: String, CaseIterable, Sendable {
    case next, prev
    case goToCue = "go_to_cue"
    case clearLayer = "clear_layer"
    case restoreLayer = "restore_layer"
    case clearAll = "clear_all"
    case setHold = "set_hold"
    case setLayerContent = "set_layer_content"
    case setCountdownPaused = "set_countdown_paused"
    case playVideo = "play_video"
    case pauseVideo = "pause_video"
    case restartVideo = "restart_video"
    case seekVideo = "seek_video"
    case fadeOutMusic = "fade_out_music"
    case keepMusic = "keep_music"
    case stopMusic = "stop_music"
    case setStageMessage = "set_stage_message"
    case clearStageMessage = "clear_stage_message"
    case runMacro = "run_macro"
    case stopMacro = "stop_macro"
    case updateSlideText = "update_slide_text"

    /// Whether the Mac's yes leaves no doubt about what is live: it checked that first, or the action itself chose it.
    var settlesLive: Bool { self.guard == .live || self == .goToCue }

    public var scope: TokenScope { self == .updateSlideText ? .edit : .live }

    public var capability: Capability {
        switch self {
        case .next, .prev, .goToCue: .cues
        case .clearLayer, .restoreLayer, .clearAll: .layers
        case .setHold: .hold
        case .setLayerContent: .graphics
        case .setCountdownPaused: .countdownPause
        case .playVideo, .pauseVideo, .restartVideo, .seekVideo: .video
        case .fadeOutMusic, .keepMusic, .stopMusic: .music
        case .setStageMessage, .clearStageMessage: .stageMessage
        case .runMacro, .stopMacro: .macros
        case .updateSlideText: .slideText
        }
    }

    public var `guard`: ActionGuard {
        switch self {
        case .next, .prev, .playVideo, .pauseVideo, .restartVideo, .seekVideo: .live
        case .goToCue, .setLayerContent, .runMacro: .service
        // Its own `stateRevision` guards `update_slide_text`, so an edit elsewhere never blocks it.
        case .clearLayer, .restoreLayer, .clearAll, .setHold, .setCountdownPaused, .fadeOutMusic, .keepMusic, .stopMusic,
            .setStageMessage, .clearStageMessage, .stopMacro, .updateSlideText: .none
        }
    }

    public var path: String { "\(ControlAPI.basePath)/actions/\(rawValue)" }
}

/// What to put on the Overlay layer.
public enum OverlayInput: Hashable, Sendable {
    /// A countdown item of the service. `nextDay`: it ends tomorrow when its time has passed today.
    case countdownItem(itemId: String, nextDay: Bool = false)
    case countdown(seconds: Double)
    case clock(hour24: Bool)
    case message(text: String, placement: MessagePlacement)
}

/// Something a person with scope `live` can do from this app.
public enum LiveAction: Hashable, Sendable {
    case next, prev
    case goToCue(CueRef)
    case clearLayer(LayerKind)
    case restoreLayer(LayerKind)
    case clearAll
    /// Nil lets go.
    case setHold(Hold?)
    case showLowerThird(LowerThird)
    case showOverlay(OverlayInput)
    case setCountdownPaused(Bool)
    case playVideo, pauseVideo, restartVideo
    /// `slide` is the video the person moved, so a late seek can't move another one.
    case seekVideo(seconds: Double, slide: SlideRef)
    case fadeOutMusic, keepMusic, stopMusic
    /// `screenId` nil: all Stage screens. `seconds` nil: until someone clears it.
    case setStageMessage(text: String, screenId: String?, seconds: Double? = nil)
    case clearStageMessage
    case runMacro(id: String)
    case stopMacro

    public var type: ActionType {
        switch self {
        case .next: .next
        case .prev: .prev
        case .goToCue: .goToCue
        case .clearLayer: .clearLayer
        case .restoreLayer: .restoreLayer
        case .clearAll: .clearAll
        case .setHold: .setHold
        case .showLowerThird, .showOverlay: .setLayerContent
        case .setCountdownPaused: .setCountdownPaused
        case .playVideo: .playVideo
        case .pauseVideo: .pauseVideo
        case .restartVideo: .restartVideo
        case .seekVideo: .seekVideo
        case .fadeOutMusic: .fadeOutMusic
        case .keepMusic: .keepMusic
        case .stopMusic: .stopMusic
        case .setStageMessage: .setStageMessage
        case .clearStageMessage: .clearStageMessage
        case .runMacro: .runMacro
        case .stopMacro: .stopMacro
        }
    }

    /// The `args` on the wire. A null the show asks for (`hold`, `screenId`) is sent, not left out.
    func args() throws(CommandError) -> [String: JSONValue] {
        switch self {
        case .next, .prev, .clearAll, .playVideo, .pauseVideo, .restartVideo, .fadeOutMusic, .keepMusic, .stopMusic,
            .clearStageMessage, .stopMacro:
            return [:]
        case .goToCue(let cue):
            try require(!cue.itemId.isEmpty && cue.cueIndex >= 0, "cue")
            return ["itemId": .string(cue.itemId), "cueIndex": .int(cue.cueIndex)]
        case .clearLayer(let layer), .restoreLayer(let layer):
            try require(layer.isKnown, "layer")
            return ["layer": .string(layer.rawValue)]
        case .setHold(let hold):
            try require(hold?.isKnown ?? true, "hold")
            return ["hold": hold.map { .string($0.rawValue) } ?? .null]
        case .showLowerThird(let lowerThird):
            try require(lowerThird.hideAfter.map { (1...3600).contains($0) } ?? true, "hideAfter")
            var content: [String: JSONValue] = [
                "title": .string(lowerThird.title), "subtitle": .string(lowerThird.subtitle),
            ]
            if let hideAfter = lowerThird.hideAfter { content["hideAfter"] = .int(hideAfter) }
            return ["layer": "lowerThird", "content": .object(content)]
        case .showOverlay(let overlay):
            return ["layer": "overlay", "content": .object(try overlayContent(overlay))]
        case .setCountdownPaused(let paused):
            return ["paused": .bool(paused)]
        case .seekVideo(let seconds, let slide):
            try require(seconds.isFinite && seconds >= 0, "seconds")
            return ["seconds": .double(seconds), "itemId": .string(slide.itemId), "slideId": .string(slide.slideId)]
        case .setStageMessage(let text, let screenId, let seconds):
            try require(text.contains { !$0.isWhitespace }, "text")
            try require(seconds.map { $0 > 0 && $0 <= 86_400 } ?? true, "seconds")
            var args: [String: JSONValue] = ["text": .string(text), "screenId": screenId.map { .string($0) } ?? .null]
            if let seconds { args["seconds"] = .double(seconds) }
            return args
        case .runMacro(let id):
            try require(!id.isEmpty, "macroId")
            return ["macroId": .string(id)]
        }
    }

    private func overlayContent(_ overlay: OverlayInput) throws(CommandError) -> [String: JSONValue] {
        switch overlay {
        case .countdownItem(let itemId, let nextDay):
            try require(!itemId.isEmpty, "itemId")
            var content: [String: JSONValue] = ["type": "countdown", "itemId": .string(itemId)]
            if nextDay { content["nextDay"] = true }
            return content
        case .countdown(let seconds):
            try require(seconds.isFinite && seconds > 0, "seconds")
            return ["type": "countdown", "seconds": .double(seconds)]
        case .clock(let hour24):
            return ["type": "clock", "hour24": .bool(hour24)]
        case .message(let text, let placement):
            try require(text.contains { !$0.isWhitespace }, "text")
            try require(placement.isKnown, "placement")
            return ["type": "message", "text": .string(text), "placement": .string(placement.rawValue)]
        }
    }

    private func require(_ isValid: Bool, _ field: String) throws(CommandError) {
        guard isValid else { throw .invalidArgument(type, field: field) }
    }
}

extension JSONValue: ExpressibleByStringLiteral, ExpressibleByBooleanLiteral {
    public init(stringLiteral value: String) { self = .string(value) }
    public init(booleanLiteral value: Bool) { self = .bool(value) }
}
