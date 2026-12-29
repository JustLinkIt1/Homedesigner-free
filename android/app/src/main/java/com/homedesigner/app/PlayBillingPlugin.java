package com.homedesigner.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;

import androidx.annotation.NonNull;

import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Deliberately small Google Play Billing bridge. HomeDesigner sells Pro as a
 * lifetime one-time product and as monthly/yearly subscriptions, plus one-time
 * AI point packs. Play keeps the two product types in separate namespaces, so
 * product queries, checkout and ownership all name the type they mean.
 */
@CapacitorPlugin(name = "PlayBilling")
public class PlayBillingPlugin extends Plugin implements PurchasesUpdatedListener {
    private static final String TAG = "HomeDesignerBilling";

    /** Volatile: reconnect() (1.23.13) swaps in a fresh client while Play
     * callbacks read this field on other threads. */
    private volatile BillingClient billingClient;
    private boolean connecting = false;
    /** Which connection attempt this is, so its time limit only ends that one. */
    private int connectAttempt = 0;
    /** Attempts in a row that Play did not answer. */
    private int unanswered = 0;
    /** Attempts in a row that failed at once, as while the Play Store updates itself. */
    private int failedFast = 0;
    private static final int CONNECT_TRIES = 4;
    /** 1.23.19: Play normally connects well within this. After it, the attempt is
     * replaced once, and after that second one everybody waiting is told. */
    private static final long CONNECT_LIMIT_MS = 8_000L;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<ConnectionWaiter> connectionWaiters = new ArrayList<>();
    private PluginCall pendingPurchaseCall;
    private String pendingProductId;
    private long purchaseGeneration = 0;
    /** The purchase whose Play sheet was opened; while it is pending, its client stays. */
    private long sheetGeneration = -1;

    /** 1.23.11: the ProductDetails of each product's last successful query, so
     * a Buy tap opens the sheet without a network lookup of its own (the Pro
     * wall already looked the plans up for their prices). Every network-type
     * Play error before 1.23.11 came in the 2 s after the tap, before any sheet. */
    private static final long DETAILS_MAX_AGE_MS = 30L * 60L * 1000L;
    private final Map<String, CachedDetails> detailsCache = new HashMap<>();

    private static class CachedDetails {
        final ProductDetails details;
        final long fetchedAt;

        CachedDetails(ProductDetails details, long fetchedAt) {
            this.details = details;
            this.fetchedAt = fetchedAt;
        }
    }

    @Override
    public void load() {
        billingClient = newClient();
    }

    /** Without the library's auto reconnection (on from 1.23.11 to 1.23.18). With
     * it isReady() always says true, so withReady never connected, and the first
     * lookup had to. The lookups beside it then gave up with SERVICE_DISCONNECTED
     * after 3 s, although Play was still connecting (PlayBillingConnectionTest). */
    private BillingClient newClient() {
        return BillingClient.newBuilder(getContext())
            .setListener(this)
            .enablePendingPurchases(
                PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .build();
    }

    private static String cacheKey(String productId, String productType) {
        return billingType(productType) + ":" + productId;
    }

    /** The cached details for this product, or null when none or older than
     * DETAILS_MAX_AGE_MS. */
    private synchronized ProductDetails cachedDetails(String key) {
        CachedDetails entry = detailsCache.get(key);
        if (entry == null) return null;
        if (SystemClock.elapsedRealtime() - entry.fetchedAt > DETAILS_MAX_AGE_MS) {
            detailsCache.remove(key);
            return null;
        }
        return entry.details;
    }

    private synchronized void cacheDetails(String key, ProductDetails details) {
        if (details == null) detailsCache.remove(key);
        else detailsCache.put(key, new CachedDetails(details, SystemClock.elapsedRealtime()));
    }

    private synchronized void forgetDetails(String key) {
        detailsCache.remove(key);
    }

    private interface FailureCallback {
        void fail(BillingResult result);
    }

    private static class ConnectionWaiter {
        final Runnable ready;
        final FailureCallback failed;

        ConnectionWaiter(Runnable ready, FailureCallback failed) {
            this.ready = ready;
            this.failed = failed;
        }
    }

    /** Run `ready` on a connected client. Everybody who asks while Play is
     * connecting waits for that same connection. */
    private synchronized void withReady(Runnable ready, FailureCallback failed) {
        if (!connecting && billingClient != null && billingClient.isReady()) {
            ready.run();
            return;
        }
        connectionWaiters.add(new ConnectionWaiter(ready, failed));
        if (connecting) return;
        unanswered = 0;
        failedFast = 0;
        // None of ours is under way, so this client is stuck: the library leaves it
        // so when Android refuses the binding with an exception.
        if (billingClient != null && !sheetIsOpen()
            && billingClient.getConnectionState() == BillingClient.ConnectionState.CONNECTING) {
            BillingClient stuck = billingClient;
            billingClient = newClient();
            end(stuck);
        }
        connect();
    }

    private synchronized void connect() {
        final BillingClient client = billingClient;
        final int attempt = ++connectAttempt;
        connecting = true;
        Log.i(TAG, "Connecting to Google Play Billing");
        main.postDelayed(() -> connectionUnanswered(attempt), CONNECT_LIMIT_MS);
        BillingClientStateListener listener = new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(@NonNull BillingResult result) {
                Log.i(TAG, "Billing setup: " + describe(result));
                connectionEnded(client, attempt, result);
            }

            @Override
            public void onBillingServiceDisconnected() {
                Log.w(TAG, "Billing service disconnected; the next call will reconnect");
                connectionEnded(client, attempt, disconnected());
            }
        };
        try {
            client.startConnection(listener);
        } catch (RuntimeException e) {
            // Android may refuse the binding with an exception; the library passes it on.
            Log.w(TAG, "Connecting to Google Play Billing failed", e);
            connectionEnded(client, attempt, disconnected());
        }
    }

    /** The codes a new attempt can clear, as the library's own reconnection saw it. */
    private static boolean mayConnectLater(int code) {
        return code == BillingClient.BillingResponseCode.SERVICE_DISCONNECTED
            || code == BillingClient.BillingResponseCode.SERVICE_UNAVAILABLE
            || code == BillingClient.BillingResponseCode.BILLING_UNAVAILABLE
            || code == BillingClient.BillingResponseCode.NETWORK_ERROR
            || code == BillingClient.BillingResponseCode.ERROR;
    }

    private boolean sheetIsOpen() {
        return pendingPurchaseCall != null && sheetGeneration == purchaseGeneration;
    }

    /** The pause after an attempt that failed at once is over: a new one, for the same waiters. */
    private void connectAgain(int attempt) {
        BillingClient stale = null;
        synchronized (this) {
            if (billingClient == null || !connecting || attempt != connectAttempt) return;
            if (!sheetIsOpen()) {
                stale = billingClient;
                billingClient = newClient();
            }
            connect();
        }
        if (stale != null) end(stale);
    }

    /** Tell everybody who waited for this attempt, or try again after 1,
     * 2 and 4 s when it failed at once. A replaced client or an
     * attempt that is over has no say in the one that runs now. */
    private void connectionEnded(BillingClient client, int attempt, BillingResult result) {
        List<ConnectionWaiter> waiters;
        synchronized (this) {
            if (client != billingClient || attempt != connectAttempt || !connecting) return;
            if (mayConnectLater(result.getResponseCode()) && ++failedFast < CONNECT_TRIES) {
                // Another number, so that this attempt's time limit is over too.
                final int pause = ++connectAttempt;
                main.postDelayed(() -> connectAgain(pause), 1_000L << (failedFast - 1));
                return;
            }
            connecting = false;
            waiters = new ArrayList<>(connectionWaiters);
            connectionWaiters.clear();
        }
        boolean ok = result.getResponseCode() == BillingClient.BillingResponseCode.OK;
        for (ConnectionWaiter waiter : waiters) {
            if (ok) waiter.ready.run();
            else waiter.failed.fail(result);
        }
    }

    /** Play has not answered in time: once more on a fresh client, for the same
     * waiters. When that one is not answered either, they are told. */
    private void connectionUnanswered(int attempt) {
        BillingClient stale;
        List<ConnectionWaiter> waiters = new ArrayList<>();
        synchronized (this) {
            if (billingClient == null || !connecting || attempt != connectAttempt) return;
            Log.w(TAG, "Google Play Billing did not answer the connection");
            if (sheetIsOpen()) {
                // The sheet's result comes through this client, so it stays: tell
                // the others, and look again later.
                stale = null;
                main.postDelayed(() -> connectionUnanswered(attempt), CONNECT_LIMIT_MS);
            } else {
                stale = billingClient;
                billingClient = newClient();
            }
            if (stale != null && ++unanswered < 2) {
                connect();
            } else {
                if (stale != null) connecting = false;
                waiters.addAll(connectionWaiters);
                connectionWaiters.clear();
            }
        }
        if (stale != null) end(stale);
        for (ConnectionWaiter waiter : waiters) waiter.failed.fail(disconnected());
    }

    private static BillingResult disconnected() {
        return BillingResult.newBuilder()
            .setResponseCode(BillingClient.BillingResponseCode.SERVICE_DISCONNECTED)
            .setDebugMessage("Google Play Billing disconnected")
            .build();
    }

    private static void end(BillingClient stale) {
        try {
            stale.endConnection();
        } catch (RuntimeException e) {
            Log.w(TAG, "endConnection on the old client failed", e);
        }
    }

    private static String describe(BillingResult result) {
        return result.getResponseCode() + " " + result.getDebugMessage();
    }

    private static void reject(PluginCall call, String operation, BillingResult result) {
        call.reject(operation + " failed (Play " + describe(result) + ")",
            Integer.toString(result.getResponseCode()));
    }

    @PluginMethod
    public void connect(PluginCall call) {
        withReady(() -> call.resolve(new JSObject().put("ready", true)),
            result -> reject(call, "Store connection", result));
    }

    /**
     * 1.23.13: replace the BillingClient with a fresh one and connect it, for a
     * client that says it is connected while every call on it fails. The JS side
     * calls this between its tries, only after a try failed before any Play sheet
     * existed. Refused while a purchase call is open, so a sheet on screen is
     * never cut off; a connection already under way is joined instead of
     * replaced (its own limit replaces it: connectionUnanswered).
     */
    @PluginMethod
    public void reconnect(PluginCall call) {
        BillingClient stale = null;
        synchronized (this) {
            if (pendingPurchaseCall != null) {
                call.reject("Another purchase is already in progress", "PURCHASE_IN_PROGRESS");
                return;
            }
            if (!connecting) {
                stale = billingClient;
                billingClient = newClient();
            }
        }
        if (stale != null) {
            Log.i(TAG, "Reconnecting to Google Play Billing with a fresh client");
            end(stale);
        }
        withReady(() -> call.resolve(new JSObject().put("ready", true)),
            result -> reject(call, "Store connection", result));
    }

    /** The JS side says "subs" for a subscription; anything else, including a
     * call from before the option existed, is a one-time product. */
    private static String billingType(String productType) {
        return "subs".equals(productType) ? BillingClient.ProductType.SUBS : BillingClient.ProductType.INAPP;
    }

    private void queryProduct(String productId, String productType, ProductCallback callback, FailureCallback failed) {
        QueryProductDetailsParams.Product product = QueryProductDetailsParams.Product.newBuilder()
            .setProductId(productId)
            .setProductType(billingType(productType))
            .build();
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder()
            .setProductList(Collections.singletonList(product))
            .build();
        String key = cacheKey(productId, productType);
        billingClient.queryProductDetailsAsync(params, (result, detailsResult) -> {
            Log.i(TAG, "Product query " + productId + ": " + describe(result));
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                failed.fail(result);
                return;
            }
            List<ProductDetails> products = detailsResult.getProductDetailsList();
            if (products == null || products.isEmpty()) {
                // Play no longer returns it: nothing stale may be bought later.
                cacheDetails(key, null);
                callback.complete(null);
                return;
            }
            cacheDetails(key, products.get(0));
            callback.complete(products.get(0));
        });
    }

    private interface ProductCallback {
        void complete(ProductDetails details);
    }

    private interface PurchasesCallback {
        void complete(BillingResult result, List<Purchase> purchases);
    }

    /** Query both Play ownership namespaces. A promo-code subscription is not
     * returned by an INAPP query, and a lifetime unlock is not returned by a
     * SUBS query. If either namespace succeeds, return its trustworthy result;
     * only fail when Play rejected both queries. */
    private void queryAllPurchases(PurchasesCallback callback) {
        QueryPurchasesParams inAppParams = QueryPurchasesParams.newBuilder()
            .setProductType(BillingClient.ProductType.INAPP)
            .build();
        billingClient.queryPurchasesAsync(inAppParams, (inAppResult, inAppPurchases) -> {
            List<Purchase> combined = new ArrayList<>();
            if (inAppResult.getResponseCode() == BillingClient.BillingResponseCode.OK && inAppPurchases != null) {
                combined.addAll(inAppPurchases);
            }
            QueryPurchasesParams subscriptionParams = QueryPurchasesParams.newBuilder()
                .setProductType(BillingClient.ProductType.SUBS)
                .build();
            billingClient.queryPurchasesAsync(subscriptionParams, (subscriptionResult, subscriptionPurchases) -> {
                if (subscriptionResult.getResponseCode() == BillingClient.BillingResponseCode.OK
                    && subscriptionPurchases != null) {
                    combined.addAll(subscriptionPurchases);
                }
                if (inAppResult.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    callback.complete(inAppResult, combined);
                } else if (subscriptionResult.getResponseCode() == BillingClient.BillingResponseCode.OK) {
                    callback.complete(subscriptionResult, combined);
                } else {
                    callback.complete(inAppResult, Collections.emptyList());
                }
            });
        });
    }

    private static ProductDetails.OneTimePurchaseOfferDetails chooseOffer(ProductDetails details) {
        List<ProductDetails.OneTimePurchaseOfferDetails> offers =
            details.getOneTimePurchaseOfferDetailsList();
        return offers == null || offers.isEmpty() ? null : offers.get(0);
    }

    /** The base plan itself: the entry with no offer id. Play also lists any
     * promotional offer this buyer qualifies for (a trial, an intro price); those
     * are a pricing decision made in Play Console, and the price shown in the app
     * has to be the one that is charged, so checkout stays on the base plan until
     * the paywall is taught to present an offer's phases. */
    private static ProductDetails.SubscriptionOfferDetails chooseSubscriptionOffer(ProductDetails details) {
        List<ProductDetails.SubscriptionOfferDetails> offers = details.getSubscriptionOfferDetails();
        if (offers == null || offers.isEmpty()) return null;
        for (ProductDetails.SubscriptionOfferDetails offer : offers) {
            if (offer.getOfferId() == null) return offer;
        }
        return null;
    }

    /** A base plan has exactly one phase, the recurring price. Read the last
     * one so the answer is still the recurring price if that ever changes. */
    private static ProductDetails.PricingPhase recurringPhase(ProductDetails.SubscriptionOfferDetails offer) {
        List<ProductDetails.PricingPhase> phases = offer.getPricingPhases().getPricingPhaseList();
        return phases.isEmpty() ? null : phases.get(phases.size() - 1);
    }

    private static JSObject productJson(ProductDetails details) {
        JSObject result = new JSObject();
        result.put("identifier", details.getProductId());
        result.put("title", details.getTitle());
        result.put("description", details.getDescription());
        if (BillingClient.ProductType.SUBS.equals(details.getProductType())) {
            ProductDetails.SubscriptionOfferDetails plan = chooseSubscriptionOffer(details);
            ProductDetails.PricingPhase phase = plan == null ? null : recurringPhase(plan);
            if (phase != null) {
                result.put("priceString", phase.getFormattedPrice());
                result.put("priceAmountMicros", phase.getPriceAmountMicros());
                result.put("currencyCode", phase.getPriceCurrencyCode());
                result.put("billingPeriod", phase.getBillingPeriod());
                result.put("basePlanId", plan.getBasePlanId());
                result.put("offerToken", plan.getOfferToken());
            }
            return result;
        }
        ProductDetails.OneTimePurchaseOfferDetails offer = chooseOffer(details);
        if (offer != null) {
            result.put("priceString", offer.getFormattedPrice());
            result.put("priceAmountMicros", offer.getPriceAmountMicros());
            result.put("currencyCode", offer.getPriceCurrencyCode());
            result.put("offerToken", offer.getOfferToken());
        }
        return result;
    }

    @PluginMethod
    public void getProduct(PluginCall call) {
        String productId = call.getString("productId");
        if (productId == null || productId.isBlank()) {
            call.reject("productId is required");
            return;
        }
        String productType = call.getString("productType");
        // 1.23.11: the Buy tap's own lookup asks for the cached details; the
        // wall's price lookup (preferCache absent) always asks Play.
        if (Boolean.TRUE.equals(call.getBoolean("preferCache", false))) {
            ProductDetails cached = cachedDetails(cacheKey(productId, productType));
            if (cached != null) {
                call.resolve(new JSObject().put("product", productJson(cached)));
                return;
            }
        }
        withReady(() -> queryProduct(productId, productType, details -> {
            JSObject result = new JSObject();
            result.put("product", details == null ? null : productJson(details));
            call.resolve(result);
        }, result -> reject(call, "Product query", result)),
            result -> reject(call, "Store connection", result));
    }

    private synchronized boolean isCurrentPurchase(PluginCall call, long generation) {
        return pendingPurchaseCall == call && purchaseGeneration == generation;
    }

    private synchronized boolean clearCurrentPurchase(PluginCall call, long generation) {
        if (!isCurrentPurchase(call, generation)) return false;
        pendingPurchaseCall = null;
        pendingProductId = null;
        return true;
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        String productId = call.getString("productId");
        String productType = call.getString("productType");
        String obfuscatedAccountId = call.getString("obfuscatedAccountId");
        if (productId == null || productId.isBlank()) {
            call.reject("productId is required");
            return;
        }
        if (obfuscatedAccountId != null && !obfuscatedAccountId.matches("[a-f0-9]{64}")) {
            call.reject("obfuscatedAccountId must be a SHA-256 hex digest");
            return;
        }
        final long generation;
        synchronized (this) {
            if (pendingPurchaseCall != null) {
                call.reject("Another purchase is already in progress", "PURCHASE_IN_PROGRESS");
                return;
            }
            pendingPurchaseCall = call;
            pendingProductId = productId;
            generation = ++purchaseGeneration;
        }

        String key = cacheKey(productId, productType);
        withReady(() -> {
            if (!isCurrentPurchase(call, generation)) return;
            // 1.23.11: straight to the sheet with the details the wall's own
            // price lookup cached; Play is asked only when there are none.
            ProductDetails cached = cachedDetails(key);
            if (cached != null) {
                Log.i(TAG, "Purchase " + productId + " with cached details");
                launchPurchase(call, generation, productId, productType, obfuscatedAccountId, cached, true);
                return;
            }
            queryAndLaunch(call, generation, productId, productType, obfuscatedAccountId);
        }, result -> {
            if (clearCurrentPurchase(call, generation)) reject(call, "Store connection", result);
        });
    }

    /** Look the product up at Play, then open the sheet with what came back. */
    private void queryAndLaunch(PluginCall call, long generation, String productId, String productType,
                                String obfuscatedAccountId) {
        queryProduct(productId, productType,
            details -> launchPurchase(call, generation, productId, productType, obfuscatedAccountId, details, false),
            result -> {
                if (clearCurrentPurchase(call, generation)) reject(call, "Product query", result);
            });
    }

    /** launchBillingFlow codes that can mean the cached details or their offer
     * token went stale (a price or offer changed in Play Console since): worth
     * one fresh lookup. A network-type code is not: the JS side retries those. */
    private static boolean mayBeStaleDetails(int code) {
        return code == BillingClient.BillingResponseCode.ITEM_UNAVAILABLE
            || code == BillingClient.BillingResponseCode.DEVELOPER_ERROR
            || code == BillingClient.BillingResponseCode.ERROR;
    }

    /** Open the Play sheet for `details`. `fromCache`: they came from
     * detailsCache, so a launch that fails as if they were stale is looked up
     * again once (fromCache is false on that second launch). */
    private void launchPurchase(PluginCall call, long generation, String productId, String productType,
                                String obfuscatedAccountId, ProductDetails details, boolean fromCache) {
        if (!isCurrentPurchase(call, generation)) return;
        String key = cacheKey(productId, productType);
        if (details == null) {
            if (clearCurrentPurchase(call, generation)) {
                call.reject("Google Play did not return " + productId + " for this account and country.",
                    "PRODUCT_NOT_FOUND");
            }
            return;
        }
        // A subscription is bought through its base plan's offer token, a
        // one-time product through its purchase option's.
        final String offerToken;
        if (BillingClient.ProductType.SUBS.equals(details.getProductType())) {
            ProductDetails.SubscriptionOfferDetails plan = chooseSubscriptionOffer(details);
            offerToken = plan == null ? null : plan.getOfferToken();
        } else {
            ProductDetails.OneTimePurchaseOfferDetails offer = chooseOffer(details);
            offerToken = offer == null ? null : offer.getOfferToken();
        }
        if (offerToken == null) {
            if (fromCache) {
                // Nothing was launched yet: just ask Play again.
                forgetDetails(key);
                queryAndLaunch(call, generation, productId, productType, obfuscatedAccountId);
                return;
            }
            if (clearCurrentPurchase(call, generation)) {
                call.reject("Google Play returned the product without a purchasable offer.",
                    "OFFER_NOT_FOUND");
            }
            return;
        }
        BillingFlowParams.ProductDetailsParams productParams =
            BillingFlowParams.ProductDetailsParams.newBuilder()
                .setProductDetails(details)
                .setOfferToken(offerToken)
                .build();
        BillingFlowParams.Builder flowBuilder = BillingFlowParams.newBuilder()
            .setProductDetailsParamsList(Collections.singletonList(productParams));
        if (obfuscatedAccountId != null) flowBuilder.setObfuscatedAccountId(obfuscatedAccountId);
        BillingFlowParams flow = flowBuilder.build();

        getActivity().runOnUiThread(() -> {
            if (!isCurrentPurchase(call, generation)) return;
            synchronized (this) {
                sheetGeneration = generation;
            }
            BillingResult launch = billingClient.launchBillingFlow(getActivity(), flow);
            Log.i(TAG, "launchBillingFlow " + productId + (fromCache ? " (cached)" : "") + ": " + describe(launch));
            int code = launch.getResponseCode();
            if (code == BillingClient.BillingResponseCode.OK) return;
            if (code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
                if (clearCurrentPurchase(call, generation)) queryOwnedForCall(call, productId);
            } else if (fromCache && mayBeStaleDetails(code)) {
                forgetDetails(key);
                // The billing library also posts this failed launch to
                // onPurchasesUpdated on the main looper. Free the call first so
                // that callback finds nothing to reject, and claim it again in
                // a post behind it: the fresh lookup and launch then run as
                // this same purchase.
                if (!clearCurrentPurchase(call, generation)) return;
                Log.i(TAG, "Cached details for " + productId + " may be stale; looking them up again");
                new Handler(Looper.getMainLooper()).post(() ->
                    relaunchWithFreshDetails(call, productId, productType, obfuscatedAccountId));
            } else {
                if (clearCurrentPurchase(call, generation)) reject(call, "Purchase launch", launch);
            }
        });
    }

    /** The one fresh lookup after a launch with cached details failed. Runs
     * after the billing library's own onPurchasesUpdated for that failure. */
    private void relaunchWithFreshDetails(PluginCall call, String productId, String productType,
                                          String obfuscatedAccountId) {
        final long generation;
        synchronized (this) {
            if (pendingPurchaseCall != null) {
                call.reject("Another purchase is already in progress", "PURCHASE_IN_PROGRESS");
                return;
            }
            pendingPurchaseCall = call;
            pendingProductId = productId;
            generation = ++purchaseGeneration;
        }
        withReady(() -> queryAndLaunch(call, generation, productId, productType, obfuscatedAccountId),
            result -> {
                if (clearCurrentPurchase(call, generation)) reject(call, "Store connection", result);
            });
    }

    @Override
    public void onPurchasesUpdated(@NonNull BillingResult result, List<Purchase> purchases) {
        PluginCall call;
        String requestedProduct;
        synchronized (this) {
            call = pendingPurchaseCall;
            requestedProduct = pendingProductId;
            pendingPurchaseCall = null;
            pendingProductId = null;
            purchaseGeneration += 1;
        }
        Log.i(TAG, "Purchase update: " + describe(result) + ", count=" +
            (purchases == null ? 0 : purchases.size()));
        if (call == null) return;
        if (result.getResponseCode() == BillingClient.BillingResponseCode.USER_CANCELED) {
            call.reject("Purchase cancelled.", "USER_CANCELED");
            return;
        }
        if (result.getResponseCode() == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
            queryOwnedForCall(call, requestedProduct);
            return;
        }
        if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
            reject(call, "Purchase", result);
            return;
        }
        Purchase purchase = findPurchase(purchases, requestedProduct);
        if (purchase == null) {
            call.reject("Google Play completed without returning the purchase.", "PURCHASE_MISSING");
            return;
        }
        call.resolve(new JSObject().put("purchase", purchaseJson(purchase)));
    }

    private static Purchase findPurchase(List<Purchase> purchases, String productId) {
        if (purchases == null) return null;
        for (Purchase purchase : purchases) {
            if (productId == null || purchase.getProducts().contains(productId)) return purchase;
        }
        return null;
    }

    private static JSObject purchaseJson(Purchase purchase) {
        JSObject result = new JSObject();
        JSArray products = new JSArray();
        for (String product : purchase.getProducts()) products.put(product);
        result.put("products", products);
        result.put("purchaseToken", purchase.getPurchaseToken());
        result.put("purchaseState", purchase.getPurchaseState());
        result.put("acknowledged", purchase.isAcknowledged());
        result.put("purchaseTime", purchase.getPurchaseTime());
        result.put("orderId", purchase.getOrderId());
        return result;
    }

    private void queryOwnedForCall(PluginCall call, String productId) {
        queryAllPurchases((result, purchases) -> {
            Log.i(TAG, "Owned purchase query: " + describe(result));
            if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                reject(call, "Owned purchase query", result);
                return;
            }
            Purchase purchase = findPurchase(purchases, productId);
            JSObject response = new JSObject();
            response.put("purchase", purchase == null ? null : purchaseJson(purchase));
            call.resolve(response);
        });
    }

    @PluginMethod
    public void getPurchases(PluginCall call) {
        withReady(() -> {
            queryAllPurchases((result, purchases) -> {
                Log.i(TAG, "Owned purchases: " + describe(result));
                if (result.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                    reject(call, "Owned purchase query", result);
                    return;
                }
                JSArray items = new JSArray();
                for (Purchase purchase : purchases) items.put(purchaseJson(purchase));
                call.resolve(new JSObject().put("purchases", items));
            });
        }, result -> reject(call, "Store connection", result));
    }

    @PluginMethod
    public synchronized void resetPurchaseFlow(PluginCall call) {
        purchaseGeneration += 1;
        if (pendingPurchaseCall != null) {
            pendingPurchaseCall.reject("Purchase result timed out; ownership will be checked directly.",
                "PURCHASE_TIMEOUT");
            pendingPurchaseCall = null;
            pendingProductId = null;
        }
        call.resolve();
    }

    /**
     * 1.23.15: opens the Play Store app itself, for a buyer whose Play Store is
     * too old (code -2). Its own update sits in its settings and has no link:
     * the page of com.android.vending is a "not found". Without a launcher
     * entry it opens HomeDesigner's page there. {opened: false}: neither works.
     */
    @PluginMethod
    public void openPlayStore(PluginCall call) {
        Intent store = null;
        try {
            store = getContext().getPackageManager().getLaunchIntentForPackage("com.android.vending");
        } catch (RuntimeException unreadable) {
            Log.w(TAG, "Play Store launcher not readable", unreadable);
        }
        Intent page = new Intent(Intent.ACTION_VIEW,
            Uri.parse("market://details?id=" + getContext().getPackageName())).setPackage("com.android.vending");
        boolean opened = (store != null && start(store)) || start(page);
        call.resolve(new JSObject().put("opened", opened));
    }

    private boolean start(Intent intent) {
        try {
            getContext().startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return true;
        } catch (ActivityNotFoundException | SecurityException refused) {
            return false;
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (billingClient != null) billingClient.endConnection();
        billingClient = null;
        super.handleOnDestroy();
    }
}
