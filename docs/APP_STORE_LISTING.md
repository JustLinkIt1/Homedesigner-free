# App Store listing — HomeDesigner for iPhone (v1)

Everything App Store Connect asks for, ready to paste. Apple's limits are in
brackets.

This is the text for the full version (branch `claude/hd-ios-accounts`): sign-in
with Apple or Google, AI tools and AI point packs, the same as the Android app.
If the first submission is the smaller build on `claude/hd-ios` (no sign-in, no
AI), leave out the AI TOOLS block, the "Sign in" line, the six point packs and
the linked-data privacy answers, and use the notes marked "smaller build".

## App information

- **Name** [30]: Home Designer: Floor Plans 3D
  (if Apple says the name is taken: "HomeDesigner: Floor Plans 3D")
- **Subtitle** [30]: Draw, furnish, walk through 3D
- **Bundle ID**: com.homedesignerapp.app (com.homedesigner.app was taken by another developer; the Android package name stays com.homedesigner.app)
- **SKU**: homedesigner-ios
- **Primary category**: Lifestyle. **Secondary**: Productivity
- **Age rating**: answer "None" to every question → 4+
- **Content rights**: no third-party content that needs rights
- **Privacy policy URL**: https://homedesignerapp.com/privacy
- **Support URL**: https://homedesignerapp.com/
- **Marketing URL**: https://homedesignerapp.com/
- **Copyright**: 2026 HomeDesigner

## Version 1.0 page

**Promotional text** [170]:
Import a floor plan as a PDF or photo and see it in 3D in minutes. Furnish every room, plan the kitchen and walk through your future home.

**Keywords** [100, comma separated, no spaces]:
floor plan,house,room planner,interior,home design,layout,kitchen,blueprint,renovation,furniture,3d

**Description** [4000]:

Got a floor plan? Import it as a PDF, photo or DXF and see your home in 3D. No plan yet? Draw one with your finger, or describe your home and let AI sketch it.

HomeDesigner is a floor plan creator, room planner and 3D home design app. Plan a renovation, test a furniture layout before you buy, design a kitchen or sketch your dream house. No account and no experience needed to start.

DRAW FLOOR PLANS TO SCALE
• Sketch walls with smart snapping and type exact lengths
• Add doors, windows and openings in many styles
• Rooms and their areas are worked out as you draw
• Import a PDF, photo or DXF plan and let auto-trace draw the walls
• Metric and imperial units

FURNISH AND DECORATE
• A large furniture catalog for living room, bedroom, bathroom, office and garden
• Resize, rotate and place every item to scale
• Floors, wall colours and materials: wood, tile, marble, granite, concrete and more

KITCHEN PLANNER
• Base, wall and tall cabinets, drawers, corner units and islands
• Built-in oven, hob, fridge, microwave, dishwasher, sink and extractor hood
• Choose the worktop, front colour and handles

SEE IT IN 3D
• Switch from the 2D plan to 3D in one tap
• Look at your home like a dollhouse or walk through it
• Realistic lighting with adjustable time of day
• Photo mode for still images

AI TOOLS
• AI floor plan: describe your home and get a plan you can edit
• AI render: turn your 3D view into a photo-like image
• AI designer review of your layout, and a narrated voice tour (Pro)
AI tools need a free account and use points. A new account starts with free points; more can be bought in the app.

SAVE AND SHARE
• Export plans as images and share them
• Works offline: designs are saved on your iPhone
• Sign in with Apple or Google to sync projects across devices
• No account needed to start

HOMEDESIGNER PRO
A one-time purchase, or a monthly or yearly subscription:
• Several floors and basements
• The complete furniture catalog
• Watermark-free renders and photos
• PDF plan export for builders and permits
• Unlimited saved projects

Subscriptions renew automatically unless cancelled at least 24 hours before the end of the current period. Manage or cancel them in your Apple Account settings. Terms of use: https://www.apple.com/legal/internet-services/itunes/dev/stdeula/

Start from a furnished sample home and make it your own.

**What's new**: First iPhone release.

## In-app purchases (create before submitting; ids must match exactly)

| Product ID | Type | Reference name | Display name |
|---|---|---|---|
| pro_lifetime | Non-Consumable | Pro Lifetime | HomeDesigner Pro (lifetime) |
| pro_monthly | Auto-Renewable Subscription, group "HomeDesigner Pro" | Pro Monthly | HomeDesigner Pro (monthly) |
| pro_yearly | Auto-Renewable Subscription, group "HomeDesigner Pro" | Pro Yearly | HomeDesigner Pro (yearly) |

AI point packs, all **Consumable** (full version only):

| Product ID | Reference name | Display name | Price near |
|---|---|---|---|
| points_2000 | Points 2000 | 2,000 AI points | $1.99 |
| points_6000 | Points 6000 | 6,000 AI points | $5.99 |
| points_15000 | Points 15000 | 15,000 AI points | $14.99 |
| points_2000_pro | Points 2000 Pro | 2,000 AI points (Pro price) | $1.39 |
| points_6000_pro | Points 6000 Pro | 6,000 AI points (Pro price) | $4.19 |
| points_15000_pro | Points 15000 Pro | 15,000 AI points (Pro price) | $10.49 |

The `_pro` packs are the 30 % Pro discount; the app only offers them to Pro
members and the server refuses them for anyone else. Apple's price tiers may
not hit these exactly: pick the nearest tier at or above.

Prices: pick the tier nearest the Google Play price in each country. Each
product needs a review screenshot of the Pro screen (any iPhone capture from
TestFlight) and these review notes.

Each purchase gets attached to the 1.0 version on its version page
("In-App Purchases and Subscriptions"), or Apple reviews the app without them.

## App Privacy (the "nutrition label")

Data collection: **Yes**. Nothing is used for tracking (no ATT prompt).

Not linked to the user:
- **Usage Data → Product Interaction**: Analytics. (Anonymous first-session
  events: template chosen, 3D opened, Pro screen shown…)
- **Identifiers → Device ID**: Analytics. (A random id the app makes on first
  open; not the advertising id.)

Linked to the user, purpose App Functionality (only once someone signs in):
- **Identifiers → User ID** (the Apple or Google account identifier)
- **Contact Info → Email Address**
- **Purchases → Purchase History** (Pro and point packs, checked with Apple)
- **User Content → Other User Content** (plans synced to the cloud)
- **User Content → Photos or Videos** (the 3D view sent for an AI render)

Smaller build: only the two "not linked" rows plus Purchase History, not linked.

This matches `ios/App/App/PrivacyInfo.xcprivacy`.

## App Review information

- **Sign-in required**: No. Signing in is optional (Sign in with Apple or
  Google); the reviewer can use Sign in with Apple with any Apple Account. No
  demo account is needed: a new account gets free AI points to try the AI tools.
  (Smaller build: there is no sign-in.)
- **Contact**: the Boss's name, phone and email (filled in by him)
- **Notes**:

HomeDesigner is a floor plan and 3D home design app. No account is needed.

To try it: on the Home tab tap "Start a new project" and pick a sample home, or open the Templates tab. The plan opens in the 2D editor; tap "3D" to see it in 3D and walk through it.

Pro (the crown "Pro" button in the editor toolbar, or any locked feature such as adding a second floor) offers a one-time lifetime purchase and monthly or yearly subscriptions, all through Apple In-App Purchase. "Restore purchases" is on the same screen. There are no other ways to pay inside the app.

AI tools (the "AI" button in the editor toolbar) need a signed-in account and use points. A new account starts with free points, enough to try an AI plan. More points are sold as consumable In-App Purchases on the same screen; "Restore point purchases" is there too. Points and Pro bought on another platform are available after signing in with the same account, but the app never links to or mentions other ways to pay.

Account deletion: Settings → Account → the bin icon ("Delete account"). It deletes the account's cloud data and, for Sign in with Apple, revokes the Apple sign-in.

Photo library and camera access are only used when the user imports a floor plan picture.

## Screenshots

Required: 6.9" iPhone (1320 × 2868 or 1290 × 2796). Per the 8 Dec rule they
must be real captures from the iPhone build (TestFlight or the simulator), not
the Android ones in `store/listing/`.
