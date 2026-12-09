from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle
from rest_framework.views import APIView

from .account_deletion import deletion_receipt_digest, issue_deletion_receipt, process_account_deletion
from .models import AccountDeletionReceipt, AccountDeletionRequest


class AccountDeletionSerializer(serializers.Serializer):
    confirm = serializers.BooleanField()
    password = serializers.CharField(required=False, allow_blank=True, trim_whitespace=False, write_only=True)

    def validate_confirm(self, value):
        if not value:
            raise serializers.ValidationError('Confirm account deletion to continue.')
        return value


class AccountDeletionThrottle(UserRateThrottle):
    scope = 'account_deletion'
    rate = '8/hour'


def _deletion_status(deletion):
    if deletion is None:
        return {'state': 'not_requested', 'account_removed': False, 'blockers': []}
    return {
        'state': 'completed' if deletion.completed_at else 'pending',
        'account_removed': deletion.account_removed_at is not None,
        'blockers': deletion.blockers,
    }


class AccountDeletionView(APIView):
    permission_classes = [IsAuthenticated]
    serializer_class = AccountDeletionSerializer

    def get_throttles(self):
        return [AccountDeletionThrottle()] if self.request.method == 'POST' else super().get_throttles()

    def get(self, request):
        deletion = AccountDeletionRequest.objects.filter(user_id=request.user.pk).first()
        return Response(_deletion_status(deletion))

    @extend_schema(request=AccountDeletionSerializer)
    def post(self, request):
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        deletion, error = process_account_deletion(
            request.user.pk,
            confirm_password=serializer.validated_data.get('password'),
            check_password=True,
        )
        if error == 'invalid_password':
            return Response(
                {'code': error, 'error': 'The current password is incorrect.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if error is not None:
            return Response(
                {'code': error, 'error': 'This account cannot be deleted from this session.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        payload = _deletion_status(deletion)
        if deletion.completed_at:
            return Response(payload, status=status.HTTP_200_OK)
        payload['receipt'] = issue_deletion_receipt(deletion.pk)
        return Response(payload, status=status.HTTP_202_ACCEPTED, headers={'Cache-Control': 'no-store'})


class AccountDeletionReceiptSerializer(serializers.Serializer):
    receipt = serializers.RegexField(
        regex=r'\A[A-Za-z0-9_-]{43}\Z', write_only=True, trim_whitespace=False,
    )


class AccountDeletionStatusThrottle(AnonRateThrottle):
    scope = 'account_deletion_status'
    rate = '20/minute'


class AccountDeletionStatusView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [AccountDeletionStatusThrottle]
    serializer_class = AccountDeletionReceiptSerializer

    @extend_schema(request=AccountDeletionReceiptSerializer)
    def post(self, request):
        serializer = self.serializer_class(data=request.data)
        serializer.is_valid(raise_exception=True)
        digest = deletion_receipt_digest(serializer.validated_data['receipt'])
        receipt = AccountDeletionReceipt.objects.filter(
            digest=digest, expires_at__gt=timezone.now(),
        ).values('deletion__completed_at').first()
        headers = {'Cache-Control': 'no-store'}
        if receipt is None:
            return Response(
                {'code': 'deletion_receipt_unavailable'},
                status=status.HTTP_404_NOT_FOUND,
                headers=headers,
            )
        return Response({'state': 'completed' if receipt['deletion__completed_at'] else 'pending'}, headers=headers)
