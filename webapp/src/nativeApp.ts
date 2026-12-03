/**
 * Handoff to the native Logivo/Logistika app for true background GPS.
 * Mini App WebViews cannot upload location after the OS kills the process —
 * only the native app (foreground service / Always permission) can.
 */
import { openExternal } from './telegram';

const SCHEME = ((import.meta.env.VITE_NATIVE_APP_SCHEME as string | undefined) || 'logistika').replace(
  /:\/\/*$/,
  '',
);
const ANDROID_PACKAGE =
  (import.meta.env.VITE_ANDROID_PACKAGE as string | undefined) || 'com.logistikatemp';
const ANDROID_STORE =
  (import.meta.env.VITE_ANDROID_STORE_URL as string | undefined) ||
  `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
const IOS_STORE = (import.meta.env.VITE_IOS_STORE_URL as string | undefined) || '';

export function nativeDriverOrderUrl(orderId: number): string {
  return `${SCHEME}://main/driver/orders/${orderId}`;
}

function isAndroid(): boolean {
  return /Android/i.test(navigator.userAgent || '');
}

function isIOS(): boolean {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
}

function clickNavigate(url: string) {
  try {
    const a = document.createElement('a');
    a.href = url;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } catch {
    try {
      window.location.href = url;
    } catch {
      /* ignore */
    }
  }
}

/**
 * Open the native driver order screen. Falls back to the store if the app
 * does not open within a short window (page still visible).
 */
export function openNativeDriverOrder(orderId: number): void {
  if (!Number.isFinite(orderId) || orderId <= 0) return;
  const deep = nativeDriverOrderUrl(orderId);
  clickNavigate(deep);

  if (isAndroid()) {
    // Chrome/WebView intent URL opens the app or Play Store listing.
    window.setTimeout(() => {
      if (document.visibilityState !== 'visible') return;
      clickNavigate(
        `intent://main/driver/orders/${orderId}#Intent;scheme=${encodeURIComponent(SCHEME)};package=${encodeURIComponent(ANDROID_PACKAGE)};S.browser_fallback_url=${encodeURIComponent(ANDROID_STORE)};end`,
      );
    }, 400);
  }

  window.setTimeout(() => {
    if (document.visibilityState !== 'visible') return;
    if (isIOS() && IOS_STORE) openExternal(IOS_STORE);
    else if (isAndroid()) openExternal(ANDROID_STORE);
  }, 1600);
}

const handoffOnce = new Set<number>();

/** One-shot auto handoff when Mini App is backgrounded mid-trip. */
export function maybeHandoffNativeOnBackground(orderId: number): void {
  if (!Number.isFinite(orderId) || orderId <= 0) return;
  if (handoffOnce.has(orderId)) return;
  handoffOnce.add(orderId);
  openNativeDriverOrder(orderId);
}

export function resetNativeHandoffMemory(orderId?: number) {
  if (orderId == null) handoffOnce.clear();
  else handoffOnce.delete(orderId);
}
