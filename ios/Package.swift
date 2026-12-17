// swift-tools-version: 5.9
import PackageDescription
import AppleProductTypes

let package = Package(
    name: "PrismLink",
    platforms: [.iOS("16.0")],
    products: [
        .iOSApplication(
            name: "PrismLink",
            targets: ["AppModule"],
            bundleIdentifier: "org.example.prismlink.receiver",
            teamIdentifier: nil,
            displayVersion: "0.1",
            bundleVersion: "1",
            appIcon: .placeholder(icon: .star),
            accentColor: .presetColor(.blue),
            supportedDeviceFamilies: [.phone, .pad],
            supportedInterfaceOrientations: [.portrait, .landscapeLeft, .landscapeRight],
            capabilities: [.camera(purposeString: "Scan a PrismLink display to receive a file.")]
        )
    ],
    targets: [
        .executableTarget(name: "AppModule", path: ".", resources: [.copy("index.html")])
    ]
)
