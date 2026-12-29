package com.homedesigner.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.app.Application;
import android.content.ComponentName;
import android.content.Context;
import android.content.ContextWrapper;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.ServiceConnection;
import android.os.Binder;
import android.os.Bundle;
import android.os.DeadObjectException;
import android.os.IBinder;
import android.os.Looper;
import android.os.Parcel;
import android.os.RemoteException;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;

/**
 * The plugin and the REAL Play Billing library, against a stand-in for the Play
 * Store's billing service that connects, answers, hangs or dies when told to.
 * Nothing here talks to Google Play.
 */
@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, manifest = Config.NONE, application = Application.class)
public class PlayBillingConnectionTest {
    private static final ComponentName PLAY =
        new ComponentName("com.android.vending", "com.android.vending.billing.InAppBillingService");
    private static final String BILLING = "com.android.vending.billing.IInAppBillingService";
    private static final int PRODUCT_QUERY = 901;
    private static final int INITIALIZE = 2101;

    /** Google Play's side of one binding. */
    private static class Service extends Binder {
        /** Set: a product query waits here, as a slow Play Store does. A real
         * Binder call can not be interrupted, so neither can this one. */
        volatile CountDownLatch hang;
        volatile boolean dead;
        volatile int queries;
        /** The highest billing version it knows. From 25 on the library starts up
         * with one call that is answered through a callback, as on a current phone. */
        final int version;

        Service(int version) {
            this.version = version;
        }

        @Override
        protected boolean onTransact(int code, Parcel data, Parcel reply, int flags) throws RemoteException {
            if (dead) throw new DeadObjectException();
            if (code == INITIALIZE) {
                data.setDataPosition(0);
                data.enforceInterface(BILLING);
                data.readInt();
                data.readString();
                if (data.readInt() != 0) Bundle.CREATOR.createFromParcel(data);
                IBinder callback = data.readStrongBinder();
                Bundle started = new Bundle();
                started.putInt("RESPONSE_CODE", 0);
                started.putInt("BILLING_API_VERSION_KEY", version);
                Parcel out = Parcel.obtain();
                out.writeInterfaceToken("com.android.vending.billing.IInAppBillingInitializeCallback");
                out.writeInt(1);
                started.writeToParcel(out, 0);
                callback.transact(1, out, null, IBinder.FLAG_ONEWAY);
                return true;
            }
            if (code != PRODUCT_QUERY) {
                // "Is this billing version supported?"
                data.setDataPosition(0);
                data.enforceInterface(BILLING);
                int asked = data.readInt();
                reply.writeNoException();
                reply.writeInt(asked <= version ? 0 : 3);
                return true;
            }
            queries++;
            CountDownLatch latch = hang;
            boolean interrupted = false;
            while (latch != null) {
                try {
                    latch.await();
                    break;
                } catch (InterruptedException e) {
                    interrupted = true;
                }
            }
            if (interrupted) Thread.currentThread().interrupt();
            data.setDataPosition(0);
            data.enforceInterface(BILLING);
            data.readInt();
            data.readString();
            data.readString();
            Bundle asked = data.readInt() != 0 ? Bundle.CREATOR.createFromParcel(data) : new Bundle();
            ArrayList<String> details = new ArrayList<>();
            for (String id : asked.getStringArrayList("ITEM_ID_LIST")) {
                details.add("{\"productId\":\"" + id + "\",\"type\":\"inapp\",\"title\":\"Pro\",\"name\":\"Pro\","
                    + "\"description\":\"\",\"skuDetailsToken\":\"t\",\"oneTimePurchaseOfferDetails\":"
                    + "{\"priceAmountMicros\":1000000,\"priceCurrencyCode\":\"EUR\",\"formattedPrice\":\"1\"}}");
            }
            Bundle answer = new Bundle();
            answer.putInt("RESPONSE_CODE", 0);
            answer.putStringArrayList("DETAILS_LIST", details);
            reply.writeNoException();
            reply.writeInt(1);
            answer.writeToParcel(reply, 0);
            return true;
        }
    }

    /** Remembers every binding; the test decides when each one is answered. */
    private static class Phone extends ContextWrapper {
        final List<ServiceConnection> bound = new ArrayList<>();
        /** Bindings refused before one is accepted, and how. */
        volatile int refuse;
        volatile boolean refuseByException;
        volatile int refused;

        Phone(Context base) {
            super(base);
        }

        @Override
        public Context getApplicationContext() {
            return this;
        }

        private synchronized boolean add(ServiceConnection connection) {
            if (refused < refuse) {
                refused++;
                if (refuseByException) throw new SecurityException("not allowed to bind");
                return false;
            }
            bound.add(connection);
            return true;
        }

        synchronized int binds() {
            return bound.size();
        }

        synchronized ServiceConnection bind(int n) {
            return bound.get(n);
        }

        @Override
        public boolean bindService(Intent intent, ServiceConnection connection, int flags) {
            return add(connection);
        }

        @Override
        public boolean bindService(Intent intent, int flags, Executor executor, ServiceConnection connection) {
            return add(connection);
        }

        @Override
        public void unbindService(ServiceConnection connection) {
            // Nothing to let go of here.
        }
    }

    private static class Plugin extends PlayBillingPlugin {
        final Context phone;

        Plugin(Context phone) {
            this.phone = phone;
        }

        @Override
        public Context getContext() {
            return phone;
        }
    }

    private static class Call extends PluginCall {
        final long since = System.currentTimeMillis();
        volatile String result;
        volatile long took;

        Call(String method, JSObject data) {
            super(null, "PlayBilling", "1", method, data);
        }

        private void done(String how) {
            if (result != null) return;
            took = System.currentTimeMillis() - since;
            result = how;
        }

        @Override
        public void resolve(JSObject data) {
            done(data.has("product") && data.isNull("product") ? "empty" : "ok");
        }

        @Override
        public void reject(String msg, String code) {
            done(code);
        }

        @Override
        public String toString() {
            return result + " after " + took + " ms";
        }
    }

    private Phone phone;
    private PlayBillingPlugin plugin;
    private final List<CountDownLatch> latches = new ArrayList<>();

    @Before
    public void start() throws Exception {
        Application app = RuntimeEnvironment.getApplication();
        shadowOf(app.getPackageManager()).addServiceIfNotPresent(PLAY);
        shadowOf(app.getPackageManager()).addIntentFilterForService(PLAY,
            new IntentFilter("com.android.vending.billing.InAppBillingService.BIND"));
        phone = new Phone(app);
        plugin = new Plugin(phone);
        plugin.load();
    }

    @After
    public void stop() {
        for (CountDownLatch latch : latches) latch.countDown();
    }

    private static void step() {
        try {
            Thread.sleep(20);
        } catch (InterruptedException e) {
            throw new AssertionError(e);
        }
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(20));
    }

    private static void pump(long ms) {
        long until = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < until) step();
    }

    private static void await(long ms, Call... calls) {
        long until = System.currentTimeMillis() + ms;
        while (System.currentTimeMillis() < until) {
            boolean all = true;
            for (Call call : calls) all &= call.result != null;
            if (all) return;
            step();
        }
    }

    private static String results(Call... calls) {
        StringBuilder out = new StringBuilder();
        for (Call call : calls) out.append(out.length() > 0 ? " " : "").append(call.result);
        return out.toString();
    }

    private Call product(String id) {
        Call call = new Call("getProduct", new JSObject().put("productId", id));
        plugin.getProduct(call);
        return call;
    }

    private Call reconnect() {
        Call call = new Call("reconnect", new JSObject());
        plugin.reconnect(call);
        return call;
    }

    private Service answer(int bind) {
        return answer(bind, 20);
    }

    private Service answer(int bind, int version) {
        Service service = new Service(version);
        phone.bind(bind).onServiceConnected(PLAY, service);
        return service;
    }

    private void awaitBinds(int n) {
        long until = System.currentTimeMillis() + 5_000;
        while (phone.binds() < n && System.currentTimeMillis() < until) step();
        assertTrue("Play was asked to connect " + phone.binds() + " times", phone.binds() >= n);
    }

    private static void say(String what) {
        System.out.println("HDTEST " + what);
    }

    @Test
    public void aFastPlayStoreAnswersAllThree() {
        Call a = product("a"), b = product("b"), c = product("c");
        awaitBinds(1);
        answer(0);
        await(8_000, a, b, c);
        say("fast: " + a + " | " + b + " | " + c);
        assertEquals("ok ok ok", results(a, b, c));
    }

    @Test
    public void aCurrentPlayStoreAnswersAllThree() {
        Call a = product("a"), b = product("b"), c = product("c");
        awaitBinds(1);
        pump(6_000);
        answer(0, 25);
        await(8_000, a, b, c);
        say("current Play Store, slow connect: " + a + " | " + b + " | " + c + " | binds " + phone.binds());
        assertEquals("ok ok ok", results(a, b, c));
        assertEquals(1, phone.binds());
    }

    /** The Play Store is being updated: Android refuses the binding for a moment. */
    @Test
    public void aRefusedBindingIsTriedAgain() {
        phone.refuse = 2;
        Call a = product("a"), b = product("b");
        awaitBinds(1);
        answer(0);
        await(5_000, a, b);
        say("refused twice: " + a + " | " + b + " | refused " + phone.refused);
        assertEquals("ok ok", results(a, b));
    }

    @Test
    public void aBindingRefusedWithAnExceptionDoesNotCrash() {
        phone.refuse = 1;
        phone.refuseByException = true;
        Call a = product("a");
        awaitBinds(1);
        answer(0);
        await(5_000, a);
        say("refused by exception: " + a);
        assertEquals("ok", a.result);
    }

    /** Refused with an exception until everybody was told: the next lookup still works. */
    @Test
    public void aClientLeftHalfConnectedIsNotKept() {
        phone.refuse = 4;
        phone.refuseByException = true;
        Call a = product("a");
        await(10_000, a);
        assertEquals("-1", a.result);
        assertEquals(4, phone.refused);
        Call b = product("b");
        awaitBinds(1);
        answer(0);
        await(5_000, b);
        say("after four exceptions: " + a + " | next " + b);
        assertEquals("ok", b.result);
    }

    /** No billing on this phone: said so, once, after four attempts. */
    @Test
    public void aPhoneWithoutBillingIsToldSo() {
        phone.refuse = 99;
        Call a = product("a"), b = product("b");
        await(10_000, a, b);
        say("no billing: " + a + " | " + b + " | refused " + phone.refused);
        assertEquals("3 3", results(a, b));
        assertEquals(4, phone.refused);
        pump(9_000);
        assertEquals(4, phone.refused);
    }

    /** What the Pro screen does: three plans at once, where Play takes 6 s to connect. */
    @Test
    public void aPlayStoreThatNeedsSixSecondsStillAnswersAllThree() {
        Call a = product("a"), b = product("b"), c = product("c");
        awaitBinds(1);
        pump(6_000);
        answer(phone.binds() - 1);
        await(8_000, a, b, c);
        say("slow connect: " + a + " | " + b + " | " + c + " | binds " + phone.binds());
        assertEquals("ok ok ok", results(a, b, c));
    }

    /** A lookup runs longer than 4 s and the loader replaces the connection. */
    @Test
    public void replacingTheConnectionDoesNotCutOffARunningLookup() {
        Call first = product("a");
        awaitBinds(1);
        Service old = answer(0);
        await(5_000, first);
        assertEquals("ok", first.result);
        old.hang = new CountDownLatch(1);
        latches.add(old.hang);
        Call slow = product("b");
        pump(4_500);
        assertEquals(2, old.queries);
        Call again = reconnect();
        pump(1_000);
        if (phone.binds() > 1) answer(1);
        String atReconnect = String.valueOf(slow);
        old.hang.countDown();
        await(5_000, slow, again);
        say("cut off: at the reconnect " + atReconnect + ", in the end " + slow
            + " | reconnect " + again + " | binds " + phone.binds());
        assertEquals("ok", slow.result);
    }

    /** Google never answers the first connection; the next one would work. */
    @Test
    public void aConnectionThatIsNeverAnsweredIsReplaced() {
        Call lost = product("a");
        awaitBinds(1);
        pump(11_000);
        Call again = reconnect();
        Call next = product("b");
        pump(500);
        int binds = phone.binds();
        if (binds > 1) answer(binds - 1);
        await(8_000, next, again);
        say("never answered: lost " + lost + " | next " + next + " | reconnect " + again + " | binds " + binds);
        assertEquals("ok", next.result);
    }

    /** The Play Store restarts (it updates itself) between two lookups. */
    @Test
    public void aPlayStoreThatRestartedIsConnectedAgain() {
        Call first = product("a");
        awaitBinds(1);
        Service old = answer(0);
        await(5_000, first);
        old.dead = true;
        phone.bind(0).onServiceDisconnected(PLAY);
        Call a = product("a"), b = product("b"), c = product("c");
        awaitBinds(2);
        pump(5_000);
        answer(phone.binds() - 1);
        await(8_000, a, b, c);
        say("restarted: " + a + " | " + b + " | " + c + " | binds " + phone.binds());
        assertEquals("ok ok ok", results(a, b, c));
    }

    /** As the loader does it: three plans, and after 4 s a new connection and
     * another try for what failed, on a phone where every connection takes 5 s. */
    @Test
    public void aNewTryDoesNotStartASlowConnectionAllOver() {
        Call a = product("a"), b = product("b"), c = product("c");
        awaitBinds(1);
        List<Long> asked = new ArrayList<>();
        int answered = 0;
        long started = System.currentTimeMillis();
        long lastTry = started;
        while (System.currentTimeMillis() - started < 15_000) {
            while (asked.size() < phone.binds()) asked.add(System.currentTimeMillis());
            if (answered < asked.size() && System.currentTimeMillis() - asked.get(answered) >= 5_000) {
                answer(answered);
                answered++;
            }
            boolean failed = results(a, b, c).contains("-1");
            if (failed && System.currentTimeMillis() - lastTry >= 4_000) {
                lastTry = System.currentTimeMillis();
                reconnect();
                if (!"ok".equals(a.result)) a = product("a");
                if (!"ok".equals(b.result)) b = product("b");
                if (!"ok".equals(c.result)) c = product("c");
            }
            if ("ok ok ok".equals(results(a, b, c))) break;
            step();
        }
        say("slow, with new tries: " + results(a, b, c) + " after " + (System.currentTimeMillis() - started)
            + " ms | binds " + phone.binds());
        assertEquals("ok ok ok", results(a, b, c));
        assertEquals(1, phone.binds());
    }

    /** Nobody has to ask again: the waiting lookup itself gets the second connection. */
    @Test
    public void aLookupOutlivesAnUnansweredConnection() {
        Call a = product("a");
        awaitBinds(1);
        pump(8_500);
        awaitBinds(2);
        answer(1);
        await(5_000, a);
        say("unanswered, then fine: " + a + " | binds " + phone.binds());
        assertEquals("ok", a.result);
        // The first connection drops late: no business of the second.
        phone.bind(0).onServiceDisconnected(PLAY);
        Call b = product("b");
        await(5_000, b);
        assertEquals("ok", b.result);
        assertEquals(2, phone.binds());
    }

    /** Play never connects: every lookup is told, and a later one starts afresh. */
    @Test
    public void aPlayStoreThatNeverConnectsIsReportedAndCanComeBack() {
        Call a = product("a"), b = product("b");
        awaitBinds(1);
        await(20_000, a, b);
        say("never: " + a + " | " + b + " | binds " + phone.binds());
        assertEquals("-1 -1", results(a, b));
        int before = phone.binds();
        pump(9_000);
        assertEquals("no attempts of its own", before, phone.binds());
        Call c = product("c");
        awaitBinds(before + 1);
        answer(phone.binds() - 1);
        await(5_000, c);
        assertEquals("ok", c.result);
    }

    /** The Play Store dies under a call, and Android has not said so yet: that
     * call fails, and the new connection the app then asks for works. */
    @Test
    public void afterADeadCallANewConnectionWorks() {
        Call first = product("a");
        awaitBinds(1);
        Service old = answer(0);
        await(5_000, first);
        old.dead = true;
        Call lost = product("b");
        await(5_000, lost);
        reconnect();
        Call next = product("b");
        awaitBinds(2);
        answer(1);
        await(5_000, next);
        say("dead call: " + lost + " | next " + next + " | binds " + phone.binds());
        assertEquals("ok", next.result);
    }
}
