from django.db import models


class CargoImportAccount(models.Model):
    """Singleton: the Telegram user account that reads the source channels (Telethon)."""

    api_id = models.PositiveIntegerField(null=True, blank=True)
    api_hash = models.CharField(max_length=64, blank=True, default='')
    session = models.TextField(blank=True, default='', help_text='Telethon StringSession (secret).')
    phone = models.CharField(max_length=20, blank=True, default='')
    is_enabled = models.BooleanField(default=True)
    last_run_at = models.DateTimeField(null=True, blank=True)
    last_error = models.TextField(blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'cargo_import_account'
        verbose_name = 'Cargo import account'
        verbose_name_plural = 'Cargo import account'

    def save(self, *args, **kwargs):
        self.pk = 1
        return super().save(*args, **kwargs)

    @classmethod
    def load(cls) -> 'CargoImportAccount':
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    @property
    def is_ready(self) -> bool:
        return bool(self.is_enabled and self.api_id and self.api_hash and self.session)

    def __str__(self):
        return f'Cargo import account ({self.phone or "not logged in"})'


class CargoImportSource(models.Model):
    """A public Telegram channel or group the loads are read from."""

    username = models.CharField(max_length=64, unique=True, help_text='Without @, e.g. yuk_markazi')
    title = models.CharField(max_length=255, blank=True, default='')
    is_active = models.BooleanField(default=True)
    last_message_id = models.BigIntegerField(default=0)
    last_checked_at = models.DateTimeField(null=True, blank=True)
    imported_count = models.PositiveIntegerField(default=0)
    skipped_count = models.PositiveIntegerField(default=0)
    last_error = models.CharField(max_length=500, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'cargo_import_sources'
        ordering = ['username']

    def save(self, *args, **kwargs):
        self.username = (self.username or '').strip().lstrip('@').split('/')[-1]
        return super().save(*args, **kwargs)

    def __str__(self):
        return f'@{self.username}'


class ImportedCargoPost(models.Model):
    STATUS_IMPORTED = 'imported'
    STATUS_SKIPPED = 'skipped'
    STATUS_DUPLICATE = 'duplicate'
    STATUS_CHOICES = [
        (STATUS_IMPORTED, 'Imported'),
        (STATUS_SKIPPED, 'Skipped'),
        (STATUS_DUPLICATE, 'Duplicate'),
    ]

    source = models.ForeignKey(CargoImportSource, on_delete=models.CASCADE, related_name='posts')
    message_id = models.BigIntegerField()
    posted_at = models.DateTimeField()
    text = models.TextField()
    fingerprint = models.CharField(max_length=40, db_index=True)
    status = models.CharField(max_length=12, choices=STATUS_CHOICES)
    reason = models.CharField(max_length=40, blank=True, default='')
    advertisement = models.OneToOneField(
        'advertisements.Advertisement', null=True, blank=True, on_delete=models.SET_NULL, related_name='import_post',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'cargo_import_posts'
        ordering = ['-posted_at']
        constraints = [
            models.UniqueConstraint(fields=['source', 'message_id'], name='cargo_import_post_unique_message'),
        ]
        indexes = [models.Index(fields=['status', 'created_at'])]

    @property
    def url(self) -> str:
        return f'https://t.me/{self.source.username}/{self.message_id}'

    def __str__(self):
        return f'{self.source} #{self.message_id} ({self.status})'
