# App Store listing — HomeDesigner for iPhone (v1)

Everything App Store Connect asks for, ready to paste. v1 has no sign-in and
no AI tools (see `src/lib/platform.ts`), so this text leaves both out.
Apple's limits are in brackets.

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

Got a floor plan? Import it as a PDF, photo or DXF and see your home in 3D. No plan yet? Draw one with your finger.

HomeDesigner is a floor plan creator, room planner and 3D home design app. Plan a renovation, test a furniture layout before you buy, design a kitchen or sketch your dream house. No account and no experience needed.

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

SAVE AND SHARE
• Export plans as images and share them
• Works offline: designs are saved on your iPhone

HOMEDESIGNER PRO
A one-time purchase, or a monthly or yearly subscription:
• Several floors and basements
• The complete furniture catalog
• Watermark-free photos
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

Prices: pick the tier nearest the Google Play price in each country. Each
product needs a review screenshot of the Pro screen (any iPhone capture from
TestFlight) and these review notes.

Each purchase gets attached to the 1.0 version on its version page
("In-App Purchases and Subscriptions"), or Apple reviews the app without them.

## App Privacy (the "nutrition label")

Data collection: **Yes**. For each type below: *not linked to the user, not
used for tracking*.

- **Usage Data → Product Interaction**: Analytics. (Anonymous first-session
  events: template chosen, 3D opened, Pro screen shown…)
- **Identifiers → Device ID**: Analytics. (A random id the app makes on first
  open; not the advertising id. No tracking, so no ATT prompt.)
- **Purchases → Purchase History**: App Functionality. (Our server checks App
  Store purchases with Apple to unlock Pro.)

This matches `ios/App/App/PrivacyInfo.xcprivacy`.

## App Review information

- **Sign-in required**: No (there is no sign-in in this version)
- **Contact**: the Boss's name, phone and email (filled in by him)
- **Notes**:

HomeDesigner is a floor plan and 3D home design app. No account is needed.

To try it: on the Home tab tap "Start a new project" and pick a sample home, or open the Templates tab. The plan opens in the 2D editor; tap "3D" to see it in 3D and walk through it.

Pro (the crown "Pro" button in the editor toolbar, or any locked feature such as adding a second floor) offers a one-time lifetime purchase and monthly or yearly subscriptions, all through Apple In-App Purchase. "Restore purchases" is on the same screen. There are no other ways to pay inside the app.

Photo library and camera access are only used when the user imports a floor plan picture.

## Screenshots

Required: 6.9" iPhone (1320 × 2868 or 1290 × 2796). Per the 8 Dec rule they
must be real captures from the iPhone build (TestFlight or the simulator), not
the Android ones in `store/listing/`.
