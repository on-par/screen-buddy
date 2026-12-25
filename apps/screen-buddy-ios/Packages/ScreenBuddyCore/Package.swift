// swift-tools-version: 6.0
import PackageDescription

// The LAN control API (ADR-012) for Swift: Foundation only, so it builds and tests on macOS and Linux without Xcode.
let package = Package(
    name: "ScreenBuddyCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "ScreenBuddyCore", targets: ["ScreenBuddyCore"])],
    targets: [
        .target(name: "ScreenBuddyCore"),
        .testTarget(name: "ScreenBuddyCoreTests", dependencies: ["ScreenBuddyCore"], resources: [.copy("Fixtures")]),
    ],
    swiftLanguageModes: [.v6]
)
