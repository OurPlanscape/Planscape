import logging

from django.conf import settings
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from datasets.models import DataLayer, DataLayerOrigin, DataLayerStatus
from datasets.services import workspace_uploads_prefix
from datasets.tasks import process_uploaded_datalayer
from planscape.exceptions import CloudRunJobException
from utils.cloud_run import run_django_command_job

log = logging.getLogger(__name__)

OBJECT_FINALIZE = "OBJECT_FINALIZE"


def verify_pubsub_token(request) -> bool:
    """Checks the OIDC token Pub/Sub signs push requests with."""
    if not settings.GCS_PUSH_AUDIENCE or not settings.GCS_PUSH_SERVICE_ACCOUNT:
        log.warning("GCS push webhook called but not configured")
        return False
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        return False
    try:
        claims = id_token.verify_oauth2_token(
            header.removeprefix("Bearer "),
            google_requests.Request(),
            audience=settings.GCS_PUSH_AUDIENCE,
        )
    except ValueError:
        return False
    return bool(
        claims.get("email_verified")
        and claims.get("email") == settings.GCS_PUSH_SERVICE_ACCOUNT
    )


def start_upload_processing(datalayer_id: int) -> None:
    """
    Processes uploads on the Django Cloud Run Job, which is sized for big
    rasters and only runs when there is something to do. Celery remains
    the fallback for local development.
    """
    if settings.DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB:
        run_django_command_job("process_uploaded_datalayer", str(datalayer_id))
    else:
        process_uploaded_datalayer.delay(datalayer_id)


class GCSUploadWebhookView(APIView):
    """
    Receives GCS object-finalize notifications through a Pub/Sub push
    subscription and starts processing the matching upload. Always answers
    2xx once authenticated, so Pub/Sub doesn't redeliver objects we ignore.
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        if not verify_pubsub_token(request):
            return Response(status=status.HTTP_401_UNAUTHORIZED)

        message = request.data.get("message") or {}
        attributes = message.get("attributes") or {}
        if attributes.get("eventType") != OBJECT_FINALIZE:
            return Response(status=status.HTTP_204_NO_CONTENT)

        gs_url = f"gs://{attributes.get('bucketId')}/{attributes.get('objectId')}"
        if not gs_url.startswith(workspace_uploads_prefix()):
            return Response(status=status.HTTP_204_NO_CONTENT)

        # processing rewrites the file in place, which notifies again; the
        # layer isn't PENDING anymore by then
        datalayer = DataLayer.objects.filter(
            url=gs_url,
            origin=DataLayerOrigin.USER,
            status=DataLayerStatus.PENDING,
        ).first()
        if datalayer is None:
            log.info("No pending upload for %s", gs_url)
            return Response(status=status.HTTP_204_NO_CONTENT)

        try:
            start_upload_processing(datalayer.pk)
        except CloudRunJobException:
            # Pub/Sub redelivers on non-2xx; processing is idempotent
            log.exception("Could not start processing upload %s", datalayer.pk)
            return Response(status=status.HTTP_503_SERVICE_UNAVAILABLE)
        return Response(status=status.HTTP_204_NO_CONTENT)
