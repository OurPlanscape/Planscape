import csv
import json
import shutil
import zipfile
from datetime import date, datetime
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import fiona
from cacheops import invalidate_all
from datasets.dynamic_models import qualify_for_django
from datasets.models import DataLayer, DataLayerType, GeometryType
from datasets.tasks import datalayer_uploaded
from datasets.tests.factories import DataLayerFactory
from django.conf import settings
from django.contrib.gis.geos import GEOSGeometry, MultiPolygon, Polygon
from django.db import connection
from django.test import SimpleTestCase, TestCase, override_settings
from django.test.utils import CaptureQueriesContext
from fiona.crs import to_string
from stands.models import Stand, StandSizeChoices
from stands.services import calculate_stand_vector_stats_with_stand_list
from stands.tests.factories import StandFactory, StandMetricFactory
from workspaces.tests.factories import PlanningWorkspaceFactory

from planning.models import (
    GeoPackageStatus,
    PlanningAreaMapStatus,
    Scenario,
    ScenarioPlanningApproach,
    ScenarioResultStatus,
    ScenarioType,
    ScenarioVersion,
    TreatmentGoalUsageType,
)
from planning.services import (
    _get_operation,
    build_run_configuration,
    calculate_and_update_scenario_result,
    calculate_scenario_treatable_area,
    clone_scenario,
    create_planning_area,
    create_scenario,
    create_scenario_from_upload,
    export_datalayer_names_file,
    export_planning_area_to_geopackage,
    export_scenario_inputs_to_geopackage,
    export_scenario_stand_outputs_to_geopackage,
    export_scenario_sub_units_outputs_to_geopackage,
    export_to_geopackage,
    export_to_shapefile,
    export_treatable_area_to_geopackage,
    get_acreage,
    get_available_stand_ids,
    get_available_stands,
    get_constrained_stands,
    get_excluded_stands,
    get_flatten_geojson,
    get_intersection_from_sub_units,
    get_max_area_project,
    get_max_treatable_area,
    get_max_treatable_stand_count,
    get_scenario_configuration_details,
    get_schema,
    get_stands_from_sub_units,
    get_sub_units_details,
    parse_threshold_expression,
    sanitize_shp_field_name,
    trigger_scenario_run,
    validate_scenario_configuration,
    validate_scenario_treatment_ratio,
)
from planning.tests.factories import (
    PlanningAreaFactory,
    ProjectAreaFactory,
    ScenarioFactory,
    ScenarioResultFactory,
    TreatmentGoalFactory,
    UserFactory,
)


class MaxTreatableAreaTest(TestCase):
    def test_get_max_treat_area_returns_budget_per_acre(self):
        conf = {"max_budget": 1000, "est_cost": 10}
        max_treat = get_max_treatable_area(conf)
        self.assertEqual(100, max_treat)

    def test_get_max_treat_area_returns_max_treatment_ratio(self):
        conf = {"max_budget": None, "est_cost": 10, "max_treatment_area_ratio": 100}
        max_treat = get_max_treatable_area(conf)
        self.assertEqual(100, max_treat)

    def test_get_max_treat_area_returns_max_treatment_ratio_missing_key(self):
        conf = {"est_cost": 10, "max_treatment_area_ratio": 100}
        max_treat = get_max_treatable_area(conf)
        self.assertEqual(100, max_treat)

    def test_get_max_treatable_stand_count(self):
        max_area = 1000
        stand_size = StandSizeChoices.LARGE
        stand_count = get_max_treatable_stand_count(max_area, stand_size)
        self.assertEqual(2, stand_count)


class MaxAreaProjectTest(TestCase):
    def setUp(self):
        self.planning_area = PlanningAreaFactory.create(with_stands=True)

    def test_get_max_area_project__max_area_and_number_of_projects(self):
        scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            configuration={
                "targets": {
                    "max_area": 40000,
                    "max_project_count": 10,
                },
            },
        )
        max_project_area = get_max_area_project(scenario=scenario)
        self.assertAlmostEqual(max_project_area, 40000.0)

    def test_get_max_area_project__min_project_area_and_number_of_projects(self):
        scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            configuration={
                "stand_size": StandSizeChoices.LARGE,
            },
        )
        max_project_area = get_max_area_project(scenario=scenario)
        self.assertEqual(max_project_area, 494.0)


class ParseThresholdExpressionTest(SimpleTestCase):
    def test_empty_returns_none(self):
        self.assertIsNone(parse_threshold_expression(None))
        self.assertIsNone(parse_threshold_expression(""))
        self.assertIsNone(parse_threshold_expression("   "))

    def test_single_comparison(self):
        self.assertEqual(
            parse_threshold_expression("value < 1"),
            [{"operator": "lt", "value": 1}],
        )
        self.assertEqual(
            parse_threshold_expression("value == 1"),
            [{"operator": "eq", "value": 1}],
        )
        self.assertEqual(
            parse_threshold_expression("value != 1"),
            [{"operator": "dne", "value": 1}],
        )

    def test_float_value(self):
        self.assertEqual(
            parse_threshold_expression("value > 77.84"),
            [{"operator": "gt", "value": 77.84}],
        )

    def test_decimal_between_zero_and_one(self):
        for expression in ("value > 0.5", "value >  0.5", "value > .5"):
            with self.subTest(expression=expression):
                self.assertEqual(
                    parse_threshold_expression(expression),
                    [{"operator": "gt", "value": 0.5}],
                )
        self.assertEqual(
            parse_threshold_expression("value > -.5"),
            [{"operator": "gt", "value": -0.5}],
        )
        self.assertEqual(
            parse_threshold_expression("value >= .25 & value <= .75"),
            [{"operator": "gte", "value": 0.25}, {"operator": "lte", "value": 0.75}],
        )

    def test_negative_value(self):
        self.assertEqual(
            parse_threshold_expression("value >= -5"),
            [{"operator": "gte", "value": -5}],
        )

    def test_combined_conditions(self):
        self.assertEqual(
            parse_threshold_expression("value >= 60 & value <= 61"),
            [{"operator": "gte", "value": 60}, {"operator": "lte", "value": 61}],
        )

    def test_without_spaces(self):
        self.assertEqual(
            parse_threshold_expression("value>=60&value<=61"),
            [{"operator": "gte", "value": 60}, {"operator": "lte", "value": 61}],
        )

    def test_in_and_nin(self):
        self.assertEqual(
            parse_threshold_expression('value %in% c(1, 2, "abc")'),
            [{"operator": "in", "value": "1,2,abc"}],
        )
        self.assertEqual(
            parse_threshold_expression('!(value %in% c(1, "abc"))'),
            [{"operator": "nin", "value": "1,abc"}],
        )

    def test_unparseable_returns_none(self):
        self.assertIsNone(parse_threshold_expression("value > 1 | value < 0"))
        self.assertIsNone(parse_threshold_expression("foo bar"))

    def test_round_trip_with_get_operation(self):
        cases = [
            ("eq", "1", [{"operator": "eq", "value": 1}]),
            ("dne", "1", [{"operator": "dne", "value": 1}]),
            ("lt", "1.5", [{"operator": "lt", "value": 1.5}]),
            ("lte", "2", [{"operator": "lte", "value": 2}]),
            ("gt", "3", [{"operator": "gt", "value": 3}]),
            ("gte", "4", [{"operator": "gte", "value": 4}]),
            (
                "btw",
                "60,61",
                [{"operator": "gte", "value": 60}, {"operator": "lte", "value": 61}],
            ),
            ("in", "1,abc", [{"operator": "in", "value": "1,abc"}]),
            ("nin", "1,abc", [{"operator": "nin", "value": "1,abc"}]),
        ]
        for operator, value, expected in cases:
            with self.subTest(operator=operator):
                self.assertEqual(
                    parse_threshold_expression(_get_operation(operator, value)),
                    expected,
                )


class BuildRunConfigurationTest(TestCase):
    def setUp(self):
        self.planning_area = PlanningAreaFactory.create()

    def test_build_run_configuration_renders_constraint_operators(self):
        dne_datalayer = DataLayerFactory.create(type=DataLayerType.RASTER)
        btw_datalayer = DataLayerFactory.create(type=DataLayerType.RASTER)
        scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            treatment_goal=None,
            configuration={
                "stand_size": StandSizeChoices.LARGE,
                "targets": {"max_area": 1000},
                "constraints": [
                    {
                        "datalayer": dne_datalayer.pk,
                        "operator": "dne",
                        "value": "10",
                    },
                    {
                        "datalayer": btw_datalayer.pk,
                        "operator": "btw",
                        "value": "10,20",
                    },
                ],
            },
        )

        run_configuration = build_run_configuration(scenario)

        datalayers = {
            datalayer["id"]: datalayer for datalayer in run_configuration["datalayers"]
        }
        self.assertEqual(datalayers[dne_datalayer.pk]["threshold"], "value != 10")
        self.assertEqual(
            datalayers[btw_datalayer.pk]["threshold"],
            "value >= 10 & value <= 20",
        )
        self.assertEqual(
            datalayers[dne_datalayer.pk]["usage_type"],
            TreatmentGoalUsageType.THRESHOLD,
        )
        self.assertEqual(
            datalayers[btw_datalayer.pk]["usage_type"],
            TreatmentGoalUsageType.THRESHOLD,
        )

    def test_build_run_configuration_applies_constraints_to_custom_datalayers(self):
        priority = DataLayerFactory.create(type=DataLayerType.RASTER)
        cobenefit = DataLayerFactory.create(type=DataLayerType.RASTER)
        scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            treatment_goal=None,
            type=ScenarioType.CUSTOM,
            configuration={
                "stand_size": StandSizeChoices.LARGE,
                "targets": {"max_area": 1000},
                "priorities": [{"datalayer": priority.pk, "weight": 2}],
                "cobenefits": [cobenefit.pk],
                "constraints": [
                    {
                        "datalayer": priority.pk,
                        "operator": "dne",
                        "value": "10",
                    },
                    {
                        "datalayer": cobenefit.pk,
                        "operator": "btw",
                        "value": "10, 20",
                    },
                ],
            },
        )

        run_configuration = build_run_configuration(scenario)

        datalayers = {
            datalayer["id"]: datalayer for datalayer in run_configuration["datalayers"]
        }
        self.assertEqual(datalayers[priority.pk]["threshold"], "value != 10")
        self.assertEqual(
            datalayers[cobenefit.pk]["threshold"],
            "value >= 10 & value <= 20",
        )
        self.assertEqual(
            datalayers[priority.pk]["usage_type"],
            TreatmentGoalUsageType.PRIORITY,
        )
        self.assertEqual(
            datalayers[cobenefit.pk]["usage_type"],
            TreatmentGoalUsageType.SECONDARY_METRIC,
        )

    def test_build_run_configuration_renders_in_and_nin_operators(self):
        in_datalayer = DataLayerFactory.create(type=DataLayerType.RASTER)
        nin_datalayer = DataLayerFactory.create(type=DataLayerType.RASTER)
        priority = DataLayerFactory.create(type=DataLayerType.RASTER)
        scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            treatment_goal=None,
            type=ScenarioType.CUSTOM,
            configuration={
                "stand_size": StandSizeChoices.LARGE,
                "targets": {"max_area": 1000},
                "priorities": [{"datalayer": priority.pk, "weight": 2}],
                "constraints": [
                    {
                        "datalayer": in_datalayer.pk,
                        "operator": "in",
                        "value": "1, 2,abc",
                    },
                    {
                        "datalayer": nin_datalayer.pk,
                        "operator": "nin",
                        "value": "-1.5,forest",
                    },
                    {
                        "datalayer": priority.pk,
                        "operator": "in",
                        "value": "3",
                    },
                ],
            },
        )

        run_configuration = build_run_configuration(scenario)

        datalayers = {
            datalayer["id"]: datalayer for datalayer in run_configuration["datalayers"]
        }
        self.assertEqual(
            datalayers[in_datalayer.pk]["threshold"],
            'value %in% c(1, 2, "abc")',
        )
        self.assertEqual(
            datalayers[nin_datalayer.pk]["threshold"],
            '!(value %in% c(-1.5, "forest"))',
        )
        self.assertEqual(
            datalayers[priority.pk]["threshold"],
            "value %in% c(3)",
        )


class ValidateScenarioTreatmentRatioTest(TestCase):
    def setUp(self) -> None:
        # Test Polygon is 12165389.42118729 spherical acres

        self.test_poly = GEOSGeometry("POLYGON ((0 0, 0 2, 2 2, 2 0, 0 0))", srid=4269)
        self.test_area = PlanningAreaFactory.create(
            region_name="sierra-nevada",
            name="mytest",
            geometry=MultiPolygon([self.test_poly]),
        )

    def get_basic_conf(self):
        return {
            "est_cost": 2470,
            "min_distance_from_road": None,
            "max_slope": None,
            "global_thresholds": [],
            "weights": [],
            "excluded_areas": [],
            "stand_size": StandSizeChoices.LARGE,
        }

    # 20% of spherical acreage is 2433077.8
    def test_validate_acres_just_above_20pct(self):
        conf_just_above_20 = self.get_basic_conf()
        conf_just_above_20["max_treatment_area_ratio"] = 2433078
        result, reason = validate_scenario_treatment_ratio(
            self.test_area, conf_just_above_20
        )
        self.assertTrue(result)
        self.assertEqual("Treatment ratio is valid.", reason)

    def test_validate_acres_just_below_20pct(self):
        conf_acres_below_20pct = self.get_basic_conf()
        conf_acres_below_20pct["max_treatment_area_ratio"] = 2432640
        result, reason = validate_scenario_treatment_ratio(
            self.test_area, conf_acres_below_20pct
        )
        self.assertFalse(result)
        self.assertIn("at least", reason)

    # 80% of spherical acreage is 9732311.536949832
    def test_validate_acres_just_below_80pct(self):
        conf_just_below_80 = self.get_basic_conf()
        conf_just_below_80["max_treatment_area_ratio"] = 9732311
        result, reason = validate_scenario_treatment_ratio(
            self.test_area, conf_just_below_80
        )
        self.assertTrue(result)
        self.assertEqual("Treatment ratio is valid.", reason)

    def test_validate_acres_just_above_80pct(self):
        conf_acres_above_80 = self.get_basic_conf()
        conf_acres_above_80["max_treatment_area_ratio"] = 9732312
        result, reason = validate_scenario_treatment_ratio(
            self.test_area, conf_acres_above_80
        )
        self.assertFalse(result)
        self.assertIn("less than", reason)
        self.assertIn("80%", reason)

    # 20% of spherical acreage is 2433077.8
    #   at 2470/acre, this would require: $6,009,702,166
    def test_validate_budget_below_20pct(self):
        conf_budget_below_20pct = self.get_basic_conf()
        conf_budget_below_20pct["max_budget"] = 6008641030
        result, reason = validate_scenario_treatment_ratio(
            self.test_area, conf_budget_below_20pct
        )
        self.assertFalse(result)
        self.assertIn("at least", reason)

    def test_validate_budget_above_20pct(self):
        conf_budget_above_20pct = self.get_basic_conf()
        conf_budget_above_20pct["max_budget"] = 6009802166
        result, reason = validate_scenario_treatment_ratio(
            self.test_area, conf_budget_above_20pct
        )
        self.assertTrue(result)
        self.assertEqual("Treatment ratio is valid.", reason)

    # 99% of acreage is 12043735.526975417*
    #  so, at cost of 2470/acre, this requires $ 29748026751.63
    def test_validate_budget_above_99pct(self):
        conf_budget_above_99 = self.get_basic_conf()
        conf_budget_above_99["max_budget"] = 29749026751
        result, reason = validate_scenario_treatment_ratio(
            self.test_area, conf_budget_above_99
        )
        self.assertTrue(result)
        self.assertIn("Treatment ratio is valid.", reason)


class GetSchemaTest(TestCase):
    def test_get_schema_returns_first_feature(self):
        geojson = {
            "type": "FeatureCollection",
            "features": [
                {
                    "properties": {
                        "foo": "abc",
                        "bar": 1,
                        "baz": 1.2,
                        "now": datetime.now(),
                        "today": date.today(),
                    },
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]],
                    },
                }
            ],
        }
        schema = get_schema(geojson)
        self.assertIsNotNone(schema)
        self.assertIn("geometry", schema)
        self.assertIn("properties", schema)
        self.assertEqual(5, len(schema["properties"]))

    def test_get_schema_with_extra_features(self):
        geojson = {
            "type": "FeatureCollection",
            "features": [
                {
                    "properties": {
                        "foo": "abc",
                        "bar": 1,
                        "baz": 1.2,
                        "now": datetime.now(),
                        "today": date.today(),
                    },
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]],
                    },
                }
            ],
        }
        extra_properties = {"another": "propertie"}
        schema = get_schema(geojson, extra_properties)
        self.assertIsNotNone(schema)
        self.assertIn("geometry", schema)
        self.assertIn("properties", schema)
        self.assertEqual(6, len(schema["properties"]))


class TestSanitizeShpFieldName(TestCase):
    def test_replaces_spaces_with_underscores(self):
        self.assertEqual(
            sanitize_shp_field_name("Expected Annual Total Volume Killed"),
            "expected-annual-total-volume-killed",
        )


class TestFlattenGeojsonSanitization(TestCase):
    def test_get_flatten_geojson_sanitizes_datalayer_and_nested_keys(self):
        scenario = mock.Mock()
        scenario.get_geojson_result.return_value = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "geometry": None,
                    "properties": {
                        "datalayer_1": 0.1,
                        "attainment": {"Expected Annual Total Volume Killed": 0.2},
                    },
                }
            ],
        }
        dl = SimpleNamespace(pk=1, name="Expected Annual Total Volume Killed")
        scenario.get_raster_datalayers.return_value = [dl]
        out = get_flatten_geojson(scenario)
        props = out["features"][0]["properties"]
        self.assertIn("datalayer_expected-annual-total-volume-killed", props)
        self.assertIn("attainment_expected-annual-total-volume-killed", props)
        self.assertTrue(all(" " not in k for k in props.keys()))


@override_settings(
    OUTPUT_DIR="/tmp/planscape-test-output",
    TEMP_GEOPACKAGE_FOLDER="/tmp/planscape-test-output/geopackages",
)
class ExportToShapefileTest(TestCase):
    def test_export_raises_value_error_failure(self):
        unit_poly = GEOSGeometry(
            "MULTIPOLYGON (((0 0, 0 1, 1 1, 1 0, 0 0)))", srid=4269
        )
        planning = PlanningAreaFactory.create(
            name="foo", region_name="sierra-nevada", geometry=unit_poly
        )
        scenario = ScenarioFactory.create(planning_area=planning, name="s1")
        _ = ScenarioResultFactory.create(
            scenario=scenario, status=ScenarioResultStatus.FAILURE
        )
        with self.assertRaises(ValueError):
            export_to_shapefile(scenario)

    def test_export_raises_value_error_pending(self):
        unit_poly = GEOSGeometry(
            "MULTIPOLYGON (((0 0, 0 1, 1 1, 1 0, 0 0)))", srid=4269
        )
        planning = PlanningAreaFactory.create(
            name="foo", region_name="sierra-nevada", geometry=unit_poly
        )
        scenario = ScenarioFactory.create(planning_area=planning, name="s1")
        _ = ScenarioResultFactory.create(
            scenario=scenario, status=ScenarioResultStatus.PENDING
        )
        with self.assertRaises(ValueError):
            export_to_shapefile(scenario)

    def test_export_raises_value_error_running(self):
        unit_poly = GEOSGeometry(
            "MULTIPOLYGON (((0 0, 0 1, 1 1, 1 0, 0 0)))", srid=4269
        )
        planning = PlanningAreaFactory.create(
            name="foo", region_name="sierra-nevada", geometry=unit_poly
        )
        scenario = ScenarioFactory.create(planning_area=planning, name="s1")
        _ = ScenarioResultFactory.create(
            scenario=scenario, status=ScenarioResultStatus.RUNNING
        )
        with self.assertRaises(ValueError):
            export_to_shapefile(scenario)

    def test_export_creates_file(self):
        user = UserFactory.create()
        unit_poly = GEOSGeometry(
            "MULTIPOLYGON (((0 0, 0 1, 1 1, 1 0, 0 0)))", srid=4269
        )
        planning = PlanningAreaFactory.create(
            name="foo",
            region_name="sierra-nevada",
            geometry=unit_poly,
            user=user,
        )
        scenario = ScenarioFactory.create(
            planning_area=planning,
            name="s1",
            user=user,
        )
        data = {
            "foo": "abc",
            "bar": 1,
            "baz": 1.2,
            "now": str(datetime.now()),
            "today": date.today(),
        }
        ProjectAreaFactory.create(
            scenario=scenario,
            geometry=unit_poly,
            data=data,
            created_by=user,
            name="foo",
        )
        ScenarioResultFactory.create(
            scenario=scenario, status=ScenarioResultStatus.SUCCESS
        )

        output = export_to_shapefile(scenario)
        self.assertIsNotNone(output)
        path = output / "s1.shp"
        with fiona.open(path, "r", "ESRI Shapefile") as source:
            self.assertEqual(1, len(source))
            self.assertEqual(to_string(source.crs), "EPSG:4269")
            shutil.rmtree(str(output))


@override_settings(
    OUTPUT_DIR="/tmp/planscape-test-output",
    TEMP_GEOPACKAGE_FOLDER="/tmp/planscape-test-output/geopackages",
)
class TestExportToGeopackage(TestCase):
    def setUp(self):
        self.user = UserFactory.create()
        self.unit_poly = GEOSGeometry(
            "MULTIPOLYGON (((0 0, 0 1, 1 1, 1 0, 0 0)))", srid=4269
        )
        self.datalayers = DataLayerFactory.create_batch(7, type=DataLayerType.RASTER)
        self.stand = StandFactory.create()
        self.planning = PlanningAreaFactory.create(
            name="foo",
            region_name="sierra-nevada",
            geometry=self.unit_poly,
            user=self.user,
        )
        self.treatment_goal = TreatmentGoalFactory.create(
            name="Test Goal",
            datalayers=self.datalayers,
        )
        self.preset_scenario = ScenarioFactory.create(
            planning_area=self.planning,
            name="s1",
            user=self.user,
            treatment_goal=self.treatment_goal,
            treatable_area=self.planning.geometry,
        )
        self.custom_scenario = ScenarioFactory.create(
            planning_area=self.planning,
            name="s2",
            user=self.user,
            type=ScenarioType.CUSTOM,
            with_priorities=self.datalayers[:2],
            with_cobenefits=self.datalayers[2:],
            treatable_area=self.planning.geometry,
        )
        data = {
            "foo": "abc",
            "bar": 1,
            "baz": 1.2,
            "now": str(datetime.now()),
            "today": date.today(),
        }
        ProjectAreaFactory.create(
            scenario=self.preset_scenario,
            geometry=self.unit_poly,
            data=data,
            created_by=self.user,
            name="foo",
        )
        ScenarioResultFactory.create(
            scenario=self.preset_scenario, status=ScenarioResultStatus.SUCCESS
        )
        ProjectAreaFactory.create(
            scenario=self.custom_scenario,
            geometry=self.unit_poly,
            data=data,
            created_by=self.user,
            name="bar",
        )
        ScenarioResultFactory.create(
            scenario=self.custom_scenario, status=ScenarioResultStatus.SUCCESS
        )

        preset_scenario_forsys_folder = self.preset_scenario.get_forsys_folder()
        if not preset_scenario_forsys_folder.exists():
            preset_scenario_forsys_folder.mkdir(parents=True, exist_ok=True)
        self.preset_scenario_inputs_file = preset_scenario_forsys_folder / "inputs.csv"

        custom_scenario_forsys_folder = self.custom_scenario.get_forsys_folder()
        if not custom_scenario_forsys_folder.exists():
            custom_scenario_forsys_folder.mkdir(parents=True, exist_ok=True)
        self.custom_scenario_inputs_file = custom_scenario_forsys_folder / "inputs.csv"

        inputs_data_rows = [
            [
                "WKT",
                "stand_id",
                "area_acres",
                f"datalayer_{self.datalayers[0].pk}",
                f"datalayer_{self.datalayers[1].pk}",
                f"datalayer_{self.datalayers[2].pk}",
                f"datalayer_{self.datalayers[3].pk}",
                f"datalayer_{self.datalayers[4].pk}",
                f"datalayer_{self.datalayers[5].pk}_SPM",
                f"datalayer_{self.datalayers[6].pk}_PCP",
                "priority",
            ],
            [
                "POLYGON ((-2226358.53928425 1950498.20568641,-2225919.84794646 1949738.37000051,-2225042.46527088 1949738.37000052,-2224603.77393309 1950498.20568641,-2225042.46527088 1951258.0413723,-2225919.84794646 1951258.0413723,-2226358.53928425 1950498.20568641))",
                self.stand.pk,
                494.193231034226,
                73,
                0,
                38.9199636198272,
                0,
                0,
                0,
                -0,
                0,
            ],
        ]
        with open(self.preset_scenario_inputs_file, "w") as csvfile:
            writer = csv.writer(csvfile)
            writer.writerows(inputs_data_rows)

        with open(self.custom_scenario_inputs_file, "w") as csvfile:
            writer = csv.writer(csvfile)
            writer.writerows(inputs_data_rows)

        stnd_data_rows = [
            [
                "stand_id",
                "proj_id",
                "DoTreat",
                "selected",
                "ETrt_YR",
                "area_acres",
                f"datalayer_{self.datalayers[0].pk}",
                f"datalayer_{self.datalayers[1].pk}",
                f"datalayer_{self.datalayers[2].pk}",
                f"datalayer_{self.datalayers[3].pk}",
                "weightedPriority",
                "Pr_1_priority",
            ],
            [
                self.stand.pk,
                1,
                1,
                1,
                1,
                494.193231036229,
                0.136334928019663,
                10.27318640955,
                7882.24269662921,
                0,
                16.6071320953935,
                1,
            ],
        ]

        preset_scenario_forsys_folder = self.preset_scenario.get_forsys_folder()
        self.preset_scenario_outputs_file = (
            preset_scenario_forsys_folder / f"stnd_{self.preset_scenario.uuid}.csv"
        )
        with open(self.preset_scenario_outputs_file, "w") as csvfile:
            writer = csv.writer(csvfile)
            writer.writerows(stnd_data_rows)

        custom_scenario_forsys_folder = self.custom_scenario.get_forsys_folder()
        self.custom_scenario_outputs_file = (
            custom_scenario_forsys_folder / f"stnd_{self.custom_scenario.uuid}.csv"
        )
        with open(self.custom_scenario_outputs_file, "w") as csvfile:
            writer = csv.writer(csvfile)
            writer.writerows(stnd_data_rows)

        self.preset_scenario_output_path = Path(
            "preset_scenario_test_planning_area.gpkg"
        )
        self.custom_scenario_output_path = Path(
            "custom_scenario_test_planning_area.gpkg"
        )

    @mock.patch("planning.services.upload_file_via_cli", autospec=True)
    def test_export_geopackage_preset_scenario(self, upload_mock):
        invalidate_all()
        output = export_to_geopackage(self.preset_scenario)
        self.assertIsNotNone(output)
        self.assertTrue(output.endswith(".gpkg.zip"))
        self.assertTrue(upload_mock.called)

    @mock.patch("planning.services.upload_file_via_cli", autospec=True)
    def test_export_geopackage_custom_scenario(self, upload_mock):
        invalidate_all()
        output = export_to_geopackage(self.custom_scenario)
        self.assertIsNotNone(output)
        self.assertTrue(output.endswith(".gpkg.zip"))
        self.assertTrue(upload_mock.called)

    @mock.patch("planning.services.upload_file_via_cli", autospec=True)
    def test_export_geopackage_already_existing_preset_scenario(self, upload_mock):
        invalidate_all()
        self.preset_scenario.geopackage_url = (
            "gs://test-bucket/test-folder/test.gpkg.zip"
        )
        self.preset_scenario.save(update_fields=["geopackage_url"])

        output = export_to_geopackage(self.preset_scenario)
        self.assertIsNotNone(output)
        self.assertEqual(self.preset_scenario.geopackage_url, output)
        self.assertFalse(upload_mock.called)

    @mock.patch("planning.services.upload_file_via_cli", autospec=True)
    def test_export_geopackage_already_existing_custom_scenario(self, upload_mock):
        invalidate_all()
        self.custom_scenario.geopackage_url = (
            "gs://test-bucket/test-folder/test.gpkg.zip"
        )
        self.custom_scenario.save(update_fields=["geopackage_url"])

        output = export_to_geopackage(self.custom_scenario)
        self.assertIsNotNone(output)
        self.assertEqual(self.custom_scenario.geopackage_url, output)
        self.assertFalse(upload_mock.called)

    def test_export_planning_area_to_geopackage_preset_scenario(self):
        export_planning_area_to_geopackage(
            self.planning, self.preset_scenario_output_path
        )
        layers = fiona.listlayers(self.preset_scenario_output_path)
        self.assertIn("planning_area", layers)
        with fiona.open(self.preset_scenario_output_path, layer="planning_area") as src:
            self.assertEqual(1, len(src))
            self.assertEqual(
                to_string(src.crs), to_string(settings.CRS_GEOPACKAGE_EXPORT)
            )
            feature = next(iter(src))
            self.assertEqual(feature["properties"]["name"], self.planning.name)

    def test_export_planning_area_to_geopackage_custom_scenario(self):
        export_planning_area_to_geopackage(
            self.planning, self.custom_scenario_output_path
        )
        layers = fiona.listlayers(self.custom_scenario_output_path)
        self.assertIn("planning_area", layers)
        with fiona.open(self.custom_scenario_output_path, layer="planning_area") as src:
            self.assertEqual(1, len(src))
            self.assertEqual(
                to_string(src.crs), to_string(settings.CRS_GEOPACKAGE_EXPORT)
            )
            feature = next(iter(src))
            self.assertEqual(feature["properties"]["name"], self.planning.name)

    @mock.patch("planning.services.model_from_fiona", autospec=True)
    def test_export_sub_units_outputs_renames_proj_id_for_regular_scenario(
        self,
        model_from_fiona_mock,
    ):
        source_area = SimpleNamespace(geometry=self.planning.geometry)
        sub_units = mock.Mock()
        sub_units.filter.return_value = sub_units
        sub_units.get.return_value = source_area
        model_from_fiona_mock.return_value.objects = sub_units
        sub_units_layer = DataLayerFactory.create(type=DataLayerType.VECTOR)
        self.preset_scenario.configuration = {"sub_units_layer": sub_units_layer.pk}
        self.preset_scenario.save(update_fields=["configuration"])
        project_area = self.preset_scenario.project_areas.get()
        project_area.data = {**project_area.data, "proj_id": 1}
        project_area.save(update_fields=["data"])

        stand_inputs = export_scenario_inputs_to_geopackage(
            self.preset_scenario,
            self.preset_scenario_output_path,
        )
        export_scenario_sub_units_outputs_to_geopackage(
            self.preset_scenario,
            self.preset_scenario_output_path,
            stand_inputs,
        )

        with fiona.open(
            self.preset_scenario_output_path, layer="subunits_outputs"
        ) as src:
            field_names = list(src.schema["properties"].keys())
            feature = next(iter(src))
            properties = feature["properties"]

        self.assertIn("subunit_id", field_names)
        self.assertNotIn("proj_id", field_names)
        self.assertIn("subunit_id", properties)
        self.assertNotIn("proj_id", properties)

    def test_export_sub_units_outputs_preserves_proj_id_for_project_area_child(
        self,
    ):
        parent = ScenarioFactory.create(
            planning_area=self.planning,
            user=self.user,
            type=ScenarioType.PROJECT_AREAS,
        )
        parent_project_area = ProjectAreaFactory.create(
            scenario=parent,
            geometry=self.planning.geometry,
            created_by=self.user,
        )
        child = ScenarioFactory.create(
            planning_area=self.planning,
            user=self.user,
            parent=parent,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
            treatable_area=self.planning.geometry,
        )
        ProjectAreaFactory.create(
            scenario=child,
            geometry=self.planning.geometry,
            data={"proj_id": parent_project_area.pk},
            created_by=self.user,
        )
        child_forsys_folder = child.get_forsys_folder()
        child_forsys_folder.mkdir(parents=True, exist_ok=True)
        with open(child_forsys_folder / "inputs.csv", "w") as csvfile:
            writer = csv.writer(csvfile)
            writer.writerows(
                [
                    ["WKT", "stand_id", "area_acres", "priority"],
                    [
                        "POLYGON ((-2226358.53928425 1950498.20568641,-2225919.84794646 1949738.37000051,-2225042.46527088 1949738.37000052,-2224603.77393309 1950498.20568641,-2225042.46527088 1951258.0413723,-2225919.84794646 1951258.0413723,-2226358.53928425 1950498.20568641))",
                        self.stand.pk,
                        494.193231034226,
                        0,
                    ],
                ]
            )
        result = ScenarioResultFactory.create(
            scenario=child,
            status=ScenarioResultStatus.SUCCESS,
        )
        result.result["features"] = result.result["features"][:1]
        result.result["features"][0]["properties"]["proj_id"] = parent_project_area.pk
        result.save(update_fields=["result"])
        child_output_path = Path("child_scenario_test_planning_area.gpkg")
        self.addCleanup(child_output_path.unlink, missing_ok=True)

        stand_inputs = export_scenario_inputs_to_geopackage(
            child,
            child_output_path,
        )
        export_scenario_sub_units_outputs_to_geopackage(
            child,
            child_output_path,
            stand_inputs,
        )

        with fiona.open(child_output_path, layer="subunits_outputs") as src:
            field_names = list(src.schema["properties"].keys())
            feature = next(iter(src))
            properties = feature["properties"]

        self.assertIn("proj_id", field_names)
        self.assertNotIn("subunit_id", field_names)
        self.assertIn("proj_id", properties)
        self.assertNotIn("subunit_id", properties)

    def test_export_stand_outputs_schema_field_names_are_sanitized_preset_scenario_preset_scenario(
        self,
    ):
        self.datalayers[0].name = "Expected Annual Total Volume Killed"
        self.datalayers[0].save(update_fields=["name"])
        stand_inputs = export_scenario_inputs_to_geopackage(
            self.preset_scenario, self.preset_scenario_output_path
        )
        export_scenario_stand_outputs_to_geopackage(
            self.preset_scenario, self.preset_scenario_output_path, stand_inputs
        )
        with fiona.open(self.preset_scenario_output_path, layer="stand_outputs") as src:
            field_names = list(src.schema["properties"].keys())
        self.assertIn("datalayer_expected-annual-total-volume-killed", field_names)
        self.assertTrue(all(" " not in n for n in field_names))

    def test_export_stand_outputs_schema_field_names_are_sanitized_preset_scenario_custom_scenario(
        self,
    ):
        self.datalayers[0].name = "Expected Annual Total Volume Killed"
        self.datalayers[0].save(update_fields=["name"])
        stand_inputs = export_scenario_inputs_to_geopackage(
            self.custom_scenario, self.custom_scenario_output_path
        )
        export_scenario_stand_outputs_to_geopackage(
            self.custom_scenario, self.custom_scenario_output_path, stand_inputs
        )
        with fiona.open(self.custom_scenario_output_path, layer="stand_outputs") as src:
            field_names = list(src.schema["properties"].keys())
        self.assertIn("datalayer_expected-annual-total-volume-killed", field_names)
        self.assertTrue(all(" " not in n for n in field_names))

    def test_export_inputs_schema_renames_spm_and_pcp_fields_preset_scenario(self):
        self.datalayers[5].name = "Some SPM Layer"
        self.datalayers[5].save(update_fields=["name"])
        self.datalayers[6].name = "Some PCP Layer"
        self.datalayers[6].save(update_fields=["name"])
        export_scenario_inputs_to_geopackage(
            self.preset_scenario, self.preset_scenario_output_path
        )
        with fiona.open(self.preset_scenario_output_path, layer="stand_inputs") as src:
            field_names = list(src.schema["properties"].keys())
        self.assertIn("datalayer_some-spm-layer_spm", field_names)
        self.assertIn("datalayer_some-pcp-layer_pcp", field_names)
        self.assertTrue(all(" " not in n for n in field_names))

    def test_export_inputs_schema_renames_spm_and_pcp_fields_custom_scenario(self):
        self.datalayers[5].name = "Some SPM Layer"
        self.datalayers[5].save(update_fields=["name"])
        self.datalayers[6].name = "Some PCP Layer"
        self.datalayers[6].save(update_fields=["name"])
        export_scenario_inputs_to_geopackage(
            self.custom_scenario, self.custom_scenario_output_path
        )
        with fiona.open(self.custom_scenario_output_path, layer="stand_inputs") as src:
            field_names = list(src.schema["properties"].keys())
        self.assertIn("datalayer_some-spm-layer_spm", field_names)
        self.assertIn("datalayer_some-pcp-layer_pcp", field_names)
        self.assertTrue(all(" " not in n for n in field_names))

    def test_export_inputs_to_geopackage_handles_negative_infinity(self):
        rows = [
            [
                "WKT",
                "stand_id",
                "area_acres",
                f"datalayer_{self.datalayers[0].pk}",
                "priority",
            ],
            [
                "POLYGON ((-2226358.53928425 1950498.20568641,-2225919.84794646 1949738.37000051,-2225042.46527088 1949738.37000052,-2224603.77393309 1950498.20568641,-2225042.46527088 1951258.0413723,-2225919.84794646 1951258.0413723,-2226358.53928425 1950498.20568641))",
                self.stand.pk,
                "-inf",
                73,
                0,
            ],
        ]
        with open(self.preset_scenario_inputs_file, "w") as csvfile:
            writer = csv.writer(csvfile)
            writer.writerows(rows)
        scenario_inputs = export_scenario_inputs_to_geopackage(
            self.preset_scenario,
            self.preset_scenario_output_path,
        )
        self.assertIn(self.stand.pk, scenario_inputs)
        props = scenario_inputs[self.stand.pk]
        self.assertIsNone(props["area_acres"])
        with fiona.open(self.preset_scenario_output_path, layer="stand_inputs") as src:
            self.assertEqual(1, len(src))

    def test_export_stand_outputs_to_geopackage_handles_negative_infinity(self):
        rows = [
            [
                "stand_id",
                "proj_id",
                "DoTreat",
                "selected",
                "ETrt_YR",
                "area_acres",
                f"datalayer_{self.datalayers[0].pk}",
                "weightedPriority",
                "Pr_1_priority",
            ],
            [
                self.stand.pk,
                1,
                1,
                1,
                1,
                "-inf",
                0.136334928019663,
                16.6071320953935,
                1,
            ],
        ]
        with open(self.preset_scenario_outputs_file, "w") as csvfile:
            writer = csv.writer(csvfile)
            writer.writerows(rows)

        stand_inputs = export_scenario_inputs_to_geopackage(
            self.preset_scenario,
            self.preset_scenario_output_path,
        )
        export_scenario_stand_outputs_to_geopackage(
            self.preset_scenario,
            self.preset_scenario_output_path,
            stand_inputs,
        )

        with fiona.open(self.preset_scenario_output_path, layer="stand_outputs") as src:
            self.assertEqual(1, len(src))
            feature = next(iter(src))
            self.assertIsNone(feature["properties"]["area_acres"])

    def test_export_stand_outputs_to_geopackage_no_stands_input(self):
        rows = [
            [
                "stand_id",
                "proj_id",
                "DoTreat",
                "selected",
                "ETrt_YR",
                "area_acres",
                f"datalayer_{self.datalayers[0].pk}",
                "weightedPriority",
                "Pr_1_priority",
            ]
        ]
        with open(self.preset_scenario_outputs_file, "w") as csvfile:
            writer = csv.writer(csvfile)
            writer.writerows(rows)

        stand_inputs = export_scenario_inputs_to_geopackage(
            self.preset_scenario,
            self.preset_scenario_output_path,
        )
        stand_inputs = export_scenario_stand_outputs_to_geopackage(
            self.preset_scenario,
            self.preset_scenario_output_path,
            stand_inputs,
        )

        layers = fiona.listlayers(self.preset_scenario_output_path)
        self.assertNotIn("stand_outputs", layers)

    def _expected_names(self, datalayers):
        return {f"datalayer_{dl.pk}": dl.name for dl in datalayers}

    def test_export_datalayer_names_file_preset_scenario(self):
        output = export_datalayer_names_file(self.preset_scenario)

        self.assertTrue(output.exists())
        self.assertEqual(output.parent, Path(settings.TEMP_GEOPACKAGE_FOLDER))
        self.assertEqual(output.name, f"datalayers_{self.preset_scenario.pk}.json")
        with open(output, encoding="utf-8") as f:
            self.assertEqual(json.load(f), self._expected_names(self.datalayers))

    def test_export_datalayer_names_file_custom_scenario(self):
        output = export_datalayer_names_file(self.custom_scenario)

        self.assertTrue(output.exists())
        with open(output, encoding="utf-8") as f:
            self.assertEqual(json.load(f), self._expected_names(self.datalayers))

    def test_export_datalayer_names_file_creates_missing_folder(self):
        folder = Path("/tmp/planscape-test-output/missing/nested/geopackages")
        shutil.rmtree(folder, ignore_errors=True)
        self.assertFalse(folder.exists())

        with self.settings(TEMP_GEOPACKAGE_FOLDER=str(folder)):
            output = export_datalayer_names_file(self.preset_scenario)

        self.assertTrue(folder.exists())
        self.assertEqual(output.parent, folder)
        self.assertTrue(output.exists())

    def test_export_datalayer_names_file_overwrites_existing_file(self):
        first = export_datalayer_names_file(self.preset_scenario)
        first.write_text('{"stale": "content"}', encoding="utf-8")

        second = export_datalayer_names_file(self.preset_scenario)

        self.assertEqual(first, second)
        with open(second, encoding="utf-8") as f:
            self.assertEqual(json.load(f), self._expected_names(self.datalayers))

    def test_export_datalayer_names_file_keeps_non_ascii_names(self):
        datalayer = DataLayerFactory.create(
            type=DataLayerType.RASTER, name="Água ñandú"
        )
        scenario = ScenarioFactory.create(
            planning_area=self.planning,
            user=self.user,
            type=ScenarioType.CUSTOM,
            with_priorities=[datalayer],
        )

        output = export_datalayer_names_file(scenario)

        content = output.read_text(encoding="utf-8")
        self.assertIn("Água ñandú", content)
        self.assertNotIn("\\u", content)
        self.assertEqual(
            json.loads(content), {f"datalayer_{datalayer.pk}": "Água ñandú"}
        )

    def test_export_datalayer_names_file_excludes_vector_datalayers(self):
        raster = DataLayerFactory.create(type=DataLayerType.RASTER)
        vector = DataLayerFactory.create(type=DataLayerType.VECTOR)
        scenario = ScenarioFactory.create(
            planning_area=self.planning,
            user=self.user,
            type=ScenarioType.CUSTOM,
            with_priorities=[raster],
            with_cobenefits=[vector],
        )

        output = export_datalayer_names_file(scenario)

        with open(output, encoding="utf-8") as f:
            data = json.load(f)
        self.assertEqual(data, {f"datalayer_{raster.pk}": raster.name})
        self.assertNotIn(f"datalayer_{vector.pk}", data)

    @mock.patch("planning.services.upload_file_via_cli", autospec=True)
    def test_export_geopackage_zip_contains_datalayer_names(self, upload_mock):
        invalidate_all()
        output = export_to_geopackage(self.preset_scenario)
        self.assertIsNotNone(output)

        temp_folder = Path(settings.TEMP_GEOPACKAGE_FOLDER)
        zip_path = temp_folder / f"{self.preset_scenario.uuid}.gpkg.zip"
        self.assertTrue(zip_path.exists())
        with zipfile.ZipFile(zip_path) as zipf:
            self.assertIn("datalayer_names.json", zipf.namelist())
            data = json.loads(zipf.read("datalayer_names.json").decode("utf-8"))
        self.assertEqual(data, self._expected_names(self.datalayers))

        # temporary names file is cleaned up after the upload
        names_file = temp_folder / f"datalayers_{self.preset_scenario.pk}.json"
        self.assertFalse(names_file.exists())

    @mock.patch("planning.services.export_datalayer_names_file", autospec=True)
    @mock.patch("planning.services.upload_file_via_cli", autospec=True)
    def test_export_geopackage_fails_when_names_file_export_fails(
        self, upload_mock, names_mock
    ):
        invalidate_all()
        names_mock.side_effect = OSError("disk full")

        with self.assertRaises(OSError):
            export_to_geopackage(self.preset_scenario)

        self.preset_scenario.refresh_from_db()
        self.assertEqual(
            self.preset_scenario.geopackage_status, GeoPackageStatus.FAILED
        )
        self.assertIsNone(self.preset_scenario.geopackage_url)
        self.assertFalse(upload_mock.called)

    @mock.patch("planning.services.upload_file_via_cli", autospec=True)
    def test_export_geopackage_cleans_temp_files_when_upload_fails(self, upload_mock):
        invalidate_all()
        upload_mock.side_effect = RuntimeError("upload failed")

        with self.assertRaises(RuntimeError):
            export_to_geopackage(self.preset_scenario)

        temp_folder = Path(settings.TEMP_GEOPACKAGE_FOLDER)
        names_file = temp_folder / f"datalayers_{self.preset_scenario.pk}.json"
        gpkg_file = temp_folder / f"{self.preset_scenario.uuid}.gpkg"
        self.assertFalse(names_file.exists())
        self.assertFalse(gpkg_file.exists())
        self.preset_scenario.refresh_from_db()
        self.assertEqual(
            self.preset_scenario.geopackage_status, GeoPackageStatus.FAILED
        )

    def tearDown(self) -> None:
        self.preset_scenario_output_path.unlink(missing_ok=True)
        self.custom_scenario_output_path.unlink(missing_ok=True)
        shutil.rmtree("/tmp/planscape-test-output", ignore_errors=True)


class CreateScenarioFromUploadTest(TestCase):
    def setUp(self):
        self.user = UserFactory.create()
        self.planning_area = PlanningAreaFactory.create(
            user=self.user,
            geometry=MultiPolygon(
                Polygon(((0, 0), (0, 1), (1, 1), (1, 0), (0, 0))),
                srid=4269,
            ),
        )
        stands_qs = mock.Mock()
        stands_qs.count.return_value = 0
        self.stands_patcher = mock.patch(
            "planning.services.Stand.objects.within_polygon",
            return_value=stands_qs,
        )
        self.stands_patcher.start()
        self.addCleanup(self.stands_patcher.stop)

    def _upload(self, geometry, name="uploaded scenario"):
        return create_scenario_from_upload(
            {
                "name": name,
                "planning_area": self.planning_area.pk,
                "stand_size": StandSizeChoices.SMALL,
                "geometry": {
                    "type": "FeatureCollection",
                    "features": [
                        {"type": "Feature", "properties": {}, "geometry": geometry}
                    ],
                },
            },
            user=self.user,
        )

    def test_clips_project_area_geometry_to_planning_area(self):
        uploaded_geometry = {
            "type": "Polygon",
            "coordinates": [
                [
                    [0, 0],
                    [0, 1],
                    [2, 1],
                    [2, 0],
                    [0, 0],
                ]
            ],
        }
        scenario = self._upload(uploaded_geometry)

        project_area = scenario.project_areas.get()
        self.assertTrue(self.planning_area.geometry.covers(project_area.geometry))
        self.assertAlmostEqual(
            project_area.geometry.area, self.planning_area.geometry.area
        )

    def test_raises_when_no_project_area_overlaps_the_planning_area(self):
        outside_geometry = {
            "type": "Polygon",
            "coordinates": [
                [
                    [10, 10],
                    [10, 11],
                    [11, 11],
                    [11, 10],
                    [10, 10],
                ]
            ],
        }
        with self.assertRaisesMessage(
            ValueError,
            "Upload was unsuccessful. The uploaded geometry is not within the "
            "selected planning area.",
        ):
            self._upload(outside_geometry)


# compare with known turf.js results
class TestAcreageCalculation(TestCase):
    def setUp(self):
        self.ohare = """{ "type": "Feature",
                        "properties": {},
                        "geometry": {
                            "type": "MultiPolygon",
                            "coordinates": [[[[-87.935169366,41.961504895],
                                                [-87.92028533,41.951378337],
                                                [-87.907934746,41.948080971],
                                                [-87.890200575,41.949494149],
                                                [-87.877216628,41.967156227],
                                                [-87.873416449,41.988108876],
                                                [-87.885450351,42.006936833],
                                                [-87.909834836,42.015172313],
                                                [-87.926302281,42.009289936],
                                                [-87.939602909,41.994934654],
                                                [-87.938336183,41.973513377],
                                                [-87.935169366,41.961504895]]]]}}"""

        self.shasta = """{"type": "Feature",
                            "properties": {},
                            "geometry": {
                                "type": "MultiPolygon",
                                "coordinates": [[[[-122.506372297,41.455991654],
                                                [-123.066191627,41.632675159],
                                                [-123.592286901,41.560377431],
                                                [-123.844093185,41.140131886],
                                                [-123.738424477,40.454235364],
                                                [-122.994246974,40.281226116],
                                                [-122.025242431,40.553386397],
                                                [-121.645284734,40.880564151],
                                                [-121.944304697,41.250096143],
                                                [-122.506372297,41.455991654]]]]}}"""

        self.ca_shape = """ {"type": "Feature",
                            "properties": {},
                            "geometry": {
                                "type": "MultiPolygon",
                                "coordinates": [[[[-119.274539018,36.303191789],
                                                [-120.345934319,35.860912955],
                                                [-118.973931704,35.359597814],
                                                [-118.133772799,36.09793504],
                                                [-119.274539018,36.303191789]]]]}}"""

    def test_get_acreage_ohare(self):
        expected_ohare_acres = 7722.191460915323
        geom_dict = json.loads(self.ohare)["geometry"]
        ohare_geometry = GEOSGeometry(json.dumps(geom_dict))
        tolerance_delta = abs(expected_ohare_acres * 0.001)
        self.assertAlmostEqual(
            get_acreage(ohare_geometry), expected_ohare_acres, delta=tolerance_delta
        )

    def test_get_acreage_shasta(self):
        expected_shasta_acres = 4820350.111878374
        geom_dict = json.loads(self.shasta)["geometry"]
        shasta_geom = GEOSGeometry(json.dumps(geom_dict))
        tolerance_delta = abs(expected_shasta_acres * 0.001)
        self.assertAlmostEqual(
            get_acreage(shasta_geom), expected_shasta_acres, delta=tolerance_delta
        )

    def test_ca_shape(self):
        expected_ca_acres = 2669323.5845463574
        geom_dict = json.loads(self.ca_shape)["geometry"]
        ca_geom = GEOSGeometry(json.dumps(geom_dict))
        tolerance_delta = abs(expected_ca_acres * 0.001)
        self.assertAlmostEqual(
            get_acreage(ca_geom), expected_ca_acres, delta=tolerance_delta
        )


class TestRemoveExcludes(TestCase):
    def load_stands(self):
        with open("stands/tests/test_data/stands_over_ocean.geojson") as fp:
            geojson = json.loads(fp.read())

        features = geojson.get("features")
        stands = []
        for i, feature in enumerate(features):
            geometry = GEOSGeometry(json.dumps(feature.get("geometry")))
            stands.append(
                StandFactory.create(
                    geometry=geometry,
                    size="LARGE",
                    area_m2=2_000_000,
                    with_calculated_grid_key=True,
                )
            )
        return stands

    def setUp(self):
        self.datalayer = DataLayerFactory.create(
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
            url="planning/tests/test_data/exclude-layer.geojson",
            info={
                "state_parks": {
                    "crs": "EPSG:4269",
                    "name": "exclusion",
                    "count": 2,
                    "bounds": [
                        -13832099.2129,
                        3833702.5637999997,
                        -12756178.018199999,
                        5160093.5471,
                    ],
                    "driver": "ESRI Shapefile",
                    "schema": {"geometry": "Polygon", "properties": {}},
                    "crs_wkt": 'PROJCS["WGS 84 / Pseudo-Mercator",GEOGCS["WGS 84",DATUM["WGS_1984",SPHEROID["WGS 84",6378137,298.257223563,AUTHORITY["EPSG","7030"]],AUTHORITY["EPSG","6326"]],PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],AUTHORITY["EPSG","4326"]],PROJECTION["Mercator_1SP"],PARAMETER["central_meridian",0],PARAMETER["scale_factor",1],PARAMETER["false_easting",0],PARAMETER["false_northing",0],UNIT["metre",1,AUTHORITY["EPSG","9001"]],AXIS["Easting",EAST],AXIS["Northing",NORTH],EXTENSION["PROJ4","+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs"],AUTHORITY["EPSG","3857"]]',
                }
            },
        )
        datalayer_uploaded(self.datalayer.pk)
        self.datalayer.refresh_from_db()
        self.stands = self.load_stands()
        json_geom = {
            "coordinates": [
                [
                    [-43.06525647059419, 20.40383387788934],
                    [-43.06525647059419, 18.945128930084522],
                    [-41.18944136364237, 18.945128930084522],
                    [-41.18944136364237, 20.40383387788934],
                    [-43.06525647059419, 20.40383387788934],
                ]
            ],
            "type": "Polygon",
        }
        pa_geom = MultiPolygon([GEOSGeometry(json.dumps(json_geom))])
        self.planning_area = PlanningAreaFactory.create(geometry=pa_geom)
        self.planning_area.get_stands(StandSizeChoices.LARGE)
        self.scenario = ScenarioFactory.create(
            planning_area=self.planning_area, treatable_area=self.planning_area.geometry
        )
        self.metrics = calculate_stand_vector_stats_with_stand_list(
            stand_ids=[stand.id for stand in self.stands],
            datalayer=self.datalayer,
        )

    def tearDown(self):
        with connection.cursor() as cur:
            qual_name = qualify_for_django(self.datalayer.table)
            cur.execute(f"DROP TABLE IF EXISTS {qual_name} CASCADE;")
        for stand in self.stands:
            stand.delete()

    def test_get_excluded_stands_excluded_zones(self):
        stands = self.planning_area.get_stands(StandSizeChoices.LARGE)
        self.assertEqual(17, len(stands))
        excluded_stands = get_excluded_stands(
            stands,
            self.datalayer,
        )

        self.assertEqual(11, len(excluded_stands))

    def test_get_constrained_stands_thresholds(self):
        stands = self.planning_area.get_stands(StandSizeChoices.LARGE)
        self.assertEqual(17, len(stands))
        # in this scenario, without operator and with THRESHOLD usagetype
        # we are getting all the stands that are NOT equals 1
        excluded_stands = get_constrained_stands(
            stands,
            self.datalayer,
            metric_column="majority",
            value=1,
            usage_type=TreatmentGoalUsageType.THRESHOLD,
        )

        self.assertEqual(6, len(excluded_stands))

    def test_get_constrained_stands_multiple_datalayers(self):
        another_datalayer = DataLayerFactory.create(
            type=DataLayerType.RASTER,
        )
        stands = self.planning_area.get_stands(StandSizeChoices.LARGE)
        self.assertEqual(17, len(stands))

        for stand in stands:
            StandMetricFactory.create(
                stand=stand,
                datalayer=another_datalayer,
                majority=1,
            )
        # in this scenario, without operator and with THRESHOLD usagetype
        # we are getting all the stands that are NOT equals 1
        excluded_stands = get_constrained_stands(
            stands,
            self.datalayer,
            metric_column="majority",
            value=1,
            usage_type=TreatmentGoalUsageType.THRESHOLD,
        )

        self.assertEqual(6, len(excluded_stands))

    def test_get_available_stands_ids(self):
        stand_ids = get_available_stand_ids(self.scenario, StandSizeChoices.LARGE)
        stands = self.planning_area.get_stands(StandSizeChoices.LARGE)
        self.assertEqual(17, len(stands))
        self.assertEqual(len(stand_ids), len(stands))

    @override_settings(FEATURE_FLAGS="ADD_INCLUDES")
    def test_get_available_stands_ids_add_includes(self):
        stand_ids = get_available_stand_ids(self.scenario, StandSizeChoices.LARGE)
        stands = self.planning_area.get_stands(StandSizeChoices.LARGE)
        self.assertEqual(17, len(stands))
        self.assertEqual(len(stand_ids), len(stands))

    def test_get_available_stands_ids_with_excluded_area(self):
        stand_ids = get_available_stand_ids(
            self.scenario, StandSizeChoices.LARGE, [self.datalayer]
        )
        stands = self.planning_area.get_stands(StandSizeChoices.LARGE)
        self.assertEqual(17, len(stands))
        self.assertLess(len(stand_ids), len(stands))

    def test_get_available_stands_ids_with_sub_units(self):
        # one stand out of sub-units (should be excluded)
        stand_to_remove = self.stands[0]
        stand_ids = [stand.id for stand in self.stands]
        sub_unit_stands = (
            Stand.objects.filter(id__in=stand_ids).exclude(id=stand_to_remove.pk).all()
        )
        with mock.patch(
            "planning.services.get_stands_from_sub_units", return_value=sub_unit_stands
        ):
            scenario = ScenarioFactory(
                planning_area=self.planning_area,
                planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
            )
            scenario.configuration = {"sub_units_layer": self.datalayer.pk}
            scenario.save()
            stand_ids = get_available_stand_ids(
                scenario, StandSizeChoices.LARGE, [self.datalayer]
            )
            stands = self.planning_area.get_stands(StandSizeChoices.LARGE)
            self.assertEqual(17, len(stands))
            self.assertLess(len(stand_ids), len(stands) - 1)

    def test_get_available_stands_uses_scenario_sub_unit_datalayer(self):
        stand_to_remove = self.stands[0]
        stand_ids = [stand.id for stand in self.stands]
        sub_unit_stands = Stand.objects.filter(id__in=stand_ids).exclude(
            id=stand_to_remove.pk
        )
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
            configuration={"sub_units_layer": self.datalayer.pk},
        )

        with mock.patch(
            "planning.services.get_stands_from_sub_units", return_value=sub_unit_stands
        ) as get_stands_from_sub_units_mock:
            result = get_available_stands(
                scenario,
                stand_size=StandSizeChoices.LARGE,
            )

        get_stands_from_sub_units_mock.assert_called_once()
        self.assertEqual(
            get_stands_from_sub_units_mock.call_args.args[3],
            self.datalayer,
        )
        self.assertIn(stand_to_remove.pk, result["unavailable"]["by_exclusions"])

    def test_get_available_stands_applies_forsys_constraint(self):
        self.datalayer.metadata = {
            "modules": {"forsys": {"enabled": True, "metric_column": "majority"}}
        }
        self.datalayer.save(update_fields=["metadata"])

        result = get_available_stands(
            self.scenario,
            stand_size=StandSizeChoices.LARGE,
            constraints=[
                {
                    "datalayer": self.datalayer,
                    "operator": None,
                    "value": 1,
                }
            ],
        )

        self.assertEqual(6, len(result["unavailable"]["by_thresholds"]))

    def test_get_available_stands_ignores_non_forsys_constraint(self):
        self.datalayer.metadata = {"modules": {"forsys": {"enabled": False}}}
        self.datalayer.save(update_fields=["metadata"])

        result = get_available_stands(
            self.scenario,
            stand_size=StandSizeChoices.LARGE,
            constraints=[
                {
                    "datalayer": self.datalayer,
                    "operator": None,
                    "value": 1,
                }
            ],
        )

        self.assertEqual(0, len(result["unavailable"]["by_thresholds"]))

    def _setup_treatable_area_with_constraints(self):
        avg_datalayer = DataLayerFactory.create(
            type=DataLayerType.RASTER,
            metadata={"modules": {"forsys": {"enabled": True}}},
        )
        min_datalayer = DataLayerFactory.create(
            type=DataLayerType.RASTER,
            metadata={"modules": {"forsys": {"enabled": True, "metric_column": "min"}}},
        )
        for i, stand in enumerate(self.stands):
            StandMetricFactory.create(stand=stand, datalayer=avg_datalayer, avg=i)
            StandMetricFactory.create(stand=stand, datalayer=min_datalayer, min=i % 4)
        extent = MultiPolygon(
            [stand.geometry for stand in self.stands[:8]], srid=4269
        ).extent
        self.scenario.treatable_area = MultiPolygon(
            Polygon.from_bbox(extent), srid=4269
        )
        self.scenario.save(update_fields=["treatable_area"])
        return {
            "stand_size": StandSizeChoices.LARGE,
            "excludes": [self.datalayer],
            "constraints": [
                {"datalayer": avg_datalayer, "operator": "lte", "value": 12},
                {"datalayer": min_datalayer, "operator": "gte", "value": 1},
            ],
        }

    @override_settings(FEATURE_FLAGS="ADD_INCLUDES")
    def test_get_available_stands_with_treatable_area(self):
        kwargs = self._setup_treatable_area_with_constraints()
        result = get_available_stands(self.scenario, **kwargs)

        index_by_id = {stand.id: i for i, stand in enumerate(self.stands)}
        unavailable = result["unavailable"]
        self.assertEqual(
            [0, 1, 2, 3, 4, 5, 7, 8, 9],
            sorted(index_by_id[i] for i in unavailable["by_exclusions"]),
        )
        self.assertEqual(
            [0, 4, 8, 12, 13],
            sorted(index_by_id[i] for i in unavailable["by_thresholds"]),
        )
        summary = result["summary"]
        self.assertAlmostEqual(10083.785658234909, summary["total_area"])
        self.assertAlmostEqual(1779.5074267977302, summary["available_area"])
        self.assertAlmostEqual(593.0808673452595, summary["treatable_area"])
        self.assertAlmostEqual(6525.0144014207135, summary["unavailable_area"])
        self.assertEqual(1, summary["treatable_stand_count"])

    @override_settings(FEATURE_FLAGS="ADD_INCLUDES")
    def test_get_available_stands_does_not_send_geometry_in_queries(self):
        kwargs = self._setup_treatable_area_with_constraints()
        with CaptureQueriesContext(connection) as context:
            get_available_stands(self.scenario, **kwargs)

        geometry_hex = self.scenario.treatable_area.ewkb.hex()
        for query in context.captured_queries:
            self.assertNotIn(geometry_hex, query["sql"].lower())

    def _setup_sub_unit_scenario_with_treatable_area(self, configuration=None):
        extent = MultiPolygon(
            [stand.geometry for stand in self.stands[:8]], srid=4269
        ).extent
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
            configuration=configuration or {},
            treatable_area=MultiPolygon(Polygon.from_bbox(extent), srid=4269),
        )
        stand_to_remove = self.stands[0]
        sub_unit_stands = Stand.objects.filter(
            id__in=[stand.id for stand in self.stands]
        ).exclude(id=stand_to_remove.pk)
        return scenario, stand_to_remove, sub_unit_stands

    def _planning_area_total_area(self, scenario, **kwargs):
        with override_settings(FEATURE_FLAGS=""):
            with mock.patch("planning.services.get_stands_from_sub_units"):
                result = get_available_stands(
                    scenario, stand_size=StandSizeChoices.LARGE, **kwargs
                )
        return result["summary"]["total_area"]

    @override_settings(FEATURE_FLAGS="ADD_INCLUDES")
    def test_get_available_stands_with_treatable_area_and_scenario_sub_unit_uses_treatable_area(
        self,
    ):
        scenario, stand_to_remove, sub_unit_stands = (
            self._setup_sub_unit_scenario_with_treatable_area(
                configuration={"sub_units_layer": self.datalayer.pk}
            )
        )
        planning_area_total_area = self._planning_area_total_area(scenario)

        with mock.patch(
            "planning.services.get_stands_from_sub_units", return_value=sub_unit_stands
        ) as get_stands_from_sub_units_mock:
            result = get_available_stands(scenario, stand_size=StandSizeChoices.LARGE)

        get_stands_from_sub_units_mock.assert_called_once()
        self.assertLess(get_stands_from_sub_units_mock.call_args.args[0].count(), 17)
        self.assertEqual(
            self.datalayer, get_stands_from_sub_units_mock.call_args.args[3]
        )
        self.assertAlmostEqual(
            planning_area_total_area, result["summary"]["total_area"]
        )
        self.assertLess(result["summary"]["available_area"], planning_area_total_area)
        self.assertEqual(
            {stand_to_remove.pk}, set(result["unavailable"]["by_exclusions"])
        )

    @override_settings(FEATURE_FLAGS="ADD_INCLUDES")
    def test_get_available_stands_with_treatable_area_and_explicit_sub_unit_uses_planning_area(
        self,
    ):
        scenario, stand_to_remove, sub_unit_stands = (
            self._setup_sub_unit_scenario_with_treatable_area()
        )
        self.assertIsNone(scenario.sub_unit_datalayer)
        expected_total_area = self._planning_area_total_area(
            scenario, sub_unit=self.datalayer
        )

        with mock.patch(
            "planning.services.get_stands_from_sub_units", return_value=sub_unit_stands
        ) as get_stands_from_sub_units_mock:
            result = get_available_stands(
                scenario,
                stand_size=StandSizeChoices.LARGE,
                sub_unit=self.datalayer,
            )

        get_stands_from_sub_units_mock.assert_called_once()
        self.assertEqual(17, get_stands_from_sub_units_mock.call_args.args[0].count())
        self.assertEqual(
            self.datalayer, get_stands_from_sub_units_mock.call_args.args[3]
        )
        self.assertAlmostEqual(expected_total_area, result["summary"]["total_area"])
        self.assertIn(stand_to_remove.pk, result["unavailable"]["by_exclusions"])

    @override_settings(FEATURE_FLAGS="ADD_INCLUDES")
    def test_get_available_stands_with_treatable_area_without_sub_unit_uses_treatable_area(
        self,
    ):
        scenario, _, _ = self._setup_sub_unit_scenario_with_treatable_area()
        planning_area_total_area = self._planning_area_total_area(scenario)

        with mock.patch(
            "planning.services.get_stands_from_sub_units"
        ) as get_stands_from_sub_units_mock:
            result = get_available_stands(scenario, stand_size=StandSizeChoices.LARGE)

        get_stands_from_sub_units_mock.assert_not_called()
        self.assertAlmostEqual(
            planning_area_total_area, result["summary"]["total_area"]
        )
        self.assertLess(result["summary"]["available_area"], planning_area_total_area)
        self.assertLess(result["summary"]["treatable_stand_count"], 17)

    def test_get_available_stands_applies_aslc_constraint(self):
        self.datalayer.metadata = {
            "modules": {
                "forsys": {
                    "enabled": False,
                },
                "advanced_stand_level_constraint": {
                    "enabled": True,
                    "metric_column": "majority",
                },
            }
        }
        self.datalayer.save(update_fields=["metadata"])
        result = get_available_stands(
            self.scenario,
            stand_size=StandSizeChoices.LARGE,
            constraints=[
                {
                    "datalayer": self.datalayer,
                    "operator": None,
                    "value": 1,
                }
            ],
        )
        self.assertEqual(6, len(result["unavailable"]["by_thresholds"]))


class ValidateScenarioConfigurationTest(TestCase):
    def setUp(self):
        self.planning_area = PlanningAreaFactory.create(with_stands=True)
        self.treatment_goal = TreatmentGoalFactory.create()
        self.datalayer = DataLayerFactory.create(type=DataLayerType.RASTER)
        self.scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            treatment_goal=self.treatment_goal,
            configuration={},
        )
        self.sub_units_datalayer = DataLayerFactory.create(
            type=DataLayerType.VECTOR,
            metadata={"modules": {"prioritize_sub_units": {"enabled": True}}},
        )

    @mock.patch("planning.services.get_available_stand_ids", return_value=[1, 2, 3])
    def test_missing_stand_size(self, get_available_stand_ids_mock):
        self.scenario.configuration = {
            "targets": {"max_area": 500, "max_project_count": 2}
        }
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn("Configuration field `stand_size` is required.", errors)

    def test_missing_max_area(self):
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "targets": {"max_project_count": 2},
        }
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn(
            "Configuration target `max_area` (number of acres) is required.", errors
        )

    def test_max_area_below_minimum(self):
        # LARGE uses MIN_AREA_PROJECT_LARGE from settings
        below_min = settings.MIN_AREA_PROJECT_LARGE - 1
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "targets": {"max_area": below_min, "max_project_count": 2},
        }
        errors = validate_scenario_configuration(self.scenario)
        self.assertTrue(any("must be at least" in e for e in errors))

    def test_missing_max_project_count(self):
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "targets": {"max_area": 500},
        }
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn("Configuration field `max_project_count` is required.", errors)

    @mock.patch("planning.services.get_available_stand_ids", return_value=[])
    def test_zero_available_stands(self, get_available_stand_ids_mock):
        # Mocking that available_stands is zero
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "targets": {"max_area": 500, "max_project_count": 2},
            "excluded_areas_ids": [],
        }

        errors = validate_scenario_configuration(self.scenario)
        self.assertIn("No stands are available with the current configuration.", errors)
        get_available_stand_ids_mock.assert_called_once()

    @mock.patch("planning.services.get_available_stand_ids", return_value=[1, 2])
    def test_insufficient_available_stands(self, get_available_stand_ids_mock):
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "targets": {"max_area": 500, "max_project_count": 99},
        }
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn("Not enough stands are available", " ".join(errors))

    @mock.patch("planning.services.get_available_stand_ids", return_value=[1, 2, 3])
    def test_valid_configuration(self, get_available_stand_ids_mock):
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "targets": {"max_area": 9999, "max_project_count": 2},
        }
        errors = validate_scenario_configuration(self.scenario)
        self.assertEqual(errors, [])

    def test_missing_treatment_goal(self):
        self.scenario.treatment_goal = None
        self.scenario.type = ScenarioType.PRESET
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn("Scenario has no Treatment Goal assigned.", errors)

    def test_missing_priorities(self):
        self.scenario.configuration = {"priorities": []}
        self.scenario.type = ScenarioType.CUSTOM
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn(
            "Configuration field `priorities` is required for Custom Scenarios.",
            errors,
        )

    @mock.patch("planning.services.get_available_stand_ids", return_value=[1, 2, 3])
    def test_valid_configuration_with_priorities(self, get_available_stand_ids):
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "targets": {"max_area": 9999, "max_project_count": 2},
            "priorities": [{"datalayer": self.datalayer.pk, "weight": 1}],
        }
        self.scenario.type = ScenarioType.CUSTOM
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertEqual(errors, [])

    def test_missing_sub_units_layer(self):
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "sub_units_layer": None,
        }
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn(
            "Configuration field `sub_units_layer` is required for this Scenario.",
            errors,
        )

    def test_invalid_sub_units_layer_id(self):
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        datalayer = DataLayerFactory.create()
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "sub_units_layer": datalayer.pk,
        }
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn("Invalid `sub_units_layer`.", errors)

    def test_missing_sub_units_fixed_target(self):
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "sub_units_layer": self.sub_units_datalayer.pk,
        }
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn(
            "It is necessary to set `sub_units_fixed_target` and `sub_units_target_value` fields in Targets for this Scenario.",
            errors,
        )

    def test_missing_sub_units_target_value(self):
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "sub_units_layer": self.sub_units_datalayer.pk,
            "targets": {
                "sub_units_fixed_target": False,
                "sub_units_target_value": None,
            },
        }
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn(
            "It is necessary to set `sub_units_fixed_target` and `sub_units_target_value` fields in Targets for this Scenario.",
            errors,
        )

    @mock.patch("planning.services.get_available_stand_ids", return_value=[1, 2, 3])
    def test_sub_units_target_value_expected_percentage(
        self, get_available_stand_ids_mock
    ):
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "sub_units_layer": self.sub_units_datalayer.pk,
            "targets": {"sub_units_fixed_target": False, "sub_units_target_value": 50},
        }
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertEqual(errors, [])

    def test_sub_units_target_value_zero_percent(self):
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "sub_units_layer": self.sub_units_datalayer.pk,
            "targets": {"sub_units_fixed_target": False, "sub_units_target_value": 0},
        }
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn(
            "Field `sub_units_target_value` fields in Targets needs to be greater than zero and lower or equals to 100.",
            errors,
        )

    def test_sub_units_target_value_bigger_than_100_percent(self):
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "sub_units_layer": self.sub_units_datalayer.pk,
            "targets": {"sub_units_fixed_target": False, "sub_units_target_value": 101},
        }
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn(
            "Field `sub_units_target_value` fields in Targets needs to be greater than zero and lower or equals to 100.",
            errors,
        )

    @mock.patch(
        "planning.services.get_sub_units_details",
        return_value={"avg": 1000, "max": 1500, "min": 500},
    )
    @mock.patch("planning.services.get_available_stand_ids", return_value=[1, 2, 3])
    def test_sub_units_target_value_expected_acreage(
        self, mock_sub_units_details, get_available_stand_ids_mock
    ):
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "sub_units_layer": self.sub_units_datalayer.pk,
            "targets": {"sub_units_fixed_target": True, "sub_units_target_value": 1000},
        }
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertEqual(errors, [])
        mock_sub_units_details.assert_called_once()

    @mock.patch(
        "planning.services.get_sub_units_details",
        return_value={"avg": 1000, "max": 1500, "min": 500},
    )
    def test_sub_units_target_value_smaller_than_1_stand(self, mock_sub_units_details):
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "sub_units_layer": self.sub_units_datalayer.pk,
            "targets": {"sub_units_fixed_target": True, "sub_units_target_value": 400},
        }
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn(
            "`sub_units_target_value` cannot be smaller than 1 Stand.", errors
        )
        mock_sub_units_details.assert_called_once()

    @mock.patch(
        "planning.services.get_sub_units_details",
        return_value={"avg": 1000, "max": 1500, "min": 500},
    )
    def test_sub_units_target_value_bigger_than_largest_sub_unit(
        self, mock_sub_units_details
    ):
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.configuration = {
            "stand_size": StandSizeChoices.LARGE,
            "sub_units_layer": self.sub_units_datalayer.pk,
            "targets": {"sub_units_fixed_target": True, "sub_units_target_value": 1600},
        }
        self.scenario.save()
        errors = validate_scenario_configuration(self.scenario)
        self.assertIn("`sub_units_target_value` cannot be larger than 1500.", errors)
        mock_sub_units_details.assert_called_once()


class ProjectAreasChildForSysTest(TestCase):
    def setUp(self):
        self.planning_area = PlanningAreaFactory.create(with_stands=True)

        self.parent = ScenarioFactory.create(
            planning_area=self.planning_area,
            type=ScenarioType.PROJECT_AREAS,
            configuration={
                "stand_size": StandSizeChoices.LARGE,
            },
        )

        self.project_area = ProjectAreaFactory.create(
            scenario=self.parent,
            geometry=self.planning_area.geometry,
        )

        self.child = ScenarioFactory.create(
            planning_area=self.planning_area,
            parent=self.parent,
            type=ScenarioType.PRESET,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
            configuration={
                "stand_size": StandSizeChoices.LARGE,
                "targets": {
                    "sub_units_fixed_target": False,
                    "sub_units_target_value": 50,
                },
            },
        )

    def test_available_stands_come_from_parent_project_areas(self):
        expected_stand_ids = list(
            self.project_area.get_stands(stand_size=StandSizeChoices.LARGE).values_list(
                "id", flat=True
            )
        )

        stand_ids = get_available_stand_ids(
            self.child,
            StandSizeChoices.LARGE,
        )

        self.assertCountEqual(stand_ids, expected_stand_ids)

    def test_build_run_configuration_uses_parent_project_areas(self):
        expected_stand_ids = list(
            self.project_area.get_stands(stand_size=StandSizeChoices.LARGE).values_list(
                "id", flat=True
            )
        )

        run_configuration = build_run_configuration(self.child)

        self.assertIn("projects_data", run_configuration)
        self.assertIn(str(self.project_area.pk), run_configuration["projects_data"])
        self.assertCountEqual(
            run_configuration["projects_data"][str(self.project_area.pk)],
            expected_stand_ids,
        )

    def test_project_areas_child_does_not_require_sub_units_layer(self):
        self.assertNotIn("sub_units_layer", self.child.configuration)

        errors = validate_scenario_configuration(self.child)

        self.assertNotIn(
            "Configuration field `sub_units_layer` is required for this Scenario.",
            errors,
        )
        self.assertEqual(errors, [])

    def test_available_stands_summary_uses_parent_project_areas(self):
        stand = self.planning_area.get_stands(StandSizeChoices.LARGE).first()
        self.assertIsNotNone(stand)

        self.project_area.geometry = MultiPolygon(
            stand.geometry,
            srid=stand.geometry.srid,
        )
        self.project_area.save(update_fields=["geometry"])

        result = get_available_stands(
            self.child,
            stand_size=StandSizeChoices.LARGE,
        )

        summary = result["summary"]

        self.assertEqual(summary["treatable_stand_count"], 1)
        self.assertLess(
            summary["treatable_area"],
            summary["total_area"],
        )
        self.assertAlmostEqual(
            summary["available_area"],
            summary["treatable_area"],
        )


class CloneScenarioTest(TestCase):
    def setUp(self):
        self.user = UserFactory.create()
        self.secondUser = UserFactory.create()
        self.treatment_goal = TreatmentGoalFactory.create()
        self.planning_area = PlanningAreaFactory.create()
        self.slope_datalayer = DataLayerFactory.create(
            name="Slope",
            metadata={"modules": {"forsys": {"name": "slope", "metric_column": "max"}}},
        )
        self.distance_from_road_datalayer = DataLayerFactory.create(
            name="Distance from road",
            metadata={
                "modules": {
                    "forsys": {"name": "distance_from_roads", "metric_column": "min"}
                }
            },
        )

    def test_cloning_of_scenario(self):
        orig_scenario = ScenarioFactory.create(
            planning_area=self.planning_area, user=self.user
        )
        cloned_scenario = clone_scenario(
            orig_scenario.id, self.secondUser, "some new scenario"
        )
        # assert that some cloned attributes should match
        self.assertEqual(
            orig_scenario.planning_area_id, cloned_scenario.planning_area_id
        )
        self.assertEqual(orig_scenario.origin, cloned_scenario.origin)
        self.assertEqual(orig_scenario.type, cloned_scenario.type)
        self.assertEqual(orig_scenario.capabilities, cloned_scenario.capabilities)
        self.assertEqual(orig_scenario.treatment_goal, cloned_scenario.treatment_goal)

        # assert that clone is associated with user doing the cloning
        self.assertEqual(cloned_scenario.user, self.secondUser)

        # assert that some attributes should not be cloned
        self.assertNotEqual(orig_scenario.user, cloned_scenario.user)
        self.assertNotEqual(orig_scenario.uuid, cloned_scenario.uuid)

    def test_cloning_of_scenario_but_not_results(self):
        orig_scenario = ScenarioFactory.create(
            planning_area=self.planning_area, user=self.user
        )
        ScenarioResultFactory.create(
            scenario=orig_scenario, status=ScenarioResultStatus.SUCCESS
        )
        cloned_scenario = clone_scenario(
            orig_scenario.id, self.secondUser, "some new scenario"
        )

        # assert that some cloned attributes should match
        self.assertEqual(
            orig_scenario.planning_area_id, cloned_scenario.planning_area_id
        )
        self.assertEqual(orig_scenario.origin, cloned_scenario.origin)
        self.assertEqual(orig_scenario.type, cloned_scenario.type)
        self.assertEqual(orig_scenario.capabilities, cloned_scenario.capabilities)
        self.assertEqual(orig_scenario.treatment_goal, cloned_scenario.treatment_goal)

        # assert that clone is associated with user doing the cloning
        self.assertEqual(cloned_scenario.user, self.secondUser)

        # assert that some attributes should not be cloned
        self.assertNotEqual(orig_scenario.user, cloned_scenario.user)
        self.assertNotEqual(orig_scenario.user, cloned_scenario.user)
        self.assertNotEqual(orig_scenario.uuid, cloned_scenario.uuid)

        # assert that results are not copied
        self.assertNotEqual(
            orig_scenario.results.status, cloned_scenario.results.status
        )

        self.assertEqual(cloned_scenario.results.status, ScenarioResultStatus.DRAFT)
        self.assertEqual(cloned_scenario.results.result, None)
        self.assertEqual(cloned_scenario.results.errors, None)
        self.assertEqual(cloned_scenario.results.started_at, None)
        self.assertEqual(cloned_scenario.results.completed_at, None)

    def test_cloning_of_scenario_with_name_collisions(self):
        scenarioV3 = ScenarioFactory.create(
            planning_area=self.planning_area, user=self.user
        )
        scenarioV3.version = ScenarioVersion.V3
        scenarioV3.save()

        cloned_scenario = clone_scenario(
            scenarioV3.id, self.secondUser, "some new scenario"
        )
        cloned_scenario_2 = clone_scenario(
            scenarioV3.id, self.secondUser, "some new scenario"
        )
        cloned_scenario_3 = clone_scenario(
            scenarioV3.id, self.secondUser, "some new scenario"
        )
        self.assertNotEqual(cloned_scenario.name, cloned_scenario_2.name)
        self.assertNotEqual(cloned_scenario.name, cloned_scenario_3.name)
        self.assertNotEqual(cloned_scenario_2.name, cloned_scenario_3.name)
        self.assertEqual(cloned_scenario_3.name, "some new scenario (3)")

    def test_cloning_v3_w_configuration(self):
        config = {
            "stand_size": "MEDIUM",
            "targets": {
                "estimated_cost": 12345,
                "max_area": 11111,
                "max_project_count": 10,
            },
            "constraints": [
                {"datalayer": 1, "operator": "lt", "value": 25},
            ],
            "included_areas": [123, 456, 789],
            "excluded_areas": [333, 222, 111],
            "priorities": [100, 200],
            "cobenefits": [300, 400],
        }
        tx_goal = TreatmentGoalFactory(name="Some tx goal")
        scenarioV3 = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.user,
            configuration=config,
            treatment_goal=tx_goal,
            planning_approach=ScenarioPlanningApproach.OPTIMIZE_PROJECT_AREAS,
        )
        self.assertEqual(scenarioV3.version, ScenarioVersion.V3)

        cloned_scenario = clone_scenario(
            scenarioV3.id, self.secondUser, "some new scenario"
        )

        self.assertNotEqual(cloned_scenario.pk, scenarioV3.pk)
        self.assertEqual(cloned_scenario.user, self.secondUser)
        self.assertEqual(cloned_scenario.name, "some new scenario")
        self.assertEqual(cloned_scenario.treatment_goal, tx_goal)
        self.assertEqual(
            cloned_scenario.planning_approach,
            ScenarioPlanningApproach.OPTIMIZE_PROJECT_AREAS,
        )
        self.assertEqual(cloned_scenario.configuration, config)

    def test_cloning_of_v1_scenario(self):
        goal = TreatmentGoalFactory(name="Reduce wildfire risk")
        excluded_area = DataLayerFactory(name="Excluded area")
        scenarioV1 = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.user,
            treatment_goal=None,
            configuration={
                "question_id": goal.pk,
                "stand_size": "MEDIUM",
                "est_cost": 2000,
                "max_treatment_area_ratio": 40000,
                "max_slope": 25,
                "excluded_areas": ["national_forests", str(excluded_area.pk)],
            },
        )

        cloned_scenario = clone_scenario(
            scenarioV1.id, self.secondUser, "some new scenario"
        )

        config = cloned_scenario.configuration
        self.assertEqual(config["targets"], {"estimated_cost": 2000})
        self.assertEqual(
            config["constraints"],
            [{"datalayer": self.slope_datalayer.pk, "operator": "lt", "value": 25}],
        )

    def test_cloning_of_v2_scenario(self):
        priority = DataLayerFactory(name="Priority")
        excluded_area = DataLayerFactory(name="Excluded area")
        goal = TreatmentGoalFactory(datalayers=[priority])
        scenarioV2 = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.user,
            treatment_goal=goal,
            configuration={
                "stand_size": "LARGE",
                "estimated_cost": 2470,
                "max_budget": 100000,
                "max_area": None,
                "max_project_count": 5,
                "max_slope": 30,
                "min_distance_from_road": 200,
                "excluded_areas_ids": [excluded_area.pk],
            },
        )

        cloned_scenario = clone_scenario(
            scenarioV2.id, self.secondUser, "some new scenario"
        )

        config = cloned_scenario.configuration
        self.assertEqual(
            config["targets"],
            {"estimated_cost": 2470, "max_project_count": 5},
        )
        self.assertEqual(
            config["constraints"],
            [
                {"datalayer": self.slope_datalayer.pk, "operator": "lt", "value": 30},
                {
                    "datalayer": self.distance_from_road_datalayer.pk,
                    "operator": "lte",
                    "value": 200,
                },
            ],
        )


class CreateScenarioGuardTest(TestCase):
    def setUp(self):
        self.user = UserFactory.create()
        self.treatment_goal = TreatmentGoalFactory.create()
        self.planning_area_ok = PlanningAreaFactory.create()
        self.planning_area_oversize = PlanningAreaFactory.create()
        self.planning_area_oversize.map_status = PlanningAreaMapStatus.OVERSIZE
        self.planning_area_oversize.save(update_fields=["map_status"])

    def test_accepts_planning_area_as_object(self):
        scenario = create_scenario(
            user=self.user,
            name="ok-object",
            planning_area=self.planning_area_ok,
            treatment_goal=self.treatment_goal,
            configuration={
                "stand_size": "LARGE",
                "targets": {"max_area": 500, "max_project_count": 2},
            },
        )
        self.assertIsNotNone(scenario.id)

    def test_accepts_planning_area_as_id(self):
        scenario = create_scenario(
            user=self.user,
            name="ok-id",
            planning_area=self.planning_area_ok.pk,
            treatment_goal=self.treatment_goal,
            configuration={
                "stand_size": "LARGE",
                "targets": {"max_area": 500, "max_project_count": 2},
            },
        )
        self.assertIsNotNone(scenario.id)

    def test_blocks_oversize_planning_area(self):
        with self.assertRaises(ValueError) as ctx:
            create_scenario(
                user=self.user,
                name="blocked",
                planning_area=self.planning_area_oversize,
                treatment_goal=self.treatment_goal,
                configuration={
                    "stand_size": "LARGE",
                    "targets": {"max_area": 500, "max_project_count": 2},
                },
            )
        self.assertIn("oversize", str(ctx.exception).lower())


@override_settings(OVERSIZE_PLANNING_AREA_ACRES=13_000_000)
class CreatePlanningAreaOversizeTest(TestCase):
    def setUp(self):
        self.user = UserFactory.create()
        self.workspace = PlanningWorkspaceFactory.create(created_by=self.user)
        self.geom = GEOSGeometry(
            "MULTIPOLYGON (((0 0, 0 2, 2 2, 2 0, 0 0)))", srid=4269
        )

    @mock.patch("planning.services.get_acreage", return_value=13_000_001)
    def test_oversize_planning_area_sets_status_oversize(self, _mock_get_acreage):
        pa = create_planning_area(
            user=self.user,
            workspace=self.workspace,
            name="Oversize PA",
            region_name="sierra-nevada",
            geometry=self.geom,
        )

        pa.refresh_from_db()
        self.assertEqual(pa.map_status, PlanningAreaMapStatus.OVERSIZE)

    @mock.patch("planning.services.get_acreage", return_value=10_000_000)
    def test_planning_area_above_previous_limit_is_pending(self, _mock_get_acreage):
        pa = create_planning_area(
            user=self.user,
            workspace=self.workspace,
            name="Large PA",
            region_name="sierra-nevada",
            geometry=self.geom,
        )

        pa.refresh_from_db()
        self.assertEqual(pa.map_status, PlanningAreaMapStatus.PENDING)

    @mock.patch("planning.services.get_acreage", return_value=13_000_000)
    def test_planning_area_equal_to_limit_is_pending(self, _mock_get_acreage):
        pa = create_planning_area(
            user=self.user,
            workspace=self.workspace,
            name="Maximum Size PA",
            region_name="sierra-nevada",
            geometry=self.geom,
        )

        pa.refresh_from_db()
        self.assertEqual(pa.map_status, PlanningAreaMapStatus.PENDING)


class TriggerScenarioRunGuardTest(TestCase):
    def setUp(self):
        self.user = UserFactory.create()
        self.treatment_goal = TreatmentGoalFactory.create()
        self.planning_area_oversize = PlanningAreaFactory.create(
            map_status=PlanningAreaMapStatus.OVERSIZE
        )

    def test_blocks_trigger_run_on_oversize_planning_area(self):
        scenario = ScenarioFactory.create(
            planning_area=self.planning_area_oversize,
            treatment_goal=self.treatment_goal,
            configuration={
                "stand_size": "LARGE",
                "targets": {"max_area": 500, "max_project_count": 2},
            },
        )

        with self.assertRaises(ValueError) as ctx:
            trigger_scenario_run(scenario, self.user)

        self.assertIn("oversize", str(ctx.exception).lower())


class TriggerScenarioTest(TestCase):
    def setUp(self):
        geometry = {
            "type": "MultiPolygon",
            "coordinates": [
                [
                    [
                        [-121.366892199, 36.329257174],
                        [-121.361359175, 36.329425383],
                        [-121.364386679, 36.324967718],
                        [-121.366892199, 36.329257174],
                    ]
                ]
            ],
        }
        self.planning_area = PlanningAreaFactory(
            geometry=GEOSGeometry(json.dumps(geometry))
        )
        self.scenario = ScenarioFactory(
            planning_area=self.planning_area,
            configuration={"stand_size": "LARGE"},
        )

    def test_compute_scenario_capability_before_run(self):
        trigger_scenario_run(self.scenario, self.scenario.user)

        self.scenario.refresh_from_db()

        self.assertIn("PRIORITIZE_SUB_UNITS", self.scenario.capabilities)

    def test_compute_scenario_capability_before_run__prioritize_sub_units(self):
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.save()
        trigger_scenario_run(self.scenario, self.scenario.user)

        self.scenario.refresh_from_db()

        self.assertIn("PRIORITIZE_SUB_UNITS", self.scenario.capabilities)


class SubUnitsDetailsTest(TestCase):
    def setUp(self):
        self.scenario = ScenarioFactory()
        self.datalayer = DataLayerFactory()
        return super().setUp()

    @mock.patch("planning.services.get_sub_units_areas", return_value=None)
    def test_no_areas(self, mock_get_units_area):
        details = get_sub_units_details(
            self.scenario, self.scenario.get_stand_size(), self.datalayer
        )

        self.assertIsNone(details)
        mock_get_units_area.assert_called_once_with(
            self.scenario, self.scenario.get_stand_size(), self.datalayer
        )

    @mock.patch(
        "planning.services.get_sub_units_areas",
        return_value=[100, 200, 300, 400, 500, 600, 700, 800, 900, 1000],
    )
    def test_no_targets_defined(self, mock_get_units_area):
        details = get_sub_units_details(
            self.scenario, self.scenario.get_stand_size(), self.datalayer
        )

        mock_get_units_area.assert_called_once_with(
            self.scenario, self.scenario.get_stand_size(), self.datalayer
        )
        self.assertIsNotNone(details)

        self.assertEqual(details.get("avg"), 550)
        self.assertEqual(details.get("max"), 1000)
        self.assertEqual(details.get("min"), 100)
        self.assertEqual(details.get("sum"), 5500)
        self.assertIsNone(details.get("targeted_area"))

    @mock.patch(
        "planning.services.get_sub_units_areas",
        return_value=[100, 200, 300, 400, 500, 600, 700, 800, 900, 1000],
    )
    def test_percentage_target_defined(self, mock_get_units_area):
        details = get_sub_units_details(
            self.scenario, self.scenario.get_stand_size(), self.datalayer, False, 80
        )

        mock_get_units_area.assert_called_once_with(
            self.scenario, self.scenario.get_stand_size(), self.datalayer
        )
        self.assertIsNotNone(details)

        self.assertEqual(details.get("avg"), 550)
        self.assertEqual(details.get("max"), 1000)
        self.assertEqual(details.get("min"), 100)
        self.assertEqual(details.get("sum"), 5500)

        # 5500 * 80% (sum * (target_value / 100))
        self.assertEqual(details.get("targeted_area"), 4400)

    @mock.patch(
        "planning.services.get_sub_units_areas",
        return_value=[100, 200, 300, 400, 500, 600, 700, 800, 900, 1000],
    )
    def test_acreage_target_defined(self, mock_get_units_area):
        details = get_sub_units_details(
            self.scenario, self.scenario.get_stand_size(), self.datalayer, True, 550
        )

        mock_get_units_area.assert_called_once_with(
            self.scenario, self.scenario.get_stand_size(), self.datalayer
        )
        self.assertIsNotNone(details)

        self.assertEqual(details.get("avg"), 550)
        self.assertEqual(details.get("max"), 1000)
        self.assertEqual(details.get("min"), 100)
        self.assertEqual(details.get("sum"), 5500)

        # 100 + 200 + 300 + 400 + 500 + 550 (of 600) + 550 (of 700) + 550 (of 800) + 550 (of 900) + 550 (of 100))
        self.assertEqual(details.get("targeted_area"), 4250)

    @mock.patch(
        "planning.services.get_acreage",
        side_effect=[5.0, 15.0],
    )
    def test_project_areas_child_uses_project_area_acreage(
        self,
        mock_get_acreage,
    ):
        parent = ScenarioFactory.create(
            type=ScenarioType.PROJECT_AREAS,
        )
        child = ScenarioFactory.create(
            parent=parent,
            planning_area=parent.planning_area,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
            configuration={"stand_size": StandSizeChoices.LARGE},
        )

        ProjectAreaFactory.create(
            scenario=parent,
            name="Project Area 1",
        )
        ProjectAreaFactory.create(
            scenario=parent,
            name="Project Area 2",
        )

        details = get_sub_units_details(
            child,
            child.get_stand_size(),
        )

        self.assertEqual(details["avg"], 10.0)
        self.assertEqual(details["min"], 5.0)
        self.assertEqual(details["max"], 15.0)
        self.assertEqual(details["sum"], 20.0)
        self.assertIsNone(details["targeted_area"])

        self.assertEqual(mock_get_acreage.call_count, 2)


class CalculateAndUpdateScenarioResult(TestCase):
    def setUp(self):
        self.datalayers = DataLayerFactory.create_batch(2, type=DataLayerType.RASTER)
        self.attainment = {
            self.datalayers[0].name: 5.88021369042673,
            self.datalayers[1].name: 4.85817693192524,
        }

    def _update_attainment(self, scenario_result):
        result = scenario_result.result
        features = result.get("features")
        for feature in features:
            feature["properties"]["attainment"] = self.attainment

        result["features"] = features
        scenario_result.result = result
        scenario_result.save()

    def test_scenario_type_preset(self):
        treatment_goal = TreatmentGoalFactory.create(datalayers=self.datalayers)
        scenario = ScenarioFactory(
            type=ScenarioType.PRESET,
            treatment_goal=treatment_goal,
            forsys_input={"stand_ids": [1, 2, 3, 4]},
        )
        scenario_result = ScenarioResultFactory.create(scenario=scenario)

        self._update_attainment(scenario_result)
        calculate_and_update_scenario_result(scenario)

        scenario.refresh_from_db()
        scenario_result.refresh_from_db()

        result = scenario_result.result
        features = result.get("features")
        for feature in features:
            self.assertIsNotNone(feature.get("properties", {}).get("rx_leverage"))
            self.assertIsNotNone(
                feature.get("properties", {}).get("pct_treatable_area")
            )

    def test_scenario_type_custom(self):
        scenario = ScenarioFactory(
            type=ScenarioType.CUSTOM,
            with_priorities=self.datalayers,
            forsys_input={"stand_ids": [1, 2, 3, 4]},
        )
        scenario_result = ScenarioResultFactory.create(scenario=scenario)

        self._update_attainment(scenario_result)
        calculate_and_update_scenario_result(scenario)

        scenario.refresh_from_db()
        scenario_result.refresh_from_db()

        result = scenario_result.result
        features = result.get("features")
        for feature in features:
            self.assertIsNotNone(feature.get("properties", {}).get("rx_leverage"))
            self.assertIsNotNone(
                feature.get("properties", {}).get("pct_treatable_area")
            )


class GetScenarioConfigurationDetailsTest(TestCase):
    def _fetch(self, scenario):
        return Scenario.objects.select_related("planning_area", "treatment_goal").get(
            pk=scenario.pk
        )

    def test_v3_custom_resolves_datalayers_in_a_single_query(self):
        priority, cobenefit, included, excluded, constraint = (
            DataLayerFactory.create_batch(5)
        )
        scenario = self._fetch(
            ScenarioFactory(
                type=ScenarioType.CUSTOM,
                treatment_goal=None,
                configuration={
                    "stand_size": "SMALL",
                    "targets": {"max_area": 100, "max_project_count": 2},
                    "priorities": [{"datalayer": priority.pk, "weight": 1}],
                    "cobenefits": [cobenefit.pk],
                    "included_areas_ids": [included.pk],
                    "excluded_areas_ids": [excluded.pk],
                    "constraints": [
                        {"datalayer": constraint.pk, "operator": "gt", "value": "0"}
                    ],
                },
            )
        )

        with self.assertNumQueries(1):
            details = get_scenario_configuration_details(scenario)

        self.assertEqual(details["priority_objectives"][0]["id"], priority.pk)
        self.assertEqual(details["cobenefits"][0]["id"], cobenefit.pk)
        self.assertEqual(details["included_areas"][0]["id"], included.pk)
        self.assertEqual(details["excluded_areas"][0]["id"], excluded.pk)
        self.assertEqual(
            details["advanced_stand_level_constraints"][0]["datalayer"]["id"],
            constraint.pk,
        )

    def test_v3_preset_loads_treatment_goal_usages_in_a_single_query(self):
        goal = TreatmentGoalFactory(with_datalayers=True)
        included = DataLayerFactory()
        scenario = self._fetch(
            ScenarioFactory(
                treatment_goal=goal,
                configuration={
                    "targets": {"max_area": 100, "max_project_count": 2},
                    "included_areas_ids": [included.pk],
                },
            )
        )

        with self.assertNumQueries(2):
            details = get_scenario_configuration_details(scenario)

        self.assertEqual(len(details["priority_objectives"]), 1)
        self.assertEqual(len(details["cobenefits"]), 1)
        self.assertEqual(len(details["treatment_goal_constraints"]), 1)

    def test_empty_configuration(self):
        scenario = self._fetch(ScenarioFactory(treatment_goal=None, configuration={}))

        details = get_scenario_configuration_details(scenario)

        self.assertEqual(details["version"], "V2")
        self.assertIsNone(details["stand_size"])
        self.assertIsNone(details["planning_approach"])
        self.assertIsNone(details["treatment_goal"])
        self.assertEqual(details["excluded_areas"], [])
        self.assertEqual(details["stand_level_constraints"], [])


def _square(x0, y0, x1, y1, srid=4269):
    return Polygon(((x0, y0), (x0, y1), (x1, y1), (x1, y0), (x0, y0)), srid=srid)


def _mock_dynamic_model(model_from_fiona_mock, rows=None, aggregate_geometry=None):
    """
    Configures `model_from_fiona_mock` so that
    `DynamicModel.objects.filter(...).filter(...).all()` returns `rows`
    and `.aggregate(...)` returns `{"geometry": aggregate_geometry}`.
    Returns the mocked `objects` manager so callers can assert on filters.
    """
    objects = mock.MagicMock()
    objects.filter.return_value = objects
    objects.all.return_value = objects
    objects.__iter__.side_effect = lambda: iter(rows or [])
    objects.aggregate.return_value = {"geometry": aggregate_geometry}
    model_from_fiona_mock.return_value.objects = objects
    return objects


class GetIntersectionFromSubUnitsTest(TestCase):
    def setUp(self):
        self.planning_area = PlanningAreaFactory.create(
            geometry=MultiPolygon([_square(0, 0, 1, 1)], srid=4269)
        )
        self.datalayer = DataLayerFactory.create(type=DataLayerType.VECTOR)

    @mock.patch("planning.services.model_from_fiona", autospec=True)
    def test_returns_none_when_there_are_no_sub_units(self, model_from_fiona_mock):
        _mock_dynamic_model(model_from_fiona_mock, rows=[])

        result = get_intersection_from_sub_units(
            planning_area=self.planning_area, datalayer=self.datalayer
        )

        self.assertIsNone(result)
        model_from_fiona_mock.assert_called_once_with(self.datalayer)

    @mock.patch("planning.services.model_from_fiona", autospec=True)
    def test_clips_single_sub_unit_to_planning_area(self, model_from_fiona_mock):
        sub_unit = _square(0.5, 0.5, 2, 2)
        objects = _mock_dynamic_model(
            model_from_fiona_mock, rows=[SimpleNamespace(geometry=sub_unit)]
        )

        result = get_intersection_from_sub_units(
            planning_area=self.planning_area, datalayer=self.datalayer
        )

        self.assertEqual(result.geom_type, "MultiPolygon")
        self.assertTrue(result.equals(_square(0.5, 0.5, 1, 1)))
        objects.filter.assert_any_call(geometry__bboverlaps=self.planning_area.geometry)
        objects.filter.assert_any_call(geometry__intersects=self.planning_area.geometry)

    @mock.patch("planning.services.model_from_fiona", autospec=True)
    def test_unions_multiple_sub_units(self, model_from_fiona_mock):
        rows = [
            SimpleNamespace(geometry=_square(-1, -1, 0.25, 0.25)),
            SimpleNamespace(geometry=_square(0.75, 0.75, 2, 2)),
        ]
        _mock_dynamic_model(model_from_fiona_mock, rows=rows)

        result = get_intersection_from_sub_units(
            planning_area=self.planning_area, datalayer=self.datalayer
        )

        self.assertEqual(result.geom_type, "MultiPolygon")
        self.assertEqual(len(result), 2)
        expected = MultiPolygon(
            [_square(0, 0, 0.25, 0.25), _square(0.75, 0.75, 1, 1)], srid=4269
        )
        self.assertTrue(result.equals(expected))
        self.assertAlmostEqual(result.area, 0.125)

    @mock.patch("planning.services.model_from_fiona", autospec=True)
    def test_sub_unit_touching_only_the_boundary_is_ignored(
        self, model_from_fiona_mock
    ):
        # The second sub-unit only shares an edge with the planning area, so
        # PA ∩ union is a GeometryCollection(Polygon, LineString).
        rows = [
            SimpleNamespace(geometry=_square(0.25, 0.25, 0.75, 0.75)),
            SimpleNamespace(geometry=_square(1, 0.2, 2, 0.4)),
        ]
        _mock_dynamic_model(model_from_fiona_mock, rows=rows)

        result = get_intersection_from_sub_units(
            planning_area=self.planning_area, datalayer=self.datalayer
        )

        self.assertEqual(result.geom_type, "MultiPolygon")
        self.assertTrue(result.equals(_square(0.25, 0.25, 0.75, 0.75)))

    @mock.patch("planning.services.model_from_fiona", autospec=True)
    def test_returns_none_when_sub_units_only_touch_the_boundary(
        self, model_from_fiona_mock
    ):
        rows = [SimpleNamespace(geometry=_square(1, 0, 2, 1))]
        _mock_dynamic_model(model_from_fiona_mock, rows=rows)

        result = get_intersection_from_sub_units(
            planning_area=self.planning_area, datalayer=self.datalayer
        )

        self.assertIsNone(result)


class GetStandsFromSubUnitsTest(TestCase):
    def setUp(self):
        invalidate_all()
        self.planning_area = PlanningAreaFactory.create(
            geometry=MultiPolygon([_square(0, 0, 1, 1)], srid=4269)
        )
        self.datalayer = DataLayerFactory.create(type=DataLayerType.VECTOR)
        self.inside = StandFactory.create(
            size=StandSizeChoices.LARGE, geometry=_square(0.1, 0.1, 0.2, 0.2)
        )
        self.outside = StandFactory.create(
            size=StandSizeChoices.LARGE, geometry=_square(0.8, 0.8, 0.9, 0.9)
        )
        self.stands = Stand.objects.filter(id__in=[self.inside.pk, self.outside.pk])

    def tearDown(self):
        invalidate_all()

    @mock.patch("planning.services.get_intersection_from_sub_units")
    def test_returns_stands_within_intersection(self, intersection_mock):
        intersection_mock.return_value = MultiPolygon(
            [_square(0, 0, 0.5, 0.5)], srid=4269
        )

        result = get_stands_from_sub_units(
            self.stands, self.planning_area, StandSizeChoices.LARGE, self.datalayer
        )

        self.assertEqual([s.pk for s in result], [self.inside.pk])
        intersection_mock.assert_called_once_with(
            planning_area=self.planning_area, datalayer=self.datalayer
        )

    @mock.patch("planning.services.get_intersection_from_sub_units", return_value=None)
    def test_returns_no_stands_without_intersection(self, intersection_mock):
        result = get_stands_from_sub_units(
            self.stands, self.planning_area, StandSizeChoices.LARGE, self.datalayer
        )

        self.assertEqual(list(result), [])
        intersection_mock.assert_called_once()


@mock.patch("planning.services.model_from_fiona", autospec=True)
@mock.patch("planning.services.get_intersection_from_sub_units")
class CalculateScenarioTreatableAreaTest(TestCase):
    def setUp(self):
        self.pa_geometry = MultiPolygon([_square(0, 0, 1, 1)], srid=4269)
        self.planning_area = PlanningAreaFactory.create(geometry=self.pa_geometry)
        self.sub_units_layer = DataLayerFactory.create(type=DataLayerType.VECTOR)
        self.included = DataLayerFactory.create(type=DataLayerType.VECTOR)
        self.includes = DataLayer.objects.filter(pk=self.included.pk)
        # Included area covers the whole PA and beyond.
        self.layer_geometry = MultiPolygon([_square(-1, -1, 2, 2)], srid=4269)
        self.sub_units_intersection = MultiPolygon([_square(0, 0, 0.5, 0.5)], srid=4269)

    def _scenario(self, **kwargs):
        return ScenarioFactory.create(planning_area=self.planning_area, **kwargs)

    def _sub_units_scenario(self, **kwargs):
        return self._scenario(
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
            configuration={"sub_units_layer": self.sub_units_layer.pk},
            **kwargs,
        )

    def test_uses_planning_area_for_default_approach(
        self, intersection_mock, model_from_fiona_mock
    ):
        objects = _mock_dynamic_model(
            model_from_fiona_mock, aggregate_geometry=self.layer_geometry
        )
        scenario = self._scenario(
            planning_approach=ScenarioPlanningApproach.OPTIMIZE_PROJECT_AREAS,
            configuration={"sub_units_layer": self.sub_units_layer.pk},
        )

        result = calculate_scenario_treatable_area(scenario, self.includes)

        intersection_mock.assert_not_called()
        objects.filter.assert_any_call(geometry__bboverlaps=self.pa_geometry)
        self.assertEqual(result.geom_type, "MultiPolygon")
        self.assertTrue(result.equals(self.pa_geometry))

    def test_clips_to_sub_units_intersection(
        self, intersection_mock, model_from_fiona_mock
    ):
        intersection_mock.return_value = self.sub_units_intersection
        objects = _mock_dynamic_model(
            model_from_fiona_mock, aggregate_geometry=self.layer_geometry
        )
        scenario = self._sub_units_scenario()

        result = calculate_scenario_treatable_area(scenario, self.includes)

        intersection_mock.assert_called_once_with(
            planning_area=self.planning_area, datalayer=self.sub_units_layer
        )
        objects.filter.assert_any_call(geometry__bboverlaps=self.sub_units_intersection)
        objects.filter.assert_any_call(geometry__intersects=self.sub_units_intersection)
        self.assertEqual(result.geom_type, "MultiPolygon")
        self.assertTrue(result.equals(self.sub_units_intersection))

    def test_returns_none_when_sub_units_do_not_intersect(
        self, intersection_mock, model_from_fiona_mock
    ):
        intersection_mock.return_value = None
        scenario = self._sub_units_scenario()

        result = calculate_scenario_treatable_area(scenario, self.includes)

        self.assertIsNone(result)
        model_from_fiona_mock.assert_not_called()

    def test_uses_planning_area_when_sub_units_layer_is_missing(
        self, intersection_mock, model_from_fiona_mock
    ):
        objects = _mock_dynamic_model(
            model_from_fiona_mock, aggregate_geometry=self.layer_geometry
        )
        scenario = self._scenario(
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )

        result = calculate_scenario_treatable_area(scenario, self.includes)

        intersection_mock.assert_not_called()
        objects.filter.assert_any_call(geometry__bboverlaps=self.pa_geometry)
        self.assertTrue(result.equals(self.pa_geometry))

    def test_project_areas_child_ignores_sub_units(
        self, intersection_mock, model_from_fiona_mock
    ):
        objects = _mock_dynamic_model(
            model_from_fiona_mock, aggregate_geometry=self.layer_geometry
        )
        parent = self._scenario(type=ScenarioType.PROJECT_AREAS)
        scenario = self._sub_units_scenario(parent=parent)

        result = calculate_scenario_treatable_area(scenario, self.includes)

        intersection_mock.assert_not_called()
        objects.filter.assert_any_call(geometry__bboverlaps=self.pa_geometry)
        self.assertTrue(result.equals(self.pa_geometry))

    def test_skips_raster_includes(self, intersection_mock, model_from_fiona_mock):
        intersection_mock.return_value = self.sub_units_intersection
        raster = DataLayerFactory.create(type=DataLayerType.RASTER)
        scenario = self._sub_units_scenario()

        result = calculate_scenario_treatable_area(
            scenario, DataLayer.objects.filter(pk=raster.pk)
        )

        self.assertIsNone(result)
        model_from_fiona_mock.assert_not_called()

    def test_returns_none_when_layer_does_not_intersect(
        self, intersection_mock, model_from_fiona_mock
    ):
        intersection_mock.return_value = self.sub_units_intersection
        _mock_dynamic_model(model_from_fiona_mock, aggregate_geometry=None)
        scenario = self._sub_units_scenario()

        result = calculate_scenario_treatable_area(scenario, self.includes)

        self.assertIsNone(result)

    def test_returns_none_without_includes(
        self, intersection_mock, model_from_fiona_mock
    ):
        intersection_mock.return_value = self.sub_units_intersection
        scenario = self._sub_units_scenario()

        self.assertIsNone(calculate_scenario_treatable_area(scenario, None))


class ExportTreatableAreaToGeopackageTest(TestCase):
    def setUp(self):
        self.pa_geometry = MultiPolygon([_square(0, 0, 1, 1)], srid=4269)
        self.planning_area = PlanningAreaFactory.create(geometry=self.pa_geometry)
        self.included = DataLayerFactory.create(
            type=DataLayerType.VECTOR,
            name="Federal",
            info={
                "ownership": {
                    "schema": {
                        "geometry": "Polygon",
                        "properties": {"owner": "str:80"},
                    }
                }
            },
        )
        self.treatable_area = MultiPolygon([_square(0, 0, 0.5, 0.5)], srid=4269)
        self.scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            treatable_area=self.treatable_area,
            configuration={"included_areas_ids": [self.included.pk]},
        )
        self.output_path = Path("test_export_treatable_area.gpkg")
        self.addCleanup(self.output_path.unlink, missing_ok=True)

    @mock.patch("planning.services.model_from_fiona", autospec=True)
    def test_clips_features_to_treatable_area(self, model_from_fiona_mock):
        rows = [SimpleNamespace(geometry=_square(-1, -1, 2, 2), owner="USFS")]
        objects = _mock_dynamic_model(model_from_fiona_mock, rows=rows)

        export_treatable_area_to_geopackage(self.scenario, self.output_path)

        objects.filter.assert_any_call(geometry__bboverlaps=self.treatable_area)
        with fiona.open(self.output_path, layer="treatable_area") as src:
            features = list(src)
            self.assertEqual(
                to_string(src.crs), to_string(settings.CRS_GEOPACKAGE_EXPORT)
            )

        self.assertEqual(len(features), 1)
        properties = features[0]["properties"]
        self.assertEqual(properties["owner"], "USFS")
        self.assertEqual(properties["ownership"], "Federal")
        geometry = GEOSGeometry(json.dumps(dict(features[0]["geometry"])), srid=4326)
        self.assertEqual(geometry.geom_type, "MultiPolygon")
        self.assertAlmostEqual(geometry.area, 0.25, places=3)

    @mock.patch("planning.services.model_from_fiona", autospec=True)
    def test_skips_raster_includes(self, model_from_fiona_mock):
        self.included.type = DataLayerType.RASTER
        self.included.save(update_fields=["type"])

        export_treatable_area_to_geopackage(self.scenario, self.output_path)

        model_from_fiona_mock.assert_not_called()
        with fiona.open(self.output_path, layer="treatable_area") as src:
            self.assertEqual(len(src), 0)

    @mock.patch("planning.services.model_from_fiona", autospec=True)
    def test_skips_legacy_scenarios(self, model_from_fiona_mock):
        self.scenario.configuration = {}
        self.scenario.save(update_fields=["configuration"])

        with self.assertLogs("planning.services", level="WARNING"):
            export_treatable_area_to_geopackage(self.scenario, self.output_path)

        model_from_fiona_mock.assert_not_called()
        self.assertFalse(self.output_path.exists())
