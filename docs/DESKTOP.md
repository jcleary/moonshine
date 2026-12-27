# macOS features: legacy implementation and Tauri port

The legacy app ran as a Claude desktop "artifact app" with a `desktop` API (full access, menu bar). Each feature below says what it does today and a suggested Tauri 2 approach. None of these exist on Android.

| Feature | Today | Tauri 2 |
|---|---|---|
| Window | `setOptions({titleBarStyle:'hiddenInset', dragHeight:10, width:1120, height:940, minWidth:720, minHeight:600, backgroundColor:'#fffcf1'})`; header uses CSS `app-region: drag`, links/buttons `no-drag` | `titleBarStyle: "Overlay"` + `hiddenTitle`; `data-tauri-drag-region` on the header only. A large native drag strip swallowed header clicks before, so keep it small |
| App icon | drawn on a canvas at load (`dock.setIcon`) | a real icon set in `src-tauri/icons` |
| Menu bar timer | `tray.set({title: "<client> 1:23", toolTip, menu})`: start/stop per company, open app | `TrayIconBuilder` with `set_title` (macOS); menu items call the same start/stop commands |
| Sleep stop | wall clock vs `performance.now()` gap > 60 s in a 15 s heartbeat → stop at the last heartbeat, reason "sleep" | NSWorkspace `willSleep`/`didWake` notifications in a small Rust plugin (plus the gap check as a fallback) |
| Lock / idle stop | every 15 s: `ioreg -c IOHIDSystem -r -k HIDIdleTime -d 1` (idle seconds) and `ioreg -n Root -d1 | grep -c '"CGSSessionScreenIsLocked"=Yes'`; locked → stop at now − idle, reason "lock"; idle ≥ 600 s → reason "idle" | Rust: `CGEventSourceSecondsSinceLastEventType` (or IOKit HIDIdleTime) for idle; distributed notifications `com.apple.screenIsLocked` / `com.apple.screenIsUnlocked` for lock state |
| Resume prompt | after an automatic stop, when back (idle < 30 s, unlocked): "Still working for X? Resume / Keep stopped" | same, triggered by the unlock/wake events |
| Bring to front on unlock | while locked or just woken, check every 3 s; on unlock with no timer running, `window.show()` + toast "Welcome back. Pick a company and start the clock." + focus Start; fallback `open -a "Moonshine"` if not focused | on `screenIsUnlocked`: `window.show()`, `unminimize()`, `set_focus()` |
| Only the starting device auto-stops | `sessions.device` = device id; other devices only close a session after 2 h without a heartbeat | keep |
| Open email in one Chrome tab | `osascript -` with the script below; URL and tab id passed in env `DD_URL`, `DD_TID`; returns the tab id, kept as `dd-mail-tab` | shell plugin or `std::process::Command` running `osascript`; needs the Automation permission for Chrome. Fallback: open the URL |
| Start at login | user added it to Login Items manually | `tauri-plugin-autostart` |
| Permissions | full-access + menu-bar requested on first Start click | macOS asks for Accessibility (idle) and Automation (Chrome) as needed; no special entitlement for ioreg |

## Chrome tab reuse script (legacy)

```applescript
set u to system attribute "DD_URL"
set tid to system attribute "DD_TID"
tell application "Google Chrome"
  if (count of windows) = 0 then make new window
  repeat with w in windows
    repeat with i from 1 to count of tabs of w
      if (id of tab i of w as text) = tid then
        set URL of tab i of w to u
        set active tab index of w to i
        set index of w to 1
        activate
        return tid
      end if
    end repeat
  end repeat
  set t to make new tab at end of tabs of front window with properties {URL:u}
  activate
  return (id of t as text)
end tell
```

## Android notes
- No tray, idle/lock detection, AppleScript or autostart. The timer runs and can be started/stopped; the Mac's rules still close sessions it started.
- Use the existing phone layouts: board column tabs + swipe, notes list → editor, people list → details, to-do details on a second line, tags in one swipeable row, header tabs on one row.
