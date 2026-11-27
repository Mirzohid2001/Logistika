from django.conf import settings
from django.db import models


class IdempotentRequest(models.Model):
    """Stores the first successful response for a client Idempotency-Key."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='idempotent_requests',
    )
    key = models.CharField(max_length=128)
    path = models.CharField(max_length=255, blank=True, default='')
    response_status = models.PositiveSmallIntegerField()
    response_body = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'idempotent_requests'
        constraints = [
            models.UniqueConstraint(fields=['user', 'key'], name='unique_user_idempotency_key'),
        ]
        indexes = [
            models.Index(fields=['user', 'created_at'], name='idempotent_user_created_idx'),
        ]

    def __str__(self):
        return f'{self.user_id}:{self.key} -> {self.response_status}'
