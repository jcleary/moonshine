// Tauri has no OS-detection API without adding the plugin-os dependency;
// the Android WebView's own user agent is a reliable, zero-dependency way
// to tell it apart from the macOS app (both report isTauri() true).
export const isAndroid = (): boolean => /android/i.test(navigator.userAgent);
