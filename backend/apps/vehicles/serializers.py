from rest_framework import serializers
from django.core.files.storage import default_storage

from .models import Vehicle, VehiclePhoto
from apps.common.file_validation import validate_verification_image

MAX_PHOTOS = VehiclePhoto.MAX_PER_VEHICLE
TOO_MANY_PHOTOS = f'Mashina uchun eng ko\'pi {MAX_PHOTOS} ta rasm yuklash mumkin'


def sync_cover_photo(vehicle):
    """Keep ``Vehicle.photo`` (used by older clients) pointing at the first gallery photo."""
    first = vehicle.photos.order_by('position', 'id').first()
    name = first.image.name if first else ''
    if (vehicle.photo.name or '') != name:
        vehicle.photo.name = name or None
        vehicle.save(update_fields=['photo', 'updated_at'])


def add_vehicle_photos(vehicle, files, *, first=False):
    """Store uploaded angles; ``first`` puts them in front (a legacy cover replacement)."""
    if not files:
        return []
    existing = vehicle.photos.order_by('position', 'id')
    if first:
        start = (existing.first().position if existing.exists() else 0) - len(files)
    else:
        last = existing.last()
        start = (last.position + 1) if last else 0
    created = []
    try:
        for offset, upload in enumerate(files):
            created.append(VehiclePhoto.objects.create(vehicle=vehicle, image=upload, position=start + offset))
    except Exception:
        for photo in created:
            photo.image.delete(save=False)
            photo.delete()
        raise
    return created


def remove_vehicle_photos(vehicle, photo_ids):
    """Delete the given angles; files are removed after the cover is re-pointed."""
    doomed = list(vehicle.photos.filter(id__in=photo_ids))
    names = [p.image.name for p in doomed]
    VehiclePhoto.objects.filter(id__in=[p.id for p in doomed]).delete()
    sync_cover_photo(vehicle)
    still_used = set(VehiclePhoto.objects.filter(image__in=names).values_list('image', flat=True))
    for name in names:
        if name and name not in still_used and name != (vehicle.photo.name or ''):
            default_storage.delete(name)


class VehicleSerializer(serializers.ModelSerializer):
    photos = serializers.SerializerMethodField()

    class Meta:
        model = Vehicle
        fields = [
            'id', 'user', 'model', 'make', 'number', 'photo', 'photos', 'document_photos',
            'cargo_volume', 'load_capacity', 'body_type', 'has_adr', 'is_reefer',
            'is_heavy_haul', 'is_verified', 'verification_status', 'created_at', 'updated_at',
        ]
        read_only_fields = ['id', 'user', 'is_verified', 'verification_status', 'created_at', 'updated_at']

    def get_photos(self, obj):
        request = self.context.get('request')
        result = []
        for photo in obj.photos.all():
            url = photo.image.url
            result.append({'id': photo.id, 'url': request.build_absolute_uri(url) if request else url})
        return result


class VehicleCreateSerializer(serializers.ModelSerializer):
    document_photos = serializers.ListField(
        child=serializers.ImageField(required=False),
        required=False,
        allow_empty=True
    )
    photos = serializers.ListField(child=serializers.ImageField(), required=False, allow_empty=True)
    remove_photos = serializers.ListField(child=serializers.IntegerField(), required=False, allow_empty=True)

    class Meta:
        model = Vehicle
        fields = [
            'model', 'make', 'number', 'photo', 'photos', 'remove_photos', 'cargo_volume', 'load_capacity',
            'body_type', 'has_adr', 'is_reefer', 'is_heavy_haul', 'document_photos',
        ]

    def validate_photos(self, value):
        if len(value) > MAX_PHOTOS:
            raise serializers.ValidationError(TOO_MANY_PHOTOS)
        for photo in value:
            try:
                validate_verification_image(photo)
            except ValueError as exc:
                raise serializers.ValidationError(str(exc)) from exc
        return value

    def validate(self, attrs):
        if attrs.get('body_type') == 'reefer':
            attrs['is_reefer'] = True
        return attrs

    def validate_document_photos(self, value):
        if len(value) > 5:
            raise serializers.ValidationError('Eng ko\'pi 5 ta hujjat rasmi yuborish mumkin')
        for photo in value:
            try:
                validate_verification_image(photo)
            except ValueError as exc:
                raise serializers.ValidationError(str(exc)) from exc
        return value

    @staticmethod
    def _save_document_photos(vehicle, document_photos):
        import uuid

        saved_paths = []
        try:
            for photo in document_photos:
                extension = validate_verification_image(photo)
                file_name = f'vehicles/documents/{vehicle.id}/{uuid.uuid4().hex}.{extension}'
                saved_paths.append(default_storage.save(file_name, photo))
        except Exception:
            for saved_path in saved_paths:
                default_storage.delete(saved_path)
            raise
        return saved_paths
    
    def create(self, validated_data):
        document_photos = validated_data.pop('document_photos', [])
        validated_data.pop('remove_photos', None)
        legacy_cover = validated_data.pop('photo', None)
        photos = ([legacy_cover] if legacy_cover else []) + validated_data.pop('photos', [])
        if len(photos) > MAX_PHOTOS:
            raise serializers.ValidationError({'photos': [TOO_MANY_PHOTOS]})
        vehicle = Vehicle.objects.create(**validated_data)

        try:
            add_vehicle_photos(vehicle, photos)
            sync_cover_photo(vehicle)
        except Exception:
            vehicle.delete()
            raise

        if document_photos:
            try:
                vehicle.document_photos = self._save_document_photos(vehicle, document_photos)
            except Exception:
                vehicle.delete()
                raise

        extra_fields = ['document_photos'] if document_photos else []
        from apps.users.verification import mark_vehicle_verification_pending
        mark_vehicle_verification_pending(vehicle, save_fields=extra_fields)
        return vehicle
    
    def update(self, instance, validated_data):
        document_photos = validated_data.pop('document_photos', None)
        new_photos = validated_data.pop('photos', [])
        remove_ids = validated_data.pop('remove_photos', [])
        legacy_cover = validated_data.pop('photo', None)

        kept = instance.photos.exclude(id__in=remove_ids).count()
        if kept + len(new_photos) + (1 if legacy_cover else 0) > MAX_PHOTOS:
            raise serializers.ValidationError({'photos': [TOO_MANY_PHOTOS]})

        if remove_ids:
            remove_vehicle_photos(instance, remove_ids)
        if legacy_cover:
            # Older clients send ``photo`` to replace the cover: drop the current first photo.
            current = instance.photos.order_by('position', 'id').first()
            add_vehicle_photos(instance, [legacy_cover], first=True)
            if current:
                remove_vehicle_photos(instance, [current.id])
        add_vehicle_photos(instance, new_photos)
        sync_cover_photo(instance)
        instance.refresh_from_db(fields=['photo'])

        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        
        if document_photos is not None:
            old_paths = list(instance.document_photos or [])
            new_paths = self._save_document_photos(instance, document_photos)
            instance.document_photos = new_paths
            if new_paths:
                instance.verification_status = 'pending'
                instance.is_verified = False

        instance.save()
        for old_path in old_paths if document_photos is not None else []:
            if isinstance(old_path, str) and old_path.startswith(f'vehicles/documents/{instance.id}/'):
                default_storage.delete(old_path)
        if document_photos is not None and instance.document_photos:
            from apps.users.verification import mark_vehicle_verification_pending
            mark_vehicle_verification_pending(instance)
        return instance
