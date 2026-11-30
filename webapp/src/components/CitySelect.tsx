import { Locations } from '../api/endpoints';
import { useAsync } from './ui';
import { t } from '../i18n';

/** City dropdown backed by /locations/cities/ (the list is small, so load it once). */
let cache: Promise<Awaited<ReturnType<typeof Locations.cities>>> | null = null;
export const loadCities = () => (cache ??= Locations.cities().catch((e) => ((cache = null), Promise.reject(e))));

export default function CitySelect({
  value,
  onChange,
  placeholder = t('Выберите город'),
  allowEmpty = false,
}: {
  value: number | '';
  onChange: (id: number | '') => void;
  placeholder?: string;
  allowEmpty?: boolean;
}) {
  const { data } = useAsync(loadCities);
  return (
    <select
      className="input"
      value={value}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : '')}
    >
      <option value="" disabled={!allowEmpty}>
        {placeholder}
      </option>
      {(data ?? []).map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
          {c.country && c.country.code !== 'UZ' ? ` (${c.country.name})` : ''}
        </option>
      ))}
    </select>
  );
}
