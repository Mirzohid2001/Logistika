from django.db import transaction
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from drf_spectacular.utils import extend_schema
from apps.users.permissions import IsDriver, IsClient
from .models import Bid
from apps.advertisements.models import Advertisement
from .serializers import BidSerializer, BidCreateSerializer, BidCounterOfferSerializer
from apps.notifications.services import create_notification
from apps.orders.realtime import broadcast_order_status_changed
from apps.users.permissions import can_access_bid
from apps.common.openapi import EmptySerializer


class BidCreateView(APIView):
    permission_classes = [IsAuthenticated, IsDriver]

    @extend_schema(request=BidCreateSerializer, responses={201: BidSerializer})
    def post(self, request):
        serializer = BidCreateSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
        try:
            advertisement = serializer.validated_data['advertisement']
            proposed_amount = serializer.validated_data['proposed_amount']
            
            if advertisement.client == request.user:
                return Response({'error': "O'z e'loningizga taklif bera olmaysiz."}, status=status.HTTP_400_BAD_REQUEST)

            if advertisement.is_closed:
                return Response({'error': "Bu e'lon yopilgan."}, status=status.HTTP_400_BAD_REQUEST)

            if advertisement.source:
                return Response({
                    'error': "Bu yuk Telegram kanalidan olingan: yuk egasiga to'g'ridan-to'g'ri qo'ng'iroq qiling.",
                    'code': 'imported_advertisement',
                }, status=status.HTTP_400_BAD_REQUEST)

            from apps.payments.completion_fees import completion_fee_forbidden_response

            fee_blocked = completion_fee_forbidden_response(request.user)
            if fee_blocked:
                return fee_blocked

            from apps.orders.services import advertisement_has_active_order, driver_has_active_order
            if advertisement_has_active_order(advertisement.id):
                return Response({
                    'error': 'Bu e\'lon bo\'yicha allaqachon faol buyurtma mavjud.'
                }, status=status.HTTP_400_BAD_REQUEST)
            
            from apps.users.verification import is_driver_marketplace_eligible, driver_has_approved_vehicle
            from apps.users.enforcement import marketplace_ban_reason, user_is_marketplace_banned
            if user_is_marketplace_banned(request.user):
                return Response({
                    'error': marketplace_ban_reason(request.user) or 'Hisob cheklangan',
                    'code': 'account_restricted',
                }, status=status.HTTP_403_FORBIDDEN)
            if not is_driver_marketplace_eligible(request.user):
                return Response({
                    'error': 'Sizning hisobingiz hali tasdiqlanmagan. Iltimos, barcha hujjatlarni yuklang va admin tasdiqlashini kuting.'
                }, status=status.HTTP_403_FORBIDDEN)
            
            if not request.user.document_photos or len(request.user.document_photos) == 0:
                return Response({
                    'error': 'Iltimos, avval hujjatlaringizni (pasport, prava) yuklang.'
                }, status=status.HTTP_400_BAD_REQUEST)

            from apps.users.document_expiry import document_expiry_forbidden_response
            blocked = document_expiry_forbidden_response(request.user)
            if blocked:
                return blocked
            
            if not driver_has_approved_vehicle(request.user):
                return Response({
                    'error': 'Sizda tasdiqlangan transport vositasi yo\'q. Iltimos, transport vositangizni qo\'shing va barcha hujjatlarni yuklang.'
                }, status=status.HTTP_400_BAD_REQUEST)
            
            existing_bid = Bid.objects.filter(
                advertisement=advertisement,
                driver=request.user,
                is_rejected_by_client=False,
                is_rejected_by_driver=False,
                is_accepted_by_client=False
            ).first()
            
            if existing_bid:
                return Response({'error': "Bu yuk bo'yicha sizda faol taklif bor. Uni «Mening takliflarim» bo'limida ko'ring: mijoz narxiga rozi bo'ling yoki taklifni qaytarib oling.", 'code': 'active_bid_exists'}, status=status.HTTP_400_BAD_REQUEST)

            if driver_has_active_order(request.user.id):
                return Response({
                    'error': 'Sizda hozirgi vaqtda faol buyurtma mavjud. Bitta buyurtmani tugallaganingizdan keyin taklif bera olasiz.'
                }, status=status.HTTP_400_BAD_REQUEST)
            
            from django.utils import timezone
            proposed_amount_str = str(proposed_amount)
            bid = Bid.objects.create(
                advertisement=advertisement,
                client=advertisement.client,
                driver=request.user,
                proposed_amounts=[{'amount': proposed_amount_str, 'by': 'driver', 'timestamp': timezone.now().isoformat()}],
                is_driver_agreed_to_amount=(proposed_amount == advertisement.proposed_cost) if advertisement.proposed_cost else False,
                last_counter_by='driver'
            )
            return Response(BidSerializer(bid).data, status=status.HTTP_201_CREATED)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_400_BAD_REQUEST)


class BidAcceptPriceView(APIView):
    serializer_class = EmptySerializer
    permission_classes = [IsAuthenticated, IsClient]

    @extend_schema(responses={200: BidSerializer})
    @transaction.atomic
    def post(self, request, pk):
        try:
            bid = Bid.objects.select_related('advertisement').get(pk=pk, client=request.user)
            from apps.orders.services import lock_active_order_parties

            if not lock_active_order_parties(request.user.pk, bid.driver_id):
                return Response(
                    {'error': 'Buyurtma ishtirokchisi faol emas', 'code': 'order_party_inactive'},
                    status=status.HTTP_409_CONFLICT,
                )
            
            if bid.is_accepted_by_client:
                return Response({'error': "Taklif allaqachon qabul qilingan."}, status=status.HTTP_400_BAD_REQUEST)
            
            if bid.is_rejected_by_client:
                return Response({'error': "Taklif allaqachon rad etilgan."}, status=status.HTTP_400_BAD_REQUEST)
            
            if bid.is_rejected_by_driver:
                return Response({'error': "Haydovchi taklifni qaytarib olgan."}, status=status.HTTP_400_BAD_REQUEST)

            from apps.payments.completion_fees import (
                completion_fee_forbidden_response,
                counterparty_completion_fee_forbidden_response,
            )

            fee_blocked = completion_fee_forbidden_response(request.user)
            if fee_blocked:
                return fee_blocked
            driver_fee_blocked = counterparty_completion_fee_forbidden_response(
                bid.driver,
                label='Haydovchi',
            )
            if driver_fee_blocked:
                return driver_fee_blocked

            # Client cannot "accept" their own counter-offer until driver agrees.
            if bid.last_counter_by == 'client' and not bid.is_driver_agreed_to_amount:
                return Response(
                    {'error': "Haydovchi hali sizning so'nggi narxingizga rozi bo'lmagan."},
                    status=status.HTTP_400_BAD_REQUEST
                )

            from apps.advertisements.models import Advertisement, AdvertisementExecution
            from apps.orders.models import Order, OrderStatus
            from apps.orders.services import (
                advertisement_has_active_order,
                driver_has_active_order,
                order_pricing_kwargs,
            )

            if driver_has_active_order(bid.driver_id):
                return Response({
                    'error': 'Haydovchida hozirgi vaqtda faol buyurtma mavjud.'
                }, status=status.HTTP_400_BAD_REQUEST)

            from apps.users.document_expiry import document_expiry_forbidden_response
            blocked = document_expiry_forbidden_response(bid.driver)
            if blocked:
                return blocked

            advertisement = Advertisement.objects.select_for_update().get(pk=bid.advertisement_id)
            if advertisement.is_closed:
                return Response({'error': "Bu e'lon allaqachon yopilgan."}, status=status.HTTP_400_BAD_REQUEST)
            if advertisement_has_active_order(advertisement.id):
                return Response({'error': "Bu e'lon bo'yicha allaqachon faol buyurtma mavjud."}, status=status.HTTP_400_BAD_REQUEST)
            
            bid.is_accepted_by_client = True
            bid.save()
            
            advertisement.is_closed = True
            advertisement.save(update_fields=['is_closed', 'updated_at'])
            
            other_bids = Bid.objects.filter(advertisement=advertisement).exclude(pk=bid.pk)
            other_bids.update(is_rejected_by_client=True)
            
            approved_status = OrderStatus.objects.filter(code='approved_by_client').first()
            pending_status = OrderStatus.objects.filter(code='pending').first()
            target_status = approved_status or pending_status
            if not target_status:
                return Response({'error': 'Order status not found'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

            from apps.subscriptions.trial import ensure_marketplace_action_allowed, consume_trial_for_order
            try:
                ensure_marketplace_action_allowed(bid.client)
                ensure_marketplace_action_allowed(bid.driver)
            except Exception as exc:
                from apps.common.exceptions import PermissionDeniedError
                if isinstance(exc, PermissionDeniedError):
                    return Response({'error': str(exc.detail), 'code': getattr(exc, 'default_code', 'subscription_required')}, status=status.HTTP_403_FORBIDDEN)
                raise

            from apps.orders.services import resolve_agreed_amount
            agreed_amount = resolve_agreed_amount(bid=bid)
            if agreed_amount is None or agreed_amount <= 0:
                return Response(
                    {'error': 'Buyurtma yaratish uchun narx 0 dan katta bo\'lishi kerak'},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            order = Order.objects.create(
                advertisement=advertisement,
                driver=bid.driver,
                client=bid.client,
                status=target_status,
                **order_pricing_kwargs(bid=bid),
            )
            from apps.payments.balances import InsufficientBalanceError, fund_order_assignment

            try:
                fund_order_assignment(advertisement, bid.driver, agreed_amount, order, actor=request.user)
            except InsufficientBalanceError as exc:
                transaction.set_rollback(True)
                return Response(exc.payload(), status=status.HTTP_403_FORBIDDEN)
            from apps.orders.route_stops import ensure_default_route_stops
            ensure_default_route_stops(order)
            
            AdvertisementExecution.objects.create(
                advertisement=advertisement,
                driver=bid.driver,
                proposed_cost=bid.get_current_amount() or advertisement.proposed_cost or 0
            )

            consume_trial_for_order(order)
            
            create_notification(
                user=bid.driver,
                notification_type='order_accepted',
                title='Taklifingiz qabul qilindi',
                message=f"Taklifingiz qabul qilindi! Buyurtma #{order.id} yaratildi.",
                order=order
            )
            
            create_notification(
                user=bid.client,
                notification_type='order_created',
                title='Buyurtma yaratildi',
                message=f"Buyurtma #{order.id} yaratildi. Haydovchi: {bid.driver.first_name} {bid.driver.last_name}.",
                order=order
            )

            if order.status.code == 'approved_by_client':
                broadcast_order_status_changed(
                    order,
                    message=f"Buyurtma #{order.id} tasdiqlandi. Haydovchi yo'lga chiqishi mumkin.",
                )
            
            return Response(
                {
                    'bid': BidSerializer(bid).data,
                    'order_id': order.id,
                },
                status=status.HTTP_200_OK,
            )
        except Bid.DoesNotExist:
            return Response({'error': "Taklif topilmadi."}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class BidRejectView(APIView):
    serializer_class = EmptySerializer
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: BidSerializer})
    def post(self, request, pk):
        try:
            bid = Bid.objects.get(pk=pk)
            if not can_access_bid(request.user, bid):
                return Response({'error': 'Permission denied'}, status=status.HTTP_403_FORBIDDEN)
            
            if request.user == bid.client:
                if bid.is_accepted_by_client or bid.is_rejected_by_client:
                    return Response({'error': "Taklif allaqachon ko'rib chiqilgan."}, status=status.HTTP_400_BAD_REQUEST)
                bid.is_rejected_by_client = True
            elif request.user == bid.driver:
                if bid.is_rejected_by_driver:
                    return Response({'error': "Haydovchi taklifni allaqachon qaytarib olgan."}, status=status.HTTP_400_BAD_REQUEST)
                bid.is_rejected_by_driver = True
            else:
                return Response({'error': 'Permission denied'}, status=status.HTTP_403_FORBIDDEN)
            
            bid.save()
            return Response(BidSerializer(bid).data, status=status.HTTP_200_OK)
        except Bid.DoesNotExist:
            return Response({'error': "Taklif topilmadi."}, status=status.HTTP_404_NOT_FOUND)


class BidCounterOfferView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(request=BidCounterOfferSerializer, responses={200: BidSerializer})
    def post(self, request, pk):
        serializer = BidCounterOfferSerializer(data=request.data)
        if serializer.is_valid():
            try:
                bid = Bid.objects.get(pk=pk)
                if not can_access_bid(request.user, bid):
                    return Response({'error': 'Permission denied'}, status=status.HTTP_403_FORBIDDEN)
                from apps.payments.completion_fees import completion_fee_forbidden_response

                fee_blocked = completion_fee_forbidden_response(request.user)
                if fee_blocked:
                    return fee_blocked
                amount = serializer.validated_data['amount']
                
                from django.utils import timezone
                amount_str = str(amount)
                
                if request.user == bid.client:
                    if not bid.can_counter_offer_by_client():
                        return Response({'error': "Hozir qarshi narx taklif qilib bo'lmaydi: javobni kuting."}, status=status.HTTP_400_BAD_REQUEST)
                    
                    bid.proposed_amounts.append({
                        'amount': amount_str,
                        'by': 'client',
                        'timestamp': timezone.now().isoformat()
                    })
                    bid.is_driver_agreed_to_amount = False
                    bid.last_counter_by = 'client'
                    bid.is_rejected_by_client = False
                    
                elif request.user == bid.driver:
                    from apps.orders.services import driver_has_active_order

                    if driver_has_active_order(request.user.id):
                        return Response({
                            'error': 'Sizda hozirgi vaqtda faol buyurtma mavjud.'
                        }, status=status.HTTP_400_BAD_REQUEST)

                    from apps.users.document_expiry import document_expiry_forbidden_response
                    blocked = document_expiry_forbidden_response(request.user)
                    if blocked:
                        return blocked

                    if not bid.can_counter_offer_by_driver():
                        return Response({'error': "Hozir qarshi narx taklif qilib bo'lmaydi: javobni kuting."}, status=status.HTTP_400_BAD_REQUEST)
                    
                    bid.proposed_amounts.append({
                        'amount': amount_str,
                        'by': 'driver',
                        'timestamp': timezone.now().isoformat()
                    })
                    client_amount = bid.get_last_amount_by('client')
                    bid.is_driver_agreed_to_amount = Bid.amounts_equal(amount, client_amount)
                    bid.last_counter_by = 'driver'
                    bid.is_rejected_by_driver = False
                    
                else:
                    return Response({'error': 'Permission denied'}, status=status.HTTP_403_FORBIDDEN)
                
                bid.save()
                return Response(BidSerializer(bid).data, status=status.HTTP_200_OK)
            except Bid.DoesNotExist:
                return Response({'error': "Taklif topilmadi."}, status=status.HTTP_404_NOT_FOUND)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class BidAgreeCounterView(APIView):
    serializer_class = EmptySerializer
    permission_classes = [IsAuthenticated, IsDriver]

    @extend_schema(responses={200: BidSerializer})
    def post(self, request, pk):
        try:
            bid = Bid.objects.get(pk=pk, driver=request.user)
        except Bid.DoesNotExist:
            return Response({'error': "Taklif topilmadi."}, status=status.HTTP_404_NOT_FOUND)

        from apps.payments.completion_fees import completion_fee_forbidden_response

        fee_blocked = completion_fee_forbidden_response(request.user)
        if fee_blocked:
            return fee_blocked

        if not bid.can_agree_to_counter_by_driver():
            return Response(
                {'error': "Hozir bu narxga rozi bo'lib bo'lmaydi."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from apps.orders.services import driver_has_active_order
        if driver_has_active_order(request.user.id):
            return Response({
                'error': 'Sizda hozirgi vaqtda faol buyurtma mavjud.'
            }, status=status.HTTP_400_BAD_REQUEST)

        from apps.users.document_expiry import document_expiry_forbidden_response
        blocked = document_expiry_forbidden_response(request.user)
        if blocked:
            return blocked

        bid.is_driver_agreed_to_amount = True
        bid.save(update_fields=['is_driver_agreed_to_amount', 'updated_at'])
        return Response(BidSerializer(bid).data, status=status.HTTP_200_OK)


class MyBidsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: BidSerializer(many=True)})
    def get(self, request):
        if request.user.is_dispatcher or request.user.is_updater:
            bids = Bid.objects.all()
        else:
            bids = Bid.objects.filter(driver=request.user) | Bid.objects.filter(client=request.user)
        serializer = BidSerializer(bids, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)


class AdvertisementBidsView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={200: BidSerializer(many=True)})
    def get(self, request, advertisement_id):
        try:
            advertisement = Advertisement.objects.get(pk=advertisement_id)
            bids = Bid.objects.filter(advertisement=advertisement).select_related('driver')
            if (
                advertisement.client != request.user
                and not request.user.is_dispatcher
                and not request.user.is_updater
            ):
                if not request.user.is_driver:
                    return Response({'error': 'Permission denied'}, status=status.HTTP_403_FORBIDDEN)
                # A driver sees only their own bids on this cargo (to answer counter-offers).
                bids = bids.filter(driver=request.user)
            sort_mode = request.query_params.get('sort', 'date')
            if sort_mode == 'trust':
                from apps.users.trust import sort_entities_by_user_trust

                bids = sort_entities_by_user_trust(list(bids), 'driver', reverse=True)
            serializer = BidSerializer(bids, many=True)
            return Response(serializer.data, status=status.HTTP_200_OK)
        except Advertisement.DoesNotExist:
            return Response({'error': 'Advertisement not found'}, status=status.HTTP_404_NOT_FOUND)
