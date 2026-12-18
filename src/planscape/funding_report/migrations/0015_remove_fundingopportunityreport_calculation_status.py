from django.db import migrations
from django.db.models import F


def copy_calculation_status_to_status(apps, schema_editor):
    FundingOpportunityReport = apps.get_model(
        "funding_report", "FundingOpportunityReport"
    )
    FundingOpportunityReport.objects.update(status=F("calculation_status"))


def copy_status_to_calculation_status(apps, schema_editor):
    FundingOpportunityReport = apps.get_model(
        "funding_report", "FundingOpportunityReport"
    )
    FundingOpportunityReport.objects.update(calculation_status=F("status"))


class Migration(migrations.Migration):
    dependencies = [
        ("funding_report", "0014_add_burn_simulation_style"),
    ]

    operations = [
        migrations.RunPython(
            copy_calculation_status_to_status, copy_status_to_calculation_status
        ),
        migrations.RemoveField(
            model_name="fundingopportunityreport",
            name="calculation_status",
        ),
    ]
