from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Model, QuerySet

from planning.models import ProjectArea, Scenario
from workspaces.models import Workspace, UserAccessWorkspace

User = get_user_model()


class RecordGroup:
    """Each kind of record that can be queued up for deletion, along with a label"""

    def __init__(self, label: str, queryset: QuerySet, owner_field: str | None = None):
        self.label = label
        self.queryset = queryset
        self.owner_field = owner_field  # e.g. "user"; None if always owned by the target

    @property
    def count(self) -> int:
        return self.queryset.count()

    def owner_of(self, obj: Model) -> Model | None:
        if self.owner_field is None:
            return None
        return getattr(obj, self.owner_field, None)


class Command(BaseCommand):
    help = "Delete a users' related project areas, scenarios, workspaces, and the user record -- in that order."

    def add_arguments(self, parser):
        parser.add_argument("user", help="Username, email, or numeric ID")
        parser.add_argument("--dry-run", action="store_true",
                            help="List what would be deleted without touching anything")
        parser.add_argument("--yes", action="store_true",
                            help="Skip the confirmation prompt (required for non-interactive runs)")

    def resolve_user(self, requested: str) -> Model:
        try:
            if requested.isdigit():
                return User.objects.get(pk=int(requested))
            return User.objects.get(**{User.USERNAME_FIELD: requested})
        except User.DoesNotExist:
            raise CommandError(f"No user matching {requested!r}")

    def owned_workspaces(self, user: Model) -> QuerySet:
        return Workspace.objects.filter(
            user_access__user=user,
            user_access__role="OWNER",
        )

    def shared_workspaces(self, user: Model) -> QuerySet:
        """Owned by the user, but shared with others"""
        others = UserAccessWorkspace.objects.exclude(user=user).values("workspace_id")
        return self.owned_workspaces(user).filter(pk__in=others)


    def unshared_workspaces(self, user: Model) -> QuerySet:
        others = UserAccessWorkspace.objects.exclude(user=user).values("workspace_id")
        return self.owned_workspaces(user).exclude(pk__in=others)

    def build_groups(self, user: Model) -> list[RecordGroup]:
        """Define what gets deleted, leaf-first, for both listing and deleting."""
        return [
            RecordGroup("Project areas",
                        ProjectArea.objects.filter(created_by=user),
                        owner_field="user"),
            RecordGroup("Scenarios",
                        Scenario.objects.filter(user=user),
                        owner_field="user"),
            ## Currently only deleting workspaces that are owned but not shared
            RecordGroup("Workspaces",
                    self.unshared_workspaces(user)),
            ]
    

    def report_skipped(self, user: Model) -> None:
        shared = self.shared_workspaces(user)
        if shared.exists():
            names = ", ".join(f"{w.pk}:{w.name}" for w in shared)
            self.stdout.write(self.style.WARNING(f"Skipping shared workspaces: {names}"))


    # Console output explaining what is being deleted by name

    def describe_targets(self, user: Model, groups: list[RecordGroup]) -> None:
        for g in groups:
            self.stdout.write(f"{g.label}: {g.count}")

    # Do the deletions...

    def confirm(self, user: Model) -> bool:
        answer = input(f"Permanently delete user {user.username} and all their data? [y/N] ")
        return answer.lower() == "y"

    def delete_all(self, user: Model, groups: list[RecordGroup]) -> dict[str, int]:
        totals: dict[str, int] = {}
        with transaction.atomic():
            for g in groups:
                self.record_deletes(g.queryset.delete(), totals)
            self.record_deletes(user.delete(), totals)
        return totals

    def record_deletes(self, result, totals: dict[str, int]) -> None:
        _, per_model = result
        for label, n in per_model.items():
            totals[label] = totals.get(label, 0) + n


    # Setup and handle the args

    def handle(self, *args, **opts):
        user = self.resolve_user(opts["user"])
        groups = self.build_groups(user)

        # if we skip anything, let's explain why
        self.report_skipped(user)

        if opts["dry_run"]:
            self.describe_targets(user, groups)
            self.stdout.write("Dry run: nothing deleted.")
            return

        if not opts["yes"] and not self.confirm(user):
            self.stdout.write("Aborted.")
            return

        totals = self.delete_all(user, groups)

        for label, n in sorted(totals.items()):
            self.stdout.write(f"{label}: {n}")
        self.stdout.write(self.style.SUCCESS("Done."))
