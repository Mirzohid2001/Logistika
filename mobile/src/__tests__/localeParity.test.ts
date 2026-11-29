import { NOTIFICATION_TYPE_KEYS } from '../config/notificationTypes';

const uzJson = require('../i18n/locales/uz.json');
const ruJson = require('../i18n/locales/ru.json');
const enJson = require('../i18n/locales/en.json');

export {};

const flattenKeys = (value: unknown, prefix = ''): string[] => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return prefix ? [prefix] : [];
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([key, nested]) => {
    const next = prefix ? `${prefix}.${key}` : key;
    return flattenKeys(nested, next);
  });
};

describe('locale parity', () => {
  const uzKeys = new Set(flattenKeys(uzJson));
  const ruKeys = new Set(flattenKeys(ruJson));
  const enKeys = new Set(flattenKeys(enJson));

  it('RU and EN contain every UZ key', () => {
    const missingRu = [...uzKeys].filter((key) => !ruKeys.has(key));
    const missingEn = [...uzKeys].filter((key) => !enKeys.has(key));
    expect(missingRu).toEqual([]);
    expect(missingEn).toEqual([]);
  });

  it('notification type keys match across UZ/RU/EN and the app catalog', () => {
    const catalog = [...NOTIFICATION_TYPE_KEYS].sort();
    const uzTypes = Object.keys(uzJson.notificationSettings.types).sort();
    const ruTypes = Object.keys(ruJson.notificationSettings.types).sort();
    const enTypes = Object.keys(enJson.notificationSettings.types).sort();

    expect(uzTypes).toEqual(catalog);
    expect(ruTypes).toEqual(catalog);
    expect(enTypes).toEqual(catalog);
  });

  it('every notification type has a non-empty label in UZ/RU/EN', () => {
    for (const type of NOTIFICATION_TYPE_KEYS) {
      expect(uzJson.notificationSettings.types[type]).toBeTruthy();
      expect(ruJson.notificationSettings.types[type]).toBeTruthy();
      expect(enJson.notificationSettings.types[type]).toBeTruthy();
    }
  });

  it('subscription copy uses Logivo, not Logistika', () => {
    for (const locale of [uzJson, ruJson, enJson]) {
      const subtitle = locale.subscriptions.subtitle as string;
      expect(subtitle).toMatch(/Logivo/);
      expect(subtitle).not.toMatch(/Logistika/);
    }
  });
});
