# PREMKORI — Android APK Build Kit

Note: This cloud web workspace cannot compile a native `.apk` binary directly (Android SDK & Gradle are not installed in this container).

## 1) Quickest Way to Install on Phone Right Now (No Computer Needed)
PREMKORI is configured as an installable **PWA**:
1. Open your published PREMKORI URL in **Chrome** on Android (or **Safari** on iPhone).
2. Tap **Install App** inside the app (or Chrome menu `⋮` → **Add to Home screen / Install app**).
3. It installs on your phone like a real app with the green chat-bubble + video icon, full-screen view, and message notifications.

## 2) Build a Real `.apk` File (With Android Studio)
1. Download/export this project to your PC with **Node.js 20+** and **Android Studio** installed.
2. Open `android-apk-build/capacitor.config.json` and replace `https://YOUR_DEPLOYED_PREMKORI_URL` with your published app URL (required so live WebSocket chat, calls, and media uploads connect properly).
3. Copy `android-apk-build/capacitor.config.json` to the project root.
4. Run:
   ```bash
   bash android-apk-build/build-apk.sh
   ```
5. Inside Android Studio, go to **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or run `cd android && ./gradlew assembleDebug`).
6. Your installable APK will be at:
   `android/app/build/outputs/apk/debug/app-debug.apk`
7. Transfer to your Android phone and install it (allow "Install unknown apps" once).
