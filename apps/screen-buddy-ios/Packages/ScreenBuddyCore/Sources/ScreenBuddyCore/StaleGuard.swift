/// Keeps a late tap from acting on something the person did not see (ADR-012, "Revisions and stale commands").
///
/// The Mac has the last word. These checks refuse early what it would refuse, and never claim to have seen more than
/// was on this screen.
public enum StaleGuard {
    /// The `baseRevision` for a new command: the newest revision whose content the person can see.
    static func baseRevision(for type: ActionType, in store: ShowStore) throws(CommandError) -> Int {
        guard let seen = store.seenRevision else { throw .notConnected }
        // With an old outline a newer base would tell the Mac the person picked from the new one.
        if type.guard == .service, store.needsService { throw .stale(type) }
        return seen
    }

    /// Whether a command made earlier may still go out: call it just before sending one that had to wait.
    /// A retry of one already sent does not need this, because the Mac knows its `commandId`.
    public static func check(_ command: ControlCommand, in store: ShowStore) throws(CommandError) {
        let base = command.request.baseRevision
        guard store.connection == .connected, let state = store.state else { throw refused(.notConnected, command) }
        let changed: Int? = switch command.type.guard {
        case .none: nil
        case .live: state.liveRevision
        case .service: store.serviceRevision
        }
        if let changed, changed > base { throw refused(.stale(command.type), command) }
    }

    /// The same for an edit: its slide must still have the words it started from. A slide this device can't look up is
    /// left for the Mac to judge.
    public static func check(_ command: SlideTextCommand, in store: ShowStore) -> SlideConflict? {
        let args = command.request.args
        guard let current = store.outline?.slideText(itemId: args.itemId, slideId: args.slideId),
            current.stateRevision != args.stateRevision
        else { return nil }
        CoreLog.debug("edit is stale", id: command.request.commandId, code: ErrorCode.staleSlide.rawValue)
        return SlideConflict(mine: args.lines, current: current)
    }

    /// What to do about the Mac's refusal of a command. A stale one is never sent again by itself.
    public static func resolve(_ error: ErrorResponse, to command: ControlCommand) -> StaleResolution {
        resolve(error, commandId: command.request.commandId, mine: nil)
    }

    public static func resolve(_ error: ErrorResponse, to command: SlideTextCommand) -> StaleResolution {
        resolve(error, commandId: command.request.commandId, mine: command.request.args.lines)
    }

    private static func resolve(_ error: ErrorResponse, commandId: String, mine: [String]?) -> StaleResolution {
        switch error.code {
        case .staleCommand:
            CoreLog.debug("command refused", id: commandId, code: error.code.rawValue)
            return .showNewState(revision: error.revision)
        case .staleSlide:
            guard let mine, let current = error.current else {
                CoreLog.warn("stale slide without its words", id: commandId, code: error.code.rawValue)
                return .showNewState(revision: error.revision)
            }
            CoreLog.debug("command refused", id: commandId, code: error.code.rawValue)
            return .chooseWords(SlideConflict(mine: mine, current: current))
        default:
            CoreLog.debug("command refused", id: commandId, code: error.code.rawValue)
            return .notStale
        }
    }

    private static func refused(_ error: CommandError, _ command: ControlCommand) -> CommandError {
        CoreLog.debug("command held back", id: command.request.commandId, code: error.code)
        return error
    }
}

public enum StaleResolution: Hashable, Sendable {
    /// The show moved on. Show it and wait for the person.
    case showNewState(revision: Int?)
    /// Someone else changed the slide first. The person chooses.
    case chooseWords(SlideConflict)
    /// Refused for another reason: show its sentence.
    case notStale
}

/// Two versions of one slide's words.
public struct SlideConflict: Hashable, Sendable {
    /// What this device wanted to write.
    public let mine: [String]
    /// What the slide says now.
    public let current: SlideText

    /// The person's words again, now starting from the current ones. Send it only when they choose it.
    public var keepingMine: SlideText {
        SlideText(itemId: current.itemId, slideId: current.slideId, lines: mine, stateRevision: current.stateRevision)
    }
}
