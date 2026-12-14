from django.core.management import call_command
from django.db import migrations


def backfill_workspaces(apps, schema_editor):
    PlanningArea = apps.get_model("planning", "PlanningArea")
    # The command uses the current models, so only call it when there's work to
    # do: fresh databases (and tests) never reach it.
    if not PlanningArea.objects.filter(workspace__isnull=True).exists():
        return
    call_command("migrate_planning_area_workspaces")


class Migration(migrations.Migration):
    # Kept apart from the NOT NULL change: updating rows and altering the table
    # in one transaction fails on the deferred workspace foreign key.

    dependencies = [
        ("planning", "0099_alter_treatment_goal_uuids"),
        ("workspaces", "0005_remove_workspace_kind"),
        ("collaboration", "0010_revert_collaborator_permissions"),
    ]

    operations = [
        migrations.RunPython(backfill_workspaces, migrations.RunPython.noop),
    ]
