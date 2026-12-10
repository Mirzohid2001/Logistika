import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  forAd: vi.fn(),
  orders: vi.fn(),
  insight: vi.fn(),
}));

vi.mock('../../api/endpoints', () => ({
  Ads: { get: mocks.get },
  Bids: { forAd: mocks.forAd, place: vi.fn(), agree: vi.fn(), reject: vi.fn() },
  Orders: { list: mocks.orders },
}));
vi.mock('../../api/growth', () => ({ getPriceInsight: mocks.insight }));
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
    mocks.insight.mockReset().mockResolvedValue(null);
    mocks.forAd.mockReset().mockResolvedValue([]);
    mocks.orders.mockReset().mockResolvedValue({ results: [], next: null, count: 0 });
  });

  const insight = {
    currency: 'UZS', min_amount: 7_000_000, max_amount: 8_500_000, suggested_amount: 8_000_000, sample_count: 7, confidence: 'medium',
  };

  it('suggests a price when the client has not set one', async () => {
    mocks.get.mockResolvedValue({ ...ad, proposed_cost: null });
    mocks.insight.mockResolvedValue(insight);
    renderAd();
    expect(await screen.findByText('Примерная цена')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: /Подставить/ }));
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('8000000');
  });

  it('keeps the estimate away when the client set a price', async () => {
    mocks.insight.mockResolvedValue(insight);
    renderAd();
    await screen.findByText('Предложить');
    expect(screen.queryByText('Примерная цена')).toBeNull();
    expect(mocks.insight).not.toHaveBeenCalled();
  });

  it('shows the estimate on Telegram cargo too', async () => {
    mocks.get.mockResolvedValue({ ...ad, proposed_cost: null, source: 'telegram' });
    mocks.insight.mockResolvedValue({ ...insight, currency: 'USD', min_amount: 3000, max_amount: 3500 });
    renderAd();
    expect(await screen.findByText(/\$3.000 – \$3.500/)).toBeTruthy();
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
