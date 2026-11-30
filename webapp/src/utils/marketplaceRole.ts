import type { User } from '../api/types';

export type MarketplaceRole = 'client' | 'driver';

const KEY = 'lg.marketplace_role';

export function getAvailableMarketplaceRoles(user: User | null): MarketplaceRole[] {
  if (!user) return [];
  const roles: MarketplaceRole[] = [];
  if (user.is_client) roles.push('client');
  if (user.is_driver) roles.push('driver');
  return roles;
}

export function canSwitchMarketplaceRole(user: User | null): boolean {
  return getAvailableMarketplaceRoles(user).length > 1;
}

export function getStoredMarketplaceRole(): MarketplaceRole | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'client' || v === 'driver' ? v : null;
  } catch {
    return null;
  }
}

export function setStoredMarketplaceRole(role: MarketplaceRole) {
  try {
    localStorage.setItem(KEY, role);
  } catch {
    /* ignore */
  }
}

export function resolveMarketplaceRole(user: User | null): MarketplaceRole | null {
  const available = getAvailableMarketplaceRoles(user);
  if (available.length === 0) return null;
  if (available.length === 1) return available[0];
  const stored = getStoredMarketplaceRole();
  if (stored && available.includes(stored)) return stored;
  return available[0];
}
