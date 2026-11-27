from django.db import migrations, models


def dedupe_pending_payouts(apps, schema_editor):
    DriverPayoutRequest = apps.get_model('users', 'DriverPayoutRequest')
    seen_users = set()
    # Keep the oldest pending request per user; reject the rest.
    pending = (
        DriverPayoutRequest.objects
        .filter(status='pending')
        .order_by('user_id', 'created_at', 'id')
    )
    for payout in pending.iterator():
        if payout.user_id in seen_users:
            payout.status = 'rejected'
            note = 'Auto-rejected before unique pending payout constraint.'
            payout.admin_note = f'{payout.admin_note}\n{note}'.strip() if payout.admin_note else note
            payout.save(update_fields=['status', 'admin_note', 'updated_at'])
        else:
            seen_users.add(payout.user_id)


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0017_user_telegram_identity'),
    ]

    operations = [
        migrations.RunPython(dedupe_pending_payouts, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name='driverpayoutrequest',
            constraint=models.UniqueConstraint(
                condition=models.Q(('status', 'pending')),
                fields=('user',),
                name='unique_pending_driver_payout_per_user',
            ),
        ),
    ]
