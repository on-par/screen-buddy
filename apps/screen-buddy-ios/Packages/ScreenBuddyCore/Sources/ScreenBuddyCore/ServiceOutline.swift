public enum ItemKind: OpenEnum {
    case song, text, media, countdown, slot
    case unknown(String)

    public static let known: [ItemKind] = [.song, .text, .media, .countdown, .slot]
    public var rawValue: String {
        switch self {
        case .song: "song"
        case .text: "text"
        case .media: "media"
        case .countdown: "countdown"
        case .slot: "slot"
        case .unknown(let value): value
        }
    }
}

public enum CueMedia: OpenEnum {
    case image, video, audio
    case unknown(String)

    public static let known: [CueMedia] = [.image, .video, .audio]
    public var rawValue: String {
        switch self {
        case .image: "image"
        case .video: "video"
        case .audio: "audio"
        case .unknown(let value): value
        }
    }
}

/// One slide's words. `stateRevision` is opaque and differs whenever the words do.
public struct SlideText: Codable, Hashable, Sendable {
    public var itemId: String
    public var slideId: String
    public var lines: [String]
    public var stateRevision: String

    public init(itemId: String, slideId: String, lines: [String], stateRevision: String) {
        self.itemId = itemId
        self.slideId = slideId
        self.lines = lines
        self.stateRevision = stateRevision
    }
}

public struct OutlineCue: Codable, Hashable, Sendable {
    /// What `update_slide_text` starts from.
    public struct Edit: Codable, Hashable, Sendable {
        public var lines: [String]
        public var stateRevision: String
    }

    public var cueIndex: Int
    public var slideId: String
    public var section: String
    /// To show in a list.
    public var lines: [String]
    public var media: CueMedia?
    public var duration: Double?
    public var unverified: Bool
    /// Only on song and text slides.
    public var edit: Edit?
}

public struct OutlineItem: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var kind: ItemKind
    public var title: String
    /// The service section it is in.
    public var groupId: String?
    /// A countdown's length or end, in words.
    public var countdown: String?
    public var cues: [OutlineCue]
}

public struct OutlineGroup: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
}

public struct OutlineMacro: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    /// Why it can't run now.
    public var problem: String?
}

/// A lower third saved on the Mac.
public struct SavedLowerThird: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var title: String
    public var subtitle: String
    public var hideAfter: Int?

    public var content: LowerThird { LowerThird(title: title, subtitle: subtitle, hideAfter: hideAfter) }
}

/// The service in play order, and what a device can pick from.
public struct ServiceOutline: Codable, Hashable, Sendable {
    public var revision: Int
    public var serviceRevision: Int
    public var documentId: Int
    public var name: String
    public var groups: [OutlineGroup]
    public var items: [OutlineItem]
    public var macros: [OutlineMacro]
    public var lowerThirds: [SavedLowerThird]

    /// A slide's words to start an edit from. Nil when it is gone, or not a song or text slide.
    public func slideText(itemId: String, slideId: String) -> SlideText? {
        guard let edit = items.first(where: { $0.id == itemId })?.cues.first(where: { $0.slideId == slideId })?.edit
        else { return nil }
        return SlideText(itemId: itemId, slideId: slideId, lines: edit.lines, stateRevision: edit.stateRevision)
    }

    /// Puts a slide's new words on every cue that shows it: a section sung twice shows one slide in two cues.
    mutating func replace(_ slide: SlideText) {
        for item in items.indices where items[item].id == slide.itemId {
            for cue in items[item].cues.indices where items[item].cues[cue].slideId == slide.slideId {
                items[item].cues[cue].lines = slide.lines
                items[item].cues[cue].edit = OutlineCue.Edit(lines: slide.lines, stateRevision: slide.stateRevision)
            }
        }
    }
}
