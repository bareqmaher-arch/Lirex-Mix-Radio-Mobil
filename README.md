# Lirex Mix Radio — Android

The Android edition of **Lirex Mix Radio**, a live internet radio player wrapped in a pixel-perfect boutique guitar-pedal interface. This build runs fully on-device (no server): stations are bundled and search hits the Radio Browser API directly from the WebView.

Built with **Capacitor** (a native Android WebView shell around the web UI).

## Layout

The UI reflows into a portrait phone layout:

- **Top:** OLED-style display (station name + preset). Tap it to open the tuner search.
- **Middle:** knob grid — `balance · mid · boost` / `treble · station · bass`, with `volume` below.
- **Bottom:** four footswitches — `rec/overdub` (favorite), `play/stop`, `loop fx 1` (prev), `loop fx 2` (next).

## Project structure

```
LirexMobile/
  www/                     # the web app (HTML/CSS/JS + stations.json)
  resources/icon.png       # source app icon (600×600)
  capacitor.config.json    # Capacitor config (appId com.lirex.mixradio)
  android/                 # generated native Android project
```

## Build the APK

Requires JDK 17 and the Android SDK (platform 34, build-tools 34).

```bash
# 1. sync the web assets into the native project
npx cap copy android

# 2. build
cd android
./gradlew.bat assembleDebug          # debug APK
# or
./gradlew.bat assembleRelease        # release (unsigned)
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`

Install on a phone by copying the APK over and opening it (enable "install from unknown sources").

## Notes

- The three-band EQ / balance / boost knobs use the WebAudio graph, which works on CORS-enabled streams (the bundled stations). Search-result streams play directly (no effects) with an automatic fallback.
- Favorites are stored in the WebView's `localStorage`.

## License

© 2026 Bareq Maher. All rights reserved.
