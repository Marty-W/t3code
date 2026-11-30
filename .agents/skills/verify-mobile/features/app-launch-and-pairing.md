# App launch and pairing

App launch and pairing starts `T3 Code Preview` on Android, confirms the preview build identity and cold empty state, opens **Add environment**, and pairs the app with a local T3 backend so projects and threads load.

## Sub-features

- `launch-cold` opens `com.t3tools.t3code.preview` cleanly to the Chats tab with the `NIGHTLY` badge visible.
- `pairing-open` reaches the **Add environment** form from the empty-state button, **Settings**, or the `t3code-preview://connections/new` deep link.
- `pairing-manual` enters a host address and pairing code, connects to the backend, and loads projects on the Chats tab.
- `pairing-persist` keeps the paired environment connected after force-stopping and relaunching the app.

## How to get to it (user POV)

- Tap the `T3 Code Preview` launcher icon (or launch `com.t3tools.t3code.preview` via `adb shell monkey`).
- Tap **Add environment** on the `No environments connected` empty state.
- Tap the **Settings** bottom tab, open **Environments**, and tap **Add environment**.
- Open the deep link `t3code-preview://connections/new`.

## Driving it with adb

Preconditions:

- Doctor passes on `emulator-5554` with `com.t3tools.t3code.preview` installed.
- For `pairing-manual` and `pairing-persist`, an isolated local T3 backend is running on host port `<server-port>` and has a freshly minted pairing code from `T3CODE_PORT=<server-port> node apps/server/src/bin.ts auth pairing create --base-dir <base-dir> --base-url http://10.0.2.2:<server-port> --ttl 15m --label "verify-mobile"`.

- **Launch app.** Start `T3 Code Preview`. Run `adb -s emulator-5554 shell monkey -p com.t3tools.t3code.preview -c android.intent.category.LAUNCHER 1`. `adb -s emulator-5554 shell pidof com.t3tools.t3code.preview` prints a PID and `dumpsys window displays` focuses `com.t3tools.t3code.preview.MainActivity`.
- **Inspect home state.** Dump the UI hierarchy and capture a screenshot. Run `adb -s emulator-5554 shell uiautomator dump /sdcard/window_dump.xml` and `adb -s emulator-5554 exec-out screencap -p > /tmp/t3code-mobile-verify/launch-home.png`. An unpaired build shows `NIGHTLY`, `No environments connected`, `Add environment`, and bottom tabs `Chats`, `Pulls`, `Usage`, and `Settings`.
- **Open Add environment.** Tap the node with `content-desc="Add environment"` (or open `adb -s emulator-5554 shell am start -a android.intent.action.VIEW -d "t3code-preview://connections/new" com.t3tools.t3code.preview`). The **Add environment** screen opens with the QR scan card (`content-desc="Scan QR code"`) and the `Or enter it` form containing **Address** (`content-desc="Address"`) and **Code** (`content-desc="Code"`).
- **Enter host and code.** Resolve the center of `content-desc="Address"`, tap it, and run `adb -s emulator-5554 shell input text "10.0.2.2:<server-port>"`. Resolve the center of `content-desc="Code"`, tap it, and run `adb -s emulator-5554 shell input text "<pairing-code>"`. Both fields populate and the header checkmark button (`content-desc="Add environment"`) becomes enabled.
- **Submit pairing.** Tap the header checkmark button (`content-desc="Add environment"`). The button switches briefly to `Connecting`, then returns to **Home** and shows the backend's projects and threads instead of `No environments connected`.
- **Confirm persistence.** Force-stop and relaunch the app with `adb -s emulator-5554 shell am force-stop com.t3tools.t3code.preview` followed by `adb -s emulator-5554 shell monkey -p com.t3tools.t3code.preview -c android.intent.category.LAUNCHER 1`. The saved environment reconnects and displays the same projects without re-entering credentials.
- **Proof.** Save `/tmp/t3code-mobile-verify/pairing-form.png`, `/tmp/t3code-mobile-verify/pairing-connected.png`, and `/tmp/t3code-mobile-verify/pairing-connected.xml`. Both screenshots show the Preview app and the connected workspace state.

## Gotchas

- Standalone release APKs ignore `pairingUrl` and `autoConnect=1` query parameters unless the JS bundle was compiled with `EXPO_PUBLIC_T3_BEHAVIOR_PROBE=1`. Do not rely on `t3code-preview://connections/new?pairingUrl=...&autoConnect=1` to auto-pair a standard `assembleRelease` build.
- Pasting a full pairing URL into **Address** automatically splits the host and code into both fields, which is faster than filling both inputs separately when using `input text`.
- `127.0.0.1` inside the Android emulator points to the emulator itself, not the Linux host. Always use `10.0.2.2:<server-port>` for a host-local backend.
- Pressing `Enter` or **Go** on the **Code** field submits the form only when **Address** is non-empty.
