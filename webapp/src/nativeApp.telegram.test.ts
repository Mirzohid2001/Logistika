import { afterEach, describe, expect, it, vi } from 'vitest';

const openExternal = vi.hoisted(() => vi.fn());
vi.mock('./telegram', () => ({ insideTelegram: true, openExternal }));

import { maybeHandoffNativeOnBackground, nativeHandoffAvailable, openNativeDriverOrder } from './nativeApp';

describe('nativeApp inside Telegram', () => {
  afterEach(() => vi.restoreAllMocks());

  it('never navigates the WebView to a custom scheme', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    openNativeDriverOrder(3);
    maybeHandoffNativeOnBackground(3);
    expect(click).not.toHaveBeenCalled();
    expect(openExternal).not.toHaveBeenCalled();
    expect(nativeHandoffAvailable()).toBe(false);
  });
});
