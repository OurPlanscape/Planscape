import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("planning", "0100_backfill_planning_area_workspace"),
    ]

    operations = [
        migrations.AlterField(
            model_name="planningarea",
            name="workspace",
            field=models.ForeignKey(
                help_text="Workspace this Planning Area belongs to.",
                on_delete=django.db.models.deletion.CASCADE,
                related_name="planning_areas",
                to="workspaces.workspace",
            ),
        ),
    ]
