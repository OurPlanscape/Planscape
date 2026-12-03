from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

User = get_user_model()


from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Q

from planning.models import PlanningArea, ProjectArea
from workspaces.models import Workspace

User = get_user_model()


class DryRunRollback(Exception):
    pass


class Command(BaseCommand):
    help = "Delete a user, and any related workspaces, scenarios, or project areas"

    def add_arguments(self, parser):
        parser.add_argument("user", help="Username, email, or numeric ID")
        parser.add_argument("--dry-run", action="store_true",
                            help="Run the deletes, report counts, then roll back")
        parser.add_argument("--yes", action="store_true",
                            help="Skip the confirmation prompt")

    def handle(self, *args, **opts):
        ident = opts["user"]
        try:
            if ident.isdigit():
                user = User.objects.get(pk=int(ident))
            else:
                user = User.objects.get(**{User.USERNAME_FIELD: ident})
        except User.DoesNotExist:
            raise CommandError(f"No user matching {ident!r}")

        if not (opts["dry_run"] or opts["yes"]):
            answer = input(f"Permanently delete user {user} and all their data? [y/N] ")
            if answer.lower() != "y":
                self.stdout.write("Aborted.")
                return

        totals = {}

        def record(result):
            for label, n in result[1].items():
                totals[label] = totals.get(label, 0) + n

        # Do the things
        try:
           with transaction.atomic():
                # 1. Clear the RESTRICT blockers
                record(ProjectArea.objects.filter(
                    Q(created_by=user)
                    | Q(scenario__user=user)
                    | Q(scenario__planning_area__user=user)
                ).delete())
                # 2. Planning areas (their scenarios cascade)
                record(PlanningArea.objects.filter(user=user).delete())
                # 3. The user (cascades any remaining scenarios they created)
                record(user.delete())

                if opts["dry_run"]:
                    raise DryRunRollback

        except DryRunRollback:
            self.stdout.write(self.style.WARNING("Dry run: rolled back, nothing deleted."))

        for label, n in sorted(totals.items()):
            self.stdout.write(f"{label}: {n}")

        if not opts["dry_run"]:
            self.stdout.write(self.style.SUCCESS("Done."))
