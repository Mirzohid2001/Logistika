import { describe, expect, it, vi } from 'vitest';

async function loadFormat(lang: 'ru' | 'uz') {
  vi.resetModules();
  localStorage.setItem('lg.lang', lang);
  return import('./format');
}

// Intl separates thousands with a narrow no-break space; compare on plain spaces.
const plain = (s: string) => s.replace(/[  ]/g, ' ');

describe('format', () => {
  it('formats sums with space grouping in both languages', async () => {
    const ru = await loadFormat('ru');
    expect(plain(ru.money('450000'))).toBe('450 000 сум');
    expect(plain(ru.money(12.5, 'USD'))).toBe('$12,5');
    expect(ru.money(null)).toBe('—');

    const uz = await loadFormat('uz');
    expect(plain(uz.money(450000))).toBe("450 000 so'm");
  });

  it('formats weight in kg and tonnes', async () => {
    const ru = await loadFormat('ru');
    expect(ru.weight('850')).toBe('850 кг');
    expect(plain(ru.weight(4200))).toBe('4,2 т');
    const uz = await loadFormat('uz');
    expect(plain(uz.weight(4200))).toBe('4,2 t');
  });

  it('translates status labels but keeps tones', async () => {
    const uz = await loadFormat('uz');
    expect(uz.ORDER_STATUS.completed.tone).toBe('success');
    expect(uz.ORDER_STATUS.completed.label).not.toMatch(/[А-Яа-я]/);
  });

  it('builds full names with a fallback', async () => {
    const ru = await loadFormat('ru');
    expect(ru.fullName({ first_name: 'Aziz', last_name: 'Karimov' })).toBe('Aziz Karimov');
    expect(ru.fullName(null)).toBeTruthy();
  });
});
