from decimal import Decimal, InvalidOperation

from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from drf_spectacular.utils import extend_schema

from apps.orders.financial import driver_earnings_payload
from apps.payments.payouts import PayoutRequestError, create_driver_payout_request
from apps.users.models import DriverPayoutRequest
from apps.users.permissions import IsDriver
from apps.common.openapi import PayoutRequestSerializer


class DriverPayoutRequestListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsDriver]

    @extend_schema(responses={200: {'type': 'object'}})
    def get(self, request):
        payouts = DriverPayoutRequest.objects.filter(user=request.user)[:50]
        earnings = driver_earnings_payload(request.user)
        return Response({
            'available_balance': earnings['available_balance'],
            'total_earnings': earnings['total_earnings'],
            'results': [
                {
                    'id': payout.id,
                    'amount': float(payout.amount),
                    'bank_details': payout.bank_details,
                    'status': payout.status,
                    'admin_note': payout.admin_note,
                    'created_at': payout.created_at.isoformat(),
                    'updated_at': payout.updated_at.isoformat(),
                }
                for payout in payouts
            ],
        })

    @extend_schema(
        request=PayoutRequestSerializer,
        responses={201: {'type': 'object'}},
    )
    def post(self, request):
        raw_amount = request.data.get('amount')
        bank_details = (request.data.get('bank_details') or '').strip()
        try:
            amount = Decimal(str(raw_amount))
        except (InvalidOperation, TypeError, ValueError):
            return Response({'error': 'Noto\'g\'ri summa'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            payout = create_driver_payout_request(
                request.user,
                amount,
                bank_details=bank_details,
            )
        except PayoutRequestError as exc:
            payload = {'error': str(exc), 'code': exc.code}
            if exc.available_balance is not None:
                payload['available_balance'] = float(exc.available_balance)
            return Response(payload, status=status.HTTP_400_BAD_REQUEST)
        except ValueError as exc:
            # Wallet helpers may still raise plain ValueError for race conditions.
            return Response(
                {'error': str(exc) or 'Mavjud balans yetarli emas'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        return Response({
            'id': payout.id,
            'amount': float(payout.amount),
            'bank_details': payout.bank_details,
            'status': payout.status,
            'created_at': payout.created_at.isoformat(),
        }, status=status.HTTP_201_CREATED)
