from django.core.management.base import BaseCommand

from AppCore.trash import purge_expired_trash


class Command(BaseCommand):
    help = "Permanently remove expired projects, tasks, and Inbox notifications."

    def handle(self, *args, **options):
        purged = purge_expired_trash()
        self.stdout.write(
            self.style.SUCCESS(
                f"Purged {purged['projects']} project(s) and "
                f"{purged['tasks']} task(s), and "
                f"{purged['notifications']} Inbox notification(s) from Trash."
            )
        )
