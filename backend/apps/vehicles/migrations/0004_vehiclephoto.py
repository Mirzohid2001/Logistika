from django.db import migrations, models
import django.db.models.deletion


def copy_cover_photos(apps, schema_editor):
    """Existing single photos become the first entry of the new gallery (same file)."""
    Vehicle = apps.get_model('vehicles', 'Vehicle')
    VehiclePhoto = apps.get_model('vehicles', 'VehiclePhoto')
    for vehicle in Vehicle.objects.exclude(photo='').exclude(photo__isnull=True).iterator():
        VehiclePhoto.objects.create(vehicle=vehicle, image=vehicle.photo.name, position=0)


class Migration(migrations.Migration):

    dependencies = [
        ('vehicles', '0003_vehicle_capabilities'),
    ]

    operations = [
        migrations.CreateModel(
            name='VehiclePhoto',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('image', models.ImageField(upload_to='vehicles/photos/')),
                ('position', models.IntegerField(default=0)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('vehicle', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='photos', to='vehicles.vehicle')),
            ],
            options={
                'db_table': 'vehicle_photos',
                'ordering': ['position', 'id'],
            },
        ),
        migrations.RunPython(copy_cover_photos, migrations.RunPython.noop),
    ]
