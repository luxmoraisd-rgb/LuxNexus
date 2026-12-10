from django.apps import AppConfig


class ActiveSprintConfig(AppConfig):
    default_auto_field = "django_mongodb_backend.fields.ObjectIdAutoField"
    name = "AppCore.ActiveSprint"
    label = "activesprint"
    verbose_name = 'Agile Board & Sprints Core'
