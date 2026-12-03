import { describe, expect, it } from 'vitest';
import { webappTrackUrl } from './TrackingSharePanel';

describe('webappTrackUrl', () => {
  it('builds a hash-router track URL from the current origin/path', () => {
    expect(webappTrackUrl('abc123')).toBe(`${window.location.origin}/#/track/abc123`);
  });

  it('strips a trailing slash from pathname', () => {
    const original = window.location.pathname;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...window.location,
        origin: 'https://app.example.com',
        pathname: '/mini/',
      },
    });
    expect(webappTrackUrl('tok')).toBe('https://app.example.com/mini/#/track/tok');
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...window.location, pathname: original },
    });
  });
});
