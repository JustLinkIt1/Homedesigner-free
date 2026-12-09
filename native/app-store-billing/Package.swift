// swift-tools-version: 5.9
import PackageDescription

// The package name must be what the Capacitor CLI derives from the npm name
// (@homedesigner/app-store-billing -> HomedesignerAppStoreBilling), because
// `cap sync` writes `.product(name: X, package: X)` into CapApp-SPM.
let package = Package(
    name: "HomedesignerAppStoreBilling",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "HomedesignerAppStoreBilling",
            targets: ["AppStoreBillingPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0")
    ],
    targets: [
        .target(
            name: "AppStoreBillingPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/AppStoreBillingPlugin")
    ]
)
