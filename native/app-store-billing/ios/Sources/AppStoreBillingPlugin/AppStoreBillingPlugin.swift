import Foundation
import Capacitor
import StoreKit

/// StoreKit 2 bridge for HomeDesigner: the iOS twin of PlayBillingPlugin.java.
///
/// The app never trusts this side alone. Every transaction goes to the Worker
/// (`/v1/apple/verify`, `/v1/apple/link`, `/v1/points/apple/claim`), which asks
/// Apple's App Store Server API about the transaction id before it grants Pro
/// or credits points. Consumable point packs stay unfinished until the Worker
/// has credited them, so a crash between payment and credit is recovered from
/// `unfinished()` on the next launch.
///
/// Every call resolves or rejects: a promise that never settles froze the UI
/// on Android once, so there are no silent paths here.
@objc(AppStoreBillingPlugin)
public class AppStoreBillingPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppStoreBillingPlugin"
    public let jsName = "AppStoreBilling"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProducts", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "currentEntitlements", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unfinished", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "finish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sync", returnType: CAPPluginReturnPromise),
    ]

    private var updatesTask: Task<Void, Never>?

    override public func load() {
        // Renewals, Ask to Buy approvals, refunds and purchases made on another
        // device arrive here. They are passed to JS unfinished; JS verifies them
        // with the Worker and then calls finish().
        updatesTask = Task.detached(priority: .background) { [weak self] in
            for await result in Transaction.updates {
                guard let self = self else { return }
                if case .verified(let transaction) = result {
                    let data = AppStoreBillingPlugin.describe(transaction, jws: result.jwsRepresentation)
                    DispatchQueue.main.async {
                        self.notifyListeners("transactionUpdated", data: data)
                    }
                }
            }
        }
    }

    deinit {
        updatesTask?.cancel()
    }

    // MARK: - Methods

    @objc func getProducts(_ call: CAPPluginCall) {
        guard let ids = call.getArray("productIds", String.self), !ids.isEmpty else {
            call.reject("productIds is required", "INVALID_ARGUMENT")
            return
        }
        Task {
            do {
                let products = try await Product.products(for: ids)
                call.resolve(["products": products.map(AppStoreBillingPlugin.describe)])
            } catch {
                call.reject("Could not load App Store products: \(error.localizedDescription)", "PRODUCTS_FAILED", error)
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard let productId = call.getString("productId"), !productId.isEmpty else {
            call.reject("productId is required", "INVALID_ARGUMENT")
            return
        }
        let token = call.getString("appAccountToken").flatMap { UUID(uuidString: $0) }
        Task {
            do {
                guard let product = try await Product.products(for: [productId]).first else {
                    call.reject("This product is not available in the App Store.", "NOT_FOUND")
                    return
                }
                var options: Set<Product.PurchaseOption> = []
                if let token = token {
                    options.insert(.appAccountToken(token))
                }
                let result = try await product.purchase(options: options)
                switch result {
                case .success(let verification):
                    switch verification {
                    case .verified(let transaction):
                        call.resolve([
                            "status": "purchased",
                            "transaction": AppStoreBillingPlugin.describe(transaction, jws: verification.jwsRepresentation),
                        ])
                    case .unverified(_, let error):
                        call.reject("The App Store could not verify this purchase: \(error.localizedDescription)", "UNVERIFIED", error)
                    }
                case .userCancelled:
                    call.resolve(["status": "cancelled"])
                case .pending:
                    // Ask to Buy or a payment that needs an extra step. The result
                    // arrives later through transactionUpdated.
                    call.resolve(["status": "pending"])
                @unknown default:
                    call.resolve(["status": "unknown"])
                }
            } catch {
                call.reject("The purchase did not complete: \(error.localizedDescription)", AppStoreBillingPlugin.code(for: error), error)
            }
        }
    }

    /// Lifetime Pro and active subscriptions the App Store says this Apple ID owns.
    @objc func currentEntitlements(_ call: CAPPluginCall) {
        Task {
            var list: [[String: Any]] = []
            for await result in Transaction.currentEntitlements {
                if case .verified(let transaction) = result {
                    list.append(AppStoreBillingPlugin.describe(transaction, jws: result.jwsRepresentation))
                }
            }
            call.resolve(["transactions": list])
        }
    }

    /// Paid but not yet finished: point packs the Worker has not credited yet.
    @objc func unfinished(_ call: CAPPluginCall) {
        Task {
            var list: [[String: Any]] = []
            for await result in Transaction.unfinished {
                if case .verified(let transaction) = result {
                    list.append(AppStoreBillingPlugin.describe(transaction, jws: result.jwsRepresentation))
                }
            }
            call.resolve(["transactions": list])
        }
    }

    @objc func finish(_ call: CAPPluginCall) {
        guard let id = call.getString("transactionId"), let wanted = UInt64(id) else {
            call.reject("transactionId is required", "INVALID_ARGUMENT")
            return
        }
        Task {
            var finished = false
            for await result in Transaction.unfinished {
                if case .verified(let transaction) = result, transaction.id == wanted {
                    await transaction.finish()
                    finished = true
                }
            }
            if !finished {
                for await result in Transaction.all {
                    if case .verified(let transaction) = result, transaction.id == wanted {
                        await transaction.finish()
                        finished = true
                        break
                    }
                }
            }
            call.resolve(["finished": finished])
        }
    }

    /// "Restore purchases": asks the App Store to sync this Apple ID's
    /// transactions. Shows an Apple sign-in prompt if needed.
    @objc func sync(_ call: CAPPluginCall) {
        Task {
            do {
                try await AppStore.sync()
                call.resolve()
            } catch {
                call.reject("Could not restore purchases: \(error.localizedDescription)", AppStoreBillingPlugin.code(for: error), error)
            }
        }
    }

    // MARK: - Mapping

    static func describe(_ product: Product) -> [String: Any] {
        var out: [String: Any] = [
            "identifier": product.id,
            "title": product.displayName,
            "description": product.description,
            "priceString": product.displayPrice,
            "price": NSDecimalNumber(decimal: product.price).doubleValue,
            "currencyCode": product.priceFormatStyle.currencyCode,
            "type": typeName(product.type),
        ]
        if let period = product.subscription?.subscriptionPeriod {
            out["billingPeriod"] = isoPeriod(period)
        }
        if let intro = product.subscription?.introductoryOffer, intro.paymentMode == .freeTrial {
            out["freeTrialPeriod"] = isoPeriod(intro.period)
        }
        return out
    }

    static func describe(_ transaction: Transaction, jws: String) -> [String: Any] {
        var out: [String: Any] = [
            "transactionId": String(transaction.id),
            "originalTransactionId": String(transaction.originalID),
            "productId": transaction.productID,
            "productType": typeName(transaction.productType),
            "purchaseDate": transaction.purchaseDate.timeIntervalSince1970 * 1000,
            "revoked": transaction.revocationDate != nil,
            "jws": jws,
        ]
        if let expires = transaction.expirationDate {
            out["expirationDate"] = expires.timeIntervalSince1970 * 1000
        }
        if let token = transaction.appAccountToken {
            out["appAccountToken"] = token.uuidString.lowercased()
        }
        return out
    }

    static func typeName(_ type: Product.ProductType) -> String {
        switch type {
        case .consumable: return "consumable"
        case .nonConsumable: return "nonConsumable"
        case .autoRenewable: return "autoRenewable"
        case .nonRenewable: return "nonRenewable"
        default: return "unknown"
        }
    }

    static func isoPeriod(_ period: Product.SubscriptionPeriod) -> String {
        switch period.unit {
        case .day: return "P\(period.value)D"
        case .week: return "P\(period.value)W"
        case .month: return "P\(period.value)M"
        case .year: return "P\(period.value)Y"
        @unknown default: return "P\(period.value)D"
        }
    }

    static func code(for error: Error) -> String {
        if let storeError = error as? StoreKitError {
            switch storeError {
            case .networkError: return "NETWORK"
            case .userCancelled: return "CANCELLED"
            case .notAvailableInStorefront: return "NOT_AVAILABLE"
            case .notEntitled: return "NOT_ENTITLED"
            case .systemError: return "SYSTEM_ERROR"
            case .unknown: return "UNKNOWN"
            default: return "STORE_ERROR"
            }
        }
        if let purchaseError = error as? Product.PurchaseError {
            switch purchaseError {
            case .purchaseNotAllowed: return "NOT_ALLOWED"
            case .productUnavailable: return "NOT_AVAILABLE"
            default: return "PURCHASE_ERROR"
            }
        }
        return "UNKNOWN"
    }
}
