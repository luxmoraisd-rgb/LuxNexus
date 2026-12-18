import secrets

from django.contrib.auth.hashers import check_password
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from pymongo.errors import PyMongoError

from ...api_utils import validation_error
from ...db import get_database
from ...models import MongoUser
from ..role_permissions import is_configured_admin
from ..serializers import LoginSerializer
from ..utils import create_token, get_client_ip, user_payload


class LoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = LoginSerializer(data=request.data)
        if not serializer.is_valid():
            return validation_error(serializer)

        values = serializer.validated_data
        identifier = (values.get("email") or "").strip() or (
            values.get("username") or ""
        ).strip()
        try:
            database = get_database()
        except PyMongoError:
            message = "Authentication is temporarily unavailable because the database cannot be reached."
            return Response(
                {"error": message, "message": message},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        user_document = None
        if identifier.upper().startswith("LUX-SD-"):
            user_document = database.users.find_one(
                {"employee_id": identifier.upper()}
            )
        query_field = "email" if "@" in identifier else "username"
        if user_document is None:
            user_document = database.users.find_one({query_field: identifier.lower()})
        if user_document is None:
            alternative = "username" if query_field == "email" else "email"
            user_document = database.users.find_one(
                {alternative: identifier.lower()}
            )
        if user_document is None:
            message = (
                "This account is not registered in our database. "
                "Please check your credentials or sign up."
            )
            return Response(
                {"error": message, "message": message, "errors": {"email": [message]}},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not check_password(values["password"], user_document["password_hash"]):
            message = "Incorrect password. Please try again or reset your password."
            return Response(
                {
                    "error": message,
                    "message": message,
                    "errors": {"password": [message]},
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not user_document.get("is_active", True):
            message = "This user account is disabled."
            return Response(
                {
                    "error": message,
                    "message": message,
                    "errors": {"username": [message]},
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = MongoUser.from_document(user_document)
        if values["login_mode"] == "admin" and not is_configured_admin(user):
            return Response(
                {"error": "These credentials are not authorized for Admin access."},
                status=status.HTTP_403_FORBIDDEN,
            )
        if values["login_mode"] == "employee" and user.role == "admin":
            return Response(
                {"error": "Admin accounts must use the Admin login mode."},
                status=status.HTTP_403_FORBIDDEN,
            )

        client_ip = get_client_ip(request)
        user_agent = request.META.get("HTTP_USER_AGENT", "")
        token = create_token(
            user.id,
            database,
            ip=client_ip,
            user_agent=user_agent,
            expires_in_days=30 if values.get("remember_me") else 14,
        )
        return Response(
            {
                "message": "Login successful",
                "user": user_payload(user),
                "token": token,
                "ip": client_ip,
            },
            status=status.HTTP_200_OK,
        )

