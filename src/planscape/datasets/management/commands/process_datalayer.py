from django.core.management.base import BaseCommand, CommandError

from datasets.models import DataLayer, DataLayerStatus
from datasets.tasks import process_datalayer


class Command(BaseCommand):
    help = (
        "Processes a datalayer right away (hash, vector ingest, outline) and "
        "sets its status. This is what `datalayer_uploaded` does on Celery; "
        "the Django Cloud Run Job runs it when "
        "DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB is enabled."
    )

    def add_arguments(self, parser):
        parser.add_argument("datalayer_id", type=int)
        parser.add_argument(
            "--status",
            choices=DataLayerStatus.values,
            default=DataLayerStatus.READY,
            help="Status to set once processing succeeds. Defaults to READY.",
        )

    def handle(self, *args, datalayer_id, status, **options):
        if not DataLayer.objects.filter(pk=datalayer_id).exists():
            raise CommandError(f"Datalayer {datalayer_id} does not exist.")

        process_datalayer(datalayer_id, DataLayerStatus(status))

        datalayer_status = (
            DataLayer.objects.filter(pk=datalayer_id)
            .values_list("status", flat=True)
            .first()
        )
        if datalayer_status == DataLayerStatus.FAILED:
            raise CommandError(f"Processing datalayer {datalayer_id} failed.")
        self.stdout.write(f"Datalayer {datalayer_id} is {datalayer_status}.")
