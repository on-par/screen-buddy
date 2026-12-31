// swift-tools-version: 6.0
import PackageDescription

// The parts of the app that need Apple's frameworks. `ScreenBuddyCore` has none of them.
let package = Package(
    name: "ScreenBuddyKit",
    platforms: [.iOS(.v17)],
    products: [.library(name: "ScreenBuddyDesign", targets: ["ScreenBuddyDesign"])],
    targets: [.target(name: "ScreenBuddyDesign")],
    swiftLanguageModes: [.v6]
)
