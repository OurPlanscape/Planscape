from unittest.mock import Mock, patch

from django.test import SimpleTestCase

from datasets.forisk_mills import (
    fetch_forisk_feature_collection,
    fetch_forisk_mill_collections,
    replace_forisk_mill_datalayer,
    split_forisk_mill_collections,
)


class ForiskMillsTest(SimpleTestCase):
    def setUp(self):
        self.feature_collection = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "properties": {"Status": "Open", "Recycled%": 12},
                    "geometry": {"type": "Point", "coordinates": [-120, 38]},
                },
                {
                    "type": "Feature",
                    "properties": {"Status": "Closed", "Recycled%": 34},
                    "geometry": {"type": "Point", "coordinates": [-121, 39]},
                },
                {
                    "type": "Feature",
                    "properties": {"Status": "Announced", "Recycled%": 56},
                    "geometry": {"type": "Point", "coordinates": [-122, 40]},
                },
            ],
        }

    def test_fetch_rejects_non_feature_collection(self):
        response = Mock()
        response.json.return_value = {"foo": "bar"}
        response.raise_for_status.return_value = None
        session = Mock()
        session.get.return_value = response

        with self.assertRaises(ValueError):
            fetch_forisk_feature_collection(
                sub_key="subkey",
                user_key="userkey",
                api_url="https://example.test/forisk",
                session=session,
            )

    def test_fetch_rejects_non_json_response(self):
        response = Mock()
        response.json.side_effect = ValueError("not json")
        response.raise_for_status.return_value = None
        session = Mock()
        session.get.return_value = response

        with self.assertRaisesMessage(ValueError, "Expected a JSON response"):
            fetch_forisk_feature_collection(
                sub_key="subkey",
                user_key="userkey",
                api_url="https://example.test/forisk",
                session=session,
            )

    def test_fetch_passes_forisk_credentials(self):
        response = Mock()
        response.json.return_value = self.feature_collection
        response.raise_for_status.return_value = None
        session = Mock()
        session.get.return_value = response

        fetch_forisk_feature_collection(
            sub_key="subkey",
            user_key="userkey",
            api_url="https://example.test/forisk",
            session=session,
        )

        request_kwargs = session.get.call_args.kwargs
        self.assertEqual(request_kwargs["params"]["SubKey"], "subkey")
        self.assertEqual(request_kwargs["params"]["Userkey"], "userkey")

    def test_split_forisk_mill_collections_splits_and_normalizes_features(self):
        collections = split_forisk_mill_collections(
            feature_collection=self.feature_collection,
        )

        self.assertEqual(
            set(collections.keys()),
            {
                "Open Mills",
                "Closed Mills",
                "Announced Mills",
                "Open Biocarbon Facilities",
                "Announced Biocarbon Facilities",
            },
        )
        open_data = collections["Open Mills"]
        self.assertEqual(len(open_data["features"]), 1)
        self.assertIn("recycledpercent", open_data["features"][0]["properties"])
        self.assertNotIn("Recycled%", open_data["features"][0]["properties"])

    @patch("datasets.forisk_mills.fetch_forisk_feature_collection")
    def test_fetch_forisk_mill_collections_fetches_and_splits(self, fetch_mock):
        fetch_mock.return_value = self.feature_collection

        collections = fetch_forisk_mill_collections(
            sub_key="subkey",
            user_key="userkey",
            api_url="https://example.test/forisk",
            timeout=10,
        )

        fetch_mock.assert_called_once_with(
            sub_key="subkey",
            user_key="userkey",
            api_url="https://example.test/forisk",
            timeout=10,
        )
        self.assertEqual(
            set(collections.keys()),
            {
                "Open Mills",
                "Closed Mills",
                "Announced Mills",
                "Open Biocarbon Facilities",
                "Announced Biocarbon Facilities",
            },
        )

    @patch("datasets.tasks.start_datalayer_processing")
    @patch("datasets.forisk_mills.upload_geojson_to_storage")
    @patch("datasets.forisk_mills.geometry_from_info")
    @patch("datasets.forisk_mills.get_storage_url_and_path")
    @patch("datasets.forisk_mills.fetch_geometry_type")
    @patch("datasets.forisk_mills.detect_mimetype")
    @patch("datasets.forisk_mills.get_layer_info")
    @patch("datasets.forisk_mills.get_user_model")
    @patch("datasets.forisk_mills.DataLayerHasStyle")
    @patch("datasets.forisk_mills.DataLayer")
    def test_replace_forisk_mill_datalayer_deletes_and_recreates(
        self,
        datalayer_model_mock,
        datalayer_has_style_mock,
        get_user_model_mock,
        get_layer_info_mock,
        detect_mimetype_mock,
        fetch_geometry_type_mock,
        get_storage_url_and_path_mock,
        geometry_from_info_mock,
        upload_geojson_mock,
        start_processing_mock,
    ):
        dataset = Mock(workspace=Mock())
        organization = Mock(pk=1)
        created_by = Mock()
        created_datalayer = Mock(pk=123)
        get_user_model_mock.return_value.objects.get.return_value = created_by
        get_layer_info_mock.return_value = ("VECTOR", {"layer": {"count": 1}})
        detect_mimetype_mock.return_value = "application/geo+json"
        fetch_geometry_type_mock.return_value = "POINT"
        get_storage_url_and_path_mock.return_value = (
            "gs://bucket/open_mills.geojson",
            None,
        )
        geometry = Mock()
        geometry_from_info_mock.return_value = geometry
        datalayer_model_mock.objects.create.return_value = created_datalayer
        existing_layers = datalayer_model_mock.dead_or_alive.filter.return_value
        existing_layers.filter.return_value.first.return_value = None
        feature_collection = {
            "type": "FeatureCollection",
            "features": [self.feature_collection["features"][0]],
        }

        result = replace_forisk_mill_datalayer(
            dataset=dataset,
            organization=organization,
            name="Open Mills",
            feature_collection=feature_collection,
        )

        datalayer_model_mock.dead_or_alive.filter.assert_called_once_with(
            dataset=dataset,
            name="Open Mills",
        )
        existing_layers.filter.assert_called_once_with(
            deleted_at=None,
        )
        existing_layers.delete.assert_called_once()
        upload_geojson_mock.assert_called_once_with(
            storage_url="gs://bucket/open_mills.geojson",
            feature_collection=feature_collection,
        )
        datalayer_model_mock.objects.create.assert_called_once()
        create_kwargs = datalayer_model_mock.objects.create.call_args.kwargs
        self.assertTrue(create_kwargs.pop("uuid"))
        self.assertEqual(
            create_kwargs,
            {
                "name": "Open Mills",
                "dataset": dataset,
                "organization": organization,
                "workspace": dataset.workspace,
                "created_by": created_by,
                "original_name": "open_mills.geojson",
                "url": "gs://bucket/open_mills.geojson",
                "type": "VECTOR",
                "storage_type": "DATABASE",
                "geometry_type": "POINT",
                "geometry": geometry,
                "info": {"layer": {"count": 1}},
                "mimetype": "application/geo+json",
                "metadata": {},
                "map_service_type": "VECTORTILES",
                "status": "PENDING",
            },
        )
        datalayer_has_style_mock.objects.bulk_create.assert_called_once_with([])
        start_processing_mock.assert_called_once_with(123, status="READY")
        self.assertEqual(result, created_datalayer)

    @patch("datasets.tasks.start_datalayer_processing")
    @patch("datasets.forisk_mills.upload_geojson_to_storage")
    @patch("datasets.forisk_mills.geometry_from_info")
    @patch("datasets.forisk_mills.get_storage_url_and_path")
    @patch("datasets.forisk_mills.fetch_geometry_type")
    @patch("datasets.forisk_mills.detect_mimetype")
    @patch("datasets.forisk_mills.get_layer_info")
    @patch("datasets.forisk_mills.get_user_model")
    @patch("datasets.forisk_mills.DataLayerHasStyle")
    @patch("datasets.forisk_mills.DataLayer")
    def test_replace_forisk_mill_datalayer_preserves_metadata_and_styles(
        self,
        datalayer_model_mock,
        datalayer_has_style_mock,
        get_user_model_mock,
        get_layer_info_mock,
        detect_mimetype_mock,
        fetch_geometry_type_mock,
        get_storage_url_and_path_mock,
        geometry_from_info_mock,
        upload_geojson_mock,
        start_processing_mock,
    ):
        dataset = Mock(workspace=Mock())
        organization = Mock(pk=1)
        created_by = Mock()
        created_datalayer = Mock(pk=123)
        existing_datalayer = Mock(
            metadata={"modules": {"forisk": {"enabled": True}}},
        )
        first_association = Mock(style_id=11, default=True)
        second_association = Mock(style_id=22, default=False)
        existing_datalayer.rel_styles.all.return_value = [
            first_association,
            second_association,
        ]
        get_user_model_mock.return_value.objects.get.return_value = created_by
        get_layer_info_mock.return_value = ("VECTOR", {"layer": {"count": 1}})
        detect_mimetype_mock.return_value = "application/geo+json"
        fetch_geometry_type_mock.return_value = "POINT"
        get_storage_url_and_path_mock.return_value = (
            "gs://bucket/open_mills.geojson",
            None,
        )
        geometry_from_info_mock.return_value = Mock()
        datalayer_model_mock.objects.create.return_value = created_datalayer
        existing_layers = datalayer_model_mock.dead_or_alive.filter.return_value
        existing_layers.filter.return_value.first.return_value = existing_datalayer

        replace_forisk_mill_datalayer(
            dataset=dataset,
            organization=organization,
            name="Open Mills",
            feature_collection={
                "type": "FeatureCollection",
                "features": [self.feature_collection["features"][0]],
            },
        )

        self.assertEqual(
            datalayer_model_mock.objects.create.call_args.kwargs["metadata"],
            {"modules": {"forisk": {"enabled": True}}},
        )
        datalayer_has_style_mock.objects.bulk_create.assert_called_once()
        style_rows = datalayer_has_style_mock.objects.bulk_create.call_args.args[0]
        self.assertEqual(len(style_rows), 2)
        datalayer_has_style_mock.assert_any_call(
            datalayer=created_datalayer,
            style_id=11,
            default=True,
        )
        datalayer_has_style_mock.assert_any_call(
            datalayer=created_datalayer,
            style_id=22,
            default=False,
        )

    def test_split_forisk_mill_collections_separates_biocarbon(self):
        self.feature_collection["features"].extend(
            [
                {
                    "type": "Feature",
                    "properties": {
                        "Status": "Open",
                        "MillType": "biocarbon",
                        "MillName": "Open Biocarbon Facility",
                    },
                    "geometry": {
                        "type": "Point",
                        "coordinates": [-120, 38],
                    },
                },
                {
                    "type": "Feature",
                    "properties": {
                        "Status": "Announced",
                        "MillType": "Biocarbon",
                        "MillName": "Announced Biocarbon Facility",
                    },
                    "geometry": {
                        "type": "Point",
                        "coordinates": [-121, 39],
                    },
                },
                {
                    "type": "Feature",
                    "properties": {
                        "Status": "Closed",
                        "MillType": "biocarbon",
                    },
                    "geometry": {
                        "type": "Point",
                        "coordinates": [-122, 40],
                    },
                },
            ]
        )

        collections = split_forisk_mill_collections(
            feature_collection=self.feature_collection,
        )

        self.assertEqual(len(collections["Open Mills"]["features"]), 1)
        self.assertEqual(len(collections["Closed Mills"]["features"]), 1)
        self.assertEqual(len(collections["Announced Mills"]["features"]), 1)

        open_biocarbon = collections["Open Biocarbon Facilities"]["features"]
        announced_biocarbon = collections["Announced Biocarbon Facilities"]["features"]

        self.assertEqual(len(open_biocarbon), 1)
        self.assertEqual(len(announced_biocarbon), 1)

        self.assertEqual(
            open_biocarbon[0]["properties"]["MillName"],
            "Open Biocarbon Facility",
        )
        self.assertEqual(
            announced_biocarbon[0]["properties"]["MillName"],
            "Announced Biocarbon Facility",
        )

    @patch("datasets.tasks.start_datalayer_processing")
    @patch("datasets.forisk_mills.storage.Client")
    @patch("datasets.forisk_mills.get_storage_url_and_path")
    @patch("datasets.forisk_mills.get_user_model")
    @patch("datasets.forisk_mills.DataLayerHasStyle")
    @patch("datasets.forisk_mills.DataLayer")
    def test_replace_forisk_mill_datalayer_handles_empty_collection(
        self,
        datalayer_model_mock,
        datalayer_has_style_mock,
        get_user_model_mock,
        get_storage_url_and_path_mock,
        storage_client_mock,
        start_datalayer_processing_mock,
    ):
        dataset = Mock(workspace=Mock())
        organization = Mock(pk=1)
        created_datalayer = Mock(pk=123)

        get_user_model_mock.return_value.objects.get.return_value = Mock()
        get_storage_url_and_path_mock.return_value = (
            "gs://bucket/announced_biocarbon_facilities.gpkg",
            None,
        )

        datalayer_model_mock.objects.create.return_value = created_datalayer
        existing_layers = datalayer_model_mock.dead_or_alive.filter.return_value
        existing_layers.filter.return_value.first.return_value = None

        result = replace_forisk_mill_datalayer(
            dataset=dataset,
            organization=organization,
            name="Announced Biocarbon Facilities",
            feature_collection={"type": "FeatureCollection", "features": []},
        )

        create_kwargs = datalayer_model_mock.objects.create.call_args.kwargs

        self.assertEqual(
            create_kwargs["original_name"],
            "announced_biocarbon_facilities.gpkg",
        )
        self.assertEqual(
            create_kwargs["mimetype"],
            "application/geopackage+sqlite3",
        )
        self.assertEqual(create_kwargs["geometry_type"], "POINT")
        self.assertIsNone(create_kwargs["geometry"])
        self.assertEqual(create_kwargs["info"]["facilities"]["count"], 0)

        blob = storage_client_mock.return_value.bucket.return_value.blob.return_value
        blob.upload_from_filename.assert_called_once()

        start_datalayer_processing_mock.assert_called_once_with(
            123,
            status="READY",
        )

        self.assertEqual(result, created_datalayer)
