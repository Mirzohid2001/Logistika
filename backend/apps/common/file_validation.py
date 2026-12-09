from __future__ import annotations

from pathlib import Path

from PIL import Image, UnidentifiedImageError

MAX_VERIFICATION_IMAGE_BYTES = 10 * 1024 * 1024
MAX_VERIFICATION_IMAGE_PIXELS = 40_000_000
ALLOWED_VERIFICATION_IMAGE_TYPES = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
}
ALLOWED_VERIFICATION_IMAGE_FORMATS = {
    'JPEG': 'jpg',
    'PNG': 'png',
    'WEBP': 'webp',
}


class VerificationImageError(ValueError):
    messages = {
        'missing': {
            'uz': 'Hujjat rasmi topilmadi',
            'ru': 'Фотография документа не найдена',
            'en': 'The document image is missing',
        },
        'empty': {
            'uz': "Bo'sh fayl yuborib bo'lmaydi",
            'ru': 'Файл пустой',
            'en': 'The file is empty',
        },
        'file_size': {
            'uz': 'Har bir hujjat rasmi 10 MB dan oshmasligi kerak',
            'ru': 'Каждая фотография документа должна быть не больше 10 МБ',
            'en': 'Each document image must be 10 MB or smaller',
        },
        'content_type': {
            'uz': 'Faqat JPG, PNG yoki WEBP rasm yuborish mumkin',
            'ru': 'Загрузите изображение в формате JPG, PNG или WEBP',
            'en': 'Upload a JPG, PNG, or WEBP image',
        },
        'format': {
            'uz': "Rasm formati qo'llab-quvvatlanmaydi",
            'ru': 'Формат изображения не поддерживается',
            'en': 'The image format is not supported',
        },
        'dimensions': {
            'uz': "Rasm o'lchami juda katta yoki noto'g'ri",
            'ru': 'Изображение слишком большое или имеет недопустимые размеры',
            'en': 'The image is too large or has invalid dimensions',
        },
        'invalid': {
            'uz': 'Fayl haqiqiy rasm emas yoki buzilgan',
            'ru': 'Файл повреждён или не является изображением',
            'en': 'The file is corrupt or is not an image',
        },
        'extension': {
            'uz': 'Fayl kengaytmasi rasm formatiga mos emas',
            'ru': 'Расширение файла не соответствует формату изображения',
            'en': 'The file extension does not match the image format',
        },
        'mismatch': {
            'uz': 'Fayl turi va rasm formati bir-biriga mos emas',
            'ru': 'Тип файла не соответствует формату изображения',
            'en': 'The file type does not match the image format',
        },
    }

    def __init__(self, code):
        self.code = code
        # Keep the existing Uzbek messages for callers that use str(error).
        super().__init__(self.localized('uz'))

    def localized(self, language):
        return self.messages[self.code][language]


def validate_verification_image(uploaded_file) -> str:
    """Validate verification content and return a safe file extension."""
    if not uploaded_file:
        raise VerificationImageError('missing')
    if uploaded_file.size <= 0:
        raise VerificationImageError('empty')
    if uploaded_file.size > MAX_VERIFICATION_IMAGE_BYTES:
        raise VerificationImageError('file_size')

    content_type = str(getattr(uploaded_file, 'content_type', '') or '').lower()
    if content_type not in ALLOWED_VERIFICATION_IMAGE_TYPES:
        raise VerificationImageError('content_type')

    try:
        uploaded_file.seek(0)
        with Image.open(uploaded_file) as image:
            image_format = str(image.format or '').upper()
            if image_format not in ALLOWED_VERIFICATION_IMAGE_FORMATS:
                raise VerificationImageError('format')
            width, height = image.size
            if width <= 0 or height <= 0 or width * height > MAX_VERIFICATION_IMAGE_PIXELS:
                raise VerificationImageError('dimensions')
            image.verify()
    except Image.DecompressionBombError as exc:
        raise VerificationImageError('dimensions') from exc
    except (UnidentifiedImageError, OSError, SyntaxError) as exc:
        raise VerificationImageError('invalid') from exc
    finally:
        uploaded_file.seek(0)

    detected_extension = ALLOWED_VERIFICATION_IMAGE_FORMATS[image_format]
    declared_extension = ALLOWED_VERIFICATION_IMAGE_TYPES[content_type]
    source_extension = Path(str(getattr(uploaded_file, 'name', '') or '')).suffix.lower().lstrip('.')
    if source_extension == 'jpeg':
        source_extension = 'jpg'
    if source_extension and source_extension not in {'jpg', 'png', 'webp'}:
        raise VerificationImageError('extension')
    if declared_extension != detected_extension or (source_extension and source_extension != detected_extension):
        raise VerificationImageError('mismatch')
    return detected_extension
