from unittest import mock

from django.test import SimpleTestCase, override_settings
from requests.exceptions import HTTPError

from planscape.exceptions import CloudRunJobException
from utils.cloud_run import run_django_command_job, wait_for_execution


@override_settings(
    GCP_PROJECT="test-project",
    DJANGO_CLOUD_RUN_JOB_NAME="django-test",
    DJANGO_CLOUD_RUN_JOB_CONTAINER="django-container",
    DJANGO_CLOUD_RUN_REGION="us-central1",
    DJANGO_CLOUD_RUN_API_TIMEOUT=60,
)
@mock.patch("utils.cloud_run.AuthorizedSession")
@mock.patch("utils.cloud_run.google.auth.default")
class RunDjangoCommandJobTest(SimpleTestCase):
    def test_executes_job_with_command_args(self, mock_default, mock_session_class):
        credentials = mock.Mock()
        mock_default.return_value = (credentials, "test-project")
        response = mock.Mock()
        response.json.return_value = {"metadata": {"name": "execution-name"}}
        mock_session = mock_session_class.return_value
        mock_session.post.return_value = response

        result = run_django_command_job("process_uploaded_datalayer", "42")

        self.assertEqual(result, {"metadata": {"name": "execution-name"}})
        mock_default.assert_called_once_with(
            scopes=["https://www.googleapis.com/auth/cloud-platform"]
        )
        mock_session_class.assert_called_once_with(credentials)
        mock_session.post.assert_called_once_with(
            "https://us-central1-run.googleapis.com/apis/run.googleapis.com/v1"
            "/namespaces/test-project/jobs/django-test:run",
            json={
                "overrides": {
                    "containerOverrides": [
                        {
                            "name": "django-container",
                            "args": ["process_uploaded_datalayer", "42"],
                        }
                    ]
                }
            },
            timeout=60,
        )
        response.raise_for_status.assert_called_once()

    def test_raises_when_job_call_fails(self, mock_default, mock_session_class):
        mock_default.return_value = (mock.Mock(), "test-project")
        response = mock.Mock()
        response.raise_for_status.side_effect = HTTPError("403")
        mock_session_class.return_value.post.return_value = response

        with self.assertRaises(CloudRunJobException):
            run_django_command_job("process_uploaded_datalayer", "42")


def execution(status=None, message=None):
    conditions = []
    if status is not None:
        conditions.append({"type": "Completed", "status": status, "message": message})
    return {
        "metadata": {"name": "execution-name"},
        "status": {"conditions": conditions},
    }


@override_settings(
    GCP_PROJECT="test-project",
    DJANGO_CLOUD_RUN_REGION="us-central1",
    DJANGO_CLOUD_RUN_API_TIMEOUT=60,
    DJANGO_CLOUD_RUN_WAIT_TIMEOUT=100,
    DJANGO_CLOUD_RUN_POLL_INTERVAL=5,
)
@mock.patch("utils.cloud_run.time")
@mock.patch("utils.cloud_run.AuthorizedSession")
@mock.patch("utils.cloud_run.google.auth.default")
class WaitForExecutionTest(SimpleTestCase):
    def setUp(self):
        self.url = (
            "https://us-central1-run.googleapis.com/apis/run.googleapis.com/v1"
            "/namespaces/test-project/executions/execution-name"
        )

    def responses(self, mock_session_class, *bodies):
        responses = []
        for body in bodies:
            response = mock.Mock()
            response.json.return_value = body
            responses.append(response)
        mock_session_class.return_value.get.side_effect = responses

    def test_returns_when_execution_succeeds(
        self, mock_default, mock_session_class, mock_time
    ):
        mock_default.return_value = (mock.Mock(), "test-project")
        mock_time.monotonic.return_value = 0
        self.responses(
            mock_session_class, execution(), execution("Unknown"), execution("True")
        )

        result = wait_for_execution({"metadata": {"name": "execution-name"}})

        self.assertEqual(result, execution("True"))
        mock_session_class.return_value.get.assert_called_with(self.url, timeout=60)
        self.assertEqual(mock_session_class.return_value.get.call_count, 3)
        mock_time.sleep.assert_has_calls([mock.call(5), mock.call(5)])

    def test_raises_when_execution_fails(
        self, mock_default, mock_session_class, mock_time
    ):
        mock_default.return_value = (mock.Mock(), "test-project")
        mock_time.monotonic.return_value = 0
        self.responses(mock_session_class, execution("False", "Task failed"))

        with self.assertRaisesRegex(CloudRunJobException, "Task failed"):
            wait_for_execution({"metadata": {"name": "execution-name"}})

    def test_raises_on_timeout(self, mock_default, mock_session_class, mock_time):
        mock_default.return_value = (mock.Mock(), "test-project")
        mock_time.monotonic.side_effect = [0, 50, 101]
        self.responses(mock_session_class, execution(), execution())

        with self.assertRaisesRegex(CloudRunJobException, "did not finish"):
            wait_for_execution({"metadata": {"name": "execution-name"}})

    def test_raises_when_status_check_fails(
        self, mock_default, mock_session_class, mock_time
    ):
        mock_default.return_value = (mock.Mock(), "test-project")
        mock_time.monotonic.return_value = 0
        response = mock.Mock()
        response.raise_for_status.side_effect = HTTPError("500")
        mock_session_class.return_value.get.return_value = response

        with self.assertRaises(CloudRunJobException):
            wait_for_execution({"metadata": {"name": "execution-name"}})

    def test_raises_without_execution_name(
        self, mock_default, mock_session_class, mock_time
    ):
        with self.assertRaises(CloudRunJobException):
            wait_for_execution({})
