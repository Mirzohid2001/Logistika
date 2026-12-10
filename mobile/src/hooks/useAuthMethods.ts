import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { authService } from '../services/authService';
import { AuthMethods, normalizeAuthMethods } from '../utils/authMethods';

const STORAGE_KEY = 'auth-methods-cache';
/** Re-ask the server at most this often per app session. */
const MEMORY_TTL_MS = 5 * 60 * 1000;

let memoryCache: { methods: AuthMethods; fetchedAt: number } | null = null;
let inFlight: Promise<AuthMethods | null> | null = null;

async function readStoredMethods(): Promise<AuthMethods | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw ? normalizeAuthMethods(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

async function fetchAndCache(): Promise<AuthMethods | null> {
  if (inFlight) {
    return inFlight;
  }
  inFlight = (async () => {
    try {
      const methods = await authService.getAuthMethods();
      memoryCache = { methods, fetchedAt: Date.now() };
      void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(methods)).catch(() => undefined);
      return methods;
    } catch {
      return null;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/**
 * Sign-in methods offered by the backend. Returns the last known value right away
 * (memory, then AsyncStorage) and refreshes it from the server; `null` until anything
 * is known, so callers can fall back to DEFAULT_AUTH_METHODS.
 */
export function useAuthMethods(): AuthMethods | null {
  const [methods, setMethods] = useState<AuthMethods | null>(memoryCache?.methods ?? null);

  useEffect(() => {
    let cancelled = false;
    const fresh = memoryCache && Date.now() - memoryCache.fetchedAt < MEMORY_TTL_MS;
    if (fresh) {
      return;
    }
    if (!memoryCache) {
      void readStoredMethods().then((stored) => {
        if (!cancelled && stored && !memoryCache) {
          setMethods(stored);
        }
      });
    }
    void fetchAndCache().then((next) => {
      if (!cancelled && next) {
        setMethods(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return methods;
}
