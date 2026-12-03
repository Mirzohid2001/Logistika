import { describe, expect, it } from 'vitest';
import { latinToCyrillic as cyr } from './translit';

describe('Uzbek Latin → Cyrillic', () => {
  it('converts the reference words', () => {
    expect(cyr('Buyurtmalar')).toBe('Буюртмалар');
    expect(cyr("Yo'nalish")).toBe('Йўналиш');
    expect(cyr("O'zbekiston")).toBe('Ўзбекистон');
    expect(cyr('Shikoyat')).toBe('Шикоят');
    expect(cyr('{n} ta')).toBe('{n} та');
  });

  it('handles digraphs and special letters', () => {
    expect(cyr('Haydovchi')).toBe('Ҳайдовчи');
    expect(cyr("so'm")).toBe('сўм');
    expect(cyr("Og'irlik")).toBe('Оғирлик');
    expect(cyr("bog'")).toBe('боғ');
    expect(cyr('qiling')).toBe('қилинг');
    expect(cyr('Xarita')).toBe('Харита');
    expect(cyr('jo‘natish')).toBe('жўнатиш');
    expect(cyr('Toshkent')).toBe('Тошкент');
    expect(cyr('Samarqand')).toBe('Самарқанд');
  });

  it('handles y-combinations and e', () => {
    expect(cyr('yuk')).toBe('юк');
    expect(cyr('dunyo')).toBe('дунё');
    expect(cyr('Yangi')).toBe('Янги');
    expect(cyr('yetkazib')).toBe('етказиб');
    expect(cyr('obyekt')).toBe('объект');
    expect(cyr('iyun')).toBe('июн');
    expect(cyr('Eslatma')).toBe('Эслатма');
    expect(cyr('aeroport')).toBe('аэропорт');
    expect(cyr('kelasiz')).toBe('келасиз');
  });

  it('turns the tutuq belgisi into ъ', () => {
    expect(cyr("ma'lumot")).toBe('маълумот');
    expect(cyr("E'lon")).toBe('Эълон');
    expect(cyr("mas'ul")).toBe('масъул');
  });

  it('uses ц only where it belongs', () => {
    expect(cyr('Geolokatsiya')).toBe('Геолокация');
    expect(cyr('tsement')).toBe('цемент');
    expect(cyr('ketsa')).toBe('кетса');
  });

  it('preserves capitalisation', () => {
    expect(cyr('SHART')).toBe('SHART'); // all-caps → treated as an acronym, left alone
    expect(cyr('Chat')).toBe('Чат');
    expect(cyr('Yuk Ma’lumoti')).toBe('Юк Маълумоти');
  });

  it('leaves placeholders, URLs, numbers and brands untouched', () => {
    expect(cyr('{amount} so\'m')).toBe('{amount} сўм');
    expect(cyr('Buyurtma №{id}')).toBe('Буюртма №{id}');
    expect(cyr('https://t.me/logivo_bot?startapp=ad_5 havola')).toBe('https://t.me/logivo_bot?startapp=ad_5 ҳавола');
    expect(cyr('@{bot} ni ochish')).toBe('@{bot} ни очиш');
    expect(cyr('Telegram orqali')).toBe('Telegram орқали');
    expect(cyr('Telegramda')).toBe('Telegramда');
    expect(cyr('Click, Payme yoki Uzum')).toBe('Click, Payme ёки Uzum');
    expect(cyr('Logivo ilovasi')).toBe('Logivo иловаси');
    expect(cyr('ADR yuk')).toBe('ADR юк');
    expect(cyr("CSV'ni yuklab olish")).toBe("CSV'ни юклаб олиш");
    expect(cyr('25 ta reys, 2026-yil')).toBe('25 та рейс, 2026-йил');
  });

  it('converts Uzbek acronyms', () => {
    expect(cyr('STIR')).toBe('СТИР');
    expect(cyr('STIRini')).toBe('СТИРини');
  });

  it('keeps quote marks that are not part of a word', () => {
    expect(cyr("'Saqlash' tugmasi")).toBe("'Сақлаш' тугмаси");
  });
});
