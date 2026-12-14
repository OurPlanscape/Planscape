import logging
import time
from typing import Any, Dict, Optional

import google.auth
from django.conf import settings
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import AuthorizedSession
from requests.exceptions import RequestException

from planscape.exceptions import CloudRunJobException

log = logging.getLogger(__name__)


def _api_base_url() -> str:
    return (
        f"https://{settings.DJANGO_CLOUD_RUN_REGION}-run.googleapis.com"
        "/apis/run.googleapis.com/v1"
        f"/namespaces/{settings.GCP_PROJECT}"
    )


def _session() -> AuthorizedSession:
    credentials, _ = google.auth.default(
        scopes=["https://www.googleapis.com/auth/cloud-platform"]
    )
    return AuthorizedSession(credentials)


def run_django_command_job(*args: str) -> Dict[str, Any]:
    """
    Starts an execution of the Django Cloud Run Job, running
    `manage.py <args>`. Returns as soon as the execution is created; it
    does not wait for the command to finish.
    """
    url = f"{_api_base_url()}/jobs/{settings.DJANGO_CLOUD_RUN_JOB_NAME}:run"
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
        response = _session().post(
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


def _completed_condition(execution: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    conditions = (execution.get("status") or {}).get("conditions") or []
    for condition in conditions:
        if condition.get("type") == "Completed":
            return condition
    return None


def wait_for_execution(
    execution: Dict[str, Any],
    timeout: Optional[int] = None,
    poll_interval: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Blocks until a Cloud Run Job execution, as returned by
    `run_django_command_job`, finishes. Returns the final execution.
    Raises CloudRunJobException if it fails, times out, or can't be checked.
    """
    timeout = timeout or settings.DJANGO_CLOUD_RUN_WAIT_TIMEOUT
    poll_interval = poll_interval or settings.DJANGO_CLOUD_RUN_POLL_INTERVAL
    name = (execution.get("metadata") or {}).get("name")
    if not name:
        raise CloudRunJobException(f"Execution has no name: {execution}")

    url = f"{_api_base_url()}/executions/{name}"
    deadline = time.monotonic() + timeout
    try:
        session = _session()
        while True:
            response = session.get(url, timeout=settings.DJANGO_CLOUD_RUN_API_TIMEOUT)
            response.raise_for_status()
            current = response.json()
            condition = _completed_condition(current)
            status = condition.get("status") if condition else None
            if status == "True":
                return current
            if status == "False":
                raise CloudRunJobException(
                    f"Cloud Run Job execution {name} failed: "
                    f"{condition.get('message') or condition.get('reason')}"
                )
            if time.monotonic() >= deadline:
                raise CloudRunJobException(
                    f"Cloud Run Job execution {name} did not finish "
                    f"within {timeout} seconds"
                )
            time.sleep(poll_interval)
    except (GoogleAuthError, RequestException) as e:
        raise CloudRunJobException(
            f"Could not check Cloud Run Job execution {name}: {e}"
        ) from e
