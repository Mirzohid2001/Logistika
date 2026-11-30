import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BackHeader, Empty, ErrorBox, Spinner, toast, useAsync } from '../../components/ui';
import { date, fullName } from '../../format';
import { useAuth } from '../../auth';
import { haptic } from '../../telegram';
import { t, tMap } from '../../i18n';
import { Company, type CompanyLegalPatch, type CompanyMembersResponse } from './api';

const ROLES: Record<string, string> = tMap({ admin: 'Администратор', member: 'Участник' });

const LEGAL_FIELDS: { key: keyof CompanyLegalPatch; label: string; max: number; inputMode?: 'tel' | 'numeric' }[] = [
  { key: 'name', label: 'Название компании', max: 255 },
  { key: 'address', label: 'Юридический адрес', max: 500 },
  { key: 'phone', label: 'Телефон', max: 30, inputMode: 'tel' },
  { key: 'director_name', label: 'Директор', max: 255 },
  { key: 'bank_name', label: 'Банк', max: 255 },
  { key: 'bank_account', label: 'Расчётный счёт', max: 34, inputMode: 'numeric' },
  { key: 'mfo', label: 'МФО', max: 5, inputMode: 'numeric' },
  { key: 'oked', label: 'ОКЭД', max: 10 },
];

/** "+998 90 123-45-67" / "901234567" → "+998901234567" (as mobile normalizePhone). */
function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 9) return `+998${digits}`;
  return digits ? `+${digits}` : '';
}

/**
 * Client company: legal details + team (mobile CompanyMembersScreen).
 * The company record is created on first open via /auth/company/bootstrap/ like mobile does,
 * but only when the user is not yet listed as a member.
 */
async function loadCompany(myId: number | undefined): Promise<CompanyMembersResponse> {
  const data = await Company.members();
  if (data.company_inn && !data.members.some((m) => m.user.id === myId)) {
    await Company.bootstrap();
    return Company.members();
  }
  return data;
}

export default function CompanyMembers() {
  const { user } = useAuth();
  const hasCompany = Boolean(user?.company_inn);
  const { data, error, loading, reload } = useAsync(
    () => (hasCompany ? loadCompany(user?.id) : Promise.resolve(null)),
    [hasCompany, user?.id],
  );
  const [legal, setLegal] = useState<CompanyLegalPatch>({});
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState<'legal' | 'invite' | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);

  useEffect(() => {
    if (data?.company) {
      const { inn: _inn, ...rest } = data.company;
      setLegal(rest);
    }
  }, [data?.company]);

  const me = data?.members.find((m) => m.user.id === user?.id);
  const isAdmin = me?.role === 'admin';

  const saveLegal = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('legal');
    setActionError(null);
    try {
      await Company.update(legal);
      haptic('success');
      toast(t('Реквизиты сохранены'));
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  };

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    const normalized = normalizePhone(phone);
    if (!normalized) return toast(t('Введите номер телефона'));
    setBusy('invite');
    setActionError(null);
    try {
      await Company.invite(normalized);
      setPhone('');
      haptic('success');
      toast(t('Участник добавлен'));
      reload();
    } catch (err) {
      setActionError(err);
    } finally {
      setBusy(null);
    }
  };

  if (!hasCompany) {
    return (
      <div className="page">
        <BackHeader title={t('Сотрудники компании')} />
        <div className="notice">{t('Укажите ИНН компании в профиле, чтобы управлять командой.')}</div>
        <Link to="/profile" className="btn block">
          {t('Открыть профиль')}
        </Link>
      </div>
    );
  }

  return (
    <div className="page">
      <BackHeader title={t('Сотрудники компании')} />
      <div className="muted small">{t('ИНН: {inn}', { inn: data?.company_inn ?? user?.company_inn ?? '—' })}</div>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Spinner />
      ) : (
        <>
          <div className="section-title">{t('Участники команды')}</div>
          {!data || data.members.length === 0 ? (
            <Empty>{t('Пока нет других участников')}</Empty>
          ) : (
            <div className="menu">
              {data.members.map((m) => (
                <div key={m.id} className="menu-item">
                  <span className="grow">
                    <b>{fullName(m.user)}</b>
                    {m.user.id === user?.id && <span className="muted small"> · {t('вы')}</span>}
                    <div className="muted small">
                      {m.user.phone} · {t('с {date}', { date: date(m.joined_at) })}
                    </div>
                  </span>
                  <span className={`badge ${m.role === 'admin' ? 'success' : 'muted'}`}>{ROLES[m.role] ?? m.role}</span>
                </div>
              ))}
            </div>
          )}

          <ErrorBox error={actionError} />

          {isAdmin && (
            <>
              <div className="section-title">{t('Добавить участника')}</div>
              <form className="card" onSubmit={invite}>
                <label className="field">
                  <span>{t('Телефон зарегистрированного клиента')}</span>
                  <input
                    className="input"
                    type="tel"
                    inputMode="tel"
                    placeholder="+998901234567"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </label>
                <button className="btn block" disabled={busy !== null || !phone.trim()}>
                  {busy === 'invite' ? t('Добавляем…') : t('Пригласить')}
                </button>
              </form>
            </>
          )}

          <div className="section-title">{t('Юридические реквизиты')}</div>
          <form className="card" onSubmit={saveLegal}>
            <p className="muted small ce-hint">{t('Попадают в счёт, ТТН и акт')}</p>
            {LEGAL_FIELDS.map((f) => (
              <label key={f.key} className="field">
                <span>{t(f.label)}</span>
                <input
                  className="input"
                  inputMode={f.inputMode}
                  maxLength={f.max}
                  value={legal[f.key] ?? ''}
                  onChange={(e) => setLegal((prev) => ({ ...prev, [f.key]: e.target.value }))}
                />
              </label>
            ))}
            <button className="btn block" disabled={busy !== null}>
              {busy === 'legal' ? t('Сохраняем…') : t('Сохранить реквизиты')}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
