import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('users', '0020_account_deletion_request')]

    operations = [
        migrations.CreateModel(
            name='AccountDeletionReceipt',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('digest', models.CharField(editable=False, max_length=64, unique=True)),
                ('expires_at', models.DateTimeField(editable=False)),
                ('deletion', models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE, related_name='receipts', to='users.accountdeletionrequest',
                )),
            ],
        ),
    ]
