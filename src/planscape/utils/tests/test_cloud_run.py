from unittest import mock

from django.test import SimpleTestCase, override_settings
from requests.exceptions import HTTPError

from planscape.exceptions import CloudRunJobException
from utils.cloud_run import run_django_command_job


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
