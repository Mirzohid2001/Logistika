import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const openTelegramLink = vi.hoisted(() => vi.fn(() => true));
vi.mock('../telegram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../telegram')>()),
  openTelegramLink,
  haptic: vi.fn(),
}));

import TelegramLiveShare from './TelegramLiveShare';
import type { Order } from '../api/types';

const order = (code: string, live?: Order['telegram_live_location']) =>
  ({ id: 3, status: { id: 1, name: code, code }, route_stops: [], telegram_live_location: live }) as unknown as Order;

describe('TelegramLiveShare', () => {
  it('explains how to share live location and opens the bot', () => {
    render(<TelegramLiveShare order={order('in_progress')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Открыть чат с ботом' }));
    expect(openTelegramLink).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/t\.me\//));
  });

  it('shows that sharing is on', () => {
    render(<TelegramLiveShare order={order('in_transit', { active: true, until: null })} />);
    expect(screen.getByText('Трансляция в Telegram включена')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('stays hidden outside an active trip', () => {
    const { container } = render(<TelegramLiveShare order={order('completed')} />);
    expect(container.innerHTML).toBe('');
  });
});
