import logging
from typing import Any, Dict

import google.auth
from django.conf import settings
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import AuthorizedSession
from requests.exceptions import RequestException

from planscape.exceptions import CloudRunJobException

log = logging.getLogger(__name__)


def run_django_command_job(*args: str) -> Dict[str, Any]:
    """
    Starts an execution of the Django Cloud Run Job, running
    `manage.py <args>`. Returns as soon as the execution is created; it
    does not wait for the command to finish.
    """
    url = (
        f"https://{settings.DJANGO_CLOUD_RUN_REGION}-run.googleapis.com"
        "/apis/run.googleapis.com/v1"
        f"/namespaces/{settings.GCP_PROJECT}"
        f"/jobs/{settings.DJANGO_CLOUD_RUN_JOB_NAME}:run"
    )
    payload = {
        "overrides": {
            "containerOverrides": [
                {
                    "name": settings.DJANGO_CLOUD_RUN_JOB_CONTAINER,
                    "args": list(args),
                }
            ]
        }
    }
    try:
        credentials, _ = google.auth.default(
            scopes=["https://www.googleapis.com/auth/cloud-platform"]
        )
        session = AuthorizedSession(credentials)
        response = session.post(
            url,
            json=payload,
            timeout=settings.DJANGO_CLOUD_RUN_API_TIMEOUT,
        )
        response.raise_for_status()
        return response.json()
    except (GoogleAuthError, RequestException) as e:
        raise CloudRunJobException(
            f"Could not start Django Cloud Run Job with {list(args)}: {e}"
        ) from e
