/// What this device knows about the show. A value with no clock, network or UI: the app holds one on the main actor,
/// feeds it frames and replies in the order they arrive, and draws it.
public struct ShowStore: Hashable, Sendable {
    public private(set) var connection: ConnectionState = .idle
    public private(set) var clientId: String?
    public private(set) var scopes: Set<TokenScope> = []
    public private(set) var capabilities = Capabilities()
    public private(set) var state: ControlState?
    public private(set) var outline: ServiceOutline?
    /// The newest revision whose content is on this screen, or that this device's own command made.
    public private(set) var seenRevision: Int?
    /// The newest `serviceRevision` heard of, which `outline` may not have yet.
    public private(set) var serviceRevision: Int?
    private var documentId: Int?

    public init() {}

    public var liveRevision: Int? { state?.liveRevision }

    /// Whether to ask for `/service` again: there is no outline, or the service changed since.
    public var needsService: Bool {
        guard let documentId, let serviceRevision else { return false }
        return outline?.documentId != documentId || outline?.serviceRevision != serviceRevision
    }

    // MARK: Connection

    /// The transport's own steps. `hello`, `revoked` and `closed` set the others.
    public mutating func startSearching() { connection = .searching }
    public mutating func startConnecting() { connection = .connecting }

    public mutating func fail(_ failure: ConnectionFailure) {
        CoreLog.warn("connection failed", id: clientId ?? "unpaired", code: "\(failure)")
        connection = .failed(failure)
    }

    /// The events socket closed. The last state stays, so the screen does not go blank, unless the pairing ended.
    public mutating func closed(_ code: WSCloseCode) {
        CoreLog.debug("events closed", id: clientId ?? "unpaired", code: "\(code.rawValue)")
        // `revoked` comes just before 4401 and says more.
        if connection.mustForgetToken { return }
        if case .unpaired(let reason) = code.nextState { return unpair(reason) }
        // A failure closes the socket too. Trying again would not help, so it must not look like a lost connection.
        if case .failed = connection { return }
        connection = code.nextState
    }

    // MARK: Frames

    public mutating func apply(_ frame: WSFrame) {
        switch frame.event {
        case .hello(let hello):
            start(hello)
        case .revoked(let revoked):
            unpair(revoked.reason)
        case .unknown(let type):
            ignored(type, code: "unknown_frame")
        case .state, .serviceChanged, .access:
            guard connection == .connected else { return ignored(frame.type, code: "before_hello") }
            update(frame.event)
        }
    }

    private mutating func update(_ event: WSFrame.Event) {
        switch event {
        case .state(let new):
            if let state, new.revision < state.revision { return ignored("state", code: "old_revision") }
            state = new
            seenRevision = max(seenRevision ?? 0, new.revision)
            hear(serviceRevision: new.serviceRevision, documentId: new.documentId)
        case .serviceChanged(let change):
            hear(serviceRevision: change.serviceRevision, documentId: change.documentId)
        case .access(let access):
            scopes = Set(access.scopes)
        case .hello, .revoked, .unknown:
            break
        }
    }

    /// A new connection starts from what the Mac says now, even if its numbers went back.
    private mutating func start(_ hello: WSFrame.Hello) {
        guard ControlAPI.isCompatible(hello.api) else { return fail(.unsupportedVersion) }
        connection = .connected
        clientId = hello.clientId
        scopes = Set(hello.scopes)
        capabilities = hello.capabilities
        state = hello.state
        seenRevision = hello.state.revision
        serviceRevision = hello.state.serviceRevision
        documentId = hello.state.documentId
        if let outline, outline.revision > hello.state.revision { self.outline = nil }
    }

    private mutating func unpair(_ reason: RevokedReason?) {
        self = ShowStore()
        connection = .unpaired(reason)
    }

    // MARK: Replies

    /// The answer to `GET /service`.
    public mutating func apply(_ new: ServiceOutline) {
        guard connection == .connected else { return ignored("service", code: "not_connected") }
        if let outline, new.revision < outline.revision { return ignored("service", code: "old_revision") }
        outline = new
        hear(serviceRevision: new.serviceRevision, documentId: new.documentId)
    }

    /// The Mac took a command. If nobody else can have changed what is live, its revision is the base of the next. Any
    /// other reply may cover a live change this screen does not show yet, such as a video that moved on by itself.
    public mutating func apply(_ reply: ActionResponse, to command: ControlCommand) {
        adopt(reply, settlesLive: command.type.settlesLive)
    }

    /// The Mac kept new words for a slide.
    public mutating func apply(_ reply: SlideTextActionResponse) {
        replace(reply.slide, ifOutlineIsBefore: reply.action.serviceRevision)
        adopt(reply.action, settlesLive: false)
    }

    /// The Mac refused a request that carried this device's token, or the events socket before it opened.
    /// Not for `pair`, which has no token.
    public mutating func apply(_ error: ErrorResponse) {
        switch error.code {
        case .unauthorized:
            CoreLog.warn("pairing ended", id: clientId ?? "unpaired", code: error.code.rawValue)
            // `revoked` may have come first, and says more.
            if !connection.mustForgetToken { unpair(nil) }
        case .unsupportedVersion:
            fail(.unsupportedVersion)
        case .staleSlide:
            // Shows the slide's words as they are now, without waiting for the outline.
            guard let current = error.current, let revision = error.revision else {
                return ignored("slide", code: "stale_slide_without_words")
            }
            replace(current, ifOutlineIsBefore: revision)
        default:
            ignored("refusal", code: error.code.rawValue)
        }
    }

    private mutating func adopt(_ reply: ActionResponse, settlesLive: Bool) {
        guard connection == .connected, let state else { return ignored("reply", code: "not_connected") }
        if settlesLive || reply.liveRevision <= state.liveRevision {
            seenRevision = max(seenRevision ?? 0, reply.revision)
        }
        serviceRevision = max(serviceRevision ?? 0, reply.serviceRevision)
    }

    private mutating func replace(_ slide: SlideText, ifOutlineIsBefore revision: Int) {
        guard let outline, outline.revision < revision else { return ignored("slide", code: "outline_is_newer") }
        self.outline?.replace(slide)
    }

    // MARK: Helpers

    /// News can come out of order over two connections, so an older number changes nothing.
    private mutating func hear(serviceRevision new: Int, documentId newDocument: Int) {
        guard new >= serviceRevision ?? 0 else { return ignored("service", code: "old_revision") }
        serviceRevision = new
        documentId = newDocument
    }

    private func ignored(_ what: String, code: String) {
        CoreLog.debug("ignored", id: what, code: code)
    }
}
