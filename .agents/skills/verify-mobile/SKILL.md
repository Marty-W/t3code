---
name: verify-mobile
description: Build, install, and verify the standalone T3 Code Preview Android APK (com.t3tools.t3code.preview) on the local iat255-api35 emulator over adb. Use for Android mobile UI verification when T3's device_* tools are disabled or when testing a standalone Preview APK instead of the Metro dev client.
---

# Verify T3 Code Preview on Android

Drive the standalone `T3 Code Preview` Android APK (`com.t3tools.t3code.preview`, deep link scheme `t3code-preview`) on the local `iat255-api35` emulator over `adb`. Read [`features/README.md`](./features/README.md) before driving a screen, then follow the matching feature file.

This skill complements [`.agents/skills/test-t3-mobile/SKILL.md`](../test-t3-mobile/SKILL.md). Use `test-t3-mobile` when T3's `device_*` tools and the Metro dev client (`com.t3tools.t3code.dev`) are active. Use `verify-mobile` when `device_*` is unavailable or when you need to verify a standalone `T3 Code Preview` release APK.

## Host environment

Export these variables in every shell that builds, installs, or drives the app:

```bash
export JAVA_HOME="/home/martin/.local/share/mise/installs/java/temurin-21.0.12+101.0.LTS"
export ANDROID_HOME="/home/martin/Android/Sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/platform-tools:$HOME/.local/share/mise/installs/pnpm/12.14.0/bin:$PATH"
```

The primary checkout lives at `/home/martin/code/personal/t3code`. When verifying a branch worktree, run build commands from that worktree's `apps/mobile` directory instead.

## Launch

### 1. Prebuild Android native files when native code or config changed

Skip this step when only JS, TypeScript, or styling files changed and `apps/mobile/android` is already generated for `APP_VARIANT=preview`. Run from `apps/mobile`:

```bash
cd /home/martin/code/personal/t3code/apps/mobile
APP_VARIANT=preview EXPO_NO_GIT_STATUS=1 \
	mise exec pnpm@12.14.0 -- pnpm exec expo prebuild --clean --platform android --no-install
```

### 2. Build the standalone Preview APK

Build the `x86_64` APK for the local `iat255-api35` emulator from `apps/mobile/android`:

```bash
cd /home/martin/code/personal/t3code/apps/mobile/android
./gradlew :app:assembleRelease \
	-PreactNativeArchitectures=x86_64 \
	-x lintVitalAnalyzeRelease \
	-x lintVitalRelease \
	--console=plain
```

Pass `-PreactNativeArchitectures=arm64-v8a` instead of `x86_64` when building for a physical ARM64 Android phone.

Gradle writes the APK to `apps/mobile/android/app/build/outputs/apk/release/app-release.apk` with package ID `com.t3tools.t3code.preview`.

### 3. Boot or reuse the emulator

Check whether `emulator-5554` is already online before starting another instance:

```bash
adb devices -l
```

If no `emulator-5554` device appears, boot the `iat255-api35` AVD headless and record its PID so cleanup stops only what you started:

```bash
mkdir -p /tmp/t3code-mobile-verify
"$ANDROID_HOME/emulator/emulator" \
	-avd iat255-api35 \
	-no-window \
	-no-audio \
	-no-boot-anim \
	-gpu swiftshader_indirect \
	>/tmp/t3code-mobile-verify/emulator.log 2>&1 &
EMULATOR_PID=$!
echo "$EMULATOR_PID" > /tmp/t3code-mobile-verify/emulator.pid
adb wait-for-device
until [ "$(adb -s emulator-5554 shell getprop sys.boot_completed | tr -d '\r')" = "1" ]; do
	sleep 2
done
```

### 4. Install and launch the Preview APK

Install the APK onto `emulator-5554` and launch its main activity:

```bash
adb -s emulator-5554 install -r \
	/home/martin/code/personal/t3code/apps/mobile/android/app/build/outputs/apk/release/app-release.apk
adb -s emulator-5554 shell monkey -p com.t3tools.t3code.preview -c android.intent.category.LAUNCHER 1
```

Ready means all three checks pass:

1. `adb -s emulator-5554 shell pidof com.t3tools.t3code.preview` prints a PID.
2. `adb -s emulator-5554 shell dumpsys window displays | grep mCurrentFocus` shows `com.t3tools.t3code.preview/com.t3tools.t3code.preview.MainActivity`.
3. `adb -s emulator-5554 shell uiautomator dump /sdcard/window_dump.xml` succeeds and contains `resource-id="adaptive-workspace-layout"` or visible app copy such as `NIGHTLY`, `Chats`, and `Settings`.

### Isolation

One `iat255-api35` emulator holds one app data directory for `com.t3tools.t3code.preview`. Do not drive the same emulator from two concurrent runs. If a test requires an unpaired cold start and no other run owns the device, clear only the Preview package data with `adb -s emulator-5554 shell pm clear com.t3tools.t3code.preview`.

When pairing against a local T3 backend running on the host, connect to `10.0.2.2:<port>` from the emulator so Android routes traffic to the host loopback interface. Run the local backend with an isolated state directory rather than `~/.t3/userdata`.

## Doctor

Run this read-only check before driving any flow or whenever the emulator looks stuck:

```bash
export ANDROID_HOME="/home/martin/Android/Sdk"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
mkdir -p /tmp/t3code-mobile-verify

echo "== devices =="
adb devices -l

echo "== package =="
adb -s emulator-5554 shell pm list packages com.t3tools.t3code.preview

echo "== pid =="
adb -s emulator-5554 shell pidof com.t3tools.t3code.preview

echo "== focus =="
adb -s emulator-5554 shell dumpsys window displays | grep -E "mCurrentFocus|mFocusedApp"

echo "== screenshot =="
adb -s emulator-5554 exec-out screencap -p > /tmp/t3code-mobile-verify/doctor-check.png
ls -lh /tmp/t3code-mobile-verify/doctor-check.png
```

A healthy target reports `emulator-5554 device`, `package:com.t3tools.t3code.preview`, a numeric PID, `com.t3tools.t3code.preview.MainActivity` in `mCurrentFocus`, and a non-empty PNG at `/tmp/t3code-mobile-verify/doctor-check.png`. If `pidof` is empty, launch the app with `adb -s emulator-5554 shell monkey -p com.t3tools.t3code.preview -c android.intent.category.LAUNCHER 1` and rerun Doctor.

## Drive

Drive the UI through `adb -s emulator-5554` using `uiautomator dump` to resolve live element bounds by `content-desc`, `text`, or `resource-id` before tapping. Prefer accessible labels over hardcoded coordinates.

### Resolve an element's center from the live UI tree

Dump the hierarchy and query matching nodes:

```bash
adb -s emulator-5554 shell uiautomator dump /sdcard/window_dump.xml >/dev/null
adb -s emulator-5554 shell cat /sdcard/window_dump.xml | python3 -c '
import re, sys, xml.etree.ElementTree as ET
root = ET.fromstring(sys.stdin.read())
for n in root.iter("node"):
	t, d, r, b = (n.attrib.get(k, "") for k in ("text", "content-desc", "resource-id", "bounds"))
	if t or d or r:
		m = re.findall(r"\d+", b)
		cx = (int(m[0]) + int(m[2])) // 2
		cy = (int(m[1]) + int(m[3])) // 2
		print(f"center=({cx},{cy}) text={t!r} desc={d!r} id={r!r} bounds={b}")
'
```

### Common input commands

- Tap an element center resolved from `window_dump.xml`:
  ```bash
  adb -s emulator-5554 shell input tap <x> <y>
  ```
- Long-press an element (zero-distance swipe lasting 700 ms):
  ```bash
  adb -s emulator-5554 shell input swipe <x> <y> <x> <y> 700
  ```
- Scroll vertically:
  ```bash
  adb -s emulator-5554 shell input swipe 540 1800 540 700 300
  ```
- Type ASCII text into a focused input (escape spaces as `%s`):
  ```bash
  adb -s emulator-5554 shell input text "10.0.2.2:3773"
  ```
- Press Android Back:
  ```bash
  adb -s emulator-5554 shell input keyevent KEYCODE_BACK
  ```
- Open a `t3code-preview://` deep link:
  ```bash
  adb -s emulator-5554 shell am start -a android.intent.action.VIEW \
    -d "t3code-preview://connections/new" \
    com.t3tools.t3code.preview
  ```

Canvas-rendered views such as `resource-id="source-native-code-view"` and `resource-id="review-native-diff-view"` draw code and diff rows directly on an Android Canvas. Their outer bounds appear in `window_dump.xml`, while individual lines do not expose child nodes. Resolve the view's `bounds` first, then tap or long-press at a line offset inside those bounds and confirm the result from the next UI dump and screenshot.

## Evidence

Save all proof artifacts under `/tmp/t3code-mobile-verify/` with descriptive step names:

```bash
mkdir -p /tmp/t3code-mobile-verify
adb -s emulator-5554 exec-out screencap -p > /tmp/t3code-mobile-verify/<feature>-<step>.png
adb -s emulator-5554 shell uiautomator dump /sdcard/window_dump.xml >/dev/null
adb -s emulator-5554 shell cat /sdcard/window_dump.xml > /tmp/t3code-mobile-verify/<feature>-<step>.xml
adb -s emulator-5554 logcat -d -t 200 > /tmp/t3code-mobile-verify/<feature>-logcat.txt
```

Proof standards:

1. Drive the real user path from the app UI, not internal state setters or test-only hooks.
2. Capture both the action state and the resulting state so the transition is provable.
3. Inspect the saved PNGs directly before declaring a UI check green.
4. Verify side effects alongside visible UI state, such as a saved environment surviving relaunch or a review comment appearing in the thread composer draft.
5. Never weaken a journey to pass. When a required screen control or fixture is missing, record the failure and the unmet precondition.

## Cleanup

Never kill processes by name (`pkill -f`, `killall`, or similar). Never stop an emulator that was already running before your task started.

1. Remove scratch files placed on the emulator filesystem:
   ```bash
   adb -s emulator-5554 shell rm -f /sdcard/window_dump.xml
   ```
2. If you want to stop the app without touching the emulator:
   ```bash
   adb -s emulator-5554 shell am force-stop com.t3tools.t3code.preview
   ```
3. Only if this run booted the emulator and wrote `/tmp/t3code-mobile-verify/emulator.pid`:
   ```bash
   adb -s emulator-5554 emu kill
   rm -f /tmp/t3code-mobile-verify/emulator.pid
   ```
4. Preserve `/tmp/t3code-mobile-verify/` screenshots, XML dumps, and logs after cleanup. Confirm the evidence files are still present and non-empty before reporting done.

## Helpers

This skill uses `adb` and inline `python3` XML parsing directly so it runs with no extra npm or device-hub dependencies.

When pairing the Metro dev client (`com.t3tools.t3code.dev`) through T3's `device_*` workflow instead of the standalone Preview APK, use [`.agents/skills/test-t3-mobile/scripts/pair-client.sh`](../test-t3-mobile/scripts/pair-client.sh). On standalone Preview release builds, pairing links only auto-connect when the JS bundle was built with `EXPO_PUBLIC_T3_BEHAVIOR_PROBE=1`. Standard release APKs require entering **Address** and **Code** in the **Add environment** form.
