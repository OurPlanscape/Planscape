import json
import tempfile
from pathlib import Path
from unittest import mock

import numpy as np
import rasterio
from django.test import SimpleTestCase
from fiona.transform import transform_geom
from rasterio.transform import Affine
from rio_cogeo.cogeo import cog_validate
from typing import Any, Dict

from gis.rasters import (
    cog,
    extract_band,
    get_profile,
    to_cog_streaming,
    to_planscape_streaming,
    warp,
)


def get_geojson_test_features():
    with open("impacts/tests/test_data/stands.geojson") as fp:
        geojson = json.loads(fp.read())
    return geojson


def transform_geojson(geojson: Dict[str, Any], to_espg: int = 3857) -> Dict[str, Any]:
    features = geojson.get("features", []) or []
    new_features = []
    for f in features:
        old_geometry = f.get("geometry")
        new_geometry = transform_geom("EPSG:4326", f"EPSG:{to_espg}", geom=old_geometry)
        f = {**f, "geometry": new_geometry.__geo_interface__}
        new_features.append(f)
    return {**geojson, "features": new_features}


class GetProfileTest(SimpleTestCase):
    def test_sets_explicit_nodata(self):
        profile = get_profile(
            input_profile={"dtype": "float32", "count": 1},
            crs="EPSG:3857",
            transform=Affine.identity(),
            width=10,
            height=10,
            nodata=-9999.0,
        )

        self.assertEqual(profile["nodata"], -9999.0)

    def test_defaults_nodata_to_none(self):
        profile = get_profile(
            input_profile={"dtype": "float32", "count": 1, "nodata": 5.0},
            crs="EPSG:3857",
            transform=Affine.identity(),
            width=10,
            height=10,
        )

        # Explicit nodata=None overrides whatever the spread input_profile carried,
        # since callers must now pass nodata deliberately rather than relying on
        # whatever happened to be inherited from the source file's own profile.
        self.assertIsNone(profile["nodata"])


def write_rotated_raster(path: Path, nodata: float, value: float) -> None:
    # A transform with rotation means the source raster occupies a rotated
    # rectangle. Reprojecting into an axis-aligned destination grid that covers
    # its bounding box necessarily leaves the corners uncovered - a
    # deterministic way to force warp()-introduced fill/margin pixels without
    # relying on real-world projection distortion.
    transform = Affine.translation(1000, 1000) * Affine.rotation(45) * Affine.scale(10, -10)
    with rasterio.open(
        path,
        "w",
        driver="GTiff",
        height=6,
        width=6,
        count=1,
        dtype=np.float32,
        crs="EPSG:3857",
        transform=transform,
        nodata=nodata,
    ) as dst:
        dst.write(np.full((6, 6), value, dtype=np.float32), 1)


class WarpNodataPropagationTest(SimpleTestCase):
    def setUp(self):
        tmp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(tmp_dir.cleanup)
        self.tmp_dir = Path(tmp_dir.name)

    def test_warp_propagates_source_nodata_to_output_profile(self):
        input_path = self.tmp_dir / "rotated.tif"
        output_path = self.tmp_dir / "warped.tif"
        write_rotated_raster(input_path, nodata=-9999.0, value=7.0)

        warp(
            input_file=str(input_path),
            output_file=str(output_path),
            crs="EPSG:3857",
        )

        with rasterio.open(output_path) as dst:
            self.assertEqual(dst.nodata, -9999.0)

    def test_warp_fills_margin_pixels_with_nodata_not_zero(self):
        input_path = self.tmp_dir / "rotated.tif"
        output_path = self.tmp_dir / "warped.tif"
        write_rotated_raster(input_path, nodata=-9999.0, value=7.0)

        warp(
            input_file=str(input_path),
            output_file=str(output_path),
            crs="EPSG:3857",
        )

        with rasterio.open(output_path) as dst:
            data = dst.read(1)
            # The corner of the axis-aligned bounding box falls outside the
            # rotated source rectangle, so it must read as nodata - not as an
            # untagged 0 that would be indistinguishable from real data.
            self.assertEqual(data[0, 0], -9999.0)
            self.assertEqual(data[data.shape[0] // 2, data.shape[1] // 2], 7.0)


class ExtractBandTest(SimpleTestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.input = str(Path(self.tmp.name) / "multi.tif")
        self.transform = Affine(30.0, 0.0, -2000000.0, 0.0, -30.0, 2000000.0)
        self.data = np.stack(
            [np.full((40, 60), value, dtype="float32") for value in (1, 2, 3)]
        )
        self.data[2, 0, 0] = -9999
        with rasterio.open(
            self.input,
            "w",
            driver="GTiff",
            width=60,
            height=40,
            count=3,
            dtype="float32",
            crs="EPSG:5070",
            transform=self.transform,
            nodata=-9999,
        ) as dst:
            dst.write(self.data)

    def test_extracts_single_band(self):
        output = str(Path(self.tmp.name) / "band3.tif")
        extract_band(self.input, output, band=3)

        with rasterio.open(output) as src:
            self.assertEqual(src.count, 1)
            self.assertEqual(src.crs.to_epsg(), 5070)
            self.assertEqual(src.transform, self.transform)
            self.assertEqual(src.nodata, -9999)
            np.testing.assert_array_equal(src.read(1), self.data[2])

    def test_band_out_of_range(self):
        output = str(Path(self.tmp.name) / "band4.tif")
        with self.assertRaises(ValueError):
            extract_band(self.input, output, band=4)


class ToPlanscapeStreamingTest(SimpleTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)
        self.raw = str(self.tmp / "raw.tif")
        self.data = np.arange(64 * 64, dtype="float32").reshape(64, 64)
        with rasterio.open(
            self.raw,
            "w",
            driver="GTiff",
            width=64,
            height=64,
            count=1,
            dtype="float32",
            crs="EPSG:3857",
            transform=Affine(30.0, 0.0, -13000000.0, 0.0, -30.0, 4500000.0),
            nodata=-9999,
        ) as dst:
            dst.write(self.data, 1)

    def test_converts_non_cog_to_cog(self):
        output = str(self.tmp / "out.tif")
        to_planscape_streaming(input_file=self.raw, output_file=output)

        is_valid, _errors, _warnings = cog_validate(output, strict=True, quiet=True)
        self.assertTrue(is_valid)
        with rasterio.open(output) as src:
            np.testing.assert_array_equal(src.read(1), self.data)

    def test_valid_cog_is_copied_not_reencoded(self):
        cog_file = str(self.tmp / "cog.tif")
        to_cog_streaming(input_file=self.raw, output_file=cog_file)
        output = str(self.tmp / "out.tif")

        with mock.patch("gis.rasters.cog_translate") as translate:
            to_planscape_streaming(input_file=cog_file, output_file=output)

        translate.assert_not_called()
        self.assertEqual(Path(output).read_bytes(), Path(cog_file).read_bytes())

    def test_valid_cog_is_copied_to_cloud_destinations(self):
        cog_file = str(self.tmp / "cog.tif")
        to_cog_streaming(input_file=self.raw, output_file=cog_file)

        for url, vsi_path in (
            ("gs://bucket/out.tif", "/vsigs/bucket/out.tif"),
            ("s3://bucket/out.tif", "/vsis3/bucket/out.tif"),
        ):
            with mock.patch("gis.rasters.copyfiles") as copyfiles:
                to_planscape_streaming(input_file=cog_file, output_file=url)
            copyfiles.assert_called_once_with(cog_file, vsi_path)

    def test_intermediate_file_is_compressed(self):
        output = str(self.tmp / "out.tif")
        for convert in (cog, to_cog_streaming):
            with mock.patch("gis.rasters.cog_translate") as translate:
                convert(input_file=self.raw, output_file=output)
            self.assertTrue(
                translate.call_args.kwargs["allow_intermediate_compression"]
            )
