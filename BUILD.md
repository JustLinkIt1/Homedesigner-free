# Rainbow Unicorn: iPad build for TestFlight

A Capacitor 7 wrapper around the single-page game in `www/index.html`
(Codex's "Rainbow Unicorn: Play & Learn", with iPad touch and audio fixes).

- Bundle id: `com.battlecrew.rainbowunicorn` (change in `capacitor.config.json`
  and the Xcode target if the team wants another)
- Display name: Rainbow Unicorn, version 1.0 (1)
- iOS 15+ (Xcode 27 supports 15.0 and up), iPhone and iPad, all orientations, full screen, status bar hidden
- Swift Package Manager (no CocoaPods)
- `ITSAppUsesNonExemptEncryption = NO`, so TestFlight asks no export question
- Audio session is `.playback`, so sound plays with the silent switch on
- Icon: `icon-1024.png`, already in `AppIcon.appiconset`

## Needs

- macOS with Xcode 16 or later and Node 20 or later
- An Apple Developer team that can sign, and an App Store Connect app record
  for the bundle id above (TestFlight: internal testing)

## Build and upload

```sh
npm ci
npx cap sync ios

xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release \
  -destination 'generic/platform=iOS' -archivePath build/App.xcarchive \
  -allowProvisioningUpdates DEVELOPMENT_TEAM=<TEAM_ID> \
  MARKETING_VERSION=1.0 CURRENT_PROJECT_VERSION=1 archive

xcodebuild -exportArchive -archivePath build/App.xcarchive \
  -exportOptionsPlist ExportOptions.plist -exportPath build \
  -allowProvisioningUpdates
```

`ExportOptions.plist` uses `destination: upload`, so the export step sends the
build straight to App Store Connect. For a non-interactive Mac, add the App
Store Connect API key flags to both commands:
`-authenticationKeyPath <AuthKey.p8> -authenticationKeyID <KEY_ID> -authenticationKeyIssuerID <ISSUER_ID>`.

For each later upload, raise `CURRENT_PROJECT_VERSION`.

## Checked before handover (Windows, browser touch emulation)

Fly, Piano, Colours, Numbers, Maths and Reading all respond to touch with no
script errors. Spoken numbers now play through Web Audio, so they also play
when the unicorn eats a candy and not only on a tap. Not yet run on a real iPad
or in Xcode.
