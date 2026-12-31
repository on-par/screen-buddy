import Foundation

/// Why no command was made. Nothing was sent.
public enum CommandError: Error, Hashable, Sendable {
    /// Only the person at the Mac may do this.
    case macOnly(MacOnlyAction)
    /// Not an action a device has.
    case unknownAction
    case notConnected
    case missingCapability(Capability)
    case missingScope(TokenScope)
    /// The show moved on since the person looked. Show the new state and wait for them.
    case stale(ActionType)
    case invalidArgument(ActionType, field: String)

    /// For a log line.
    public var code: String {
        switch self {
        case .macOnly: "mac_only"
        case .unknownAction: "unknown_action"
        case .notConnected: "not_connected"
        case .missingCapability: "missing_capability"
        case .missingScope: "missing_scope"
        case .stale: "stale"
        case .invalidArgument(_, let field): "invalid_\(field)"
        }
    }
}

/// A live action ready to send. Only `CommandFactory` makes one. To retry, send the same value: the Mac does it once.
public struct ControlCommand: Hashable, Sendable {
    public let action: LiveAction
    public let request: ActionRequest<[String: JSONValue]>

    public var type: ActionType { action.type }

    init(action: LiveAction, request: ActionRequest<[String: JSONValue]>) {
        self.action = action
        self.request = request
    }
}

/// New words for one slide, ready to send. Only `CommandFactory` makes one.
public struct SlideTextCommand: Hashable, Sendable {
    public let request: ActionRequest<UpdateSlideTextArgs>

    public var type: ActionType { .updateSlideText }

    init(request: ActionRequest<UpdateSlideTextArgs>) { self.request = request }
}

/// Makes every command this app sends, and refuses the ones the Mac would refuse anyway.
///
/// `go_live`, `end_show` and `set_stream_running` are left out by type: neither `LiveAction` nor `ActionType` has them.
public struct CommandFactory: Sendable {
    private let makeId: @Sendable () -> String

    public init(makeId: @escaping @Sendable () -> String = { UUID().uuidString.lowercased() }) {
        self.makeId = makeId
    }

    /// The action with this wire name, for a caller that only has a name (a shortcut, a stored button).
    public static func actionType(named name: String) throws(CommandError) -> ActionType {
        if let macOnly = MacOnlyAction(rawValue: name) { throw refused(.macOnly(macOnly), name) }
        guard let type = ActionType(rawValue: name) else { throw refused(.unknownAction, name) }
        return type
    }

    /// A command for what the person sees in `store` now.
    public func command(_ action: LiveAction, from store: ShowStore) throws(CommandError) -> ControlCommand {
        do throws(CommandError) {
            try Self.checkAccess(action.type, store)
            let base = try StaleGuard.baseRevision(for: action.type, in: store)
            let request = ActionRequest(commandId: makeId(), baseRevision: base, args: try action.args())
            return ControlCommand(action: action, request: request)
        } catch {
            throw Self.refused(error, action.type.rawValue)
        }
    }

    /// New words for a slide. `draft.stateRevision` is that of the words the person started from. Lines are trimmed and
    /// blank ones dropped, as the Mac does.
    public func updateSlideText(_ draft: SlideText, from store: ShowStore) throws(CommandError) -> SlideTextCommand {
        let type = ActionType.updateSlideText
        do throws(CommandError) {
            try Self.checkAccess(type, store)
            for (id, field) in [(draft.itemId, "itemId"), (draft.slideId, "slideId"), (draft.stateRevision, "stateRevision")] {
                guard !id.allSatisfy(\.isWhitespace), id.utf16.count <= 200 else {
                    throw CommandError.invalidArgument(type, field: field)
                }
            }
            // By scalar: "\r\n" is one Character.
            let hasBreak = draft.lines.contains { $0.unicodeScalars.contains { $0 == "\r" || $0 == "\n" } }
            let lines = draft.lines.map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
            guard !hasBreak, !lines.isEmpty else { throw CommandError.invalidArgument(type, field: "lines") }
            let args = UpdateSlideTextArgs(
                itemId: draft.itemId, slideId: draft.slideId, lines: lines, stateRevision: draft.stateRevision)
            let base = try StaleGuard.baseRevision(for: type, in: store)
            return SlideTextCommand(request: ActionRequest(commandId: makeId(), baseRevision: base, args: args))
        } catch {
            throw Self.refused(error, type.rawValue)
        }
    }

    private static func checkAccess(_ type: ActionType, _ store: ShowStore) throws(CommandError) {
        guard store.connection == .connected else { throw .notConnected }
        guard store.capabilities.has(type.capability) else { throw .missingCapability(type.capability) }
        guard store.scopes.contains(type.scope) else { throw .missingScope(type.scope) }
    }

    private static func refused(_ error: CommandError, _ action: String) -> CommandError {
        CoreLog.debug("command not made", id: action, code: error.code)
        return error
    }
}
