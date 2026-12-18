import json
import os
import tempfile
from pathlib import Path
from unittest import mock

import numpy as np
import rasterio
from django.test import SimpleTestCase
from rasterio.transform import from_origin

from gis.info import (
    CATEGORICAL,
    CONTINUOUS,
    _sample_shape,
    classify_raster,
    info_raster,
    resolve_num_threads,
)


def write_test_raster(path: Path, nodata: float) -> None:
    transform = from_origin(0, 10, 10, 10)
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        height=2,
        width=2,
        count=1,
        dtype=np.float32,
        crs="EPSG:3857",
        transform=transform,
        nodata=nodata,
    ) as dst:
        # Real data values, unrelated to the nodata value itself - mirrors a
        # clipped raster whose nodata happens to be set to NaN in its profile.
        dst.write(np.array([[1.0, 2.0], [3.0, 4.0]], dtype=np.float32), 1)


class InfoRasterNonFiniteValuesTests(SimpleTestCase):
    def setUp(self):
        tmp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(tmp_dir.cleanup)
        self.tmp_dir = Path(tmp_dir.name)

    def test_nan_nodata_is_sanitized_to_none(self):
        path = self.tmp_dir / "nan_nodata.tif"
        write_test_raster(path, float("nan"))

        info = info_raster(str(path))

        self.assertIsNone(info["nodata"])
        # PostgreSQL's json/jsonb columns reject the NaN token; allow_nan=False
        # mirrors that strictness, so this proves the result is storable.
        json.dumps(info, allow_nan=False)

    def test_finite_nodata_is_preserved(self):
        path = self.tmp_dir / "finite_nodata.tif"
        write_test_raster(path, -9999.0)

        info = info_raster(str(path))

        self.assertEqual(info["nodata"], -9999.0)


class ResolveNumThreadsTests(SimpleTestCase):
    def test_all_cpus_resolves_to_cpu_count(self):
        with mock.patch.object(os, "cpu_count", return_value=8):
            self.assertEqual(resolve_num_threads("ALL_CPUS"), 8)
            self.assertEqual(resolve_num_threads("all_cpus"), 8)

    def test_numeric_string_resolves_to_int(self):
        self.assertEqual(resolve_num_threads("4"), 4)

    def test_defaults_to_settings_gdal_num_threads(self):
        with self.settings(GDAL_NUM_THREADS="6"):
            self.assertEqual(resolve_num_threads(), 6)

        with self.settings(GDAL_NUM_THREADS="ALL_CPUS"):
            with mock.patch.object(os, "cpu_count", return_value=3):
                self.assertEqual(resolve_num_threads(), 3)


def write_band(path: Path, data: np.ndarray, nodata=None, colormap=None) -> str:
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        height=data.shape[0],
        width=data.shape[1],
        count=1,
        dtype=data.dtype,
        crs="EPSG:3857",
        transform=from_origin(0, 10, 10, 10),
        nodata=nodata,
    ) as dst:
        dst.write(data, 1)
        if colormap:
            dst.write_colormap(1, colormap)
    return str(path)


class ClassifyRasterTests(SimpleTestCase):
    def setUp(self):
        tmp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(tmp_dir.cleanup)
        self.tmp_dir = Path(tmp_dir.name)

    def classify(self, data, **kwargs):
        stats = kwargs.pop("stats", None)
        path = write_band(self.tmp_dir / "band.tif", data, **kwargs)
        return classify_raster(path, stats=stats)

    def test_few_integer_values_are_categorical(self):
        data = np.array([[1, 2], [3, 3]], dtype=np.uint8)
        self.assertEqual(
            self.classify(data), {"kind": CATEGORICAL, "values": [1, 2, 3]}
        )

    def test_nodata_is_not_a_class(self):
        data = np.array([[1, 255], [2, 255]], dtype=np.uint8)
        self.assertEqual(self.classify(data, nodata=255)["values"], [1, 2])

    def test_palette_colors_come_along(self):
        data = np.array([[1, 2], [2, 1]], dtype=np.uint8)
        result = self.classify(
            data, colormap={1: (255, 0, 0, 255), 2: (0, 0, 255, 255)}
        )
        self.assertEqual(result["colormap"], {"1": "#ff0000", "2": "#0000ff"})

    def test_palette_can_come_from_another_file(self):
        data = np.array([[1, 2], [2, 1]], dtype=np.uint8)
        palette_file = write_band(
            self.tmp_dir / "raw.tif", data, colormap={1: (0, 255, 0, 255)}
        )
        path = write_band(self.tmp_dir / "warped.tif", data)
        result = classify_raster(path, palette_file=palette_file)
        self.assertEqual(result["colormap"], {"1": "#00ff00"})

    def test_fractional_floats_are_continuous(self):
        data = np.array([[0.5, 1.0], [2.0, 3.0]], dtype=np.float32)
        self.assertEqual(self.classify(data), {"kind": CONTINUOUS})

    def test_whole_number_floats_are_categorical(self):
        data = np.array([[1.0, 2.0], [np.nan, 4.0]], dtype=np.float32)
        result = self.classify(data, nodata=float("nan"))
        self.assertEqual(result, {"kind": CATEGORICAL, "values": [1, 2, 4]})

    def test_too_many_values_are_continuous(self):
        data = (np.arange(200, dtype=np.int16) * 3).reshape(10, 20)
        self.assertEqual(self.classify(data), {"kind": CONTINUOUS})

    def test_gapless_run_of_integers_is_continuous(self):
        # e.g. slope in degrees
        data = np.arange(60, dtype=np.int16).reshape(6, 10)
        self.assertEqual(self.classify(data), {"kind": CONTINUOUS})

    def test_sparse_class_codes_are_categorical(self):
        codes = [11, 21, 22, 23, 24, 31, 41, 42, 43, 52, 71, 81, 82, 90, 95]
        data = np.array(codes * 2, dtype=np.uint8).reshape(5, 6)
        self.assertEqual(self.classify(data)["values"], codes)

    def test_band_extremes_missed_by_the_sample_are_added(self):
        data = np.array([[2, 3], [3, 2]], dtype=np.uint8)
        result = self.classify(data, stats={"min": 1, "max": 7})
        self.assertEqual(result["values"], [1, 2, 3, 7])

    def test_large_raster_is_sampled(self):
        data = np.zeros((300, 300), dtype=np.uint8)
        data[:, 150:] = 1
        path = write_band(self.tmp_dir / "large.tif", data)
        with mock.patch("gis.info.CLASSIFY_SAMPLE_SIZE", 30):
            self.assertEqual(classify_raster(path)["values"], [0, 1])

    def test_sample_keeps_the_aspect_ratio(self):
        self.assertEqual(_sample_shape(3000, 6000), (512, 1024))
        self.assertEqual(_sample_shape(10, 20), (10, 20))

    def test_all_nodata_is_continuous(self):
        data = np.full((2, 2), 255, dtype=np.uint8)
        self.assertEqual(self.classify(data, nodata=255), {"kind": CONTINUOUS})
