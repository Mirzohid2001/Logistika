import { describe, expect, it, vi } from 'vitest';

describe('openOwnBotChat', () => {
  it('opens the chat and closes the Mini App so the chat becomes visible', async () => {
    vi.useFakeTimers();
    const webApp = {
      initData: 'x',
      openTelegramLink: vi.fn(),
      openLink: vi.fn(),
      close: vi.fn(),
      disableClosingConfirmation: vi.fn(),
    };
    (window as unknown as { Telegram: unknown }).Telegram = { WebApp: webApp };
    const { openOwnBotChat } = await import('./telegram');

    openOwnBotChat('https://t.me/logivo_bot');
    expect(webApp.disableClosingConfirmation).toHaveBeenCalled();
    expect(webApp.openTelegramLink).toHaveBeenCalledWith('https://t.me/logivo_bot');
    expect(webApp.close).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(webApp.close).toHaveBeenCalled();
    vi.useRealTimers();
  });
});
