/** Uzbek (Latin) translations keyed by the Russian source string. */
const uz: Record<string, string> = {
  // Logout
  "Выйти из аккаунта": "Akkauntdan chiqish",
  "Выйти из аккаунта? Чтобы вернуться, нажмите «Войти через Telegram».": "Akkauntdan chiqasizmi? Qaytish uchun «Telegram orqali kirish» tugmasini bosing.",
  "Вы вышли из аккаунта.": "Siz akkauntdan chiqdingiz.",
  // Period filter and Telegram-only sign-in
  'Другой способ': "Boshqa usul",
  'Свой период': "O'z davri",
  'Вход только через Telegram. Откройте приложение в боте.': "Kirish faqat Telegram orqali. Ilovani botda oching.",
  'Открыть @{bot}': "@{bot} ni ochish",
  // Telegram sign-in errors
  'Откройте приложение через бота в Telegram.': "Ilovani Telegramdagi bot orqali oching.",
  'Не удалось проверить данные Telegram. Закройте и снова откройте приложение.': "Telegram ma'lumotlarini tekshirib bo'lmadi. Ilovani yopib, qayta oching.",
  'Сессия Telegram устарела. Закройте и снова откройте приложение.': "Telegram seansi eskirgan. Ilovani yopib, qayta oching.",
  'Можно поделиться только своим номером телефона.': "Faqat o'z telefon raqamingizni yuborishingiz mumkin.",
  'Нужен узбекский номер телефона (+998).': "O'zbekiston telefon raqami kerak (+998).",
  'Этот номер уже привязан к другому аккаунту Telegram.': "Bu raqam boshqa Telegram akkauntiga bog'langan.",
  'Аккаунт заблокирован. Обратитесь в поддержку.': "Akkaunt bloklangan. Qo'llab-quvvatlash xizmatiga murojaat qiling.",
  'ИНН должен состоять из 9 цифр.': "STIR 9 ta raqamdan iborat bo'lishi kerak.",
  'Аккаунт с этим ИНН уже существует. Войдите в него.': "Bu STIR bilan akkaunt allaqachon mavjud. Unga kiring.",
  'Вход через Telegram временно недоступен.': "Telegram orqali kirish vaqtincha ishlamayapti.",
  // format.ts — units, currency
  '{amount} сум': "{amount} so'm",
  '{value} т': '{value} t',
  '{value} кг': '{value} kg',
  'Без имени': 'Ismsiz',

  // format.ts — cargo categories
  'Генеральный': 'Umumiy',
  'Мебель': 'Mebel',
  'Продукты': 'Oziq-ovqat',
  'Электроника': 'Elektronika',
  'Стройматериалы': "Qurilish mollari",
  'Документы': 'Hujjatlar',
  'Хрупкий': "Mo'rt",
  'Другое': 'Boshqa',

  // format.ts — body types
  'Тент': 'Tent',
  'Рефрижератор': 'Refrijerator',
  'Цистерна': 'Sisterna',
  'Открытый': 'Ochiq',
  'Фургон': 'Furgon',
  'Другой': 'Boshqa',

  // format.ts — order statuses
  'Новый': 'Yangi',
  'Ждёт подтверждения': 'Tasdiq kutilmoqda',
  'Подтверждён': 'Tasdiqlangan',
  'Едет на погрузку': 'Yuklashga ketmoqda',
  'В пути': "Yo'lda",
  'Выполнен': 'Bajarildi',
  'Отклонён': 'Rad etildi',
  'Остановлен': "To'xtatildi",
  'Отменён': 'Bekor qilingan',

  // format.ts — bid states
  'Принята': 'Qabul qilindi',
  'Отклонена клиентом': 'Mijoz rad etdi',
  'Отозвана': 'Qaytarib olindi',
  'Встречная цена клиента': 'Mijozning qarshi narxi',
  'Ожидает ответа': 'Javob kutilmoqda',

  // components/ui.tsx
  'Загрузка': 'Yuklanmoqda',
  'Что-то пошло не так': "Nimadir noto'g'ri ketdi",
  'Назад': 'Orqaga',

  // App.tsx
  'Mini App доступен клиентам и водителям. Для роли диспетчера и оператора используйте мобильное приложение или панель управления.':
    "Mini App mijozlar va haydovchilar uchun. Dispetcher va operatorlar mobil ilova yoki boshqaruv panelidan foydalansin.",
  'Грузы': 'Yuklar',
  'Ставки': 'Takliflar',
  'Мои грузы': 'Mening yuklarim',
  'Заказы': 'Buyurtmalar',
  'Чаты': 'Chatlar',
  'Профиль': 'Profil',

  // screens/Login.tsx
  'Клиент': 'Mijoz',
  'Водитель': 'Haydovchi',
  'Без номера телефона вход невозможен.': "Telefon raqamisiz kirib bo'lmaydi.",
  'Новый аккаунт. Кто вы?': 'Yangi akkaunt. Siz kimsiz?',
  'Отправляю грузы': "Yuk jo'nataman",
  'Перевожу грузы': 'Yuk tashiyman',
  'ИНН компании (9 цифр)': 'Kompaniya STIR (9 raqam)',
  'Зарегистрироваться': "Ro'yxatdan o'tish",
  'Грузоперевозки по Узбекистану прямо в Telegram': "O'zbekiston bo'ylab yuk tashish — to'g'ridan-to'g'ri Telegramda",
  'Поделитесь номером телефона (+998), чтобы войти или создать аккаунт.':
    'Kirish yoki akkaunt yaratish uchun telefon raqamingizni (+998) ulashing.',
  'Поделиться номером': 'Raqamni ulashish',
  'Войти через Telegram': 'Telegram orqali kirish',
  'Откройте приложение через бота в Telegram или войдите по паролю':
    'Ilovani Telegramdagi bot orqali oching yoki parol bilan kiring',
  'Телефон': 'Telefon',
  'Пароль': 'Parol',
  'Войти': 'Kirish',
  'Демо-аккаунты (только локально)': 'Demo akkauntlar (faqat lokal)',

  // screens/Profile.tsx
  'Документы не загружены': 'Hujjatlar yuklanmagan',
  'На проверке': 'Tekshiruvda',
  'Проверен': 'Tasdiqlangan',
  'Отклонено': "Rad etilgan",
  'ИНН сохранён': 'STIR saqlandi',
  'Компания': 'Kompaniya',
  'ИНН': 'STIR',
  'Сохранить': 'Saqlash',
  'Аккаунт': 'Akkaunt',
  'Уведомления': 'Bildirishnomalar',
  'Баланс и платежи': "Balans va to'lovlar",
  'Загрузка…': 'Yuklanmoqda…',
  'Заказы: {amount}': 'Buyurtmalar: {amount}',
  'Комиссия: {amount}': 'Komissiya: {amount}',
  'Мои машины': 'Mening mashinalarim',
  'Отзывы и жалобы': 'Sharhlar va shikoyatlar',
  '★ {rating} · {count} оценок': '★ {rating} · {count} ta baho',
  'Язык': 'Til',
  'Выйти': 'Chiqish',

  // screens/Reviews.tsx
  'Ожидает': 'Kutilmoqda',
  'На рассмотрении': "Ko'rib chiqilmoqda",
  'Решена': "Hal qilingan",
  'Отклонена': "Rad etilgan",
  '{count} оценок': '{count} ta baho',
  'Отзывы обо мне': 'Men haqimdagi sharhlar',
  'Мои жалобы': 'Shikoyatlarim',
  'Жалобы на меня': 'Menga shikoyatlar',
  'Отзывов пока нет. Они появляются после завершённых заказов.':
    "Hozircha sharhlar yo'q. Ular buyurtmalar yakunlangach paydo bo'ladi.",
  'Вы не подавали жалоб.': 'Siz shikoyat yubormagansiz.',
  'Жалоб на вас нет.': "Sizga shikoyatlar yo'q.",
  'Заказ №{id} · на {name} · {date}': 'Buyurtma №{id} · {name}ga · {date}',
  'Заказ №{id} · от {name} · {date}': 'Buyurtma №{id} · {name}dan · {date}',

  // screens/Complaint.tsx
  'Оплата': "To'lov",
  'Поведение': 'Xulq-atvor',
  'Повреждение груза': "Yuk shikastlanishi",
  'Связь': 'Aloqa',
  'Жалоба отправлена': 'Shikoyat yuborildi',
  'Жалоба': 'Shikoyat',
  'Заказ №{id}. Жалоба на: {name}. Её рассмотрит модератор, по одному заказу можно подать одну жалобу.':
    "Buyurtma №{id}. Shikoyat: {name}. Uni moderator ko'rib chiqadi. Bitta buyurtma bo'yicha bitta shikoyat yuborish mumkin.",
  'Что произошло': "Nima bo'ldi",
  'Опишите ситуацию: даты, суммы, что именно пошло не так':
    "Vaziyatni tasvirlang: sanalar, summalar, aynan nima noto'g'ri ketdi",
  'Отправляем…': 'Yuborilmoqda…',
  'Отправить жалобу': 'Shikoyat yuborish',
};

export default uz;
