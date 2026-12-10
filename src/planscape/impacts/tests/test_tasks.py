import json
from unittest import mock

from datasets.models import DataLayerType
from datasets.tests.factories import DataLayerFactory
from django.contrib.gis.db.models import Union
from django.contrib.gis.geos import GEOSGeometry, MultiPolygon
from django.test import TestCase
from planning.tests.factories import (
    PlanningAreaFactory,
    ProjectAreaFactory,
    ScenarioFactory,
)
from stands.models import Stand
from stands.tests.factories import fake_zonal_stats_api

from impacts.models import (
    ProjectAreaTreatmentResult,
    TreatmentPrescriptionAction,
    TreatmentResult,
)
from impacts.services import get_calculation_matrix
from impacts.tasks import (
    async_calculate_impacts_for_variable_action_year,
    async_generate_treatment_plan_geopackage,
    async_send_email_process_finished,
    batch_stand_ids,
)
from impacts.tests.factories import TreatmentPlanFactory, TreatmentPrescriptionFactory
from workspaces.tests.factories import WorkspaceFactory


class AsyncSendEmailProcessFinishedTest(TestCase):
    def setUp(self):
        self.workspace = WorkspaceFactory.create()
        self.treatment_plan = TreatmentPlanFactory.create(
            scenario__planning_area__workspace=self.workspace
        )
        self.user = self.treatment_plan.created_by

    @mock.patch("impacts.tasks.send_mail", return_value=True)
    def test_trigger_email(self, send_email_mock):
        async_send_email_process_finished(
            treatment_plan_pk=self.treatment_plan.pk,
        )
        self.assertTrue(send_email_mock.called)

        send_email_mock.assert_called_once_with(
            subject="Planscape Treatment Plan is completed",
            from_email=mock.ANY,
            recipient_list=[self.user.email],
            message=mock.ANY,
            html_message=mock.ANY,
        )

        scenario = self.treatment_plan.scenario
        expected_path = (
            f"workspace/{self.workspace.pk}/plan/{scenario.planning_area_id}"
            f"/scenario/{scenario.pk}/treatment/{self.treatment_plan.pk}/impacts"
        )
        _, kwargs = send_email_mock.call_args
        self.assertIn(expected_path, kwargs["html_message"])
        self.assertIn(expected_path, kwargs["message"])

    @mock.patch("impacts.tasks.send_mail", return_value=True)
    def test_dont_send_email_if_treatment_plan_deleted(self, send_email_mock):
        self.treatment_plan.delete()
        async_send_email_process_finished(
            treatment_plan_pk=self.treatment_plan.pk,
        )
        self.assertFalse(send_email_mock.called)


class AsyncTreatmentPlanGeopackageTest(TestCase):
    @mock.patch("impacts.tasks.export_and_upload_geopackage")
    def test_async_generate_treatment_plan_geopackage(self, mock_export):
        treatment_plan = TreatmentPlanFactory.create()
        mock_export.return_value = "gs://test-bucket/geopackages/test.gpkg.zip"

        result = async_generate_treatment_plan_geopackage(treatment_plan.pk)

        self.assertEqual(result, "gs://test-bucket/geopackages/test.gpkg.zip")
        mock_export.assert_called_once_with(treatment_plan)


class BatchStandIdsTest(TestCase):
    def test_returns_deterministic_batches_with_partial_final_batch(self):
        self.assertEqual(
            batch_stand_ids([1, 2, 3, 4, 5], batch_size=2),
            [[1, 2], [3, 4], [5]],
        )

    def test_rejects_non_positive_batch_size(self):
        with self.assertRaisesMessage(
            ValueError, "IMPACTS_STAND_BATCH_SIZE must be greater than zero"
        ):
            batch_stand_ids([1], batch_size=0)


@mock.patch("impacts.services.calculate_stand_zonal_stats_api", new=fake_zonal_stats_api)
class AsyncGetOrCalculatePersistImpactsTestCase(TestCase):
    def load_stands(self):
        with open("impacts/tests/test_data/stands.geojson") as fp:
            geojson = json.loads(fp.read())

        features = geojson.get("features")
        return list(
            [
                Stand.objects.create(
                    geometry=GEOSGeometry(json.dumps(f.get("geometry")), srid=4326),
                    size="LARGE",
                    area_m2=1,
                )
                for f in features
            ]
        )

    def setUp(self):
        self.stands = self.load_stands()
        stand_ids = [s.id for s in self.stands]
        self.project_area_geometry = MultiPolygon(
            [
                Stand.objects.filter(id__in=stand_ids).aggregate(
                    geometry=Union("geometry")
                )["geometry"]
            ]
        )
        self.pa = PlanningAreaFactory.create(
            with_stands=False, geometry=self.project_area_geometry
        )
        self.scenario = ScenarioFactory.create(planning_area=self.pa)
        self.plan = TreatmentPlanFactory.create(scenario=self.scenario)

        self.project_area = ProjectAreaFactory.create(
            scenario=self.plan.scenario, geometry=self.project_area_geometry
        )
        self.prescriptions = list(
            [
                TreatmentPrescriptionFactory.create(
                    treatment_plan=self.plan,
                    project_area=self.project_area,
                    stand=stand,
                    action=TreatmentPrescriptionAction.HEAVY_MASTICATION,
                    geometry=stand.geometry,
                )
                for stand in self.stands
            ]
        )

    def test_calculate_impacts_returns_data(self):
        """Test that this function is performing work correctly. we don't
        really care about the returned values right now, only that it works.
        """
        with self.settings(
            CELERY_ALWAYS_EAGER=True,
            CELERY_TASK_STORE_EAGER_RESULT=True,
            CELERY_TASK_IGNORE_RESULT=False,
        ):
            matrix = get_calculation_matrix(self.plan)
            variable, action, year = matrix[0]
            baseline_metadata = {
                "modules": {
                    "impacts": {
                        "year": year,
                        "variable": variable,
                        "action": None,
                        "baseline": True,
                    }
                }
            }
            action_metadata = {
                "modules": {
                    "impacts": {
                        "year": year,
                        "variable": variable,
                        "action": TreatmentPrescriptionAction.get_file_mapping(action),
                        "baseline": False,
                    }
                }
            }

            DataLayerFactory.create(
                name="baseline",
                url="impacts/tests/test_data/test_raster.tif",
                metadata=baseline_metadata,
                type=DataLayerType.RASTER,
            )
            DataLayerFactory.create(
                name="action",
                url="impacts/tests/test_data/test_raster.tif",
                metadata=action_metadata,
                type=DataLayerType.RASTER,
            )
            self.assertEqual(TreatmentResult.objects.count(), 0)

            async_calculate_impacts_for_variable_action_year(
                self.plan.id,
                variable=variable,
                action=action,
                year=year,
                stand_ids=[stand.id for stand in self.stands],
            )

            self.assertGreater(TreatmentResult.objects.count(), 0)
            self.assertEqual(ProjectAreaTreatmentResult.objects.count(), 0)
            self.assertEqual(len(self.stands), TreatmentResult.objects.count())

    def test_trigger_task_with_delted_tx_plan(self):
        with self.settings(
            CELERY_ALWAYS_EAGER=True,
            CELERY_TASK_STORE_EAGER_RESULT=True,
            CELERY_TASK_IGNORE_RESULT=False,
        ):
            matrix = get_calculation_matrix(self.plan)
            variable, action, year = matrix[0]
            baseline_metadata = {
                "modules": {
                    "impacts": {
                        "year": year,
                        "variable": variable,
                        "action": None,
                        "baseline": True,
                    }
                }
            }
            action_metadata = {
                "modules": {
                    "impacts": {
                        "year": year,
                        "variable": variable,
                        "action": TreatmentPrescriptionAction.get_file_mapping(action),
                        "baseline": False,
                    }
                }
            }

            DataLayerFactory.create(
                name="baseline",
                url="impacts/tests/test_data/test_raster.tif",
                metadata=baseline_metadata,
                type=DataLayerType.RASTER,
            )
            DataLayerFactory.create(
                name="action",
                url="impacts/tests/test_data/test_raster.tif",
                metadata=action_metadata,
                type=DataLayerType.RASTER,
            )
            self.assertEqual(TreatmentResult.objects.count(), 0)

            self.plan.delete()
            async_calculate_impacts_for_variable_action_year(
                self.plan.id,
                variable=variable,
                action=action,
                year=year,
                stand_ids=[stand.id for stand in self.stands],
            )

            self.assertEqual(TreatmentResult.objects.count(), 0)
            self.assertEqual(ProjectAreaTreatmentResult.objects.count(), 0)


class AsyncCalculateBaselineMetricsForVariableYearTest(TestCase):
    def load_stands(self):
        with open("impacts/tests/test_data/stands.geojson") as fp:
            geojson = json.loads(fp.read())

        features = geojson.get("features")
        return list(
            [
                Stand.objects.create(
                    geometry=GEOSGeometry(json.dumps(f.get("geometry")), srid=4326),
                    size="LARGE",
                    area_m2=1,
                )
                for f in features
            ]
        )

    def setUp(self):
        self.stands = self.load_stands()
        self.plan = TreatmentPlanFactory.create()
        stand_ids = [s.id for s in self.stands]
        self.project_area_geometry = MultiPolygon(
            [
                Stand.objects.filter(id__in=stand_ids).aggregate(
                    geometry=Union("geometry")
                )["geometry"]
            ]
        )
        self.project_area = ProjectAreaFactory.create(
            scenario=self.plan.scenario, geometry=self.project_area_geometry
        )
