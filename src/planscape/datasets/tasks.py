import logging
import os
import tempfile
from typing import Any, Dict, Optional

from core.gcs import (
    download_file,
    get_bucket_and_key,
    get_file_size,
    get_gcs_hash,
    is_gcs_file,
    update_file_cache_control,
    upload_file_via_cli,
)
from core.flags import feature_enabled
from core.mattermost import post_to_mattermost
from core.s3 import get_s3_hash, is_s3_file
from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone
from gis.errors import InvalidFileFormat
from gis.info import classify_raster, info_raster
from gis.rasters import to_planscape_streaming
from gis.vectors import ogr2ogr
from planning.geometry import to_multipolygon
from planscape.celery import app
from planscape.exceptions import CloudRunJobException
from rasterio._err import CPLE_OpenFailedError

from datasets.models import (
    DataLayer,
    DataLayerOrigin,
    DataLayerStatus,
    DataLayerType,
)

logger = logging.getLogger(__name__)

# Suggests a VALUES style and the majority metric for categorical uploads
UPLOAD_CATEGORICAL_DETECTION = "UPLOAD_CATEGORICAL_DETECTION"


def process_datalayer(
    datalayer_id: int,
    status: DataLayerStatus = DataLayerStatus.READY,
):
    from datasets.services import get_datalayer_outline

    try:
        datalayer = DataLayer.objects.get(pk=datalayer_id)
    except DataLayer.DoesNotExist:
        logger.warning("Datalayer %s does not exist", datalayer_id)
        return

    try:
        if is_s3_file(datalayer.url) and datalayer.url:
            datalayer.hash = get_s3_hash(datalayer.url, bucket=settings.S3_BUCKET)
        elif is_gcs_file(datalayer.url) and datalayer.url:
            datalayer.hash = get_gcs_hash(datalayer.url)
        datalayer.status = status
        if datalayer.type == DataLayerType.VECTOR and datalayer.url:
            datastore_table = ogr2ogr(datalayer.url)
            validate_datastore_table(datastore_table, datalayer)
            datalayer.table = datastore_table
        outline = get_datalayer_outline(datalayer)
        datalayer.outline = to_multipolygon(outline) if outline else None
    except Exception:
        logger.exception(
            "Something went wrong while ingesting and processing datalayer %s",
            datalayer_id,
        )
        datalayer.status = DataLayerStatus.FAILED
    finally:
        datalayer.save()
        datalayer_file_post_process.delay(datalayer_id=datalayer_id)


@app.task()
def datalayer_file_post_process(datalayer_id: int):
    """
    Post processing on datalayer's file after upload is complete.

    :param datalayer: Description
    :type datalayer: DataLayer
    """

    try:
        datalayer = DataLayer.objects.get(pk=datalayer_id)
    except DataLayer.DoesNotExist:
        logger.warning("Datalayer %s does not exist", datalayer_id)
        return

    if datalayer.status != DataLayerStatus.READY:
        logger.warning(
            "Datalayer %s is not in READY status, skipping post processing",
            datalayer_id,
        )
        return

    try:
        if is_gcs_file(datalayer.url):
            update_file_cache_control(
                gs_url=datalayer.url,
                directives=settings.GCS_DEFAULT_CACHE_DIRECTIVES,
            )
    except Exception:
        logger.exception("Failed to set cache control for datalayer %s", datalayer_id)


@app.task()
def datalayer_uploaded(
    datalayer_id: int,
    status: DataLayerStatus = DataLayerStatus.READY,
) -> None:
    process_datalayer(datalayer_id, status)


def start_datalayer_processing(
    datalayer_id: int,
    status: DataLayerStatus = DataLayerStatus.READY,
    *,
    wait: bool = False,
) -> None:
    """
    Runs `process_datalayer` for a datalayer. With
    DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB it runs on the Django Cloud Run Job,
    which is sized for big files; otherwise, or if the job can't be started,
    it falls back to Celery.

    By default it is fire-and-forget and starts once the current transaction
    commits, so the processing never reads uncommitted rows. With wait=True it
    starts right away and blocks until processing finishes.
    """
    if wait:
        _dispatch_datalayer_processing(datalayer_id, status, wait=True)
    else:
        transaction.on_commit(
            lambda: _dispatch_datalayer_processing(datalayer_id, status, wait=False)
        )


def _dispatch_datalayer_processing(
    datalayer_id: int,
    status: DataLayerStatus,
    wait: bool,
) -> None:
    from utils.cloud_run import run_django_command_job, wait_for_execution

    if settings.DATALAYER_UPLOADS_USE_CLOUD_RUN_JOB:
        try:
            execution = run_django_command_job(
                "process_datalayer", str(datalayer_id), "--status", str(status)
            )
        except CloudRunJobException:
            logger.exception(
                "Could not start Cloud Run Job for datalayer %s, falling back",
                datalayer_id,
            )
        else:
            if wait:
                # the job already ran (or is running): don't fall back here,
                # or the datalayer would be processed twice
                wait_for_execution(execution)
            return

    if wait:
        datalayer_uploaded(datalayer_id, status=status)
    else:
        datalayer_uploaded.delay(datalayer_id, status=status)


@app.task()
def calculate_datalayer_outline(datalayer_id: int) -> None:
    from datasets.services import get_datalayer_outline

    try:
        datalayer = DataLayer.objects.get(pk=datalayer_id)
    except DataLayer.DoesNotExist:
        logger.warning("Datalayer %s does not exist", datalayer_id)
        return

    try:
        result = get_datalayer_outline(datalayer)
        datalayer.outline = to_multipolygon(result) if result else None
        datalayer.save(update_fields=["outline", "updated_at"])
    except Exception:
        logger.exception(
            "Failed to calculate outline for datalayer %s",
            datalayer_id,
        )


@app.task()
def refresh_forisk_mill_layers_task() -> None:
    from django.conf import settings

    from datasets.forisk_mills import refresh_forisk_mill_layers

    if not settings.FORISK_MILLS_SUB_KEY or not settings.FORISK_MILLS_USER_KEY:
        logger.warning("Forisk mill credentials are not configured; skipping refresh.")
        return
    if not settings.FORISK_MILLS_API_URL:
        logger.warning("FORISK_MILLS_API_URL is not configured; skipping refresh.")
        return

    try:
        output_files = refresh_forisk_mill_layers(
            organization_id=settings.FORISK_MILLS_PLANSCAPE_ORG_ID,
            dataset_name=settings.FORISK_MILLS_DATASET_NAME,
            sub_key=settings.FORISK_MILLS_SUB_KEY,
            user_key=settings.FORISK_MILLS_USER_KEY,
            api_url=settings.FORISK_MILLS_API_URL,
            timeout=settings.FORISK_MILLS_TIMEOUT,
        )
        refreshed_layers = ", ".join(output_files.keys())
        logger.info("Refreshed Forisk mill layers: %s", refreshed_layers)
        post_to_mattermost(
            f"planscape-{settings.ENV} :white_check_mark: "
            f"Forisk mill layers refreshed successfully: {refreshed_layers}"
        )
    except Exception as exc:
        logger.exception("Forisk mill layer refresh failed.")
        post_to_mattermost(
            f"planscape-{settings.ENV} :x: Forisk mill layer refresh failed: {exc}"
        )
        raise


def validate_datastore_table(datastore_table_name: str, datalayer: DataLayer):
    """
    Check if the datastore table exists in the database,
    and if it has the correct number of features.
    :param datastore_table_name: The name of the datastore table to check.
    :param: Datalayer object to check against.
    :raises ValueError: If the datastore table does not exist or has the wrong number of features.
    """
    schema_name = datastore_table_name.split(".")[0]
    table_name = datastore_table_name.split(".")[1]
    expected_count = datalayer.info[list(datalayer.info.keys())[0]].get("count")  # type: ignore
    with connection.cursor() as cursor:
        cursor.execute(f'SELECT count(*) FROM "{schema_name}"."{table_name}"')
        actual_count = cursor.fetchone()[0]  # type: ignore
    if expected_count != actual_count:
        logger.error(
            "Datastore table %s has %s features, but expected %s.",
            datastore_table_name,
            actual_count,
            expected_count,
        )
        raise ValueError(
            "Datastore table %s has %s features, but expected %s.",
            datastore_table_name,
            actual_count,
            expected_count,
        )


@app.task()
def refresh_twig_treatment_layers_task() -> None:
    from django.conf import settings

    from datasets.twig_treatments import refresh_twig_treatment_layers

    if not settings.TWIG_TREATMENTS_API_URL:
        logger.warning("TWIG_TREATMENTS_API_URL is not configured; skipping refresh.")
        return

    try:
        output_files = refresh_twig_treatment_layers(
            organization_id=settings.TWIG_TREATMENTS_PLANSCAPE_ORG_ID,
            dataset_name=settings.TWIG_TREATMENTS_DATASET_NAME,
            api_url=settings.TWIG_TREATMENTS_API_URL,
            timeout=settings.TWIG_TREATMENTS_TIMEOUT,
            page_size=settings.TWIG_TREATMENTS_PAGE_SIZE,
            status_filter=settings.TWIG_TREATMENTS_STATUS_FILTER,
        )
        refreshed_layers = ", ".join(output_files.keys())
        logger.info("Refreshed TWIG treatment layers: %s", refreshed_layers)
        post_to_mattermost(
            f"planscape-{settings.ENV} :white_check_mark: "
            f"TWIG treatment layers refreshed successfully: {refreshed_layers}"
        )
    except Exception as exc:
        logger.exception("TWIG treatment layer refresh failed.")
        post_to_mattermost(
            f"planscape-{settings.ENV} :x: TWIG treatment layer refresh failed: {exc}"
        )
        raise


PROCESSING_FAILED = "Processing failed. Try uploading the file again."


class UploadProcessingError(Exception):
    """Processing failed for a reason the uploader can act on."""


def upload_failure_reason(exc: Exception) -> str:
    if isinstance(exc, UploadProcessingError):
        return str(exc)
    message = str(exc)
    if "CRS" in message:
        return "The file has no coordinate reference system (CRS)."
    if is_unreadable_file(exc):
        return "The file is not a readable GeoTIFF."
    return PROCESSING_FAILED


def is_unreadable_file(exc: BaseException) -> bool:
    """True if GDAL could not open the file. Other I/O errors, such as
    running out of disk while converting, are not the uploader's fault."""
    current = exc
    while current is not None:
        if isinstance(current, (InvalidFileFormat, CPLE_OpenFailedError)):
            return True
        current = current.__cause__ or current.__context__
    return False


def claim_upload(datalayer_id: int) -> bool:
    """Atomically moves an upload from PENDING to PROCESSING. False if
    another delivery already claimed it."""
    claimed = DataLayer.objects.filter(
        pk=datalayer_id,
        status=DataLayerStatus.PENDING,
        origin=DataLayerOrigin.USER,
    ).update(status=DataLayerStatus.PROCESSING, updated_at=timezone.now())
    return claimed == 1


def convert_upload(datalayer: DataLayer, workdir: str) -> None:
    """Replaces the uploaded GeoTIFF with a Planscape COG, in place."""
    from datasets.services import geometry_from_info, suggest_upload_symbology

    size = get_file_size(datalayer.url)  # type: ignore
    if size is None:
        raise UploadProcessingError("The uploaded file was not found.")
    if size > settings.DATALAYER_UPLOAD_MAX_BYTES:
        limit_gb = settings.DATALAYER_UPLOAD_MAX_BYTES / 1024**3
        raise UploadProcessingError(
            f"The file is larger than the {limit_gb:g} GB limit."
        )

    raw_file = os.path.join(workdir, "raw.tif")
    cog_file = os.path.join(workdir, "cog.tif")
    download_file(datalayer.url, raw_file)  # type: ignore
    to_planscape_streaming(input_file=raw_file, output_file=cog_file)

    _bucket, object_name = get_bucket_and_key(datalayer.url)  # type: ignore
    upload_file_via_cli(object_name=object_name, input_file=cog_file)

    datalayer.info = info_raster(cog_file)
    classification = None
    if feature_enabled(UPLOAD_CATEGORICAL_DETECTION):
        classification = classify_upload(cog_file, raw_file, datalayer.info)
        if classification:
            datalayer.info["classification"] = {"kind": classification["kind"]}
    datalayer.geometry = geometry_from_info(
        datalayer.info, datalayer_type=DataLayerType.RASTER
    )
    datalayer.failure_reason = None
    datalayer.save(update_fields=["info", "geometry", "failure_reason", "updated_at"])
    if classification:
        try:
            suggest_upload_symbology(datalayer, classification)
        except Exception:
            logger.exception("Suggesting a style for upload %s failed", datalayer.pk)


def classify_upload(
    cog_file: str, raw_file: str, info: Dict[str, Any]
) -> Optional[Dict[str, Any]]:
    """`classify_raster`, or None if it failed: a missing suggestion
    shouldn't fail the upload."""
    stats = (info.get("stats") or [None])[0]
    try:
        return classify_raster(cog_file, stats=stats, palette_file=raw_file)
    except Exception:
        logger.exception("Classifying upload %s failed", cog_file)
        return None


@app.task()
def process_uploaded_datalayer(datalayer_id: int) -> None:
    """
    Turns a workspace upload into a READY COG datalayer: reprojects to the
    Planscape CRS and converts to COG, then `process_datalayer` does what it
    does for every datalayer (hash, outline, status). Safe to call more than
    once per upload; only the first call does the work.
    """
    from datasets.services import publish_upload_status, set_upload_status

    if not claim_upload(datalayer_id):
        logger.info("Upload %s is not pending, skipping", datalayer_id)
        return

    datalayer = DataLayer.objects.get(pk=datalayer_id)
    publish_upload_status(datalayer)

    try:
        with tempfile.TemporaryDirectory() as workdir:
            convert_upload(datalayer, workdir)
    except Exception as exc:
        logger.exception("Processing upload %s failed", datalayer_id)
        set_upload_status(
            datalayer, DataLayerStatus.FAILED, upload_failure_reason(exc)
        )
        return

    process_datalayer(datalayer_id)
    datalayer.refresh_from_db()
    if datalayer.status == DataLayerStatus.FAILED:
        set_upload_status(datalayer, DataLayerStatus.FAILED, PROCESSING_FAILED)
        return
    publish_upload_status(datalayer)


@app.task()
def expire_stale_uploads_task() -> None:
    from datasets.services import expire_stale_uploads

    expired = expire_stale_uploads()
    if expired:
        logger.info("Expired %s stale uploads", expired)
