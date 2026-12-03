/**
 * Backend error `code` field (e.g. `current_password_invalid`), whether the
 * caller got the raw axios error or the AppError that apiService rethrows
 * (which keeps the axios error in `originalError`).
 */
export function getApiErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') {
    return null;
  }
  const e = error as {
    response?: { data?: { code?: unknown } };
    originalError?: { response?: { data?: { code?: unknown } } };
  };
  const code = e.response?.data?.code ?? e.originalError?.response?.data?.code;
  return typeof code === 'string' && code ? code : null;
}

/** Backend `error` message text, if any. */
export function getApiErrorText(error: unknown): string | null {
  if (!error || typeof error !== 'object') {
    return null;
  }
  const e = error as {
    response?: { data?: { error?: unknown } };
    originalError?: { response?: { data?: { error?: unknown } } };
  };
  const text = e.response?.data?.error ?? e.originalError?.response?.data?.error;
  return typeof text === 'string' && text.trim() ? text.trim() : null;
}

/** HTTP status of a raw axios error or an AppError. */
export function getApiErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') {
    return null;
  }
  const e = error as {
    statusCode?: unknown;
    response?: { status?: unknown };
    originalError?: { response?: { status?: unknown } };
  };
  const status = e.statusCode ?? e.response?.status ?? e.originalError?.response?.status;
  return typeof status === 'number' ? status : null;
}
