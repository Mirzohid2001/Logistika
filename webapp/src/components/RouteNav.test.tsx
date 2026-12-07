import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

const openExternal = vi.hoisted(() => vi.fn());
vi.mock('../telegram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../telegram')>()),
  openExternal,
  haptic: vi.fn(),
}));

import RouteNav, { nextStop } from './RouteNav';
import type { RouteStop } from '../api/types';

const stops: RouteStop[] = [
  { id: 3, sequence: 1, stop_type: 'pickup', address: 'ул. Амира Темура, 1', lat: '41.2995', lng: '69.2401', status: 'pending' },
  { id: 4, sequence: 2, stop_type: 'delivery', address: 'ул. Регистан, 5', lat: '39.6542', lng: '66.9597', status: 'pending' },
];

describe('RouteNav', () => {
  it('heads to pickup first, then to delivery once loaded', () => {
    expect(nextStop(stops)?.stop.id).toBe(3);
    expect(nextStop([{ ...stops[0], status: 'completed' }, stops[1]])?.stop.id).toBe(4);
    expect(nextStop([{ ...stops[0], lat: null, lng: null, status: 'completed' }, { ...stops[1], lat: null }])).toBeNull();
  });

  it('opens an https navigation link to the next stop', () => {
    render(<RouteNav stops={stops} />);
    expect(screen.getByText('ул. Амира Темура, 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Яндекс Карты' }));
    expect(openExternal).toHaveBeenCalledWith('https://yandex.uz/maps/?rtext=~41.2995,69.2401&rtt=auto');
    fireEvent.click(screen.getByRole('button', { name: 'Google Maps' }));
    expect(openExternal).toHaveBeenLastCalledWith(
      'https://www.google.com/maps/dir/?api=1&destination=41.2995,69.2401&travelmode=driving',
    );
  });
});
