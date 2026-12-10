import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
  orders: vi.fn(),
  vehicles: vi.fn(),
  user: { id: 1, verification_status: 'not_submitted' } as Record<string, unknown>,
}));

vi.mock('../../api/endpoints', () => ({
  Ads: { search: mocks.search },
  Orders: { list: mocks.orders },
  Vehicles: { list: mocks.vehicles },
}));
vi.mock('../../auth', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('../../components/CitySelect', () => ({ default: () => null }));

import FindCargo, { loadFilters } from './FindCargo';

const ad = {
  id: 7,
  title: 'Cement',
  departure_city: { id: 1, name: 'Toshkent' },
  destination_city: { id: 2, name: 'Samarqand' },
  proposed_cost: 3_000_000,
  currency: 'UZS',
  weight: 20,
  cargo_category: 'general',
};

function renderHome() {
  return render(
    <MemoryRouter>
      <FindCargo />
    </MemoryRouter>,
  );
}

describe('driver home (FindCargo)', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.search.mockReset().mockResolvedValue({ results: [ad], next: null, count: 1 });
    mocks.orders.mockReset().mockResolvedValue({ results: [], next: null, count: 0 });
    mocks.vehicles.mockReset().mockResolvedValue([]);
    mocks.user = { id: 1, verification_status: 'not_submitted' };
  });

  it('opens straight on the cargo feed with the setup steps above it', async () => {
    renderHome();
    expect(await screen.findByText('Cement')).toBeTruthy();
    expect(await screen.findByText('Загрузите документы')).toBeTruthy();
    expect(screen.getByText('Добавьте машину')).toBeTruthy();
    expect(mocks.search).toHaveBeenCalledWith(expect.objectContaining({ date: 'new', page: 1 }));
  });

  it('hides the setup steps once the driver is verified and has a vehicle', async () => {
    mocks.user = { id: 1, verification_status: 'approved' };
    mocks.vehicles.mockResolvedValue([{ id: 3 }]);
    renderHome();
    await screen.findByText('Cement');
    await waitFor(() => expect(mocks.vehicles).toHaveBeenCalled());
    expect(screen.queryByText('Чтобы делать ставки')).toBeNull();
  });

  it('pins the active trip above the feed', async () => {
    mocks.orders.mockResolvedValue({
      results: [{ id: 42, status: { code: 'in_transit', name: 'В пути' }, advertisement: ad }],
      next: null,
      count: 1,
    });
    renderHome();
    expect(await screen.findByText('Текущий рейс')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Текущий рейс/ }).getAttribute('href')).toBe('/orders/42');
  });

  it('remembers the chosen filters between visits', async () => {
    localStorage.setItem('lg.driverFeed.filters', JSON.stringify({ from: 1, to: 2, category: 'x', sort: 'cheap' }));
    expect(loadFilters()).toEqual({ from: 1, to: 2, category: 'x', sort: 'cheap' });
    renderHome();
    await screen.findByText('Cement');
    expect(mocks.search).toHaveBeenCalledWith(
      expect.objectContaining({ city_from: 1, city_to: 2, cargo_category: 'x', price: 'cheap' }),
    );
  });

  it('ignores broken saved filters', () => {
    localStorage.setItem('lg.driverFeed.filters', '{not json');
    expect(loadFilters()).toEqual({ from: '', to: '', category: '', sort: 'new' });
  });
});
