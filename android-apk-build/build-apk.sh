#!/usr/bin/env bash
set -euo pipefail

echo "Building PREMKORI web bundle..."
npm run build

echo "Installing Capacitor Android packages..."
npm install @capacitor/core @capacitor/cli @capacitor/android

if [ ! -d "android" ]; then
  npx cap add android
fi

npx cap sync android
echo "Opening Android Studio project (Build -> Build Bundle(s) / APK(s) -> Build APK(s))..."
echo "Or run: cd android && ./gradlew assembleDebug"
