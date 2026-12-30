import Capacitor
import StoreKit
import UIKit

/// The one thing for sale: Piano, Maths and Reading, bought once and kept.
/// Straight from Apple's StoreKit, with no server and no third party, so the game still collects nothing.
final class UnlockStore {
    /// Every game made from this one has its own: com.battlecrew.rainbowunicorn.allgames here.
    static let productID = (Bundle.main.bundleIdentifier ?? "") + ".allgames"

    enum Outcome: String { case done, cancelled, pending, nothing, failed }

    /// Whether this Apple Account (or its family, with Family Sharing) owns it. A refund takes it back.
    func isOpen() async -> Bool {
        for await entitlement in StoreKit.Transaction.currentEntitlements {
            if case .verified(let bought) = entitlement, bought.productID == Self.productID, bought.revocationDate == nil {
                return true
            }
        }
        return false
    }

    func product() async -> Product? {
        try? await Product.products(for: [Self.productID]).first
    }

    /// Opens Apple's payment sheet. Whoever owns it already is never asked to pay again.
    @MainActor
    func buy() async -> Outcome {
        if await isOpen() { return .done }
        guard let product = await product(), let result = try? await product.purchase() else { return .failed }
        switch result {
        case .success(let purchase):
            guard case .verified(let bought) = purchase else { return .failed }
            await bought.finish()
            return .done
        case .userCancelled:
            return .cancelled
        case .pending:
            return .pending
        @unknown default:
            return .failed
        }
    }

    func restore() async -> Outcome {
        if await isOpen() { return .done }
        do { try await AppStore.sync() } catch StoreKitError.userCancelled { return .cancelled } catch { return .failed }
        return await isOpen() ? .done : .nothing
    }

    /// Purchases that arrive later: a parent's approval, another device, a refund.
    func watch(_ changed: @escaping (Bool) -> Void) -> Task<Void, Never> {
        Task { [weak self] in
            for await update in StoreKit.Transaction.updates {
                guard case .verified(let bought) = update else { continue }
                await bought.finish()
                if let open = await self?.isOpen() { changed(open) }
            }
        }
    }
}

@objc(UnlockPlugin)
final class UnlockPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "UnlockPlugin"
    let jsName = "Unlock"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "check", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "offer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "buy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise)
    ]
    private let store = UnlockStore()
    private var watcher: Task<Void, Never>?

    override func load() {
        watcher = store.watch { [weak self] open in
            self?.notifyListeners("change", data: ["open": open], retainUntilConsumed: true)
        }
    }

    deinit { watcher?.cancel() }

    @objc func check(_ call: CAPPluginCall) {
        Task { call.resolve(["open": await store.isOpen()]) }
    }

    @objc func offer(_ call: CAPPluginCall) {
        Task { call.resolve(["price": await store.product()?.displayPrice ?? ""]) }
    }

    @objc func buy(_ call: CAPPluginCall) {
        Task {
            let outcome = await store.buy()
            // Apple's list of what is owned can lag behind a payment that just went through: paid is open.
            let owned = await store.isOpen()
            call.resolve(["result": outcome.rawValue, "open": outcome == .done || owned])
        }
    }

    @objc func restore(_ call: CAPPluginCall) {
        Task {
            let outcome = await store.restore()
            call.resolve(["result": outcome.rawValue, "open": await store.isOpen()])
        }
    }
}

final class GameViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(UnlockPlugin())
    }
}
