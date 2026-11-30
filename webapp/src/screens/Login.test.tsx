import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ApiError } from '../api/client';
import { TgError } from './Login';

describe('Telegram sign-in errors', () => {
  it('hides flow codes that the onboarding screen handles itself', () => {
    const { container } = render(
      <TgError error={new ApiError(404, { error: 'account_not_found', code: 'account_not_found' })} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a readable message instead of a raw code', () => {
    render(<TgError error={new ApiError(400, { error: 'contact_mismatch', code: 'contact_mismatch' })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Можно поделиться только своим номером телефона.');
    expect(screen.queryByText('contact_mismatch')).toBeNull();
  });

  it('falls back to the server message for unknown errors', () => {
    render(<TgError error={new ApiError(500, { detail: 'Сервер недоступен' })} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Сервер недоступен');
  });
});
