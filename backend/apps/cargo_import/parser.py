"""Turn a free-text cargo post (uz Latin / uz Cyrillic / ru) into structured load data.

Rule-based and conservative: a post becomes a load only when it names two
different known cities and a contact (phone or @username). Everything else
(weight, price, body type, category) is filled in when it is recognisable.
"""
from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation

# --- text helpers ---------------------------------------------------------------------------

APOSTROPHES = str.maketrans({'ʻ': "'", 'ʼ': "'", '‘': "'", '’': "'", '`': "'", '´': "'"})

_UZ_LAT_CYR = [
    ("o'", 'ў'), ("g'", 'ғ'), ('sh', 'ш'), ('ch', 'ч'), ('ya', 'я'), ('yo', 'ё'), ('yu', 'ю'), ('ye', 'е'),
    ('a', 'а'), ('b', 'б'), ('d', 'д'), ('e', 'е'), ('f', 'ф'), ('g', 'г'), ('h', 'ҳ'), ('i', 'и'),
    ('j', 'ж'), ('k', 'к'), ('l', 'л'), ('m', 'м'), ('n', 'н'), ('o', 'о'), ('p', 'п'), ('q', 'қ'),
    ('r', 'р'), ('s', 'с'), ('t', 'т'), ('u', 'у'), ('v', 'в'), ('x', 'х'), ('y', 'й'), ('z', 'з'), ("'", 'ъ'),
]


def uz_latin_to_cyrillic(text: str) -> str:
    out, i, low = [], 0, text.lower()
    while i < len(low):
        for lat, cyr in _UZ_LAT_CYR:
            if low.startswith(lat, i):
                out.append(cyr)
                i += len(lat)
                break
        else:
            out.append(low[i])
            i += 1
    return ''.join(out)


TURKISH = str.maketrans({'ş': 'sh', 'ç': 'ch', 'ğ': 'g', 'ı': 'i', 'ö': 'o', 'ü': 'u', 'â': 'a'})


def normalize(text: str) -> str:
    return (text or '').translate(APOSTROPHES).lower().translate(TURKISH).replace('ё', 'е')


WORD_RE = re.compile(r"[a-zа-яўқғҳ][a-zа-яўқғҳ'\-]*", re.IGNORECASE)


def text_fingerprint(text: str) -> str:
    """Hash of the post's letters and digits: the same load cross-posted elsewhere matches."""
    core = re.sub(r'[^0-9a-zа-яўқғҳ]+', '', normalize(text))
    return hashlib.sha1(core.encode()).hexdigest()


# --- cities ---------------------------------------------------------------------------------

# Case endings: uz "Toshkentdan", "Moskvaga", ru "из Ташкента", "в Москву".
SUFFIXES = sorted(
    {
        'dan', 'ga', 'ka', 'qa', 'gacha', 'da', 'ning', 'ni', 'tan', 'ta',
        'дан', 'га', 'ка', 'қа', 'гача', 'да', 'нинг', 'ни', 'тан',
        'а', 'я', 'у', 'ю', 'ы', 'и', 'е', 'ой', 'ом', 'ем',
    },
    key=len,
    reverse=True,
)


# Spellings used in cargo posts that are not in the catalog (keyed by City.name_en, lowercase).
ALIASES = {
    'tashkent': ('тошкент', 'toshkent'),
    'moscow': ('moskva', 'москва', 'мск', 'msk', 'maskva', 'масква'),
    'saint petersburg': ('piter', 'питер', 'спб', 'spb', 'sankt-peterburg', 'санкт-петербург'),
    'almaty': ('olmaota', 'алмата', 'алмааты', 'almata'),
    'astana': ('nursultan', 'нурсултан'),
    'fergana': ('fargona', 'фаргона', 'фарғона'),
    'kokand': ('qoqon', 'коканд', 'қўқон'),
    'yekaterinburg': ('ekaterinburg', 'екб', 'ekb'),
    'bukhara': ('buxoro', 'бухоро'),
    'samarkand': ('samarqand', 'самарқанд'),
    # regions written instead of their centre
    'nukus': ("qoraqalpog'iston", 'qoraqalpogiston', 'каракалпакстан', 'қорақалпоғистон', 'корақалпоғистон'),
    'urgench': ('xorazm', 'хорезм', 'хоразм'),
    'termez': ('surxondaryo', 'сурхандарья', 'сурхондарё'),
    'karshi': ('qashqadaryo', 'кашкадарья', 'қашқадарё'),
    'gulistan': ('sirdaryo', 'сырдарья', 'сирдарё'),
    'ashgabat': ('ashxabod', 'ашхабад', 'ашхобод', 'ashgabad'),
    'rostov-on-don': ('rostov', 'ростов'),
    'oral': ('uralsk', 'уральск'),
    'kocaeli': ('gebze', 'гебзе', 'izmit'),
    'istanbul': ('esenyurt', 'стамбул', 'istambul'),
    'tekirdag': ('chorlu', 'çorlu', 'чорлу', 'tekirdaf'),
}


# City names that are also everyday words in posts ("osh" = food, "qozon" = cauldron).
STOPWORDS = {'osh', 'ош', 'qozon', 'қозон', 'yuk', 'юк'}


class CityIndex:
    """name variant (lowercase) → city id. Built once per import run from the City table."""

    def __init__(self, entries: list[tuple[int, list[str]]]):
        self.by_name: dict[str, int] = {}
        self.max_words = 1
        for city_id, names in entries:
            for name in names:
                key = normalize(name).strip()
                if len(key) < 3 or key in STOPWORDS:
                    continue
                self.by_name.setdefault(key, city_id)
                self.max_words = max(self.max_words, len(key.split()))

    @classmethod
    def from_db(cls) -> 'CityIndex':
        from apps.locations.models import City

        rows = City.objects.select_related('country').values_list(
            'id', 'name_ru', 'name_en', 'name_uz', 'country__name_en',
        )
        # Uzbekistan first, so a name shared with a city abroad resolves to the Uzbek one.
        rows = sorted(rows, key=lambda r: 0 if (r[4] or '').lower() == 'uzbekistan' else 1)
        entries = []
        for city_id, ru, en, uz, _country in rows:
            names = [n for n in (ru, en, uz) if n]
            if uz:
                uz_norm = normalize(uz)
                names.append(uz_latin_to_cyrillic(uz_norm))
                if "'" in uz_norm:
                    names.append(uz_norm.replace("'", ''))   # "Fargona", "Qoqon"
            names.extend(ALIASES.get((en or '').lower(), ()))
            entries.append((city_id, names))
        return cls(entries)

    def _lookup(self, phrase: str) -> int | None:
        hit = self.by_name.get(phrase)
        if hit is not None:
            return hit
        for suffix in SUFFIXES:
            if phrase.endswith(suffix) and len(phrase) - len(suffix) >= 4:
                stem = phrase[: -len(suffix)]
                hit = self.by_name.get(stem)
                if hit is not None:
                    return hit
                # ru: "Ташкента" → "Ташкент", "Самарканда"; uz: "Buxoroga" → "Buxoro"
                for ending in ('а', 'я', 'о'):
                    hit = self.by_name.get(stem + ending)
                    if hit is not None:
                        return hit
        return None

    def find(self, text: str) -> list[int]:
        """City ids in order of first appearance."""
        words = WORD_RE.findall(normalize(text))
        found: list[int] = []
        i = 0
        while i < len(words):
            for size in range(min(self.max_words, len(words) - i), 0, -1):
                city_id = self._lookup(' '.join(words[i:i + size]))
                if city_id is not None:
                    if city_id not in found:
                        found.append(city_id)
                    i += size
                    break
            else:
                i += 1
        return found


# --- fields ---------------------------------------------------------------------------------

PHONE_RE = re.compile(
    r'(?<!\d)(?:\+?998[\s\-()]*)?(\d{2})[\s\-()]*(\d{3})[\s\-]*(\d{2})[\s\-]*(\d{2})(?!\d)'
)
PHONE_RU_KZ_RE = re.compile(r'(?<!\d)\+?7[\s\-(]*(\d{3})[\s\-)]*(\d{3})[\s\-]*(\d{2})[\s\-]*(\d{2})(?!\d)')
USERNAME_RE = re.compile(r'(?<![\w@])@([A-Za-z][A-Za-z0-9_]{4,31})\b')
UZ_MOBILE_CODES = {'20', '33', '50', '55', '61', '62', '65', '66', '67', '69', '70', '71', '72', '73', '74',
                   '75', '76', '77', '78', '79', '88', '90', '91', '93', '94', '95', '97', '98', '99'}

NUM = r'(\d+(?:[.,]\d+)?)'
TONS_RE = re.compile(NUM + r'(?:\s*[-/]\s*' + NUM + r')?\s*(?:t|tn|ton|tonna|tonn|тонн[аы]?|тн|т)(?![a-zа-я])')
KG_RE = re.compile(NUM + r'\s*(?:kg|кг)(?![a-zа-я])')

USD_RE = re.compile(r'(?:\$\s*(\d[\d\s]*(?:[.,]\d+)?)|(\d[\d\s]*(?:[.,]\d+)?)\s*(?:\$|usd|у\.?е|дол|dollar))')
MLN_RE = re.compile(NUM + r'\s*(?:mln|млн|million|миллион)')
SUM_RE = re.compile(r"(\d[\d\s]{3,}(?:[.,]\d+)?)\s*(?:so'?m|сум|sum|сўм)(?![a-zа-я])")

BODY_TYPES = [
    ('reefer', ('ref', 'реф', 'рефрижератор', 'refrijerator', 'muzlatgich', 'холодильник')),
    ('tanker', ('sisterna', 'цистерна', 'наливн')),
    ('tent', ('tent', 'тент', 'fura tent')),
    ('open', ('bort', 'борт', 'ochiq', 'площадк', 'трал', 'tral')),
]
CATEGORIES = [
    ('food', ('meva', 'sabzavot', 'oziq', 'фрукт', 'овощ', 'продукт', 'мева', 'сабзавот', 'kartoshka', 'картош', 'piyoz', 'лук')),
    ('construction', ('sement', 'цемент', "g'isht", 'кирпич', 'stroy', 'строй', 'armatura', 'арматур', 'qum', 'песок', 'blok', 'блок')),
    ('furniture', ('mebel', 'мебел', 'мебель')),
    ('electronics', ('texnika', 'техника', 'электрон', 'elektron')),
]


@dataclass
class ParsedLoad:
    departure_city_id: int
    destination_city_id: int
    contact_phone: str = ''
    contact_username: str = ''
    weight_kg: Decimal = Decimal('0')
    price: Decimal | None = None
    currency: str = 'UZS'
    body_type: str = ''
    category: str = 'general'
    extra_city_ids: list[int] = field(default_factory=list)


THOUSANDS_RE = re.compile(r'\d{1,3}(?:[.,]\d{3})+')


def _decimal(raw: str) -> Decimal | None:
    try:
        raw = raw.replace(' ', '').replace(' ', '')
        if THOUSANDS_RE.fullmatch(raw):   # "4.500" / "13,800" are thousands, not decimals
            raw = raw.replace('.', '').replace(',', '')
        return Decimal(raw.replace(',', '.'))
    except (InvalidOperation, AttributeError):
        return None


def find_phone(text: str) -> str:
    for match in PHONE_RE.finditer(text):
        code = match.group(1)
        if code in UZ_MOBILE_CODES:
            return '+998' + ''.join(match.groups())
    match = PHONE_RU_KZ_RE.search(text)
    if match:
        return '+7' + ''.join(match.groups())
    return ''


def find_weight_kg(norm: str) -> Decimal:
    match = TONS_RE.search(norm)
    if match:
        tons = _decimal(match.group(2) or match.group(1))
        if tons is not None and Decimal('0.05') <= tons <= Decimal('60'):
            return (tons * 1000).quantize(Decimal('1'))
    match = KG_RE.search(norm)
    if match:
        kg = _decimal(match.group(1))
        if kg is not None and Decimal('1') <= kg <= Decimal('60000'):
            return kg.quantize(Decimal('1'))
    return Decimal('0')


# Sums that are not the freight rate: advance payments and GPS/seal fees.
SIDE_BEFORE_RE = re.compile(r'(avans|аванс|advance|предоплат|predoplat|oldindan)[^\n]{0,12}$')
SIDE_AFTER_RE = re.compile(r'^[^\n\d]{0,6}(gps|жпс|глонас|glonas|avans|аванс|advance|предоплат)')


def _is_side_payment(norm: str, match: re.Match) -> bool:
    return bool(SIDE_BEFORE_RE.search(norm[max(0, match.start() - 20):match.start()])
                or SIDE_AFTER_RE.search(norm[match.end():match.end() + 16]))


def find_price(norm: str) -> tuple[Decimal | None, str]:
    """The freight rate: the first sum that is not an advance or a GPS fee."""
    for match in USD_RE.finditer(norm):
        if _is_side_payment(norm, match):
            continue
        value = _decimal(match.group(1) or match.group(2))
        if value is not None and Decimal('10') <= value <= Decimal('50000'):
            return value, 'USD'
    for match in MLN_RE.finditer(norm):
        if _is_side_payment(norm, match):
            continue
        value = _decimal(match.group(1))
        if value is not None and Decimal('0.1') <= value <= Decimal('500'):
            return (value * 1_000_000).quantize(Decimal('1')), 'UZS'
    for match in SUM_RE.finditer(norm):
        if _is_side_payment(norm, match):
            continue
        value = _decimal(match.group(1))
        if value is not None and Decimal('50000') <= value <= Decimal('500000000'):
            return value, 'UZS'
    return None, 'UZS'


def _first_keyword(norm: str, table) -> str:
    for value, keywords in table:
        if any(re.search(r'(?<![a-zа-яўқғҳ])' + re.escape(k), norm) for k in keywords):
            return value
    return ''


PARENS_RE = re.compile(r'\([^)]*\)')


def find_route(text: str, cities: CityIndex) -> list[int]:
    """Cities of the first route line: the first line naming a known city, plus the next line
    when the destination is written there. Later lines often belong to other loads."""
    lines = [PARENS_RE.sub(' ', line) for line in text.splitlines() if line.strip()]
    for i, line in enumerate(lines):
        ids = cities.find(line)
        if not ids:
            continue
        if len(ids) < 2 and i + 1 < len(lines):
            ids += [c for c in cities.find(lines[i + 1]) if c not in ids]
        return ids
    return []


def parse_post(text: str, cities: CityIndex, ignore_usernames=()) -> tuple[ParsedLoad | None, str]:
    """(load, '') or (None, reason). ``ignore_usernames``: the source channel's own tag."""
    if not text or len(text) < 15:
        return None, 'too_short'
    norm = normalize(text)
    city_ids = find_route(text, cities)
    if len(city_ids) < 2:
        return None, 'no_route'
    phone = find_phone(text)
    ignored = {u.lower() for u in ignore_usernames}
    username = next((u for u in USERNAME_RE.findall(text) if u.lower() not in ignored), '')
    if not phone and not username:
        return None, 'no_contact'
    price, currency = find_price(norm)
    return ParsedLoad(
        departure_city_id=city_ids[0],
        destination_city_id=city_ids[1],
        extra_city_ids=city_ids[2:],
        contact_phone=phone,
        contact_username=username,
        weight_kg=find_weight_kg(norm),
        price=price,
        currency=currency,
        body_type=_first_keyword(norm, BODY_TYPES),
        category=_first_keyword(norm, CATEGORIES) or 'general',
    ), ''
