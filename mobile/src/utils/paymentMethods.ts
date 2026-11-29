export type SelectablePaymentMethod = 'click' | 'payme' | 'uzum' | 'mock';

const LIVE_METHODS: Exclude<SelectablePaymentMethod, 'mock'>[] = ['click', 'payme', 'uzum'];

/** Methods offered in checkout UIs. Mock is never shown outside __DEV__. */
export function getSelectablePaymentMethods(): SelectablePaymentMethod[] {
  if (__DEV__) {
    return [...LIVE_METHODS, 'mock'];
  }
  return [...LIVE_METHODS];
}

export function isSelectablePaymentMethod(
  value: string,
): value is SelectablePaymentMethod {
  return (getSelectablePaymentMethods() as string[]).includes(value);
}

/** Human label for history/detail — never says "dev only" in production. */
export function paymentMethodDisplayName(
  method: string,
  t: (key: string) => string,
): string {
  switch (method) {
    case 'click':
      return 'Click';
    case 'payme':
      return 'Payme';
    case 'uzum':
      return 'Uzum';
    case 'mock':
      return __DEV__ ? t('payments.mockMethod') : t('payments.otherMethod');
    default:
      return method;
  }
}

/** Label for method chips in picker UI (mock only reachable in __DEV__). */
export function paymentMethodPickerLabel(
  method: SelectablePaymentMethod,
  t: (key: string) => string,
): string {
  if (method === 'mock') {
    return __DEV__ ? t('payments.mockMethod') : t('payments.otherMethod');
  }
  if (method === 'click') {
    return 'Click';
  }
  if (method === 'payme') {
    return 'Payme';
  }
  return 'Uzum';
}
