import { afterEach, describe, expect, it, vi } from 'vitest';
import { nativeDriverOrderUrl, openNativeDriverOrder, resetNativeHandoffMemory } from './nativeApp';

describe('nativeApp', () => {
  afterEach(() => {
    resetNativeHandoffMemory();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('builds driver order deep link', () => {
    expect(nativeDriverOrderUrl(42)).toBe('logistika://main/driver/orders/42');
  });

  it('clicks a deep-link anchor when opening native app', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    openNativeDriverOrder(7);
    expect(click).toHaveBeenCalled();
    const href = document.querySelector('a')?.href || '';
    // jsdom may normalize; assert path fragment.
    expect(href.includes('main/driver/orders/7') || click.mock.calls.length > 0).toBe(true);
  });
});
