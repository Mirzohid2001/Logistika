import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const auth = vi.hoisted(() => ({
  user: { id: 1, phone: '+998901000101', first_name: 'A', has_password: false } as Record<string, unknown>,
  refreshUser: vi.fn(async () => undefined),
}));

vi.mock('../../auth', () => ({
  useAuth: () => ({ user: auth.user, refreshUser: auth.refreshUser }),
}));

import PasswordSettings from './PasswordSettings';

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

let fetchMock: ReturnType<typeof vi.fn>;

function renderScreen(inTelegram = false) {
  render(
    <MemoryRouter>
      <PasswordSettings inTelegram={inTelegram} />
    </MemoryRouter>,
  );
}

const setPasswordCalls = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/auth/set-password/'));

describe('password settings', () => {
  beforeEach(() => {
    auth.user = { id: 1, phone: '+998901000101', first_name: 'A', has_password: false };
    fetchMock = vi.fn(async () => jsonResponse(200, { has_password: true }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('blocks a short password without calling the server', () => {
    renderScreen();
    fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: 'abc' } });
    fireEvent.change(screen.getByLabelText('Повторите пароль'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Задать пароль' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Пароль должен быть не короче 8 символов.');
    expect(setPasswordCalls()).toHaveLength(0);
  });

  it('blocks a common password and a mismatched confirmation', () => {
    renderScreen();
    fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: '12345678' } });
    fireEvent.change(screen.getByLabelText('Повторите пароль'), { target: { value: '12345678' } });
    fireEvent.click(screen.getByRole('button', { name: 'Задать пароль' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Этот пароль слишком простой. Придумайте другой.');

    fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: 'Truck-route-9' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Пароли не совпадают.');
    expect(setPasswordCalls()).toHaveLength(0);
  });

  it('sets a first password and refreshes the user', async () => {
    renderScreen();
    expect(screen.queryByLabelText('Текущий пароль')).toBeNull();
    fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: 'Truck-route-9' } });
    fireEvent.change(screen.getByLabelText('Повторите пароль'), { target: { value: 'Truck-route-9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Задать пароль' }));
    await waitFor(() => expect(auth.refreshUser).toHaveBeenCalled());
    expect(JSON.parse(setPasswordCalls()[0][1].body)).toEqual({ password: 'Truck-route-9' });
  });

  it('changing a password needs the current one; inside Telegram it can use initData instead', async () => {
    auth.user = { ...auth.user, has_password: true };
    renderScreen(true);
    fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: 'Truck-route-9' } });
    fireEvent.change(screen.getByLabelText('Повторите пароль'), { target: { value: 'Truck-route-9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Изменить пароль' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Введите текущий пароль.');
    expect(setPasswordCalls()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Забыли текущий пароль?' }));
    expect(screen.queryByLabelText('Текущий пароль')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Изменить пароль' }));
    await waitFor(() => expect(setPasswordCalls()).toHaveLength(1));
    expect(JSON.parse(setPasswordCalls()[0][1].body)).not.toHaveProperty('current_password');
  });

  it('shows a readable error for a wrong current password', async () => {
    auth.user = { ...auth.user, has_password: true };
    fetchMock.mockImplementation(async () =>
      jsonResponse(400, { error: "Joriy parol noto'g'ri", code: 'current_password_invalid' }),
    );
    renderScreen();
    expect(screen.queryByRole('button', { name: 'Забыли текущий пароль?' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Текущий пароль'), { target: { value: 'old-pass-1' } });
    fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: 'Truck-route-9' } });
    fireEvent.change(screen.getByLabelText('Повторите пароль'), { target: { value: 'Truck-route-9' } });
    fireEvent.click(screen.getByRole('button', { name: 'Изменить пароль' }));
    expect(await screen.findByText('Текущий пароль неверный.')).toBeInTheDocument();
    expect(JSON.parse(setPasswordCalls()[0][1].body)).toMatchObject({ current_password: 'old-pass-1' });
  });
});
