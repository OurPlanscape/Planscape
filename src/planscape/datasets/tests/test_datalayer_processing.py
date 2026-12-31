from io import StringIO
from unittest import mock

from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import transaction
from django.test import TestCase, override_settings

from datasets.models import DataLayerStatus
from datasets.tasks import start_datalayer_processing
from datasets.tests.factories import DataLayerFactory
from planscape.exceptions import CloudRunJobException

EXECUTION = {"metadata": {"name": "execution-name"}}


@mock.patch("utils.cloud_run.wait_for_execution")
@mock.patch("utils.cloud_run.run_django_command_job", return_value=EXECUTION)
@mock.patch("datasets.tasks.datalayer_uploaded")
class StartDatalayerProcessingTest(TestCase):
    @override_settings(DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB=False)
    def test_uses_celery_when_flag_is_off(self, uploaded, run_job, wait):
        with self.captureOnCommitCallbacks(execute=True):
            start_datalayer_processing(42, status=DataLayerStatus.READY)

        uploaded.delay.assert_called_once_with(42, status=DataLayerStatus.READY)
        run_job.assert_not_called()

    @override_settings(DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB=True)
    def test_uses_cloud_run_job_when_flag_is_on(self, uploaded, run_job, wait):
        with self.captureOnCommitCallbacks(execute=True):
            start_datalayer_processing(42, status=DataLayerStatus.READY)

        run_job.assert_called_once_with("process_datalayer", "42", "--status", "READY")
        wait.assert_not_called()
        uploaded.delay.assert_not_called()
        uploaded.assert_not_called()

    @override_settings(DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB=True)
    def test_falls_back_to_celery_when_job_fails_to_start(
        self, uploaded, run_job, wait
    ):
        run_job.side_effect = CloudRunJobException("boom")

        with self.captureOnCommitCallbacks(execute=True):
            start_datalayer_processing(42)

        uploaded.delay.assert_called_once_with(42, status=DataLayerStatus.READY)

    @override_settings(DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB=True)
    def test_starts_after_commit(self, uploaded, run_job, wait):
        with self.captureOnCommitCallbacks(execute=True) as callbacks:
            with transaction.atomic():
                start_datalayer_processing(42)
                run_job.assert_not_called()

        self.assertEqual(len(callbacks), 1)
        run_job.assert_called_once()

    @override_settings(DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB=True)
    def test_wait_blocks_on_cloud_run_job(self, uploaded, run_job, wait):
        start_datalayer_processing(42, wait=True)

        run_job.assert_called_once_with("process_datalayer", "42", "--status", "READY")
        wait.assert_called_once_with(EXECUTION)
        uploaded.assert_not_called()

    @override_settings(DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB=True)
    def test_wait_falls_back_in_process_when_job_fails_to_start(
        self, uploaded, run_job, wait
    ):
        run_job.side_effect = CloudRunJobException("boom")

        start_datalayer_processing(42, wait=True)

        uploaded.assert_called_once_with(42, status=DataLayerStatus.READY)
        uploaded.delay.assert_not_called()

    @override_settings(DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB=True)
    def test_wait_does_not_fall_back_when_execution_fails(
        self, uploaded, run_job, wait
    ):
        wait.side_effect = CloudRunJobException("failed")

        with self.assertRaises(CloudRunJobException):
            start_datalayer_processing(42, wait=True)

        uploaded.assert_not_called()
        uploaded.delay.assert_not_called()

    @override_settings(DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB=False)
    def test_wait_runs_in_process_when_flag_is_off(self, uploaded, run_job, wait):
        start_datalayer_processing(42, status=DataLayerStatus.READY, wait=True)

        uploaded.assert_called_once_with(42, status=DataLayerStatus.READY)
        run_job.assert_not_called()


class ProcessDatalayerCommandTest(TestCase):
    def setUp(self):
        self.datalayer = DataLayerFactory.create(status=DataLayerStatus.PENDING)

    @mock.patch("datasets.management.commands.process_datalayer.process_datalayer")
    def test_processes_datalayer(self, process):
        def fake_process(datalayer_id, status):
            self.datalayer.status = status
            self.datalayer.save()

        process.side_effect = fake_process
        out = StringIO()

        call_command("process_datalayer", self.datalayer.pk, stdout=out)

        process.assert_called_once_with(self.datalayer.pk, DataLayerStatus.READY)
        self.assertIn("READY", out.getvalue())

    @mock.patch("datasets.management.commands.process_datalayer.process_datalayer")
    def test_passes_status(self, process):
        call_command(
            "process_datalayer",
            self.datalayer.pk,
            "--status",
            "PENDING",
            stdout=StringIO(),
        )

        process.assert_called_once_with(self.datalayer.pk, DataLayerStatus.PENDING)

    @mock.patch("datasets.management.commands.process_datalayer.process_datalayer")
    def test_fails_for_unknown_datalayer(self, process):
        with self.assertRaises(CommandError):
            call_command("process_datalayer", 999999, stdout=StringIO())
        process.assert_not_called()

    @mock.patch("datasets.management.commands.process_datalayer.process_datalayer")
    def test_fails_when_processing_fails(self, process):
        def fake_process(datalayer_id, status):
            self.datalayer.status = DataLayerStatus.FAILED
            self.datalayer.save()

        process.side_effect = fake_process

        with self.assertRaises(CommandError):
            call_command("process_datalayer", self.datalayer.pk, stdout=StringIO())
