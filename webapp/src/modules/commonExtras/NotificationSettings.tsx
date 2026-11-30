import { useMemo, useState } from 'react';
import { BackHeader, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import { haptic } from '../../telegram';
import { t, tMap } from '../../i18n';
import { NotificationPrefs, type ChannelPrefs, type NotificationPreferences, type PreferencesPatch } from './api';

/** Same keys and order as mobile config/notificationTypes.ts (backend Notification.NOTIFICATION_TYPES). */
const TYPE_LABELS: Record<string, string> = tMap({
  order_created: 'Новый заказ',
  order_accepted: 'Заказ принят',
  order_approved: 'Заказ подтверждён',
  order_started: 'Заказ начат',
  order_in_transit: 'Груз в пути',
  order_completed: 'Заказ завершён',
  stop_alert: 'Остановка',
  route_deviation: 'Отклонение маршрута',
  order_cancelled: 'Заказ отменён',
  payment_received: 'Платёж получен',
  driver_assigned: 'Назначен водитель',
  message_received: 'Сообщение в чате',
  rating_received: 'Новый отзыв',
  geofence_event: 'Событие геозоны',
  document_expiry: 'Истекает срок документа',
  bid_received: 'Новое предложение',
  route_stop_arrived: 'Точка маршрута',
  route_stop_completed: 'Точка маршрута пройдена',
  driver_verification_pending: 'Проверка водителя',
  vehicle_verification_pending: 'Проверка транспорта',
  driver_verification_approved: 'Водитель подтверждён',
  driver_verification_rejected: 'Документы отклонены',
  vehicle_verification_approved: 'Транспорт подтверждён',
  vehicle_verification_rejected: 'Транспорт отклонён',
  driver_sos: 'SOS водителя',
  driver_arriving: 'Водитель подъезжает',
  saved_search_match: 'Совпадение по сохранённому поиску',
  driver_load_offer: 'Подходящий груз',
  complaint_filed: 'Новая жалоба',
  system: 'Системные',
});

const DEFAULT_TYPE: ChannelPrefs = { push_enabled: true, in_app_enabled: true };

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="check ce-toggle">
      <span className="grow">
        {label}
        {hint && <div className="muted small">{hint}</div>}
      </span>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export default function NotificationSettings() {
  const { data: prefs, error, loading, reload, setData } = useAsync(() => NotificationPrefs.get());
  const [saving, setSaving] = useState<string | null>(null);

  const typeKeys = useMemo(() => {
    const keys = new Set(Object.keys(TYPE_LABELS));
    Object.keys(prefs?.types ?? {}).forEach((k) => keys.add(k));
    return [...keys];
  }, [prefs?.types]);

  const patch = async (optimistic: NotificationPreferences, body: PreferencesPatch, key: string) => {
    setData(optimistic);
    setSaving(key);
    try {
      setData(await NotificationPrefs.update(body));
      haptic('light');
    } catch (e) {
      toast(e instanceof Error ? e.message : t('Не удалось сохранить настройки'));
      reload();
    } finally {
      setSaving(null);
    }
  };

  const setGlobal = (field: keyof ChannelPrefs, value: boolean) => {
    if (!prefs) return;
    patch({ ...prefs, [field]: value }, { [field]: value }, `global:${field}`);
  };

  const setType = (type: string, field: keyof ChannelPrefs, value: boolean) => {
    if (!prefs) return;
    const current = prefs.types[type] ?? DEFAULT_TYPE;
    patch(
      { ...prefs, types: { ...prefs.types, [type]: { ...current, [field]: value } } },
      { types: { [type]: { [field]: value } } },
      `${type}:${field}`,
    );
  };

  return (
    <div className="page">
      <BackHeader title={t('Настройки уведомлений')} />
      <ErrorBox error={error} />
      {loading && !prefs ? (
        <Spinner />
      ) : !prefs ? (
        <button className="btn secondary block" onClick={reload}>
          {t('Повторить')}
        </button>
      ) : (
        <>
          <div className="section-title">{t('Общие')}</div>
          <div className="card">
            <Toggle
              label={t('Push-уведомления')}
              hint={t('Уведомления на телефон')}
              checked={prefs.push_enabled}
              disabled={saving === 'global:push_enabled'}
              onChange={(v) => setGlobal('push_enabled', v)}
            />
            <Toggle
              label={t('Внутри приложения')}
              hint={t('Список уведомлений в приложении')}
              checked={prefs.in_app_enabled}
              disabled={saving === 'global:in_app_enabled'}
              onChange={(v) => setGlobal('in_app_enabled', v)}
            />
          </div>

          <div className="section-title">{t('По типам')}</div>
          <p className="muted small ce-hint">{t('Можно отключить отдельные типы событий')}</p>
          <div className="card">
            <div className="row ce-type-head muted small">
              <span className="grow" />
              <span className="ce-col">{t('Push')}</span>
              <span className="ce-col">{t('В приложении')}</span>
            </div>
            {typeKeys.map((type) => {
              const tp = prefs.types[type] ?? DEFAULT_TYPE;
              return (
                <div key={type} className="row ce-type-row">
                  <span className="grow">{TYPE_LABELS[type] ?? type}</span>
                  <span className="ce-col">
                    <input
                      type="checkbox"
                      aria-label={`${TYPE_LABELS[type] ?? type}: ${t('Push')}`}
                      checked={prefs.push_enabled && tp.push_enabled}
                      disabled={!prefs.push_enabled || saving === `${type}:push_enabled`}
                      onChange={(e) => setType(type, 'push_enabled', e.target.checked)}
                    />
                  </span>
                  <span className="ce-col">
                    <input
                      type="checkbox"
                      aria-label={`${TYPE_LABELS[type] ?? type}: ${t('В приложении')}`}
                      checked={prefs.in_app_enabled && tp.in_app_enabled}
                      disabled={!prefs.in_app_enabled || saving === `${type}:in_app_enabled`}
                      onChange={(e) => setType(type, 'in_app_enabled', e.target.checked)}
                    />
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
