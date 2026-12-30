import StoreKitTest
import WebKit
import XCTest
@testable import App

/// The purchase, with Apple's own test shop: no real account and no real money.
@MainActor
final class UnlockTests: XCTestCase {
    private var shop: SKTestSession!
    private let store = UnlockStore()

    override func setUp() async throws {
        shop = try SKTestSession(configurationFileNamed: "Unlock")
        shop.resetToDefaultState()
        shop.clearTransactions()
        shop.disableDialogs = true
        try await until("nothing is owned at the start") { await !self.store.isOpen() }
    }

    private func until(_ what: String, tries: Int = 60, _ yes: () async throws -> Bool) async throws {
        for _ in 0..<tries {
            if try await yes() { return }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        XCTFail(what)
    }

    func testBuyingOnceIsEnough() async throws {
        let product = await store.product()
        XCTAssertEqual(product?.id, UnlockStore.productID)
        XCTAssertEqual(product?.type, .nonConsumable)
        var outcome = await store.buy()
        XCTAssertEqual(outcome, .done)
        try await until("open after buying") { await self.store.isOpen() }
        outcome = await store.buy()
        XCTAssertEqual(outcome, .done)
        XCTAssertEqual(shop.allTransactions().count, 1, "a second tap must not pay again")
    }

    func testAskToBuyWaitsForTheParent() async throws {
        shop.askToBuyEnabled = true
        let outcome = await store.buy()
        XCTAssertEqual(outcome, .pending)
        let before = await store.isOpen()
        XCTAssertFalse(before)
        let asked = try XCTUnwrap(shop.allTransactions().first)
        try shop.approveAskToBuyTransaction(identifier: asked.identifier)
        try await until("open after the approval") { await self.store.isOpen() }
    }

    func testRefundClosesItAgain() async throws {
        _ = await store.buy()
        try await until("open after buying") { await self.store.isOpen() }
        try shop.refundTransaction(identifier: XCTUnwrap(shop.allTransactions().first).identifier)
        try await until("closed after a refund") { await !self.store.isOpen() }
    }

    /// The whole way in the real app: locked, sum, price, Apple, awake.
    func testTheGameItself() async throws {
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.windows.first }.first
        let screen = try XCTUnwrap(window?.rootViewController as? GameViewController, "the app must start with GameViewController")
        let web = try XCTUnwrap(screen.bridge?.webView)
        func js(_ code: String) async throws -> String { "\(try await web.evaluateJavaScript("String(\(code))") ?? "")" }
        func picture(_ name: String) async throws {
            let image = try await web.takeSnapshot(configuration: nil)
            try? FileManager.default.createDirectory(atPath: "/tmp/unicorn", withIntermediateDirectories: true)
            try? image.pngData()?.write(to: URL(fileURLWithPath: "/tmp/unicorn/\(name).png"))
        }
        try await until("the menu is there") { (try? await js("!!document.querySelector('#grown')")) == "true" }
        _ = try await js("localStorage.clear()")
        web.reload()
        try await Task.sleep(nanoseconds: 3_000_000_000)
        try await until("three games asleep") { (try? await js("document.querySelectorAll('.asleep').length")) == "3" }
        try await picture("1-menu")
        for language in ["es", "pt", "tr", "id", "vi", "fr", "de", "lb", "en", "us"] {
            _ = try await js("(code = '\(language)', translate(), loadVoices(), 1)")
            try await until("the voices of \(language) are in the app") { (try? await js("heard === '\(language)' && Object.keys(recorded).length > 250")) == "true" }
            if language == "es" { try await picture("5-spanish") }
        }
        // The simulator draws without a graphics chip: the moving sky would slow the purchase down to minutes.
        _ = try await js("(window.requestAnimationFrame = () => 0)")
        _ = try await js("document.querySelector('#maths').click()")
        let nap = try await js("document.querySelector('#card').innerText")
        XCTAssertTrue(nap.contains("asleep"), nap)
        try await Task.sleep(nanoseconds: 700_000_000)
        _ = try await js("(document.querySelector('#veil').click(), document.querySelector('#grown').click())")
        try await picture("2-sum")
        _ = try await js("(()=>{const [,a,b]=document.querySelector('#card').innerText.match(/(\\d+) × (\\d+)/);const p=[...document.querySelectorAll('#pad button')];for(const k of String(a*b))p.find(e=>e.textContent===k).click();p.at(-1).click()})()")
        try await until("Apple's price shows") { (try? await js("document.querySelector('#card .go')?.innerText || ''"))?.contains("3.99") == true }
        try await picture("3-price")
        try await Task.sleep(nanoseconds: 700_000_000)
        _ = try await js("(()=>{const b=document.querySelector('#card .go');b.click();b.click()})()")
        try await until("all six awake", tries: 240) { (try? await js("document.querySelectorAll('.asleep').length")) == "0" }
        try await picture("4-awake")
        XCTAssertEqual(shop.allTransactions().count, 1)
        try shop.refundTransaction(identifier: XCTUnwrap(shop.allTransactions().first).identifier)
        try await until("the game itself closes after a refund") { (try? await js("document.querySelectorAll('.asleep').length")) == "3" }
    }
}
