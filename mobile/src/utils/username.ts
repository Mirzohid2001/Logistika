import type { PasswordLoginIdentifier } from '../types';
import { isValidUzPhone } from './phone';

export const normalizeUsername = (value: string): string => value.trim().toLowerCase();

export const isValidUsername = (value: string): boolean =>
  /^[a-z][a-z0-9._-]{3,23}$/.test(normalizeUsername(value));

export function parsePasswordLoginIdentifier(value: string): PasswordLoginIdentifier | null {
  const input = value.trim();
  if (isValidUsername(input)) {
    return { username: normalizeUsername(input) };
  }
  if (/^[+()\d.\s-]+$/.test(input) && isValidUzPhone(input)) {
    return input;
  }
  return null;
}
