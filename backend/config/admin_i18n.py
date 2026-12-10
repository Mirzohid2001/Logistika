"""Canonical admin labels for Logivo.

Sidebar/app/model names come from model Meta with inconsistent casing.
Normalize through this map, then translate via gettext (msgid = English).
"""

from __future__ import annotations

from django.utils.translation import gettext as _

# lowercase source label -> English msgid used in locale catalogs
CANONICAL_LABELS: dict[str, str] = {
    # Apps
    "advertisements": "Advertisements",
    "auth": "Authentication and Authorization",
    "пользователи и группы": "Authentication and Authorization",
    "autentifikatsiya va avtorizatsiya": "Authentication and Authorization",
    "bids": "Bids",
    "chats": "Chats",
    "chatlar": "Chats",
    "content": "Content",
    "dispatcher": "Dispatcher",
    "locations": "Locations",
    "news": "News",
    "notifications": "Notifications",
    "orders": "Orders",
    "buyurtmalar": "Orders",
    "payments": "Payments",
    "to'lovlar": "Payments",
    "to‘lovlar": "Payments",
    "ratings": "Ratings",
    "subscriptions": "Subscriptions",
    "token blacklist": "Token blacklist",
    "updater": "Updater",
    "users": "Users",
    "foydalanuvchilar": "Users",
    "vehicles": "Vehicles",
    "transportlar": "Vehicles",
    # Models / plurals as shown in admin
    "advertisement": "Advertisement",
    "advertisements": "Advertisements",
    "advertisement execution": "Advertisement execution",
    "advertisement executions": "Advertisement executions",
    "driver availability": "Driver availability",
    "driver availabilitys": "Driver availabilities",
    "driver lane": "Driver lane",
    "driver lanes": "Driver lanes",
    "favorite advertisement": "Favorite advertisement",
    "favorite advertisements": "Favorite advertisements",
    "saved search": "Saved search",
    "saved searches": "Saved searches",
    "группа": "Group",
    "группы": "Groups",
    "group": "Group",
    "groups": "Groups",
    "bid": "Bid",
    "bids": "Bids",
    "chat": "Chat",
    "chats": "Chats",
    "chatlar": "Chats",
    "message": "Message",
    "messages": "Messages",
    "xabarlar": "Messages",
    "static content": "Static content",
    "static contents": "Static contents",
    "dispatcher assignment": "Dispatcher assignment",
    "dispatcher assignments": "Dispatcher assignments",
    "dispatcher exception action": "Dispatcher exception action",
    "dispatcher exception actions": "Dispatcher exception actions",
    "dispatcher note": "Dispatcher note",
    "dispatcher notes": "Dispatcher notes",
    "city": "City",
    "cities": "Cities",
    "country": "Country",
    "countries": "Countries",
    "news": "News",
    "notification": "Notification",
    "notifications": "Notifications",
    "notification preference": "Notification preference",
    "notification preferences": "Notification preferences",
    "push delivery queue": "Push delivery queue",
    "push delivery queues": "Push delivery queues",
    "user notification settings": "User notification settings",
    "user notification settingss": "User notification settings",
    "order": "Order",
    "orders": "Orders",
    "buyurtmalar": "Orders",
    "order document": "Order document",
    "order documents": "Order documents",
    "order location track": "Order location track",
    "order location tracks": "Order location tracks",
    "order proof of delivery": "Order proof of delivery",
    "order proof of deliveries": "Order proofs of delivery",
    "order return quality": "Order return quality",
    "order return qualities": "Order return qualities",
    "order status": "Order status",
    "order statuses": "Order statuses",
    "order tracking share link": "Order tracking share link",
    "order tracking share links": "Order tracking share links",
    "account balance": "Account balance",
    "account balances": "Account balances",
    "balance entry": "Balance entry",
    "balance entrys": "Balance entries",
    "balance entries": "Balance entries",
    "balance exchange rate settings": "Balance exchange rate settings",
    "balance reservation": "Balance reservation",
    "balance reservations": "Balance reservations",
    "ledger entry": "Ledger entry",
    "ledger entrys": "Ledger entries",
    "ledger entries": "Ledger entries",
    "order completion fee": "Order completion fee",
    "order completion fees": "Order completion fees",
    "prepaid order commission settings": "Prepaid order commission settings",
    "order escrow": "Order escrow",
    "order escrows": "Order escrows",
    "payment": "Payment",
    "payments": "Payments",
    "to'lovlar": "Payments",
    "payment history": "Payment history",
    "payment histories": "Payment histories",
    "wallet": "Wallet",
    "wallets": "Wallets",
    "complaint": "Complaint",
    "complaints": "Complaints",
    "rating": "Rating",
    "ratings": "Ratings",
    "marketplace trial account": "Marketplace trial account",
    "marketplace trial accounts": "Marketplace trial accounts",
    "subscription plan": "Subscription plan",
    "subscription plans": "Subscription plans",
    "trial device grant": "Trial device grant",
    "trial device grants": "Trial device grants",
    "user subscription": "User subscription",
    "user subscriptions": "User subscriptions",
    "blacklisted token": "Blacklisted token",
    "blacklisted tokens": "Blacklisted tokens",
    "outstanding token": "Outstanding token",
    "outstanding tokens": "Outstanding tokens",
    "update log": "Update log",
    "update logs": "Update logs",
    "company": "Company",
    "companys": "Companies",
    "companies": "Companies",
    "device fcm token": "Device FCM token",
    "device fcm tokens": "Device FCM tokens",
    "driver document": "Driver document",
    "driver documents": "Driver documents",
    "user": "User",
    "users": "Users",
    "vehicle": "Vehicle",
    "vehicles": "Vehicles",
}


def translate_admin_label(name: str) -> str:
    raw = (name or "").strip()
    if not raw:
        return raw
    key = raw.casefold()
    msgid = CANONICAL_LABELS.get(key, raw)
    return _(msgid)


def _spaced_object_name(object_name: str) -> str:
    import re

    return re.sub(r"(?<!^)(?=[A-Z])", " ", object_name).replace("_", " ").casefold().strip()


def _guess_plural(singular: str) -> str:
    if singular.endswith("y") and not singular.endswith(("ay", "ey", "oy", "uy")):
        return singular[:-1] + "ies"
    if singular.endswith(("s", "x", "z", "ch", "sh")):
        return singular + "es"
    if singular.endswith("settings"):
        return singular
    if singular == "news":
        return "news"
    if singular.endswith("delivery"):
        return singular[:-8] + "deliveries"
    if singular.endswith("quality"):
        return singular[:-7] + "qualities"
    if singular.endswith("history"):
        return singular[:-7] + "histories"
    if singular.endswith("entry"):
        return singular[:-5] + "entries"
    if singular.endswith("availability"):
        return singular[:-12] + "availabilities"
    return singular + "s"


# model_label -> (singular msgid, plural msgid)
MODEL_META_LABELS: dict[str, tuple[str, str]] = {
    "users.User": ("User", "Users"),
    "users.DriverDocument": ("Driver document", "Driver documents"),
    "users.DeviceFcmToken": ("Device FCM token", "Device FCM tokens"),
    "users.Company": ("Company", "Companies"),
    "vehicles.Vehicle": ("Vehicle", "Vehicles"),
    "advertisements.Advertisement": ("Advertisement", "Advertisements"),
    "advertisements.AdvertisementExecution": ("Advertisement execution", "Advertisement executions"),
    "advertisements.FavoriteAdvertisement": ("Favorite advertisement", "Favorite advertisements"),
    "advertisements.SavedSearch": ("Saved search", "Saved searches"),
    "advertisements.DriverAvailability": ("Driver availability", "Driver availabilities"),
    "advertisements.DriverLane": ("Driver lane", "Driver lanes"),
    "orders.OrderStatus": ("Order status", "Order statuses"),
    "orders.Order": ("Order", "Orders"),
    "orders.OrderLocationTrack": ("Order location track", "Order location tracks"),
    "orders.OrderProofOfDelivery": ("Order proof of delivery", "Order proofs of delivery"),
    "orders.OrderReturnQuality": ("Order return quality", "Order return qualities"),
    "orders.OrderDocument": ("Order document", "Order documents"),
    "orders.OrderTrackingShareLink": ("Order tracking share link", "Order tracking share links"),
    "bids.Bid": ("Bid", "Bids"),
    "locations.Country": ("Country", "Countries"),
    "locations.City": ("City", "Cities"),
    "news.News": ("News", "News"),
    "content.StaticContent": ("Static content", "Static contents"),
    "payments.BalanceExchangeRateSettings": ("Balance exchange rate settings", "Balance exchange rate settings"),
    "payments.AccountBalance": ("Account balance", "Account balances"),
    "payments.BalanceReservation": ("Balance reservation", "Balance reservations"),
    "payments.BalanceEntry": ("Balance entry", "Balance entries"),
    "payments.Payment": ("Payment", "Payments"),
    "payments.Wallet": ("Wallet", "Wallets"),
    "payments.LedgerEntry": ("Ledger entry", "Ledger entries"),
    "payments.OrderEscrow": ("Order escrow", "Order escrows"),
    "payments.PaymentHistory": ("Payment history", "Payment histories"),
    "payments.OrderCompletionFeeSettings": ("Prepaid order commission settings", "Prepaid order commission settings"),
    "payments.OrderCompletionFee": ("Order completion fee", "Order completion fees"),
    "chats.Chat": ("Chat", "Chats"),
    "chats.Message": ("Message", "Messages"),
    "ratings.Rating": ("Rating", "Ratings"),
    "ratings.Complaint": ("Complaint", "Complaints"),
    "dispatcher.DispatcherAssignment": ("Dispatcher assignment", "Dispatcher assignments"),
    "dispatcher.DispatcherNote": ("Dispatcher note", "Dispatcher notes"),
    "dispatcher.DispatcherExceptionAction": ("Dispatcher exception action", "Dispatcher exception actions"),
    "updater.UpdateLog": ("Update log", "Update logs"),
    "subscriptions.SubscriptionPlan": ("Subscription plan", "Subscription plans"),
    "subscriptions.UserSubscription": ("User subscription", "User subscriptions"),
    "subscriptions.MarketplaceTrialAccount": ("Marketplace trial account", "Marketplace trial accounts"),
    "subscriptions.TrialDeviceGrant": ("Trial device grant", "Trial device grants"),
    "auth.Group": ("Group", "Groups"),
    "token_blacklist.OutstandingToken": ("Outstanding token", "Outstanding tokens"),
    "token_blacklist.BlacklistedToken": ("Blacklisted token", "Blacklisted tokens"),
    "notifications.Notification": ("Notification", "Notifications"),
    "notifications.UserNotificationSettings": ("User notification settings", "User notification settings"),
    "notifications.NotificationPreference": ("Notification preference", "Notification preferences"),
    "notifications.PushDeliveryQueue": ("Push delivery queue", "Push delivery queues"),
}


def apply_model_meta_i18n(models) -> None:
    """Force admin-registered model Meta labels through gettext_lazy."""
    from django.utils.translation import gettext_lazy as _lazy

    for model in models:
        label = model._meta.label
        if label in MODEL_META_LABELS:
            singular, plural = MODEL_META_LABELS[label]
        else:
            singular_key = _spaced_object_name(model._meta.object_name)
            singular = CANONICAL_LABELS.get(singular_key, singular_key)
            plural_key = _guess_plural(singular_key)
            plural = CANONICAL_LABELS.get(plural_key, CANONICAL_LABELS.get(plural_key.rstrip("s") + "s", plural_key))
            # Title-case fallback for unknown keys
            if singular == singular_key:
                singular = singular_key[:1].upper() + singular_key[1:] if singular_key else singular_key
            if plural == plural_key:
                plural = plural_key[:1].upper() + plural_key[1:] if plural_key else plural_key
        model._meta.verbose_name = _lazy(singular)
        model._meta.verbose_name_plural = _lazy(plural)
        # Keep app verbose_name translated too when possible.
        app_key = str(model._meta.app_config.verbose_name).casefold()
        app_msgid = CANONICAL_LABELS.get(app_key) or CANONICAL_LABELS.get(model._meta.app_label)
        if app_msgid:
            model._meta.app_config.verbose_name = _lazy(app_msgid)


# English msgid -> (ru, uz)
ADMIN_LABEL_TRANSLATIONS: dict[str, tuple[str, str]] = {
    "Advertisements": ("Объявления", "E’lonlar"),
    "Advertisement": ("Объявление", "E’lon"),
    "Advertisement execution": ("Показы объявлений", "E’lon ko‘rsatishlar"),
    "Advertisement executions": ("Показы объявлений", "E’lon ko‘rsatishlar"),
    "Driver availability": ("Доступность водителя", "Haydovchi mavjudligi"),
    "Driver availabilities": ("Доступность водителей", "Haydovchi mavjudligi"),
    "Driver lane": ("Маршрут водителя", "Haydovchi yo‘nalishi"),
    "Driver lanes": ("Маршруты водителей", "Haydovchi yo‘nalishlari"),
    "Favorite advertisement": ("Избранное объявление", "Sevimli e’lon"),
    "Favorite advertisements": ("Избранные объявления", "Sevimli e’lonlar"),
    "Saved search": ("Сохранённый поиск", "Saqlangan qidiruv"),
    "Saved searches": ("Сохранённые поиски", "Saqlangan qidiruvlar"),
    "Authentication and Authorization": ("Аутентификация и авторизация", "Autentifikatsiya va avtorizatsiya"),
    "Group": ("Группа", "Guruh"),
    "Groups": ("Группы", "Guruhlar"),
    "Bids": ("Ставки", "Takliflar"),
    "Bid": ("Ставка", "Taklif"),
    "Chats": ("Чаты", "Chatlar"),
    "Chat": ("Чат", "Chat"),
    "Messages": ("Сообщения", "Xabarlar"),
    "Message": ("Сообщение", "Xabar"),
    "Content": ("Контент", "Kontent"),
    "Static content": ("Статический контент", "Statik kontent"),
    "Static contents": ("Статический контент", "Statik kontentlar"),
    "Dispatcher": ("Диспетчер", "Dispatcher"),
    "Dispatcher assignment": ("Назначение диспетчера", "Dispatcher biriktirish"),
    "Dispatcher assignments": ("Назначения диспетчеров", "Dispatcher biriktirishlar"),
    "Dispatcher exception action": ("Действие по исключению", "Dispatcher istisno amali"),
    "Dispatcher exception actions": ("Действия по исключениям", "Dispatcher istisno amallari"),
    "Dispatcher note": ("Заметка диспетчера", "Dispatcher izohi"),
    "Dispatcher notes": ("Заметки диспетчера", "Dispatcher izohlari"),
    "Locations": ("Локации", "Lokatsiyalar"),
    "City": ("Город", "Shahar"),
    "Cities": ("Города", "Shaharlar"),
    "Country": ("Страна", "Mamlakat"),
    "Countries": ("Страны", "Mamlakatlar"),
    "News": ("Новости", "Yangiliklar"),
    "Notifications": ("Уведомления", "Bildirishnomalar"),
    "Notification": ("Уведомление", "Bildirishnoma"),
    "Notification preference": ("Настройка уведомлений", "Bildirishnoma sozlamasi"),
    "Notification preferences": ("Настройки уведомлений", "Bildirishnoma sozlamalari"),
    "Push delivery queue": ("Очередь push", "Push navbati"),
    "Push delivery queues": ("Очереди push", "Push navbatlari"),
    "User notification settings": ("Настройки уведомлений пользователя", "Foydalanuvchi bildirishnoma sozlamalari"),
    "Orders": ("Заказы", "Buyurtmalar"),
    "Order": ("Заказ", "Buyurtma"),
    "Order document": ("Документ заказа", "Buyurtma hujjati"),
    "Order documents": ("Документы заказа", "Buyurtma hujjatlari"),
    "Order location track": ("Трек локации заказа", "Buyurtma lokatsiya treki"),
    "Order location tracks": ("Треки локации заказа", "Buyurtma lokatsiya treklari"),
    "Order proof of delivery": ("Подтверждение доставки", "Yetkazib berish tasdiqi"),
    "Order proofs of delivery": ("Подтверждения доставки", "Yetkazib berish tasdiqlari"),
    "Order return quality": ("Качество возврата", "Qaytarish sifati"),
    "Order return qualities": ("Качество возвратов", "Qaytarish sifatlari"),
    "Order status": ("Статус заказа", "Buyurtma holati"),
    "Order statuses": ("Статусы заказов", "Buyurtma holatlari"),
    "Order tracking share link": ("Ссылка трекинга", "Kuzatuv ulashish havolasi"),
    "Order tracking share links": ("Ссылки трекинга", "Kuzatuv ulashish havolalari"),
    "Payments": ("Платежи", "To‘lovlar"),
    "Payment": ("Платёж", "To‘lov"),
    "Account balance": ("Баланс счёта", "Hisob balansi"),
    "Account balances": ("Балансы счетов", "Hisob balanslari"),
    "Balance entry": ("Запись баланса", "Balans yozuvi"),
    "Balance entries": ("Записи баланса", "Balans yozuvlari"),
    "Balance exchange rate settings": ("Настройки курса баланса", "Balans kursi sozlamalari"),
    "Balance reservation": ("Резерв баланса", "Balans rezervi"),
    "Balance reservations": ("Резервы баланса", "Balans rezervlari"),
    "Ledger entry": ("Запись ledger", "Ledger yozuvi"),
    "Ledger entries": ("Записи ledger", "Ledger yozuvlari"),
    "Order completion fee": ("Сервисный сбор", "Xizmat to‘lovi"),
    "Order completion fees": ("Сервисные сборы", "Xizmat to‘lovlari"),
    "Prepaid order commission settings": ("Настройки предоплаченной комиссии", "Oldindan to‘lov komissiya sozlamalari"),
    "Order escrow": ("Эскроу заказа", "Buyurtma eskrou"),
    "Order escrows": ("Эскроу заказов", "Buyurtma eskrou"),
    "Payment history": ("История платежей", "To‘lov tarixi"),
    "Payment histories": ("Истории платежей", "To‘lov tarixlari"),
    "Wallet": ("Кошелёк", "Hamyon"),
    "Wallets": ("Кошельки", "Hamyonlar"),
    "Ratings": ("Рейтинги", "Reytinglar"),
    "Rating": ("Рейтинг", "Reyting"),
    "Complaint": ("Жалоба", "Shikoyat"),
    "Complaints": ("Жалобы", "Shikoyatlar"),
    "Subscriptions": ("Подписки", "Obunalar"),
    "Marketplace trial account": ("Trial-аккаунт маркетплейса", "Marketplace trial akkaunt"),
    "Marketplace trial accounts": ("Trial-аккаунты маркетплейса", "Marketplace trial akkauntlar"),
    "Subscription plan": ("Тарифный план", "Obuna tarifi"),
    "Subscription plans": ("Тарифные планы", "Obuna tariflari"),
    "Trial device grant": ("Trial на устройство", "Trial qurilma ruxsati"),
    "Trial device grants": ("Trial на устройства", "Trial qurilma ruxsatlari"),
    "User subscription": ("Подписка пользователя", "Foydalanuvchi obunasi"),
    "User subscriptions": ("Подписки пользователей", "Foydalanuvchi obunalari"),
    "Token blacklist": ("Чёрный список токенов", "Token qora ro‘yxati"),
    "Blacklisted token": ("Заблокированный токен", "Bloklangan token"),
    "Blacklisted tokens": ("Заблокированные токены", "Bloklangan tokenlar"),
    "Outstanding token": ("Активный токен", "Faol token"),
    "Outstanding tokens": ("Активные токены", "Faol tokenlar"),
    "Updater": ("Updater", "Updater"),
    "Update log": ("Лог обновлений", "Yangilanish logi"),
    "Update logs": ("Логи обновлений", "Yangilanish loglari"),
    "Users": ("Пользователи", "Foydalanuvchilar"),
    "User": ("Пользователь", "Foydalanuvchi"),
    "Company": ("Компания", "Kompaniya"),
    "Companies": ("Компании", "Kompaniyalar"),
    "Device FCM token": ("FCM-токен устройства", "Qurilma FCM tokeni"),
    "Device FCM tokens": ("FCM-токены устройств", "Qurilma FCM tokenlari"),
    "Driver document": ("Документ водителя", "Haydovchi hujjati"),
    "Driver documents": ("Документы водителя", "Haydovchi hujjatlari"),
    "Vehicles": ("Транспорт", "Transportlar"),
    "Vehicle": ("Транспорт", "Transport"),
    "Control panel": ("Панель управления", "Boshqaruv paneli"),
    "Logistika Admin Panel": ("Панель администратора Logistika", "Logistika Admin Panel"),
    "Logistika Admin": ("Logistika Admin", "Logistika Admin"),
    "Language": ("Язык", "Til"),
}
