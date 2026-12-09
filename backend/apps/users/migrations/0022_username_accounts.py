from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('users', '0021_account_deletion_receipt')]

    operations = [
        migrations.AlterField(
            model_name='user',
            name='phone',
            field=models.CharField(blank=True, max_length=20, null=True, unique=True),
        ),
        migrations.AddField(
            model_name='user',
            name='login_name',
            field=models.CharField(blank=True, max_length=24, null=True, unique=True),
        ),
        migrations.AddConstraint(
            model_name='user',
            constraint=models.CheckConstraint(
                condition=models.Q(login_name__isnull=True) | models.Q(login_name__regex=r'^[a-z][a-z0-9._-]{3,23}$'),
                name='user_valid_login_name',
            ),
        ),
    ]
