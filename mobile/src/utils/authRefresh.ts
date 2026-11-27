import { AppError, ErrorCode, errorService } from '../services/errorService';

/**
 * P2-01: only clear the local session when the refresh token itself is rejected.
 * Transient network/5xx failures must keep tokens so the driver is not logged out on the road.
 */
export function shouldExpireSessionOnRefreshFailure(error: unknown): boolean {
  if (!error) {
    return false;
  }

  if (error instanceof Error) {
    const message = error.message || '';
    if (
      message === 'No refresh token available' ||
      message.includes('does not contain access token')
    ) {
      return true;
    }
  }

  const status =
    typeof error === 'object' && error !== null
      ? (error as { response?: { status?: number } }).response?.status
      : undefined;

  if (status === 401 || status === 403) {
    return true;
  }

  const appError: AppError = errorService.parseError(error);
  if (appError.code === ErrorCode.AUTHENTICATION_ERROR) {
    return true;
  }

  // Network / timeout / 5xx / unknown without auth status → keep session.
  return false;
}
