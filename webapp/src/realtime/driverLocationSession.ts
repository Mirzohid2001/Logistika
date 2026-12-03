/**
 * Global driver GPS uploader for the Mini App.
 *
 * Survives OrderDetail unmount / tab switches. While Telegram/WebView is alive
 * (including briefly hidden), keeps posting fixes. When the OS kills the
 * process, JS cannot run — we persist intent + offline queue so tracking
 * auto-resumes the moment the Mini App is opened again.
 */
import { Orders } from '../api/endpoints';
import { apiBaseUrl, getAccessToken } from '../api/client';
import { apiLang } from '../i18n';
import { maybeHandoffNativeOnBackground, resetNativeHandoffMemory } from '../nativeApp';
import {
  enableClosingConfirmation,
  disableClosingConfirmation,
  disableVerticalSwipes,
  enableVerticalSwipes,
  requestTelegramLocation,
} from '../telegram';

export const LOCATION_UPLOAD_MS = 3_000;
export const LOCATION_BACKGROUND_MS = 10_000;
const QUEUE_KEY = 'lg.driver.loc.queue';
const SESSION_KEY = 'lg.driver.loc.session';
const QUEUE_MAX = 40;

export type DriverAppState = 'foreground' | 'background';

export interface DriverLocationSnapshot {
  orderId: number | null;
  sharing: boolean;
  lastSentAt: number | null;
  appState: DriverAppState;
  /** True when the page is frozen/hidden and we have not sent recently. */
  atRisk: boolean;
}

type Coords = {
  latitude: number;
  longitude: number;
  speed: number | null;
  heading: number | null;
};

type QueuedFix = {
  orderId: number;
  latitude: number;
  longitude: number;
  speed_mps?: number;
  heading?: number;
  app_state: DriverAppState;
  queued_at: number;
};

type Listener = (snap: DriverLocationSnapshot) => void;

let activeOrderId: number | null = null;
let lastSentAt: number | null = null;
let lastUploadAt = 0;
let inflight = false;
let watchId: number | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let wakeLock: WakeLockSentinel | null = null;
let stopKeepAliveTone: (() => void) | null = null;
let lastCoords: Coords | null = null;
let started = false;
const listeners = new Set<Listener>();

function visible(): boolean {
  return typeof document === 'undefined' || document.visibilityState === 'visible';
}

function appState(): DriverAppState {
  return visible() ? 'foreground' : 'background';
}

function snapshot(): DriverLocationSnapshot {
  const riskWindow = LOCATION_BACKGROUND_MS * 2;
  return {
    orderId: activeOrderId,
    sharing: activeOrderId != null,
    lastSentAt,
    appState: appState(),
    atRisk:
      activeOrderId != null &&
      (!visible() || document.visibilityState === 'hidden') &&
      (lastSentAt == null || Date.now() - lastSentAt > riskWindow),
  };
}

function emit() {
  const snap = snapshot();
  listeners.forEach((l) => l(snap));
}

function persistSession(orderId: number | null) {
  try {
    if (orderId == null) localStorage.removeItem(SESSION_KEY);
    else localStorage.setItem(SESSION_KEY, JSON.stringify({ orderId }));
  } catch {
    /* ignore */
  }
}

export function readPersistedSessionOrderId(): number | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { orderId?: unknown };
    return typeof parsed.orderId === 'number' ? parsed.orderId : null;
  } catch {
    return null;
  }
}

function readQueue(): QueuedFix[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as QueuedFix[];
    return Array.isArray(parsed) ? parsed.slice(-QUEUE_MAX) : [];
  } catch {
    return [];
  }
}

function writeQueue(items: QueuedFix[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(-QUEUE_MAX)));
  } catch {
    /* ignore */
  }
}

function enqueue(fix: QueuedFix) {
  const q = readQueue().filter(
    (item) => !(item.orderId === fix.orderId && Math.abs(item.queued_at - fix.queued_at) < 2_000),
  );
  q.push(fix);
  writeQueue(q);
}

async function flushQueue() {
  const q = readQueue();
  if (!q.length) return;
  const remain: QueuedFix[] = [];
  for (const item of q) {
    try {
      await Orders.updateLocation(item.orderId, item.latitude, item.longitude, {
        app_state: item.app_state,
        ...(item.speed_mps != null ? { speed_mps: item.speed_mps } : {}),
        ...(item.heading != null ? { heading: item.heading } : {}),
      });
      lastSentAt = Date.now();
      lastUploadAt = lastSentAt;
    } catch {
      remain.push(item);
    }
  }
  writeQueue(remain);
  emit();
}

function queueFromCoords(orderId: number, coords: Coords, state: DriverAppState) {
  enqueue({
    orderId,
    latitude: coords.latitude,
    longitude: coords.longitude,
    app_state: state,
    queued_at: Date.now(),
    ...(coords.speed != null && coords.speed >= 0 ? { speed_mps: coords.speed } : {}),
    ...(coords.heading != null && coords.heading >= 0 ? { heading: coords.heading } : {}),
  });
}

/** Best-effort last flush. Returns true only when the request was accepted. */
async function postKeepalive(
  orderId: number,
  coords: Coords,
  state: DriverAppState,
): Promise<boolean> {
  const token = getAccessToken();
  if (!token) {
    queueFromCoords(orderId, coords, state);
    return false;
  }
  const body = JSON.stringify({
    lat: coords.latitude.toFixed(6),
    lng: coords.longitude.toFixed(6),
    app_state: state,
    ...(coords.speed != null && coords.speed >= 0 ? { speed_mps: coords.speed } : {}),
    ...(coords.heading != null && coords.heading >= 0 ? { heading: coords.heading } : {}),
  });
  try {
    const res = await fetch(`${apiBaseUrl()}/api/orders/${orderId}/update-location/`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'Accept-Language': apiLang,
      },
      body,
      keepalive: true,
    });
    if (!res.ok) {
      queueFromCoords(orderId, coords, state);
      return false;
    }
    return true;
  } catch {
    queueFromCoords(orderId, coords, state);
    return false;
  }
}

async function resolveCoords(preferred?: Coords | null): Promise<Coords | null> {
  if (preferred) return preferred;

  const tgLoc = await requestTelegramLocation();
  if (tgLoc) {
    return {
      latitude: tgLoc.latitude,
      longitude: tgLoc.longitude,
      speed: tgLoc.speed,
      heading: tgLoc.course,
    };
  }

  if (!navigator.geolocation) return lastCoords;
  try {
    const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        maximumAge: 5_000,
        timeout: 12_000,
      });
    });
    return {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      speed: pos.coords.speed,
      heading: pos.coords.heading,
    };
  } catch {
    return lastCoords;
  }
}

async function upload(coords?: Coords | null, force = false) {
  const orderId = activeOrderId;
  if (orderId == null) return;
  const state = appState();
  const minGap = state === 'background' ? LOCATION_BACKGROUND_MS : LOCATION_UPLOAD_MS;
  const now = Date.now();
  if (!force && now - lastUploadAt < minGap) return;
  if (inflight) return;
  inflight = true;
  try {
    const pos = await resolveCoords(coords);
    if (!pos) return;
    // Session may have been stopped/switched while awaiting GPS.
    if (activeOrderId !== orderId) return;
    lastCoords = pos;
    try {
      await Orders.updateLocation(orderId, pos.latitude, pos.longitude, {
        app_state: state,
        ...(pos.speed != null && pos.speed >= 0 ? { speed_mps: pos.speed } : {}),
        ...(pos.heading != null && pos.heading >= 0 ? { heading: pos.heading } : {}),
      });
      if (activeOrderId !== orderId) return;
      lastUploadAt = Date.now();
      lastSentAt = lastUploadAt;
      emit();
    } catch {
      if (activeOrderId !== orderId) return;
      queueFromCoords(orderId, pos, state);
    }
  } finally {
    inflight = false;
  }
}

async function releaseWake() {
  try {
    await wakeLock?.release();
  } catch {
    /* ignore */
  }
  wakeLock = null;
}

async function requestWake() {
  if (!('wakeLock' in navigator) || !visible()) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
    });
  } catch {
    /* unsupported / denied */
  }
}

/** Near-silent tone helps some WebViews delay aggressive freeze while trip is active. */
function startKeepAliveTone() {
  stopKeepAliveTone?.();
  stopKeepAliveTone = null;
  try {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.00001;
    osc.frequency.value = 20;
    osc.connect(gain);
    gain.connect(ctx.destination);
    void ctx.resume();
    osc.start();
    stopKeepAliveTone = () => {
      try {
        osc.stop();
        void ctx.close();
      } catch {
        /* ignore */
      }
      stopKeepAliveTone = null;
    };
  } catch {
    /* ignore */
  }
}

function clearTimer() {
  if (timer) clearInterval(timer);
  timer = null;
}

function armTimer() {
  clearTimer();
  const ms = visible() ? LOCATION_UPLOAD_MS : LOCATION_BACKGROUND_MS;
  timer = setInterval(() => {
    void upload(undefined, false);
  }, ms);
}

function onVisibility() {
  if (visible()) {
    void requestWake();
    startKeepAliveTone();
    void flushQueue();
    void upload(undefined, true);
  } else {
    void releaseWake();
    stopKeepAliveTone?.();
    stopKeepAliveTone = null;
    // True background GPS only works in the native app — hand off once per trip.
    if (activeOrderId != null) {
      maybeHandoffNativeOnBackground(activeOrderId);
    }
    // Flush last known fix before the WebView may be suspended/killed.
    if (activeOrderId != null && lastCoords) {
      const orderId = activeOrderId;
      const coords = lastCoords;
      void postKeepalive(orderId, coords, 'background').then((ok) => {
        if (!ok || activeOrderId !== orderId) {
          emit();
          return;
        }
        lastSentAt = Date.now();
        lastUploadAt = lastSentAt;
        emit();
      });
    } else {
      void upload(undefined, true);
    }
  }
  armTimer();
  emit();
}

function onPageHide() {
  if (activeOrderId == null || !lastCoords) return;
  void postKeepalive(activeOrderId, lastCoords, 'background');
}

function onFreeze() {
  if (activeOrderId == null || !lastCoords) return;
  void postKeepalive(activeOrderId, lastCoords, 'background');
  emit();
}

function onResume() {
  void flushQueue();
  void upload(undefined, true);
  armTimer();
  void requestWake();
  startKeepAliveTone();
  emit();
}

function bindLifecycle() {
  if (started) return;
  started = true;
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);
  document.addEventListener('freeze', onFreeze);
  document.addEventListener('resume', onResume);
}

function unbindLifecycle() {
  if (!started) return;
  started = false;
  document.removeEventListener('visibilitychange', onVisibility);
  window.removeEventListener('pagehide', onPageHide);
  document.removeEventListener('freeze', onFreeze);
  document.removeEventListener('resume', onResume);
}

function startWatch() {
  if (!navigator.geolocation || watchId != null) return;
  watchId = navigator.geolocation.watchPosition(
    (pos) => {
      lastCoords = {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        speed: pos.coords.speed,
        heading: pos.coords.heading,
      };
      // Keep posting while hidden when the OS still delivers fixes.
      void upload(lastCoords, false);
    },
    () => undefined,
    { enableHighAccuracy: true, maximumAge: 2_000, timeout: 15_000 },
  );
}

function stopWatch() {
  if (watchId != null) {
    navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }
}

export function subscribeDriverLocationSession(listener: Listener): () => void {
  listeners.add(listener);
  listener(snapshot());
  return () => listeners.delete(listener);
}

export function getDriverLocationSnapshot(): DriverLocationSnapshot {
  return snapshot();
}

export function startDriverLocationSession(orderId: number) {
  if (!Number.isFinite(orderId) || orderId <= 0) return;
  if (activeOrderId === orderId && timer) {
    persistSession(orderId);
    return;
  }
  stopDriverLocationSession();
  activeOrderId = orderId;
  lastSentAt = null;
  lastUploadAt = 0;
  lastCoords = null;
  resetNativeHandoffMemory(orderId);
  persistSession(orderId);
  bindLifecycle();
  enableClosingConfirmation();
  disableVerticalSwipes();
  startWatch();
  armTimer();
  void requestWake();
  startKeepAliveTone();
  void flushQueue();
  void upload(undefined, true);
  emit();
}

export function stopDriverLocationSession(orderId?: number) {
  if (orderId != null && activeOrderId != null && orderId !== activeOrderId) return;
  clearTimer();
  stopWatch();
  unbindLifecycle();
  void releaseWake();
  stopKeepAliveTone?.();
  stopKeepAliveTone = null;
  disableClosingConfirmation();
  enableVerticalSwipes();
  activeOrderId = null;
  lastSentAt = null;
  lastUploadAt = 0;
  lastCoords = null;
  persistSession(null);
  emit();
}

function isMovingStatus(code: string | undefined | null): boolean {
  return code === 'in_progress' || code === 'in_transit';
}

/** After login / Mini App reopen: resume GPS for an in-progress driver order. */
export async function resumeDriverLocationSessions(): Promise<number | null> {
  await flushQueue();
  const persisted = readPersistedSessionOrderId();

  try {
    const page = await Orders.list('active');
    const moving = page.results.filter((o) => isMovingStatus(o.status?.code));
    const preferred = persisted != null ? moving.find((o) => o.id === persisted) : undefined;
    const chosen = preferred ?? moving[0];
    if (chosen) {
      startDriverLocationSession(chosen.id);
      return chosen.id;
    }
  } catch {
    /* network — try persisted id below */
  }

  if (!persisted) return null;
  try {
    const order = await Orders.get(persisted);
    if (isMovingStatus(order.status?.code)) {
      startDriverLocationSession(persisted);
      return persisted;
    }
  } catch {
    /* drop stale intent */
  }
  persistSession(null);
  return null;
}
