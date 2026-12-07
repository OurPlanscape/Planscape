from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.db.models import Model, Q, QuerySet

from planning.models import PlanningArea, ProjectArea, Scenario
from workspaces.models import UserAccessWorkspace, Workspace

User = get_user_model()


class RecordGroup:
    """A kind of record queued up for deletion, along with a readable label."""

    def __init__(self, label: str, queryset: QuerySet, describe=None):
        self.label = label
        self.queryset = queryset
        self.describe = describe or (lambda obj: f"{obj.pk}: {obj.name}")

    @property
    def count(self) -> int:
        return self.queryset.count()

    def lines(self) -> list[str]:
        return [self.describe(obj) for obj in self.queryset]


class Command(BaseCommand):
    help = (
        "Permanently delete a user, their planning areas, scenarios, and project "
        "areas (including other users' scenarios and project areas inside those "
        "planning areas), and any workspaces they solely own. Workspaces shared "
        "with others are skipped. Use --dry-run to preview."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "user",
            help=f"Numeric ID or {User.USERNAME_FIELD} of the user to delete",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="List what would be deleted without touching anything",
        )
        parser.add_argument(
            "--yes",
            action="store_true",
            help="Skip the confirmation prompt (required for non-interactive runs)",
        )

    # Setup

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

    def other_access_workspace_ids(self, user: Model) -> QuerySet:
        """Workspaces someone else (or a pending invite) can access."""
        return UserAccessWorkspace.objects.exclude(user=user).values("workspace_id")

    def shared_workspaces(self, user: Model) -> QuerySet:
        return self.owned_workspaces(user).filter(
            pk__in=self.other_access_workspace_ids(user)
        )

    def sole_owned_workspaces(self, user: Model) -> QuerySet:
        return self.owned_workspaces(user).exclude(
            pk__in=self.other_access_workspace_ids(user)
        )

    def build_groups(self, user: Model) -> list[RecordGroup]:
        """Define what gets deleted, for both listing and deleting."""
        # ProjectArea.created_by and .scenario are RESTRICT, so every project area
        # the user's deletion would reach has to go first: ones they created, plus
        # ones inside scenarios that cascade from the user (directly, or through
        # their planning areas, which may hold other users' scenarios).
        project_areas = ProjectArea.objects.filter(
            Q(created_by=user)
            | Q(scenario__user=user)
            | Q(scenario__planning_area__user=user)
        )
        scenarios = Scenario.objects.filter(
            Q(user=user) | Q(planning_area__user=user)
        )
        return [
            RecordGroup(
                "Project areas",
                project_areas,
                describe=lambda pa: (
                    f"{pa.pk}: {pa.name} "
                    f"(scenario {pa.scenario_id}, created by user {pa.created_by_id})"
                ),
            ),
            RecordGroup(
                "Scenarios",
                scenarios,
                describe=lambda s: (
                    f"{s.pk}: {s.name} "
                    f"(planning area {s.planning_area_id}, user {s.user_id})"
                ),
            ),
            RecordGroup("Planning areas", PlanningArea.objects.filter(user=user)),
            RecordGroup("Workspaces", self.sole_owned_workspaces(user)),
        ]

    # Output deletion details

    def describe_targets(self, groups: list[RecordGroup]) -> None:
        for g in groups:
            self.stdout.write(f"{g.label}: {g.count}")
            for line in g.lines():
                self.stdout.write(f"    {line}")

    def report_skipped(self, user: Model) -> None:
        shared = self.shared_workspaces(user)
        if shared.exists():
            names = ", ".join(f"{w.pk}:{w.name}" for w in shared)
            self.stdout.write(
                self.style.WARNING(f"Skipping shared workspaces: {names}")
            )

    # Do the deletions

    def confirm(self, user: Model) -> bool:
        label = getattr(user, User.USERNAME_FIELD)
        answer = input(f"Permanently delete user {label} and all their data? [y/N] ")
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

    def handle(self, *args, **opts):
        user = self.resolve_user(opts["user"])
        groups = self.build_groups(user)

        self.report_skipped(user)
        self.describe_targets(groups)

        if opts["dry_run"]:
            self.stdout.write("Dry run: nothing deleted.")
            return

        if not opts["yes"] and not self.confirm(user):
            self.stdout.write("Aborted.")
            return

        totals = self.delete_all(user, groups)

        for label, n in sorted(totals.items()):
            self.stdout.write(f"{label}: {n}")
        self.stdout.write(self.style.SUCCESS("Done."))
