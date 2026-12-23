// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "WorkoutCore",
    platforms: [.iOS(.v18), .watchOS(.v11), .macOS(.v15)],
    products: [.library(name: "WorkoutCore", targets: ["WorkoutCore"])],
    targets: [
        .target(name: "WorkoutCore"),
        .testTarget(name: "WorkoutCoreTests", dependencies: ["WorkoutCore"], resources: [.copy("watch-cases.json")]),
    ]
)
