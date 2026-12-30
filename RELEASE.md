# Before the version with the lock goes to Apple

Decided by the owner on 30 December 2026: three games free (Swing, Colours, Numbers), three opened by one purchase made by a parent
(Piano, Maths, Reading), with the safeguards listed at the top of `www/grownups.js`. No ads, no subscription.

1. App Store Connect > In-App Purchases: one **Non-Consumable**, product id `com.battlecrew.bananaswinglearn.allgames`, name
   "All six games", **Family Sharing on** (children often have their own Apple Account). Price: the owner decides (3.99 is an idea).
   The game shows whatever price Apple returns. The first purchase is sent for review together with the app version. It also needs
   the Paid Apps agreement, and a picture of the parents' screen for the review.
2. Category: **Kids** (the owner agreed on 30 December; before that the answer was no). Age band: to be decided.
   Outside the Kids category the App Store page may not say "for kids".
3. Store texts: say that three games are free and three open with one purchase; take out "no purchases" and "nothing to buy".
4. https://homedesignerapp.com/banana-swing-learn/ : change "no ads, no purchases" and "no links out of the game", and add what is
   newly kept on the device (whether the games are open, and the one-minute pause after three wrong answers). Not before the version is ready.
5. App Privacy stays "no data collected": StoreKit talks to Apple only, and nothing comes to us.
6. Review notes: where the parents' button is, that the sum changes each time, and that the locked games never show a price.
7. TestFlight on a real iPhone or iPad: buy, delete and reinstall, restore. TestFlight purchases cost nothing.
8. A native speaker reads the new Luxembourgish and French lines in `www/grownups.js`. For Spanish, Portuguese, Turkish, Indonesian and
   Vietnamese every recording was checked by speech recognition; a native speaker listening once is still worth it.
9. The App Store page (name, subtitle, description, keywords, pictures) in each of the ten languages the store offers.

Upload: merge into `squid/rainbow-unicorn-ios`; a push there uploads to TestFlight.
