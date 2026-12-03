import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Auth } from '../../api/endpoints';
import { useAuth } from '../../auth';
import { BackHeader, toast } from '../../components/ui';
import { t } from '../../i18n';
import { haptic, insideTelegram, tg } from '../../telegram';
import { passwordProblem, userHasPassword } from './logic';
import { NewPasswordFields, PasswordError } from './PasswordFields';

/** Set a password (Telegram sign-up) or change it, so phone + password also work outside Telegram. */
export default function PasswordSettings({ inTelegram = insideTelegram }: { inTelegram?: boolean }) {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const hasPassword = userHasPassword(user);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [viaTelegram, setViaTelegram] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (!user) return null;

  const needsCurrent = hasPassword && !viaTelegram;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setAttempted(true);
    setError(null);
    if (needsCurrent && !current) {
      setError(new Error(t('Введите текущий пароль.')));
      return;
    }
    if (passwordProblem(password, confirm)) return;
    setBusy(true);
    try {
      await Auth.setPassword({
        password,
        current_password: needsCurrent ? current : undefined,
        telegram_init_data: hasPassword && viaTelegram ? tg?.initData : undefined,
      });
      await refreshUser().catch(() => undefined);
      haptic('success');
      toast(hasPassword ? t('Пароль изменён') : t('Пароль задан'));
      navigate(-1);
    } catch (err) {
      haptic('error');
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <BackHeader title={t('Пароль для входа')} />
      <div className="notice mb-3">
        {t('С номером {phone} и паролем можно войти в мобильное приложение Logivo и в браузере.', {
          phone: user.phone,
        })}
      </div>
      <form className="card" onSubmit={submit} aria-label={t('Пароль для входа')}>
        {hasPassword ? (
          viaTelegram ? (
            <p className="muted small mt-0">
              {t('Подтвердим через Telegram — текущий пароль не нужен.')}
            </p>
          ) : (
            <label className="field">
              <span>{t('Текущий пароль')}</span>
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </label>
          )
        ) : (
          <p className="muted small mt-0">{t('Пароль ещё не задан. Придумайте его, чтобы входить без Telegram.')}</p>
        )}
        <NewPasswordFields
          password={password}
          confirm={confirm}
          onPassword={setPassword}
          onConfirm={setConfirm}
          showProblem={attempted}
        />
        <PasswordError error={error} />
        <button className="btn block" disabled={busy}>
          {hasPassword ? t('Изменить пароль') : t('Задать пароль')}
        </button>
        {hasPassword && inTelegram && (
          <button
            type="button"
            className="btn ghost block mt-2"
            onClick={() => {
              setViaTelegram((v) => !v);
              setError(null);
            }}
          >
            {viaTelegram ? t('Ввести текущий пароль') : t('Забыли текущий пароль?')}
          </button>
        )}
      </form>
    </div>
  );
}
