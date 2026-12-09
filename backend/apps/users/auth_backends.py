from django.contrib.auth.backends import ModelBackend
from django.contrib.auth import get_user_model


class LoginNameBackend(ModelBackend):
    def authenticate(self, request, *, login_name, password):
        user_model = get_user_model()
        try:
            user = user_model._default_manager.get(login_name=login_name)
        except user_model.DoesNotExist:
            # Match Django's phone backend timing for nonexistent accounts.
            user_model().set_password(password)
            return None
        if user.check_password(password) and self.user_can_authenticate(user):
            return user
        return None
