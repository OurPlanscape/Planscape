import json
import logging
import math
import os
from typing import Any, Dict, List, Optional

import fiona
import numpy as np
import rasterio
from attr import asdict
from django.conf import settings
from fiona.errors import DriverError
from rasterio.enums import ColorInterp, Resampling
from rasterio.transform import from_gcps

logger = logging.getLogger(__name__)


def resolve_num_threads(raw: Optional[str] = None) -> int:
    """Resolves a GDAL-style thread count config (e.g. settings.GDAL_NUM_THREADS,
    which may be a number or the literal "ALL_CPUS") into a real int, since
    rasterio's Python APIs (unlike the GDAL CLI/config option) require an int.
    """
    value = raw if raw is not None else settings.GDAL_NUM_THREADS
    if str(value).strip().upper() == "ALL_CPUS":
        return os.cpu_count() or 1
    return int(value)


def get_gdal_env(
    allowed_extensions: Optional[str] = ".tif",
) -> Dict[str, Any]:
    gdal_env = {
        "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
        "CPL_VSIL_USE_TEMP_FILE_FOR_RANDOM_WRITE": "YES",
        "GDAL_CACHE_MAX": settings.GDAL_CACHE_MAX,
        "VSI_CACHE": False,
        "GDAL_NUM_THREADS": settings.GDAL_NUM_THREADS,
        "GDAL_TIFF_INTERNAL_MASK": True,
        "GDAL_TIFF_OVR_BLOCK_SIZE": 128,
        "CPL_DEBUG": settings.CPL_DEBUG,
    }

    if allowed_extensions:
        gdal_env["CPL_VSIL_CURL_ALLOWED_EXTENSIONS"] = allowed_extensions

    match settings.PROVIDER:
        case "aws":
            if (
                hasattr(settings, "AWS_S3_ENDPOINT_URL")
                and settings.AWS_S3_ENDPOINT_URL
            ):
                # Handle S3-compatible storage (e.g. MinIO)
                endpoint = settings.AWS_S3_ENDPOINT_URL.replace("http://", "").replace(
                    "https://", ""
                )

                gdal_env["AWS_S3_ENDPOINT"] = endpoint
                gdal_env["AWS_VIRTUAL_HOSTING"] = False

                if settings.AWS_S3_ENDPOINT_URL.startswith("http://"):
                    gdal_env["AWS_HTTPS"] = "NO"
        case "gcp":
            gdal_env["GOOGLE_APPLICATION_CREDENTIALS"] = (
                settings.GOOGLE_APPLICATION_CREDENTIALS_FILE
            )
        case _:
            logger.warning(
                f"GDAL environment not configured for provider {settings.PROVIDER}. "
                "Using default GDAL environment."
            )
    return gdal_env


def _sanitize_non_finite(value: Any) -> Any:
    """Replaces NaN/Infinity floats with None.

    Python's json module happily emits the non-standard NaN/Infinity tokens,
    but PostgreSQL's json/jsonb columns reject them as invalid JSON.
    """
    if isinstance(value, float) and not math.isfinite(value):
        return None
    if isinstance(value, dict):
        return {key: _sanitize_non_finite(val) for key, val in value.items()}
    if isinstance(value, list):
        return [_sanitize_non_finite(val) for val in value]
    return value


def info_raster(input_file: str) -> Dict[str, Any]:
    """z
    This copies the original rasterio info CLI util with some changes, so we can call this
    from our code.
    """
    with rasterio.Env(**get_gdal_env()):
        with rasterio.open(input_file) as src:
            info = dict(src.profile)
            info["shape"] = (info["height"], info["width"])
            info["bounds"] = src.bounds

            if src.crs:
                epsg = src.crs.to_epsg()
                if epsg:
                    info["crs"] = f"EPSG:{epsg}"
                else:
                    info["crs"] = src.crs.to_string()
            else:
                info["crs"] = None

            info["res"] = src.res
            info["colorinterp"] = [ci.name for ci in src.colorinterp]
            info["units"] = [units or None for units in src.units]
            info["descriptions"] = src.descriptions
            info["indexes"] = src.indexes
            info["mask_flags"] = [
                [flag.name for flag in flags] for flags in src.mask_flag_enums
            ]

            if src.crs:
                info["lnglat"] = src.lnglat()

            gcps, gcps_crs = src.gcps

            if gcps:
                info["gcps"] = {"points": [p.asdict() for p in gcps]}
                if gcps_crs:
                    epsg = gcps_crs.to_epsg()
                    if epsg:
                        info["gcps"]["crs"] = f"EPSG:{epsg}"
                    else:
                        info["gcps"]["crs"] = src.crs.to_string()
                else:
                    info["gcps"]["crs"] = None

                info["gcps"]["transform"] = from_gcps(gcps)

            stats = [asdict(so) for so in src.stats()]
            info["stats"] = stats
            info["checksum"] = [src.checksum(i) for i in src.indexes]

            return _sanitize_non_finite(json.loads(json.dumps(info)))


CATEGORICAL = "categorical"
CONTINUOUS = "continuous"
# A raster with fewer distinct values than this, in its sample, is categorical
CATEGORICAL_MAX_VALUES = 100
# Side of the downsampled read the distinct values are counted on
CLASSIFY_SAMPLE_SIZE = 1024
# Past this many values, a gapless run of integers (slope in degrees, a
# percentage) is a measurement, not a set of classes
CONTIGUOUS_MIN_VALUES = 20
CONTIGUOUS_MIN_FILL = 0.9


def _sample_shape(height: int, width: int) -> tuple[int, int]:
    scale = max(height, width) / CLASSIFY_SAMPLE_SIZE
    if scale <= 1:
        return height, width
    return max(1, round(height / scale)), max(1, round(width / scale))


def _band_colormap(src: rasterio.DatasetReader) -> Optional[Dict[int, str]]:
    if not src.colorinterp or src.colorinterp[0] != ColorInterp.palette:
        return None
    try:
        colormap = src.colormap(1)
    except ValueError:
        return None
    # GDAL pads a palette to 256 entries with black: a black entry is
    # usually one the file never set, so it gets a default color instead
    return {
        int(value): "#{:02x}{:02x}{:02x}".format(*rgba[:3])
        for value, rgba in colormap.items()
        if any(rgba[:3])
    }


def _is_continuous_run(values: List[float]) -> bool:
    span = values[-1] - values[0] + 1
    return (
        len(values) > CONTIGUOUS_MIN_VALUES
        and len(values) / span >= CONTIGUOUS_MIN_FILL
    )


def classify_raster(
    input_file: str,
    stats: Optional[Dict[str, Any]] = None,
    palette_file: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Tells a categorical raster (land cover classes, a binary mask) from a
    continuous one, by its distinct values in a nearest-neighbour sample of
    the first band. Only the sample is read: on a COG GDAL serves it from the
    closest overview. `stats` is the band's min/max from `info_raster`, which
    adds the extremes a sample can miss. The palette is read from
    `palette_file` when given: reprojecting drops it.

    Categorical: `{"kind": "categorical", "values": [...], "colormap": {...}}`,
    with the colormap only when the file has a palette. Otherwise
    `{"kind": "continuous"}`.
    """
    continuous: Dict[str, Any] = {"kind": CONTINUOUS}
    with rasterio.Env(**get_gdal_env()):
        with rasterio.open(input_file) as src:
            data = src.read(
                1,
                out_shape=_sample_shape(src.height, src.width),
                resampling=Resampling.nearest,
                masked=True,
            )
        with rasterio.open(palette_file or input_file) as palette_src:
            colormap = _band_colormap(palette_src)

    valid = data.compressed()
    if valid.dtype.kind == "f":
        valid = valid[np.isfinite(valid)]
        # classes saved as floats are still whole numbers
        if valid.size and not np.all(np.mod(valid, 1) == 0):
            return continuous
    if valid.size == 0:
        return continuous

    values = set(np.unique(valid).tolist())
    for key in ("min", "max"):
        extreme = (stats or {}).get(key)
        if extreme is not None and math.isfinite(extreme) and extreme % 1 == 0:
            values.add(extreme)
    if len(values) >= CATEGORICAL_MAX_VALUES:
        return continuous

    ordered = sorted(int(value) for value in values)
    if colormap is None and _is_continuous_run(ordered):
        return continuous

    result: Dict[str, Any] = {"kind": CATEGORICAL, "values": ordered}
    if colormap:
        result["colormap"] = {
            str(value): colormap[value] for value in ordered if value in colormap
        }
    return result


def info_vector_layer(input_file: str, layer: Optional[str] = None) -> Dict[str, Any]:
    with fiona.open(input_file, layer=layer) as src:
        info = src.meta
        info.update(name=src.name)

        try:
            info.update(bounds=src.bounds)
        except DriverError:
            info.update(bounds=None)
            logger.debug(
                "Setting 'bounds' to None - driver was not able to calculate bounds"
            )

        try:
            info.update(count=len(src))
        except TypeError:
            info.update(count=None)
            logger.debug(
                "Setting 'count' to None/null - layer does not support counting"
            )

        info["crs"] = src.crs.to_string()
        return _sanitize_non_finite(json.loads(json.dumps(info)))


def info_vector(input_file: str) -> Dict[str, Any]:
    """
    Print information about a dataset.

    When working with a multi-layer dataset the first layer is used by default.
    Use the '--layer' option to select a different layer.

    """
    layers = fiona.listlayers(input_file)
    info = {
        layer: info_vector_layer(input_file=input_file, layer=layer) for layer in layers
    }
    return info
