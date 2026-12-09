import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Documents from './Documents';

const { refreshUser, auth } = vi.hoisted(() => ({
  refreshUser: vi.fn().mockResolvedValue(undefined),
  auth: { verification_status: 'not_submitted' },
}));

vi.mock('../../auth', () => ({
  useAuth: () => ({ user: auth, refreshUser }),
}));

const createObjectURL = vi.fn((file: File) => `blob:documents/${file.name}`);
const revokeObjectURL = vi.fn();

function photo(name: string) {
  return new File(['photo'], name, { type: 'image/jpeg' });
}

function openDocuments(uploadStatus = 200) {
  const upload = vi.fn<(body: FormData) => void>();
  vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
    if (url.endsWith('/auth/upload-documents/')) {
      upload(options?.body as FormData);
      const body = uploadStatus === 200 ? {} : { error: "Hujjatni saqlab bo'lmadi" };
      return new Response(JSON.stringify(body), { status: uploadStatus });
    }
    return new Response('[]');
  }));
  const { container } = render(<MemoryRouter><Documents /></MemoryRouter>);
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  const pick = (...files: File[]) => fireEvent.change(input, { target: { files } });
  return { pick, upload };
}

describe('verification photos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.verification_status = 'not_submitted';
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL, revokeObjectURL }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('appends single-photo picks and uploads them in one multipart request', async () => {
    const { pick, upload } = openDocuments();
    pick(photo('passport-front.jpg'));
    pick(photo('passport-back.jpg'));

    expect(screen.getByRole('img', { name: 'passport-front.jpg' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'passport-back.jpg' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Отправить (2)' }));

    await waitFor(() => expect(refreshUser).toHaveBeenCalledOnce());
    expect(upload).toHaveBeenCalledOnce();
    const files = upload.mock.calls[0][0].getAll('document_photos') as File[];
    expect(files.map((file) => file.name)).toEqual(['passport-front.jpg', 'passport-back.jpg']);
    expect(screen.queryByRole('img', { name: 'passport-front.jpg' })).not.toBeInTheDocument();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:documents/passport-front.jpg');
  });

  it('allows removing a selection and preserves the five-photo limit', () => {
    const { pick } = openDocuments();
    pick(photo('first.jpg'), photo('second.jpg'));
    pick(...['third', 'fourth', 'fifth', 'sixth'].map((name) => photo(`${name}.jpg`)));

    expect(screen.getByRole('button', { name: 'Отправить (5)' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Добавить ещё фото' })).toBeDisabled();
    expect(screen.queryByRole('img', { name: 'sixth.jpg' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Удалить фото second.jpg' }));
    expect(screen.getByRole('button', { name: 'Добавить ещё фото' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Отправить (4)' })).toBeInTheDocument();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:documents/second.jpg');

    pick(photo('sixth.jpg'));
    expect(screen.getByRole('button', { name: 'Отправить (5)' })).toBeInTheDocument();
  });

  it('retains the selection for retry when storage fails', async () => {
    const { pick } = openDocuments(503);
    pick(photo('passport.jpg'));
    fireEvent.click(screen.getByRole('button', { name: 'Отправить (1)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось сохранить фото. Попробуйте ещё раз.');
    expect(screen.getByRole('img', { name: 'passport.jpg' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Отправить (1)' })).toBeEnabled();
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it('offers a full replacement batch after verification was rejected', async () => {
    auth.verification_status = 'rejected';
    const { pick, upload } = openDocuments();
    expect(screen.getByText('Документы не прошли проверку. Новый комплект фотографий заменит отклонённый.'))
      .toBeInTheDocument();

    pick(...Array.from({ length: 5 }, (_, index) => photo(`replacement-${index}.jpg`)));
    fireEvent.click(screen.getByRole('button', { name: 'Отправить (5)' }));
    await waitFor(() => expect(upload).toHaveBeenCalledOnce());
    expect(upload.mock.calls[0][0].getAll('document_photos')).toHaveLength(5);
  });
});
