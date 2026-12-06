import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const api = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() }));
vi.mock('../../api/endpoints', () => ({ Vehicles: api }));
vi.mock('../../telegram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../telegram')>()),
  confirmDialog: vi.fn(async () => true),
  haptic: vi.fn(),
}));

import Vehicles from './Vehicles';

const file = (name: string) => new File([name], name, { type: 'image/jpeg' });

const truck = {
  id: 5,
  make: 'MAN',
  model: 'TGX',
  number: '01A220BA',
  photo: '/media/a.jpg',
  photos: [
    { id: 11, url: '/media/a.jpg' },
    { id: 12, url: '/media/b.jpg' },
  ],
  cargo_volume: '50',
  load_capacity: '20000',
  body_type: 'tent',
  has_adr: false,
  is_reefer: false,
  is_heavy_haul: false,
  is_verified: false,
  verification_status: 'pending',
};

function renderScreen() {
  const view = render(
    <MemoryRouter>
      <Vehicles />
    </MemoryRouter>,
  );
  const input = () => view.container.querySelector('input[type="file"]') as HTMLInputElement;
  return { ...view, input };
}

describe('Vehicles photos', () => {
  beforeEach(() => {
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:x');
    api.list.mockReset().mockResolvedValue([]);
    api.create.mockReset().mockResolvedValue({});
    api.update.mockReset().mockResolvedValue({});
  });

  it('adds photos one pick at a time and sends them all', async () => {
    const { input } = renderScreen();
    fireEvent.click(await screen.findByRole('button', { name: 'Добавить машину' }));
    expect(input().multiple).toBe(true);

    fireEvent.change(input(), { target: { files: [file('front.jpg')] } });
    fireEvent.change(input(), { target: { files: [file('side.jpg'), file('back.jpg')] } });
    expect(screen.getByText('Добавить ещё фото (3/8)')).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText('MAN'), { target: { value: 'MAN' } });
    fireEvent.change(screen.getByPlaceholderText('TGX'), { target: { value: 'TGX' } });
    fireEvent.change(screen.getByPlaceholderText('01A123BC'), { target: { value: '01a220ba' } });
    const [capacity, volume] = screen.getAllByRole('textbox').filter((el) => el.getAttribute('inputmode') === 'decimal');
    fireEvent.change(capacity, { target: { value: '20000' } });
    fireEvent.change(volume, { target: { value: '50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(api.create).toHaveBeenCalled());
    const sent = api.create.mock.calls[0][0];
    expect(sent.photos.map((f: File) => f.name)).toEqual(['front.jpg', 'side.jpg', 'back.jpg']);
    expect(sent.number).toBe('01A220BA');
  });

  it('removes an existing angle when editing', async () => {
    api.list.mockResolvedValue([truck]);
    renderScreen();
    expect(await screen.findByText('2 фото')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Изменить' }));
    expect(screen.getByText('Добавить ещё фото (2/8)')).toBeTruthy();

    fireEvent.click(screen.getAllByRole('button', { name: 'Удалить' }).find((b) => b.className === 'thumb-remove')!);
    expect(screen.getByText('Добавить ещё фото (1/8)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(api.update.mock.calls[0][0]).toBe(5);
    expect(api.update.mock.calls[0][1].removePhotos).toEqual([11]);
  });
});
