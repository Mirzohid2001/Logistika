from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema

from apps.advertisements.models import Advertisement
from apps.chats.models import Message
from apps.ratings.models import Rating

from .models import ContentReport


class ReportRequestSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=ContentReport.Kind.choices)
    target_id = serializers.IntegerField(min_value=1, max_value=2**63 - 1)


class ReportResponseSerializer(serializers.Serializer):
    id = serializers.IntegerField()


class ContentReportView(APIView):
    permission_classes = [IsAuthenticated]
    serializer_class = ReportRequestSerializer

    @extend_schema(request=ReportRequestSerializer, responses={
        200: ReportResponseSerializer, 201: ReportResponseSerializer,
    })
    def post(self, request):
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        kind = serializer.validated_data['kind']
        target_id = serializer.validated_data['target_id']
        content = self._reportable_content(kind, target_id, request.user.id)
        if content is None:
            return Response({'error': 'Content not found'}, status=status.HTTP_404_NOT_FOUND)
        author_id, excerpt = content
        if author_id == request.user.id:
            return Response({'error': 'You cannot report your own content'}, status=status.HTTP_400_BAD_REQUEST)

        report, created = ContentReport.objects.get_or_create(
            reporter=request.user, kind=kind, target_id=target_id,
            defaults={'author_id': author_id, 'excerpt': excerpt[:2000]},
        )
        return Response({'id': report.id}, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @staticmethod
    def _reportable_content(kind, target_id, reporter_id):
        if kind == ContentReport.Kind.MESSAGE:
            message = Message.objects.select_related('chat').filter(pk=target_id, is_deleted=False).first()
            if message and reporter_id in (message.chat.client_id, message.chat.driver_id):
                return message.sender_id, message.text or message.file_name or message.get_message_type_display()
        elif kind == ContentReport.Kind.REVIEW:
            review = Rating.objects.filter(pk=target_id).first()
            if review:
                return review.from_user_id, review.comment or ''
        else:
            listing = Advertisement.objects.filter(pk=target_id, moderation_removed=False).first()
            if listing:
                author_id = None if listing.is_imported else listing.client_id
                return author_id, f'{listing.title_ru}\n{listing.description_ru}'
        return None
