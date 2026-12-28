from channels.layers import get_channel_layer
from django.contrib import messages
from django.utils.text import slugify
import secrets
import logging
from asgiref.sync import async_to_sync
import os
from .models import Message
from .services import broadcast
from . import click, payme, storage
from .models import Order, PushAd
from . import extra, privacy
from .models import Follow
from .premium import is_premium, live_limit, story_error
from . import push
from django.utils.http import content_disposition_header
import json
import re
import uuid
from datetime import timedelta
from xml.sax.saxutils import escape

from django.conf import settings
from django.contrib.auth import get_user_model, login
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import UserCreationForm
from django.contrib.auth.views import PasswordChangeView
from django.db.models import Count, F, Q
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.templatetags.static import static
from django.urls import reverse, reverse_lazy
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.http import require_POST
from .models import Invoice


@login_required
@require_POST
def invoice_create(request):
    currency = request.POST.get("currency", "USD").upper()
    if currency not in ("USD", "UZS"):
        currency = "USD"

    amount = (
        getattr(settings, "PREMIUM_PRICE_USD", "10.00")
        if currency == "USD"
        else getattr(settings, "PREMIUM_PRICE_UZS", "129000")
    )
    number = f"INV-{timezone.now().strftime('%Y%m%d%H%M%S')}-{request.user.id}"

    invoice = Invoice.objects.create(
        user=request.user,
        number=number,
        amount=amount,
        currency=currency,
        status="pending",
    )
    return redirect("invoice_detail", number=invoice.number)


@login_required
def invoice_detail(request, number):
    invoice = get_object_or_404(Invoice, number=number, user=request.user)
    return render(
        request,
        "payments/invoice_detail.html",
        {
            "invoice": invoice,
            "bank_account": getattr(settings, "BANK_ACCOUNT_NUMBER", ""),
            "bank_name": getattr(settings, "BANK_NAME", ""),
        },
    )
from django.utils import timezone
from django.views.decorators.http import require_POST
from .models import Invoice


@login_required
@require_POST
def invoice_create(request):
    currency = request.POST.get("currency", "USD").upper()
    if currency not in ("USD", "UZS"):
        currency = "USD"

    amount = (
        getattr(settings, "PREMIUM_PRICE_USD", "10.00")
        if currency == "USD"
        else getattr(settings, "PREMIUM_PRICE_UZS", "129000")
    )
    number = f"INV-{timezone.now().strftime('%Y%m%d%H%M%S')}-{request.user.id}"

    invoice = Invoice.objects.create(
        user=request.user,
        number=number,
        amount=amount,
        currency=currency,
        status="pending",
    )
    return redirect("invoice_detail", number=invoice.number)


@login_required
def invoice_detail(request, number):
    invoice = get_object_or_404(Invoice, number=number, user=request.user)
    return render(
        request,
        "payments/invoice_detail.html",
        {
            "invoice": invoice,
            "bank_account": getattr(settings, "BANK_ACCOUNT_NUMBER", ""),
            "bank_name": getattr(settings, "BANK_NAME", ""),
        },
    )
