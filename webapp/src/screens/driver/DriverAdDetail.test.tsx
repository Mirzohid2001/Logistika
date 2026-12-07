import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  forAd: vi.fn(),
  orders: vi.fn(),
}));

vi.mock('../../api/endpoints', () => ({
  Ads: { get: mocks.get },
  Bids: { forAd: mocks.forAd, place: vi.fn(), agree: vi.fn(), reject: vi.fn() },
  Orders: { list: mocks.orders },
}));
vi.mock('../../auth', () => ({ useAuth: () => ({ user: { id: 2, account: {} } }) }));
vi.mock('../../modules/driverExtras', () => ({ FavoriteButton: () => null }));
vi.mock('../../components/ShareButton', () => ({ ShareAdButton: () => null }));

import DriverAdDetail from './DriverAdDetail';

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

function renderAd() {
  return render(
    <MemoryRouter initialEntries={['/ads/7']}>
      <Routes>
        <Route path="/ads/:id" element={<DriverAdDetail />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('driver cargo screen', () => {
  beforeEach(() => {
    mocks.get.mockReset().mockResolvedValue(ad);
    mocks.forAd.mockReset().mockResolvedValue([]);
    mocks.orders.mockReset().mockResolvedValue({ results: [], next: null, count: 0 });
  });

  it('offers the bid form when the driver is free', async () => {
    renderAd();
    expect(await screen.findByText('Предложить')).toBeTruthy();
  });

  it('explains that bids wait for the current trip to finish', async () => {
    mocks.orders.mockResolvedValue({ results: [{ id: 3, driver: { id: 2 }, client: { id: 9 } }], next: null, count: 1 });
    renderAd();
    expect(await screen.findByText(/Ставки откроются после завершения текущего рейса/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Заказ №3' }).getAttribute('href')).toBe('/orders/3');
    expect(screen.queryByText('Предложить')).toBeNull();
  });

  it('ignores the driver\u2019s own orders as a client', async () => {
    mocks.orders.mockResolvedValue({ results: [{ id: 4, driver: { id: 5 }, client: { id: 2 } }], next: null, count: 1 });
    renderAd();
    expect(await screen.findByText('Предложить')).toBeTruthy();
  });
});
