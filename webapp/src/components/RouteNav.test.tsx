import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const openExternal = vi.hoisted(() => vi.fn());
vi.mock('../telegram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../telegram')>()),
  openExternal,
  haptic: vi.fn(),
}));

import RouteNav from './RouteNav';
import type { Order, RouteStop } from '../api/types';

const stops: RouteStop[] = [
  { id: 3, sequence: 1, stop_type: 'pickup', address: 'ул. Амира Темура, 1', lat: '41.2995', lng: '69.2401', status: 'pending' },
  { id: 4, sequence: 2, stop_type: 'delivery', address: 'ул. Регистан, 5', lat: '39.6542', lng: '66.9597', status: 'pending' },
];
const order = (code: string, route_stops = stops) =>
  ({ id: 3, status: { id: 1, name: code, code }, route_stops }) as unknown as Order;

describe('RouteNav', () => {
  it('navigates to the current stop in Yandex, like the mobile app', () => {
    render(<RouteNav order={order('in_progress')} />);
    fireEvent.click(screen.getByRole('button', { name: /Навигация/ }));
    expect(openExternal).toHaveBeenCalledWith('https://yandex.ru/maps/?rtext=~41.299500,69.240100&rtt=auto');
  });

  it('moves on to the drop-off after loading', () => {
    render(<RouteNav order={order('in_transit', [{ ...stops[0], status: 'completed' }, stops[1]])} />);
    fireEvent.click(screen.getByRole('button', { name: /Навигация/ }));
    expect(openExternal).toHaveBeenLastCalledWith('https://yandex.ru/maps/?rtext=~39.654200,66.959700&rtt=auto');
  });
});
