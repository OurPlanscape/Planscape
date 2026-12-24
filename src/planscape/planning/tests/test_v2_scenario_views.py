import copy
import json
from unittest import mock

from datasets.models import (
    Category,
    DataLayer,
    DataLayerStatus,
    DataLayerType,
    GeometryType,
)
from datasets.tests.factories import DataLayerFactory, DatasetFactory, StyleFactory
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.conf import settings
from django.contrib.gis.geos import GEOSGeometry, MultiPolygon, Polygon
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from modules.base import compute_scenario_capabilities
from rest_framework import status
from rest_framework.test import APITestCase
from stands.models import Stand, StandSizeChoices

from planning.models import (
    GeoPackageStatus,
    Scenario,
    ScenarioCapability,
    ScenarioPlanningApproach,
    ScenarioResult,
    ScenarioResultStatus,
    ScenarioType,
    ScenarioVersion,
    TreatmentGoalGroup,
    TreatmentGoalUsageType,
    TreatmentGoalUsesDataLayer,
)
from planning.serializers import (
    ListScenarioSerializer,
    ScenarioV2Serializer,
    ScenarioV3Serializer,
)
from planning.services import clone_scenario, trigger_scenario_run
from planning.tests.factories import (
    PlanningAreaFactory,
    ProjectAreaFactory,
    ScenarioFactory,
    ScenarioResultFactory,
    TreatmentGoalFactory,
    TreatmentGoalUsesDataLayerFactory,
    UserFactory,
)


class CreateScenarioTest(APITestCase):
    def setUp(self):
        self.user = UserFactory()
        self.planning_area = PlanningAreaFactory(user=self.user)
        self.treatment_goal = TreatmentGoalFactory.create()
        self.configuration = {
            "question_id": self.treatment_goal.pk,
            "weights": [],
            "est_cost": 2000,
            "max_budget": None,
            "max_slope": None,
            "min_distance_from_road": None,
            "stand_size": "LARGE",
            "excluded_areas": [],
            "stand_thresholds": [],
            "global_thresholds": [],
            "scenario_priorities": ["prio1"],
            "scenario_output_fields": ["out1"],
            "max_treatment_area_ratio": 40000,
        }

    @mock.patch("planning.tasks.prepare_scenarios_for_forsys_and_run", autospec=True)
    def test_create_with_explicit_treatment_goal(self, task_mock):
        configuration = self.configuration.copy()
        configuration.pop("question_id")
        payload = {
            "name": "my dear scenario",
            "planning_area": self.planning_area.pk,
            "stand_size": "LARGE",
            "treatment_goal": self.treatment_goal.pk,
            "configuration": configuration,
        }
        self.client.force_authenticate(self.user)
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(
                reverse("api:planning:scenarios-list"),
                payload,
                format="json",
            )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIsNotNone(response.json().get("id"))
        self.assertEqual(task_mock.delay.call_count, 1)
        self.assertEqual(1, Scenario.objects.count())
        scenario = Scenario.objects.get()
        self.assertEqual(scenario.treatment_goal, self.treatment_goal)

    def test_create_with_invalid_treatment_goal(self):
        # treatment goal set on configuration
        payload = {
            "name": "my dear scenario",
            "planning_area": self.planning_area.pk,
            "stand_size": "LARGE",
            "treatment_goal": 123456789,
            "configuration": {
                "max_budget": 2000,
            },
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-list"),
            payload,
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        expected_error = {
            "detail": "Validation error.",
            "errors": {
                "treatment_goal": ['Invalid pk "123456789" - object does not exist.']
            },
        }
        self.assertEqual(response.json(), expected_error)

    def test_create_with_invalid_treatment_goal_on_configuration(self):
        # treatment goal set on configuration
        payload = {
            "name": "my dear scenario",
            "planning_area": self.planning_area.pk,
            "stand_size": "LARGE",
            "configuration": {
                "question_id": 123456789,
                "max_budget": 2000,
            },
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-list"),
            payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        expected_error = {
            "detail": "Validation error.",
            "errors": {"treatment_goal": ["This field is required."]},
        }
        self.assertEqual(response.json(), expected_error)

    def test_create_without_treatment_goal(self):
        # treatment goal set on configuration
        payload = {
            "name": "my dear scenario",
            "planning_area": self.planning_area.pk,
            "stand_size": "LARGE",
            "configuration": {
                "max_budget": 2000,
            },
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-list"),
            payload,
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        expected_error = {
            "detail": "Validation error.",
            "errors": {"treatment_goal": ["This field is required."]},
        }
        self.assertEqual(response.json(), expected_error)

    def test_create_without_max_budged_or_area(self):
        self.client.force_authenticate(self.user)
        data = {
            "planning_area": self.planning_area.pk,
            "name": "Hello Scenario!",
            "origin": "SYSTEM",
            "configuration": {},
        }
        response = self.client.post(
            reverse("api:planning:scenarios-list"), data, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_create_v2_serializer(self):
        excluded_areas = DataLayerFactory.create_batch(
            2, type=DataLayerType.VECTOR, geometry_type=GeometryType.POLYGON
        )
        excluded_areas = [excluded_areas[0].pk, excluded_areas[1].pk]
        # treatment goal set on configuration
        payload = {
            "name": "V2 scenario",
            "planning_area": self.planning_area.pk,
            "treatment_goal": self.treatment_goal.pk,
            "configuration": {
                "stand_size": "LARGE",
                "est_cost": 2000,
                "excluded_areas": excluded_areas,
            },
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-list"),
            payload,
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        response_data = response.json()
        self.assertIsNotNone(response_data.get("id"))
        self.assertEqual(1, Scenario.objects.count())
        scenario = Scenario.objects.get()
        self.assertEqual(scenario.planning_area, self.planning_area)
        self.assertEqual(scenario.configuration["excluded_areas_ids"], excluded_areas)
        self.assertEqual(
            response_data.get("configuration").get("excluded_areas"), excluded_areas
        )

    def test_create_v2_serializer__invalid_excluded_area(self):
        invalid_excluded_areas = DataLayerFactory.create_batch(
            2, type=DataLayerType.RASTER, geometry_type=GeometryType.RASTER
        )
        invalid_excluded_areas = [
            invalid_excluded_areas[0].pk,
            invalid_excluded_areas[1].pk,
        ]
        # treatment goal set on configuration
        payload = {
            "name": "V2 scenario",
            "planning_area": self.planning_area.pk,
            "treatment_goal": self.treatment_goal.pk,
            "configuration": {
                "stand_size": "LARGE",
                "est_cost": 2000,
                "excluded_areas": invalid_excluded_areas,
            },
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-list"),
            payload,
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class ListScenariosForPlanningAreaTest(APITestCase):
    def setUp(self):
        self.owner_user = UserFactory.create()
        self.owner_user2 = UserFactory.create(username="test_user2")
        self.collab_user = UserFactory.create(username="collab_user")
        self.viewer_user = UserFactory.create(username="viewer_user")
        self.unprivileged_user = UserFactory.create(username="guest")

        self.planning_area = PlanningAreaFactory.create(
            user=self.owner_user,
            name="test plan",
            collaborators=[self.collab_user],
            viewers=[self.viewer_user],
        )

        self.empty_planning_area = PlanningAreaFactory.create(
            user=self.owner_user,
            name="empty test plan",
        )

        self.planning_area2 = PlanningAreaFactory.create(
            user=self.owner_user2, name="test plan2"
        )

        self.configuration = {
            "weights": [],
            "targets": {
                "estimated_cost": 2000,
                "max_area": 40000,
            },
            "stand_size": "LARGE",
            "excluded_areas": [],
            "stand_thresholds": [],
            "global_thresholds": [],
            "scenario_priorities": ["prio1"],
            "scenario_output_fields": ["out1"],
        }
        self.scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            name="test scenario",
            configuration=self.configuration,
            user=self.owner_user,
        )
        self.scenario_res = ScenarioResultFactory(scenario=self.scenario)
        self.scenario2 = ScenarioFactory.create(
            planning_area=self.planning_area,
            name="test scenario2",
            configuration=self.configuration,
            user=self.owner_user,
        )
        _project_areas = ProjectAreaFactory.create_batch(
            size=10, scenario=self.scenario
        )
        self.scenario_res = ScenarioResultFactory(scenario=self.scenario2)
        self.scenario3 = ScenarioFactory.create(
            planning_area=self.planning_area,
            name="test scenario3",
            configuration=self.configuration,
            user=self.owner_user,
        )
        self.scenario_res = ScenarioResultFactory(scenario=self.scenario3)

        self.owner_user2scenario = ScenarioFactory.create(
            planning_area=self.planning_area2,
            name="test user2scenario",
            user=self.owner_user2,
        )
        self.scenario_res = ScenarioResultFactory(scenario=self.owner_user2scenario)

        self.assertEqual(Scenario.objects.count(), 4)
        self.assertEqual(ScenarioResult.objects.count(), 4)

    def test_retrieve_scenario_shared_plan(self):
        self.client.force_authenticate(self.viewer_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            ),
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(data.get("id"), self.scenario.id)

    def test_list_scenario(self):
        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-list",
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        scenarios = response.json()
        self.assertEqual(len(scenarios), 3)
        self.assertIsNotNone(scenarios[0]["created_at"])
        self.assertIsNotNone(scenarios[0]["updated_at"])

    def test_toggle_scenario_status(self):
        self.client.force_authenticate(self.owner_user)
        response = self.client.post(
            reverse(
                "api:planning:scenarios-toggle-status",
                kwargs={
                    "pk": self.scenario.pk,
                },
            ),
            content_type="application/json",
        )
        scenario = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(scenario.get("status"), "ARCHIVED")

        # toggle back!
        response = self.client.post(
            reverse(
                "api:planning:scenarios-toggle-status",
                kwargs={
                    "pk": self.scenario.pk,
                },
            ),
            content_type="application/json",
        )
        scenario = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(scenario.get("status"), "ACTIVE")

    def test_list_scenario_not_logged_in(self):
        response = self.client.get(
            reverse(
                "api:planning:scenarios-list",
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 401)
        self.assertJSONEqual(
            response.content,
            {"detail": "Authentication credentials were not provided."},
        )

    def test_list_scenario_wrong_user(self):
        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-list",
            ),
            content_type="application/json",
        )
        # changed because this is filtered
        self.assertEqual(response.status_code, 200)
        data = response.json()
        ids = [record.get("id") for record in data]
        self.assertNotIn(self.owner_user2scenario.pk, ids)

    def test_list_scenario_collab_user(self):
        self.client.force_authenticate(self.collab_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-list",
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        scenarios = response.json()
        self.assertEqual(len(scenarios), 3)
        self.assertIsNotNone(scenarios[0]["created_at"])
        self.assertIsNotNone(scenarios[0]["updated_at"])

    def test_list_scenario_viewer_user(self):
        self.client.force_authenticate(self.viewer_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-list",
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        scenarios = response.json()
        self.assertEqual(len(scenarios), 3)
        self.assertIsNotNone(scenarios[0]["created_at"])
        self.assertIsNotNone(scenarios[0]["updated_at"])

    def test_list_scenario_unprivileged_user_returns_zero_results(self):
        self.client.force_authenticate(self.unprivileged_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-list",
            ),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data), 0)

    def test_sort_scenario_by_reverse_acres(self):
        for acres in range(100, 105):
            budget_conf = copy.copy(self.configuration)
            budget_conf["targets"] = {
                "max_area": acres,
            }
            ScenarioFactory.create(
                planning_area=self.planning_area,
                name=f"scenario {acres}",
                configuration=budget_conf,
                user=self.owner_user,
            )
        self.client.force_authenticate(self.owner_user)

        query_params = {"ordering": "-acres"}
        response = self.client.get(
            reverse(
                "api:planning:scenarios-list",
            ),
            query_params,
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        response_data = response.json()
        expected_acres_order = [40000, 40000, 40000, 104, 103, 102, 101, 100]
        budget_results = [s["max_treatment_area"] for s in response_data]
        self.assertEqual(budget_results, expected_acres_order)

    def test_sort_scenario_by_reverse_acres_v3(self):
        for acres in range(100, 105):
            v3_config = {
                "targets": {
                    "max_area": acres,
                    "estimated_cost": 2000,
                },
                "stand_size": "LARGE",
            }
            ScenarioFactory.create(
                planning_area=self.planning_area,
                name=f"v3_scenario_{acres}",
                configuration=v3_config,
                user=self.owner_user,
            )

        self.client.force_authenticate(self.owner_user)
        query_params = {"ordering": "-acres"}
        response = self.client.get(
            reverse("api:planning:scenarios-list"),
            query_params,
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        response_data = response.json()

        budget_results = [s["max_treatment_area"] for s in response_data]
        expected_acres_order = [40000, 40000, 40000, 104, 103, 102, 101, 100]
        self.assertEqual(budget_results, expected_acres_order)

    def test_sort_scenario_by_multiple_fields(self):
        for a in range(1, 4):
            for n in ["aaaa", "bbbb", "cccc"]:
                v3_conf = copy.deepcopy(self.configuration)
                v3_conf["targets"] = {
                    "max_area": a,
                }
                ScenarioFactory.create(
                    planning_area=self.planning_area,
                    name=f"{n} scenario,a{a}",
                    configuration=v3_conf,
                    user=self.owner_user,
                )
        self.client.force_authenticate(self.owner_user)

        # sort by rev budget, then acres, then name
        query_params = {"ordering": "acres,-name"}
        response = self.client.get(
            reverse(
                "api:planning:scenarios-list",
            ),
            query_params,
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        response_data = response.json()

        expected_names = [
            "cccc scenario,a1",
            "bbbb scenario,a1",
            "aaaa scenario,a1",
            "cccc scenario,a2",
            "bbbb scenario,a2",
            "aaaa scenario,a2",
            "cccc scenario,a3",
            "bbbb scenario,a3",
            "aaaa scenario,a3",
            # these initial records have None for acres
            "test scenario3",
            "test scenario2",
            "test scenario",
        ]
        name_results = [s["name"] for s in response_data]
        self.assertEqual(expected_names, name_results)

    def test_filter_by_planning_area_returns_filtered_records(self):
        planning_area = PlanningAreaFactory.create()
        planning_area2 = PlanningAreaFactory.create(user=planning_area.user)
        s1 = ScenarioFactory.create(planning_area=planning_area)
        s2 = ScenarioFactory.create(planning_area=planning_area)
        s3 = ScenarioFactory.create(planning_area=planning_area2)
        s4 = ScenarioFactory.create(planning_area=planning_area2)
        self.client.force_authenticate(planning_area.user)

        query_params = {"planning_area": planning_area.pk}
        response = self.client.get(
            reverse("api:planning:scenarios-list"),
            query_params,
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(len(data), 2)
        names = [r.get("name") for r in data]
        self.assertIn(s1.name, names)
        self.assertIn(s2.name, names)
        self.assertNotIn(s3.name, names)
        self.assertNotIn(s4.name, names)

    def test_scenario_version(self):
        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            ),
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(data.get("version"), ScenarioVersion.V3)

        configuration = self.scenario.configuration.copy()
        configuration.pop("targets")
        self.scenario.configuration = configuration
        self.scenario.save()

        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            ),
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(data.get("version"), ScenarioVersion.V2)

        configuration["targets"] = [
            {
                "max_area": 5000.0,
                "max_project_count": 5,
                "estimated_cost": 100.0,
            }
        ]
        self.scenario.configuration = configuration
        self.scenario.save()

        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={"pk": self.scenario.pk},
            ),
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(data.get("version"), ScenarioVersion.V3)

    def test_list_scenario_excludes_child_scenarios(self):
        child = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            parent=self.scenario,
        )
        ScenarioResultFactory(scenario=child)

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse("api:planning:scenarios-list"),
            content_type="application/json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = [item["id"] for item in response.json()]
        self.assertIn(self.scenario.pk, ids)
        self.assertNotIn(child.pk, ids)

    def test_children_endpoint_returns_only_children_for_parent(self):
        parent = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            type=ScenarioType.PROJECT_AREAS,
        )
        child = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            parent=parent,
        )

        other_parent = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            type=ScenarioType.PROJECT_AREAS,
        )
        other_child = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            parent=other_parent,
        )

        ScenarioResultFactory(scenario=parent)
        ScenarioResultFactory(scenario=child)
        ScenarioResultFactory(scenario=other_parent)
        ScenarioResultFactory(scenario=other_child)

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse("api:planning:scenarios-children", args=[parent.pk]),
            content_type="application/json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = [item["id"] for item in response.json()]
        self.assertIn(child.pk, ids)
        self.assertNotIn(other_child.pk, ids)
        self.assertNotIn(parent.pk, ids)
        self.assertNotIn(other_parent.pk, ids)

    def test_children_endpoint_supports_ordering(self):
        parent = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            type=ScenarioType.PROJECT_AREAS,
        )

        child_b = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            parent=parent,
            name="B child",
        )
        child_a = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            parent=parent,
            name="A child",
        )

        ScenarioResultFactory(scenario=parent)
        ScenarioResultFactory(scenario=child_a)
        ScenarioResultFactory(scenario=child_b)

        self.client.force_authenticate(self.owner_user)

        url = reverse(
            "api:planning:scenarios-children",
            args=[parent.pk],
        )

        response = self.client.get(
            url,
            {"ordering": "name"},
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [scenario["name"] for scenario in response.json()],
            ["A child", "B child"],
        )


def usage_type_names(data):
    """Flattens embedded usage_types datalayers to their names for comparison."""
    return [
        {**usage, "datalayer": usage["datalayer"]["name"]}
        for usage in data.get("usage_types")
    ]


class ScenarioDetailTest(APITestCase):
    def setUp(self):
        self.owner_user = UserFactory.create()
        self.planning_area = PlanningAreaFactory.create(user=self.owner_user)
        self.treatment_goal = TreatmentGoalFactory.create()
        self.configuration = {
            "question_id": self.treatment_goal.pk,
            "weights": [],
            "est_cost": 2000,
            "max_budget": None,
            "max_slope": None,
            "min_distance_from_road": None,
            "stand_size": "LARGE",
            "excluded_areas": [],
            "stand_thresholds": [],
            "global_thresholds": [],
            "scenario_priorities": ["prio1"],
            "scenario_output_fields": ["out1"],
            "max_treatment_area_ratio": 40000,
        }
        self.scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            name="test scenario",
            configuration=self.configuration,
            user=self.owner_user,
        )

    @mock.patch(
        "planning.models.create_download_url",
        return_value="http://example.com/download",
    )
    def test_detail_scenario_v2_with_geopackage_url(self, mock_create_download_url):
        self.scenario.geopackage_url = "gs://bucket/path/to/geopackage.gpkg"
        self.scenario.save()

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            ),
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(data.get("geopackage_url"), "http://example.com/download")

    def test_detail_scenario_v2_without_geopackage_url(self):
        self.scenario.geopackage_url = None
        self.scenario.save()

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            ),
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertIsNone(data.get("geopackage_url"))

    def test_detail_scenario_v2_no_usage_types(self):
        self.scenario.save()
        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            ),
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(data.get("usage_types"), [])

    def test_detail_scenario_v2_with_usage_types(self):
        self.scenario.treatment_goal = TreatmentGoalFactory.create(with_datalayers=True)
        self.scenario.save()
        expected_ids = set(
            self.scenario.treatment_goal.datalayer_usages.values_list(
                "datalayer_id", flat=True
            )
        )

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            ),
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(data.get("usage_types")), 3)
        for entry in data.get("usage_types"):
            self.assertIn("usage_type", entry)
            self.assertIsInstance(entry["datalayer"], dict)
            self.assertIn("name", entry["datalayer"])
            self.assertIn("styles", entry["datalayer"])
            for field in ("url", "public_url", "map_url"):
                self.assertNotIn(field, entry["datalayer"])
            self.assertIsInstance(entry["datalayer"]["dataset"], dict)
            self.assertEqual(
                set(entry["datalayer"]["dataset"].keys()),
                {"id", "organization", "name", "description"},
            )
        self.assertEqual(
            {entry["datalayer"]["id"] for entry in data.get("usage_types")},
            expected_ids,
        )

    def test_detail_scenario_v3_custom_usage_types(self):
        priority = DataLayerFactory(name="Priority Layer")
        cobenefit = DataLayerFactory(name="Cobenefit Layer")
        v3_config = {
            "targets": {
                "max_area": 5000.0,
                "max_project_count": 5,
                "estimated_cost": 100.0,
            },
            "priorities": [{"datalayer": priority.id, "weight": 1}],
            "cobenefits": [cobenefit.pk],
        }
        scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            configuration=v3_config,
            type=ScenarioType.CUSTOM,
            treatment_goal=None,
        )

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse("api:planning:scenarios-detail", args=[scenario.pk]),
            format="json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            usage_type_names(data),
            [
                {
                    "usage_type": "PRIORITY",
                    "datalayer": "Priority Layer",
                    "weight": 1,
                },
                {"usage_type": "SECONDARY_METRIC", "datalayer": "Cobenefit Layer"},
            ],
        )
        usage_types = data.get("usage_types")
        self.assertEqual(
            [entry["datalayer"]["id"] for entry in usage_types],
            [priority.pk, cobenefit.pk],
        )
        for entry in usage_types:
            self.assertIsInstance(entry["datalayer"]["dataset"], dict)
            self.assertIn("styles", entry["datalayer"])

    def test_detail_scenario_v3_custom_usage_types_with_weight(self):
        priority = DataLayerFactory(name="Priority Layer")
        cobenefit = DataLayerFactory(name="Cobenefit Layer")
        v3_config = {
            "targets": {
                "max_area": 5000.0,
                "max_project_count": 5,
                "estimated_cost": 100.0,
            },
            "priorities": [{"datalayer": priority.pk, "weight": 1}],
            "cobenefits": [cobenefit.pk],
        }
        scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            configuration=v3_config,
            type=ScenarioType.CUSTOM,
            treatment_goal=None,
        )

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse("api:planning:scenarios-detail", args=[scenario.pk]),
            format="json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            usage_type_names(data),
            [
                {
                    "usage_type": "PRIORITY",
                    "datalayer": "Priority Layer",
                    "weight": 1,
                },
                {"usage_type": "SECONDARY_METRIC", "datalayer": "Cobenefit Layer"},
            ],
        )

    def test_detail_scenario_v3_custom_usage_types_priorities_only(self):
        priority = DataLayerFactory(name="Priority Layer")
        cobenefit = DataLayerFactory(name="Cobenefit Layer")
        v3_config = {
            "targets": {
                "max_area": 5000.0,
                "max_project_count": 5,
                "estimated_cost": 100.0,
            },
            "priorities": [{"datalayer": priority.pk, "weight": 1}],
            "cobenefits": [cobenefit.pk],
        }
        scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            configuration=v3_config,
            type=ScenarioType.CUSTOM,
            treatment_goal=None,
        )

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse("api:planning:scenarios-detail", args=[scenario.pk]),
            format="json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            usage_type_names(data),
            [
                {
                    "usage_type": "PRIORITY",
                    "datalayer": "Priority Layer",
                    "weight": 1,
                },
                {"usage_type": "SECONDARY_METRIC", "datalayer": "Cobenefit Layer"},
            ],
        )

    def test_detail_scenario_v3_custom_usage_types_multiple_weighted_priorities(self):
        priority_a = DataLayerFactory(name="Priority A")
        priority_b = DataLayerFactory(name="Priority B")
        cobenefit = DataLayerFactory(name="Cobenefit Layer")
        v3_config = {
            "targets": {
                "max_area": 5000.0,
                "max_project_count": 5,
                "estimated_cost": 100.0,
            },
            "priorities": [
                {"datalayer": priority_a.pk, "weight": 3},
                {"datalayer": priority_b.pk, "weight": 2},
            ],
            "cobenefits": [cobenefit.pk],
        }
        scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            configuration=v3_config,
            type=ScenarioType.CUSTOM,
            treatment_goal=None,
        )

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse("api:planning:scenarios-detail", args=[scenario.pk]),
            format="json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            usage_type_names(data),
            [
                {"usage_type": "PRIORITY", "datalayer": "Priority A", "weight": 3},
                {"usage_type": "PRIORITY", "datalayer": "Priority B", "weight": 2},
                {"usage_type": "SECONDARY_METRIC", "datalayer": "Cobenefit Layer"},
            ],
        )

    def test_detail_scenario_v2_scenario_result(self):
        ScenarioResultFactory(scenario=self.scenario)
        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            ),
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertNotIn(
            "text_geometry",
            data["scenario_result"]["result"]["features"][0]["properties"].keys(),
        )

    def test_detail_scenario_scenario_result_prioritize_sub_units(self):
        scenario_result = ScenarioResultFactory(
            scenario=self.scenario, with_multiple_features=20
        )

        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.save()

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            ),
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(data["scenario_result"]["result"]["features"]), 10)
        self.assertEqual(len(scenario_result.result["features"]), 20)

    def test_detail_scenario_scenario_result_prioritize_sub_units__query_params(self):
        scenario_result = ScenarioResultFactory(
            scenario=self.scenario, with_multiple_features=20
        )

        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.save()

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            )
            + "?number_of_features=13",
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(data["scenario_result"]["result"]["features"]), 13)
        self.assertEqual(len(scenario_result.result["features"]), 20)

    def test_detail_scenario_scenario_result_prioritize_sub_units__query_params_all(
        self,
    ):
        scenario_result = ScenarioResultFactory(
            scenario=self.scenario, with_multiple_features=20
        )
        self.scenario.planning_approach = ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        self.scenario.save()

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            )
            + "?number_of_features=all",
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(data["scenario_result"]["result"]["features"]), 20)
        self.assertEqual(len(scenario_result.result["features"]), 20)

    def test_detail_scenario_scenario_result__query_params(self):
        scenario_result = ScenarioResultFactory(
            scenario=self.scenario, with_multiple_features=20
        )

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            )
            + "?number_of_features=13",
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(data["scenario_result"]["result"]["features"]), 13)
        self.assertEqual(len(scenario_result.result["features"]), 20)

    def test_detail_scenario_scenario_result__query_params_all(self):
        scenario_result = ScenarioResultFactory(
            scenario=self.scenario, with_multiple_features=20
        )

        self.client.force_authenticate(self.owner_user)
        response = self.client.get(
            reverse(
                "api:planning:scenarios-detail",
                kwargs={
                    "pk": self.scenario.pk,
                },
            )
            + "?number_of_features=all",
            content_type="application/json",
        )
        data = response.json()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(data["scenario_result"]["result"]["features"]), 20)
        self.assertEqual(len(scenario_result.result["features"]), 20)

    def test_retrieve_scenario_versions_v2_and_v3(self):
        self.client.force_authenticate(self.owner_user)

        v2_scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            configuration={"max_budget": 5000, "stand_size": "LARGE"},
        )
        resp_v2 = self.client.get(
            reverse("api:planning:scenarios-detail", args=[v2_scenario.pk]),
            format="json",
        )
        self.assertEqual(resp_v2.status_code, 200)
        self.assertEqual(resp_v2.data.get("version"), ScenarioVersion.V2)
        config = resp_v2.data.get("configuration", {})
        self.assertIn("max_budget", config)
        self.assertNotIn("targets", config)

        v3_scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.owner_user,
            configuration={
                "targets": {
                    "max_area": 5000.0,
                    "max_project_count": 5,
                    "estimated_cost": 100.0,
                },
                "stand_size": "SMALL",
            },
        )
        resp_v3 = self.client.get(
            reverse("api:planning:scenarios-detail", args=[v3_scenario.pk]),
            format="json",
        )
        self.assertEqual(resp_v3.status_code, 200)
        self.assertEqual(resp_v3.data.get("version"), ScenarioVersion.V3)
        config = resp_v3.data.get("configuration", {})
        self.assertIn("targets", config)
        targets = config["targets"]
        self.assertEqual(targets["max_area"], 5000.0)
        self.assertEqual(targets["estimated_cost"], 100.0)


class UpdateScenarioTest(APITestCase):
    def setUp(self):
        self.creator = UserFactory()
        self.owner = UserFactory()
        self.collaborator = UserFactory()
        self.viewer = UserFactory()
        self.not_invited = UserFactory()

        self.planning_area = PlanningAreaFactory(
            user=self.creator,
            owners=[self.creator, self.owner],
            collaborators=[self.collaborator],
            viewers=[self.viewer],
        )

        self.scenario = ScenarioFactory(
            user=self.creator,
            planning_area=self.planning_area,
            name="some patchable scenario",
        )

        self.url = reverse("api:planning:scenarios-detail", args=[self.scenario.pk])
        self.payload = {"name": "renamed scenario"}

    def test_creator_can_update_scenario_name(self):
        self.client.force_authenticate(self.creator)
        response = self.client.patch(self.url, self.payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.scenario.refresh_from_db()
        body = response.json()
        self.assertEqual(body.get("name"), self.scenario.name)
        self.assertEqual(self.scenario.name, "renamed scenario")
        self.assertEqual(self.scenario.user, self.creator)

    def test_owner_can_update_scenario_name(self):
        self.client.force_authenticate(self.owner)
        response = self.client.patch(self.url, self.payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.scenario.refresh_from_db()
        body = response.json()
        self.assertEqual(body.get("name"), self.scenario.name)
        self.assertEqual(self.scenario.name, "renamed scenario")
        self.assertEqual(self.scenario.user, self.creator)

    def test_collaborator_cannot_update_scenario_name(self):
        self.client.force_authenticate(self.collaborator)
        response = self.client.patch(self.url, self.payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        self.scenario.refresh_from_db()
        self.assertEqual(self.scenario.name, "some patchable scenario")
        self.assertEqual(self.scenario.user, self.creator)

    def test_collaborator_can_update_its_own_scenario_name(self):
        self.client.force_authenticate(self.collaborator)
        scenario = ScenarioFactory(
            user=self.collaborator,
            planning_area=self.planning_area,
            name="collaborator's scenario",
        )
        url = reverse("api:planning:scenarios-detail", args=[scenario.pk])
        response = self.client.patch(url, self.payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        scenario.refresh_from_db()
        body = response.json()
        self.assertEqual(body.get("name"), scenario.name)
        self.assertEqual(scenario.name, "renamed scenario")
        self.assertEqual(scenario.user, self.collaborator)

    def test_viewer_cannot_update_scenario_name(self):
        self.client.force_authenticate(self.viewer)
        response = self.client.patch(self.url, self.payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

        self.scenario.refresh_from_db()
        self.assertEqual(self.scenario.name, "some patchable scenario")
        self.assertEqual(self.scenario.user, self.creator)

    def test_not_invited_cannot_update_scenario_name(self):
        self.client.force_authenticate(self.not_invited)
        response = self.client.patch(self.url, self.payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

        self.scenario.refresh_from_db()
        self.assertEqual(self.scenario.name, "some patchable scenario")
        self.assertEqual(self.scenario.user, self.creator)


# This should test exclusively the 'V3' configuration
class PatchScenarioConfigurationTest(APITestCase):
    def setUp(self):
        self.user = UserFactory()
        self.other_user = UserFactory()

        self.planning_area = PlanningAreaFactory(user=self.user, with_stands=True)
        self.treatment_goal = TreatmentGoalFactory()

        self.scenario = ScenarioFactory(
            user=self.user,
            planning_area=self.planning_area,
            name="some patchable scenario",
        )

        self.url = reverse(
            "api:planning:scenarios-patch-draft", args=[self.scenario.pk]
        )

    def test_patch_scenario_configuration_success(self):
        payload = {
            "configuration": {
                "targets": {
                    "estimated_cost": 12345,
                    "max_area": 11111,
                    "max_project_count": 10,
                },
                "stand_size": "SMALL",
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        config = response.data.get("configuration", {})

        self.assertEqual(config.get("stand_size"), "SMALL")
        self.assertEqual(config.get("targets").get("estimated_cost"), 12345)

    def test_patch_scenario_configuration_accepts_dne_and_btw_constraints(self):
        dne_datalayer = DataLayerFactory(
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        btw_datalayer = DataLayerFactory(
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        payload = {
            "configuration": {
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
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        config = response.data.get("configuration", {})
        self.assertEqual(
            config["constraints"],
            [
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
        )

    def test_patch_scenario_configuration_accepts_in_and_nin_constraints(self):
        in_datalayer = DataLayerFactory(
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        nin_datalayer = DataLayerFactory(
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        payload = {
            "configuration": {
                "constraints": [
                    {
                        "datalayer": in_datalayer.pk,
                        "operator": "in",
                        "value": "1, 2,abc",
                    },
                    {
                        "datalayer": nin_datalayer.pk,
                        "operator": "nin",
                        "value": "-1.5,forest_type",
                    },
                ],
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        config = response.data.get("configuration", {})
        self.assertEqual(
            config["constraints"],
            [
                {
                    "datalayer": in_datalayer.pk,
                    "operator": "in",
                    "value": "1,2,abc",
                },
                {
                    "datalayer": nin_datalayer.pk,
                    "operator": "nin",
                    "value": "-1.5,forest_type",
                },
            ],
        )

    def test_patch_scenario_configuration_rejects_invalid_constraint_values(self):
        datalayer = DataLayerFactory(
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        invalid_constraints = [
            {"operator": "in", "value": "1,,2"},
            {"operator": "in", "value": 'a"b'},
            {"operator": "nin", "value": "a)"},
            {"operator": "nin", "value": "1,2 3"},
            {"operator": "eq", "value": "1,2"},
            {"operator": "eq", "value": "abc"},
            {"operator": "btw", "value": "1,abc"},
        ]

        self.client.force_authenticate(self.user)
        for constraint in invalid_constraints:
            with self.subTest(constraint=constraint):
                payload = {
                    "configuration": {
                        "constraints": [{"datalayer": datalayer.pk, **constraint}]
                    }
                }
                response = self.client.patch(self.url, payload, format="json")

                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                error_data = response.json()["errors"]["configuration"]["constraints"]
                self.assertIn("value", error_data["0"])

    # Test sequential patches, ensure we retain values as expected
    @mock.patch(
        "planning.serializers.calculate_scenario_treatable_area",
        return_value=MultiPolygon(Polygon(((1, 1), (1, 2), (2, 2), (1, 1)))),
    )
    def test_patch_scenario_incremental_updates(self, treatable_area_mock):
        # create valid excluded_areas and included_areas with real PKs
        excluded_layers = DataLayerFactory.create_batch(
            3,
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        included_layers = DataLayerFactory.create_batch(
            2,
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        excluded_ids = [layer.pk for layer in excluded_layers]
        included_ids = [layer.pk for layer in included_layers]

        # initial patch - baseline configuration
        payload = {
            "min_distance_from_road": 100,
            "max_project_count": 5,
            "configuration": {
                "targets": {
                    "estimated_cost": 12345,
                    "max_area": 11111,
                    "max_project_count": 10,
                },
            },
        }
        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        config = response.data.get("configuration", {})
        targets = config.get("targets", {})
        self.assertEqual(targets.get("estimated_cost"), 12345)
        self.assertEqual(targets.get("max_area"), 11111)
        self.assertNotIn(
            "stand_size", config, "The 'stand_size' key should not have a default."
        )

        # second patch - modify stand_size + add excluded_areas
        payload2 = {
            "configuration": {
                "stand_size": "MEDIUM",
                "targets": {"estimated_cost": 22222, "max_area": 11111},
                "excluded_areas": excluded_ids,
            }
        }

        response2 = self.client.patch(self.url, payload2, format="json")
        self.assertEqual(response2.status_code, status.HTTP_200_OK)

        config2 = response2.data.get("configuration", {})
        targets2 = config2.get("targets")
        self.assertEqual(targets2.get("estimated_cost"), 22222)
        self.assertCountEqual(config2.get("excluded_areas"), excluded_ids)
        self.assertEqual(config2.get("stand_size"), "MEDIUM")

        # third patch - clear excluded_areas
        payload3 = {"configuration": {"excluded_areas": []}}
        response3 = self.client.patch(self.url, payload3, format="json")
        self.assertEqual(response3.status_code, status.HTTP_200_OK)

        config3 = response3.data.get("configuration", {})
        self.assertEqual(config3.get("excluded_areas"), [])
        self.assertEqual(config3.get("stand_size"), "MEDIUM")

        # fourth patch - invalid stand_size value
        payload4 = {"configuration": {"stand_size": "INVALID VALUE"}}
        response4 = self.client.patch(self.url, payload4, format="json")
        self.assertEqual(response4.status_code, status.HTTP_400_BAD_REQUEST)
        expected_error = {
            "detail": "Validation error.",
            "errors": {
                "configuration": {
                    "stand_size": ['"INVALID VALUE" is not a valid choice.']
                }
            },
        }
        self.assertEqual(response4.json(), expected_error)
        # fifth patch - add included_areas and constraints
        constraint_layer = DataLayerFactory(
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        constraint = {
            "datalayer": constraint_layer.pk,
            "operator": "lt",
            "value": "50",
        }
        payload5 = {
            "configuration": {
                "stand_size": "LARGE",
                "included_areas": included_ids,
                "constraints": [constraint],
            }
        }

        response5 = self.client.patch(self.url, payload5, format="json")
        self.assertEqual(response5.status_code, status.HTTP_200_OK)

        config5 = response5.data.get("configuration", {})
        self.assertCountEqual(config5.get("included_areas"), included_ids)
        self.assertEqual(len(config5.get("constraints", [])), 1)
        self.assertEqual(config5["constraints"][0]["operator"], "lt")

        # sixth patch - invalid constraint operator
        payload6 = {
            "configuration": {
                "constraints": [
                    {"datalayer": constraint_layer.pk, "operator": "bad", "value": "10"}
                ]
            }
        }

        response6 = self.client.patch(self.url, payload6, format="json")
        self.assertEqual(response6.status_code, status.HTTP_400_BAD_REQUEST)

        error_data = response6.json()["errors"]["configuration"]["constraints"]
        self.assertIn("0", error_data)
        self.assertIn("operator", error_data["0"])
        self.assertIn("is not a valid choice", error_data["0"]["operator"][0])

        # seventh patch - update seed + nested targets override
        payload7 = {
            "configuration": {
                "seed": 999,
                "targets": {
                    "estimated_cost": 33333,
                    "max_area": 22222,
                    "max_project_count": 7,
                },
            }
        }

        response7 = self.client.patch(self.url, payload7, format="json")
        self.assertEqual(response7.status_code, status.HTTP_200_OK)

        config7 = response7.data.get("configuration", {})
        self.assertEqual(config7.get("seed"), 999)
        self.assertEqual(config7["targets"]["estimated_cost"], 33333)
        self.assertEqual(config7["targets"]["max_project_count"], 7)

        # eighth patch - change treatment_goal along with config
        new_goal = TreatmentGoalFactory()
        payload8 = {
            "treatment_goal": new_goal.pk,
            "configuration": {"stand_size": "SMALL"},
        }

        response8 = self.client.patch(self.url, payload8, format="json")
        self.assertEqual(response8.status_code, status.HTTP_200_OK)

        config8 = response8.data.get("configuration", {})
        self.assertEqual(config8.get("stand_size"), "SMALL")
        self.assertEqual(response8.data["treatment_goal"]["id"], new_goal.pk)
        self.assertEqual(response8.data["treatment_goal"]["name"], new_goal.name)
        self.assertEqual(
            response8.data["treatment_goal"]["category"],
            new_goal.category.name,
        )

    @mock.patch(
        "planning.serializers.calculate_scenario_treatable_area",
        return_value=MultiPolygon(Polygon(((1, 1), (1, 2), (2, 2), (1, 1)))),
    )
    def test_patch_scenario_with_includes_calculates_treatable_area(
        self, calculate_scenario_treatable_area_mock
    ):
        included_layers = DataLayerFactory.create_batch(
            2,
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        included_ids = [layer.pk for layer in included_layers]

        payload = {
            "configuration": {
                "included_areas": included_ids,
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        config = response.data.get("configuration", {})
        self.assertCountEqual(config.get("included_areas"), included_ids)
        self.scenario.refresh_from_db()

        self.assertIsNotNone(self.scenario.treatable_area)
        calculate_scenario_treatable_area_mock.assert_called()

    @mock.patch(
        "planning.serializers.calculate_scenario_treatable_area",
        return_value=MultiPolygon(Polygon(((1, 1), (1, 2), (2, 2), (1, 1)))),
    )
    def test_patch_scenario_with_includes_invalid_datalayer_ids(
        self, calculate_scenario_treatable_area_mock
    ):
        included_layers = DataLayerFactory.create_batch(
            2,
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        included_ids = [layer.pk + 100 for layer in included_layers]

        payload = {
            "configuration": {
                "included_areas": included_ids,
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.scenario.refresh_from_db()
        self.assertIsNone(self.scenario.treatable_area)
        self.assertEqual(calculate_scenario_treatable_area_mock.call_count, 0)

    @mock.patch(
        "planning.serializers.calculate_scenario_treatable_area",
        return_value=MultiPolygon(Polygon(((1, 1), (1, 2), (2, 2), (1, 1)))),
    )
    def test_patch_scenario_with_includes_empty_list(
        self, calculate_scenario_treatable_area_mock
    ):
        payload = {
            "configuration": {
                "included_areas": [],
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.assertIn(
            b'{"configuration":{"included_areas":["Cannot set an empty list of included_areas."]}}',
            response.content,
        )

        self.scenario.refresh_from_db()
        self.assertIsNone(self.scenario.treatable_area)
        self.assertEqual(calculate_scenario_treatable_area_mock.call_count, 0)

    @mock.patch(
        "planning.serializers.calculate_scenario_treatable_area", return_value=None
    )
    def test_patch_scenario_with_includes_no_area(
        self, calculate_scenario_treatable_area_mock
    ):
        included_layers = DataLayerFactory.create_batch(
            2,
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        included_ids = [layer.pk for layer in included_layers]

        payload = {
            "configuration": {
                "included_areas": included_ids,
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.assertEqual(
            response.json()["errors"]["configuration"]["global"][0],
            "There are no stands with the selected ownership in your planning area.  "
            "Please 'View' ownership options to see what area is available in your planning area.",
        )

        self.scenario.refresh_from_db()
        self.assertIsNone(self.scenario.treatable_area)
        calculate_scenario_treatable_area_mock.assert_called()

    @mock.patch("planning.serializers.calculate_scenario_treatable_area")
    def test_patch_scenario_treatable_area_uses_pending_approach_and_sub_units(
        self, calculate_scenario_treatable_area_mock
    ):
        seen = []

        def capture(scenario, includes):
            seen.append(
                (
                    scenario.planning_approach,
                    getattr(scenario.sub_unit_datalayer, "pk", None),
                )
            )
            return MultiPolygon(Polygon(((1, 1), (1, 2), (2, 2), (1, 1))))

        calculate_scenario_treatable_area_mock.side_effect = capture
        old_sub_units_layer = DataLayerFactory.create(
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
            status=DataLayerStatus.READY,
        )
        new_sub_units_layer = DataLayerFactory.create(
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
            status=DataLayerStatus.READY,
        )
        self.scenario.planning_approach = (
            ScenarioPlanningApproach.OPTIMIZE_PROJECT_AREAS
        )
        self.scenario.configuration = {"sub_units_layer": old_sub_units_layer.pk}
        self.scenario.save(update_fields=["planning_approach", "configuration"])
        # Warm the cached property with the old layer.
        self.assertEqual(self.scenario.sub_unit_datalayer, old_sub_units_layer)
        included_layer = DataLayerFactory.create(
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )

        payload = {
            "planning_approach": ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
            "configuration": {
                "included_areas": [included_layer.pk],
                "sub_units_layer": new_sub_units_layer.pk,
            },
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.content)

        # Called once while validating and once while saving; both must see
        # the approach and sub-units layer sent in this request.
        self.assertEqual(len(seen), 2)
        for approach, sub_units_layer_id in seen:
            self.assertEqual(approach, ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS)
            self.assertEqual(sub_units_layer_id, new_sub_units_layer.pk)

        self.scenario.refresh_from_db()
        self.assertIsNotNone(self.scenario.treatable_area)
        self.assertEqual(
            self.scenario.planning_approach,
            ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )

    @mock.patch(
        "planning.serializers.calculate_scenario_treatable_area",
        return_value=MultiPolygon(Polygon(((1, 1), (1, 2), (2, 2), (1, 1)))),
    )
    def test_patch_scenario_with_includes_no_stands(
        self, calculate_scenario_treatable_area_mock
    ):
        included_layers = DataLayerFactory.create_batch(
            2,
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        included_ids = [layer.pk for layer in included_layers]

        payload = {
            "configuration": {
                "stand_size": "SMALL",  # no small stands in this test
                "included_areas": included_ids,
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.assertEqual(
            response.json()["errors"]["configuration"]["global"][0],
            "There are no stands with the selected ownership in your planning area.  "
            "Please 'View' ownership options to see what area is available in your planning area.",
        )

        self.scenario.refresh_from_db()
        self.assertIsNone(self.scenario.treatable_area)
        calculate_scenario_treatable_area_mock.assert_called()

    def test_patch_scenario_configuration_unauthenticated(self):
        payload = {"max_budget": 5000}
        response = self.client.patch(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_patch_scenario_configuration_forbidden_for_other_user(self):
        scenario = ScenarioFactory(user=self.other_user)
        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {"max_budget": 100000}

        # Authenticate as a user who does not own the scenario
        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")

        # Expect 404 since get_object() hides unauthorized scenarios
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_patch_scenario_configuration_invalid_scenario_id(self):
        invalid_url = reverse("api:planning:scenarios-patch-draft", args=[999999])
        self.client.force_authenticate(self.user)
        payload = {"max_budget": 5000}

        response = self.client.patch(invalid_url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_patch_custom_allows_stand_size_without_priorities(self):
        scenario = ScenarioFactory(
            user=self.user,
            planning_area=self.planning_area,
            type=ScenarioType.CUSTOM,
            configuration={},
            treatment_goal=None,
        )
        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {"configuration": {"stand_size": "SMALL"}}

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.data.get("configuration", {}).get("stand_size"), "SMALL"
        )

    def test_patch_preset_allows_stand_size_without_treatment_goal(self):
        scenario = ScenarioFactory(
            user=self.user,
            planning_area=self.planning_area,
            type=ScenarioType.PRESET,
            configuration={},
            treatment_goal=None,
        )
        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {"configuration": {"stand_size": "SMALL"}}

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.data.get("configuration", {}).get("stand_size"), "SMALL"
        )

    def test_patch_scenario_approach(self):
        scenario = ScenarioFactory(
            user=self.user,
            planning_area=self.planning_area,
            type=ScenarioType.PRESET,
            configuration={},
            treatment_goal=None,
        )
        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {
            "configuration": {"stand_size": "SMALL"},
            "planning_approach": ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS.value,
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.data.get("planning_approach"),
            ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS.value,
        )

    def test_patch_scenario_approach_clean_sub_units_layer_when_set_planning_approach(
        self,
    ):
        scenario = ScenarioFactory(
            user=self.user,
            planning_area=self.planning_area,
            type=ScenarioType.PRESET,
            configuration={"sub_units_layer": 1},
            treatment_goal=None,
        )
        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {
            "configuration": {"stand_size": "SMALL"},
            "planning_approach": ScenarioPlanningApproach.OPTIMIZE_PROJECT_AREAS.value,
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.data.get("planning_approach"),
            ScenarioPlanningApproach.OPTIMIZE_PROJECT_AREAS.value,
        )
        self.assertIsNone(response.data.get("sub_units_layer"))

    def test_patch_sub_units(self):
        scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            configuration={},
            treatment_goal=None,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )
        sub_units_layer = DataLayerFactory.create(type=DataLayerType.VECTOR)
        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {"configuration": {"sub_units_layer": sub_units_layer.pk}}

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.data.get("configuration", {}).get("sub_units_layer"),
            sub_units_layer.pk,
        )

    def test_patch_sub_units_with_raster_datalayer(self):
        scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            configuration={},
            treatment_goal=None,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )
        raster_layer = DataLayerFactory.create(type=DataLayerType.RASTER)
        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {"configuration": {"sub_units_layer": raster_layer.pk}}

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_patch_sub_units_fixed_target(self):
        scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            configuration={},
            treatment_goal=None,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )

        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {
            "configuration": {
                "targets": {
                    "sub_units_fixed_target": True,
                    "sub_units_target_value": 1234.5,
                }
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(
            response.data.get("configuration", {})
            .get("targets", {})
            .get("sub_units_target_value"),
            1234.5,
        )
        self.assertTrue(
            response.data.get("configuration", {})
            .get("targets", {})
            .get("sub_units_fixed_target")
        )

    def test_patch_sub_units_relative_target(self):
        scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            configuration={},
            treatment_goal=None,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )

        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {
            "configuration": {
                "targets": {
                    "sub_units_fixed_target": False,
                    "sub_units_target_value": 91.5,
                }
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(
            response.data.get("configuration", {})
            .get("targets", {})
            .get("sub_units_target_value"),
            91.5,
        )
        self.assertFalse(
            response.data.get("configuration", {})
            .get("targets", {})
            .get("sub_units_fixed_target")
        )

    def test_patch_sub_units_target_value_lower_than_zero(self):
        scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            configuration={},
            treatment_goal=None,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )

        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {
            "configuration": {
                "targets": {
                    "sub_units_fixed_target": True,
                    "sub_units_target_value": -1,
                }
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_patch_sub_units_target_value_bigger_than_100_percent(self):
        scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            configuration={},
            treatment_goal=None,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )

        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {
            "configuration": {
                "targets": {
                    "sub_units_fixed_target": False,
                    "sub_units_target_value": 101,
                }
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_patch_sub_units_target_value_null_with_fixed_target(self):
        scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            configuration={},
            treatment_goal=None,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )

        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {"configuration": {"targets": {"sub_units_fixed_target": True}}}

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_patch_draft_with_stand_size_adds_forsys_capability(self):
        scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            configuration={},
        )
        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {"configuration": {"stand_size": "LARGE"}}

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("FORSYS", response.data.get("capabilities", []))

    def test_patch_draft_without_stand_size_excludes_forsys_capability(self):
        scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            configuration={},
        )
        url = reverse("api:planning:scenarios-patch-draft", args=[scenario.pk])
        payload = {"configuration": {"targets": {"max_area": 100}}}

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn("FORSYS", response.data.get("capabilities", []))

    def test_patch_draft_with_project_areas_parent(self):
        parent = ScenarioFactory(
            user=self.user,
            planning_area=self.planning_area,
            type=ScenarioType.PROJECT_AREAS,
        )
        payload = {
            "parent": parent.pk,
        }
        self.client.force_authenticate(self.user)
        response = self.client.patch(self.url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.scenario.refresh_from_db()
        self.assertEqual(self.scenario.parent, parent)
        self.assertEqual(
            self.scenario.planning_approach,
            ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )

    def test_patch_draft_calculates_project_areas_from_parent_stands(self):
        parent = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            type=ScenarioType.PROJECT_AREAS,
        )
        parent_project_area = ProjectAreaFactory.create(
            scenario=parent,
            name="Project Area 1",
            geometry=self.planning_area.geometry,
            data={"treatment_rank": 1},
        )
        child = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            parent=parent,
            configuration={},
            treatment_goal=None,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )
        self.assertEqual(child.project_areas.count(), 0)
        url = reverse(
            "api:planning:scenarios-patch-draft",
            args=[child.pk],
        )
        payload = {
            "configuration": {
                "stand_size": "LARGE",
            }
        }
        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        child.refresh_from_db()
        self.assertEqual(child.project_areas.count(), 1)
        child_project_area = child.project_areas.get()
        expected_stands = parent_project_area.get_stands(stand_size="LARGE")
        self.assertTrue(
            child_project_area.geometry.equals(parent_project_area.geometry)
        )
        self.assertEqual(
            child_project_area.data["proj_id"],
            parent_project_area.pk,
        )
        self.assertEqual(
            child_project_area.data["stand_count"],
            expected_stands.count(),
        )

    @mock.patch("planning.serializers.calculate_scenario_treatable_area")
    def test_patch_draft_with_includes_recalculates_child_project_areas(
        self, calculate_scenario_treatable_area_mock
    ):
        parent = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            type=ScenarioType.PROJECT_AREAS,
        )
        parent_project_area = ProjectAreaFactory.create(
            scenario=parent,
            name="Project Area 1",
            geometry=self.planning_area.geometry,
            data={"treatment_rank": 1},
        )
        child = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            parent=parent,
            configuration={},
            treatment_goal=None,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )
        url = reverse(
            "api:planning:scenarios-patch-draft",
            args=[child.pk],
        )
        self.client.force_authenticate(self.user)
        response = self.client.patch(
            url,
            {"configuration": {"stand_size": "LARGE"}},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        child.refresh_from_db()
        child_project_area = child.project_areas.get()
        original_stand_count = child_project_area.data["stand_count"]
        included_stand = parent_project_area.get_stands(stand_size="LARGE").first()
        self.assertIsNotNone(included_stand)
        included_geometry = included_stand.geometry
        if included_geometry.geom_type == "Polygon":
            included_geometry = MultiPolygon(
                included_geometry,
                srid=included_geometry.srid,
            )
        calculate_scenario_treatable_area_mock.return_value = included_geometry
        included_layer = DataLayerFactory.create(
            type=DataLayerType.VECTOR,
            geometry_type=GeometryType.POLYGON,
        )
        response = self.client.patch(
            url,
            {
                "configuration": {
                    "included_areas": [included_layer.pk],
                }
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        child.refresh_from_db()
        child_project_area.refresh_from_db()
        expected_geometry = parent_project_area.geometry.intersection(included_geometry)

        if expected_geometry.geom_type == "Polygon":
            expected_geometry = MultiPolygon(
                expected_geometry,
                srid=expected_geometry.srid,
            )

        self.assertTrue(child.treatable_area.equals(included_geometry))
        self.assertTrue(child_project_area.geometry.equals(expected_geometry))
        self.assertEqual(child_project_area.data["stand_count"], 1)
        self.assertLess(
            child_project_area.data["stand_count"],
            original_stand_count,
        )
        self.assertEqual(child_project_area.data["stand_count"], 1)
        self.assertLess(
            child_project_area.data["stand_count"],
            original_stand_count,
        )

    def test_patch_full_configuration_uses_incoming_stand_size_for_fixed_target(
        self,
    ):
        scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            configuration={},
            treatment_goal=None,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )

        url = reverse(
            "api:planning:scenarios-patch-draft",
            args=[scenario.pk],
        )

        payload = {
            "configuration": {
                "stand_size": "SMALL",
                "targets": {
                    "sub_units_fixed_target": True,
                    "sub_units_target_value": 50,
                },
            }
        }

        self.client.force_authenticate(self.user)
        response = self.client.patch(url, payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.data["configuration"]["stand_size"],
            "SMALL",
        )
        self.assertEqual(
            response.data["configuration"]["targets"]["sub_units_target_value"],
            50,
        )


class ScenarioCapabilitiesViewTest(APITestCase):
    def setUp(self):
        westwide_geom = MultiPolygon(
            GEOSGeometry(
                json.dumps(
                    {
                        "coordinates": [
                            [
                                [-123.0, 44.0],
                                [-123.0, 44.5],
                                [-122.5, 44.5],
                                [-122.5, 44.0],
                                [-123.0, 44.0],
                            ]
                        ],
                        "type": "Polygon",
                    }
                )
            )
        )
        eastwide_geom = MultiPolygon(
            GEOSGeometry(
                json.dumps(
                    {
                        "coordinates": [
                            [
                                [-80.0, 40.0],
                                [-80.0, 40.5],
                                [-79.5, 40.5],
                                [-79.5, 40.0],
                                [-80.0, 40.0],
                            ]
                        ],
                        "type": "Polygon",
                    }
                )
            )
        )
        california_pa_geom = MultiPolygon(
            GEOSGeometry(
                json.dumps(
                    {
                        "coordinates": [
                            [
                                [-119.27995274110515, 36.36478317620936],
                                [-119.27995274110515, 36.0314305736712],
                                [-118.8507705399656, 36.0314305736712],
                                [-118.8507705399656, 36.36478317620936],
                                [-119.27995274110515, 36.36478317620936],
                            ]
                        ],
                        "type": "Polygon",
                    }
                )
            )
        )
        self.user = UserFactory.create()
        # Planning area in western US but outside California
        self.planning_area1 = PlanningAreaFactory.create(
            user=self.user, geometry=westwide_geom
        )
        self.planning_area2 = PlanningAreaFactory.create(
            user=self.user, geometry=california_pa_geom
        )
        self.planning_area3 = PlanningAreaFactory.create(
            user=self.user, geometry=eastwide_geom
        )
        self.tg_conus = TreatmentGoalFactory.create(
            group=TreatmentGoalGroup.WILDFIRE_RISK_TO_COMMUNITIES
        )
        self.treatment_goal = TreatmentGoalFactory.create(
            group=TreatmentGoalGroup.CALIFORNIA_PLANNING_METRICS
        )
        self.scenario = ScenarioFactory.create(
            planning_area=self.planning_area1,
            user=self.user,
            treatment_goal=self.tg_conus,
            configuration={"stand_size": "LARGE"},
            name="caps-view1",
        )
        self.scenario2 = ScenarioFactory.create(
            planning_area=self.planning_area2,
            user=self.user,
            treatment_goal=self.treatment_goal,
            configuration={"stand_size": "LARGE"},
            name="caps-view2",
        )
        self.scenario3 = ScenarioFactory.create(
            planning_area=self.planning_area3,
            user=self.user,
            treatment_goal=self.tg_conus,
            configuration={"stand_size": "LARGE"},
            name="caps-view3",
        )

    def test_capabilities_present_in_detail_outside_california(self):
        self.scenario.capabilities = compute_scenario_capabilities(self.scenario)
        self.scenario.save(update_fields=["capabilities"])

        self.client.force_authenticate(self.user)
        url = reverse("api:planning:scenarios-detail", args=[self.scenario.pk])
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

        caps = resp.data.get("capabilities")
        self.assertIsInstance(caps, list)
        self.assertSetEqual(
            set(caps),
            {
                "MAP",
                "FORSYS",
                "CLIMATE_FORESIGHT",
                "PRIORITIZE_SUB_UNITS",
                "FUNDING_REPORT",
                "ADVANCED_STAND_LEVEL_CONSTRAINT",
            },
        )

    def test_capabilities_present_in_detail_inside_california(self):
        self.scenario2.capabilities = compute_scenario_capabilities(self.scenario2)
        self.scenario2.save(update_fields=["capabilities"])

        self.client.force_authenticate(self.user)
        url = reverse("api:planning:scenarios-detail", args=[self.scenario2.pk])
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

        caps = resp.data.get("capabilities")
        self.assertIsInstance(caps, list)
        self.assertSetEqual(
            set(caps),
            {
                "MAP",
                "FORSYS",
                "IMPACTS",
                "CLIMATE_FORESIGHT",
                "PRIORITIZE_SUB_UNITS",
                "FUNDING_REPORT",
                "ADVANCED_STAND_LEVEL_CONSTRAINT",
            },
        )

    def test_capabilities_present_in_detail_outside_future_climate(self):
        self.scenario3.capabilities = compute_scenario_capabilities(self.scenario3)
        self.scenario3.save(update_fields=["capabilities"])

        self.client.force_authenticate(self.user)
        url = reverse("api:planning:scenarios-detail", args=[self.scenario3.pk])
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

        caps = resp.data.get("capabilities")
        self.assertIsInstance(caps, list)
        self.assertSetEqual(
            set(caps),
            {
                "MAP",
                "FORSYS",
                "PRIORITIZE_SUB_UNITS",
                "ADVANCED_STAND_LEVEL_CONSTRAINT",
            },
        )


class CreateScenarioForDraftsTest(APITestCase):
    def setUp(self):
        self.user = UserFactory()
        self.user2 = UserFactory()
        self.other_user = UserFactory()

        self.planning_area = PlanningAreaFactory(user=self.user)
        self.planning_area2 = PlanningAreaFactory(user=self.user2)
        self.treatment_goal = TreatmentGoalFactory()

    def test_create_with_name_and_planning_area(self):
        payload = {
            "name": "my dear scenario",
            "planning_area": self.planning_area.pk,
            "type": "PRESET",
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-create-draft"),
            payload,
            format="json",
        )
        scenario = response.json()

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIsNotNone(scenario.get("id"))
        self.assertEqual(scenario.get("scenario_result").get("status"), "DRAFT")
        self.assertEqual(scenario.get("version"), "V3")
        self.assertEqual(scenario.get("type"), "PRESET")

    def test_create_with_custom_type(self):
        payload = {
            "name": "custom scenario",
            "planning_area": self.planning_area.pk,
            "type": "CUSTOM",
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-create-draft"),
            payload,
            format="json",
        )
        scenario = response.json()

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(scenario.get("type"), "CUSTOM")

    def test_create_without_name(self):
        payload = {
            "planning_area": self.planning_area.pk,
            "type": "PRESET",
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-create-draft"),
            payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn(
            b'{"name":["This field is required."]}',
            response.content,
        )

    def test_create_without_type(self):
        payload = {
            "name": "missing type",
            "planning_area": self.planning_area.pk,
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-create-draft"),
            payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn(
            b'{"type":["This field is required."]}',
            response.content,
        )

    def test_create_for_planning_area_without_permission(self):
        payload = {
            "planning_area": self.planning_area2.pk,
            "name": "scenario in some other users area",
            "type": "PRESET",
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-create-draft"),
            payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_create_with_project_areas_parent(self):
        parent_planning_area = PlanningAreaFactory(user=self.user)
        parent = ScenarioFactory(
            user=self.user,
            planning_area=parent_planning_area,
            type=ScenarioType.PROJECT_AREAS,
        )
        payload = {
            "name": "project areas child scenario",
            "planning_area": self.planning_area.pk,
            "type": ScenarioType.PRESET,
            "parent": parent.pk,
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-create-draft"),
            payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        child = Scenario.objects.get(pk=response.data["id"])
        self.assertEqual(child.parent, parent)
        self.assertEqual(child.planning_area, parent_planning_area)
        self.assertEqual(
            child.planning_approach,
            ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
        )

    def test_create_rejects_non_project_areas_parent(self):
        parent = ScenarioFactory(
            user=self.user,
            planning_area=self.planning_area,
            type=ScenarioType.PRESET,
        )
        payload = {
            "name": "invalid child scenario",
            "planning_area": self.planning_area.pk,
            "type": ScenarioType.PRESET,
            "parent": parent.pk,
        }
        self.client.force_authenticate(self.user)
        response = self.client.post(
            reverse("api:planning:scenarios-create-draft"),
            payload,
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(
            Scenario.objects.filter(name="invalid child scenario").exists()
        )

    def _create_draft(self, **overrides):
        self.client.force_authenticate(self.user)
        return self.client.post(
            reverse("api:planning:scenarios-create-draft"),
            {
                "name": "repeated",
                "planning_area": self.planning_area.pk,
                "type": ScenarioType.PRESET,
                **overrides,
            },
            format="json",
        )

    def _rename(self, scenario, name):
        self.client.force_authenticate(self.user)
        return self.client.patch(
            reverse("api:planning:scenarios-detail", args=[scenario.pk]),
            {"name": name, "planning_area": scenario.planning_area_id},
            format="json",
        )

    def assertDuplicateName(self, response):
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            response.json()["errors"],
            {"name": ["A scenario with this name already exists."]},
        )

    def test_create_with_duplicate_name(self):
        ScenarioFactory(planning_area=self.planning_area, name="repeated")
        self.assertDuplicateName(self._create_draft())

    def test_create_with_name_used_in_other_planning_area(self):
        ScenarioFactory(planning_area=self.planning_area2, name="repeated")
        response = self._create_draft()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_create_with_name_of_deleted_scenario(self):
        ScenarioFactory(
            planning_area=self.planning_area,
            name="repeated",
            deleted_at=timezone.now(),
        )
        response = self._create_draft()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_create_child_checks_name_in_parent_planning_area(self):
        parent = ScenarioFactory(
            user=self.user,
            planning_area=PlanningAreaFactory(user=self.user),
            type=ScenarioType.PROJECT_AREAS,
        )
        ScenarioFactory(planning_area=parent.planning_area, name="repeated")
        self.assertDuplicateName(self._create_draft(parent=parent.pk))

    def test_rename_to_duplicate_name(self):
        ScenarioFactory(planning_area=self.planning_area, name="repeated")
        scenario = ScenarioFactory(planning_area=self.planning_area, name="original")
        self.assertDuplicateName(self._rename(scenario, "repeated"))
        scenario.refresh_from_db()
        self.assertEqual(scenario.name, "original")

    def test_rename_to_its_own_name(self):
        scenario = ScenarioFactory(planning_area=self.planning_area, name="original")
        response = self._rename(scenario, "original")
        self.assertEqual(response.status_code, status.HTTP_200_OK)


class CloneScenariosTest(APITestCase):
    def setUp(self):
        self.creator = UserFactory()
        self.collaborator = UserFactory.create()
        self.viewer = UserFactory.create()
        self.other_user = UserFactory()
        self.treatment_goal = TreatmentGoalFactory()

        self.planning_area = PlanningAreaFactory.create(
            user=self.creator,
            owners=[self.creator],
            collaborators=[self.collaborator],
            viewers=[self.viewer],
        )

        self.scenario = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.creator,
            treatment_goal=self.treatment_goal,
            configuration={"stand_size": "LARGE"},
            name="cloneme",
        )

    def test_clone(self):
        self.client.force_authenticate(self.creator)
        response = self.client.post(
            reverse("api:planning:scenarios-clone", args=[self.scenario.pk]),
            {"name": "copy"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_collaborators_can_clone(self):
        self.client.force_authenticate(self.collaborator)
        response = self.client.post(
            reverse("api:planning:scenarios-clone", args=[self.scenario.pk]),
            {"name": "copy"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_clone_requires_create_priv(self):
        self.client.force_authenticate(self.viewer)
        response = self.client.post(
            reverse("api:planning:scenarios-clone", args=[self.scenario.pk]),
            {"name": "copy"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_clone_requires_pa_access(self):
        self.client.force_authenticate(self.other_user)
        response = self.client.post(
            reverse("api:planning:scenarios-clone", args=[self.scenario.pk]),
            {"name": "copy"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


class ScenarioCapabilitiesSerializerTest(TestCase):
    def test_v2_serializer_includes_capabilities(self):
        s = ScenarioFactory.create()
        s.capabilities = [ScenarioCapability.FORSYS, ScenarioCapability.IMPACTS]
        s.save(update_fields=["capabilities"])

        data = ScenarioV2Serializer(s).data
        self.assertSetEqual(set(data["capabilities"]), {"FORSYS", "IMPACTS"})

    def test_list_serializer_includes_capabilities(self):
        s = ScenarioFactory.create()
        s.capabilities = [ScenarioCapability.FORSYS, ScenarioCapability.IMPACTS]
        s.save(update_fields=["capabilities"])

        data = ListScenarioSerializer(s).data
        self.assertSetEqual(set(data["capabilities"]), {"FORSYS", "IMPACTS"})


class RunScenarioEndpointTest(APITestCase):
    def setUp(self):
        self.user = UserFactory.create()
        self.other_user = UserFactory.create()
        self.planning_area = PlanningAreaFactory.create(user=self.user)
        self.treatment_goal = TreatmentGoalFactory.create()

        self.scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            treatment_goal=self.treatment_goal,
            configuration={"stand_size": "LARGE", "max_budget": 1000},
        )
        self.url = reverse("api:planning:scenarios-run", args=[self.scenario.pk])

    def test_run_success_returns_202_and_triggers_run(self):
        self.client.force_authenticate(self.user)
        with (
            mock.patch(
                "planning.views_v2.validate_scenario_configuration", return_value=[]
            ) as validate_mock,  # noqa: F841
            mock.patch("planning.views_v2.trigger_scenario_run") as trigger_mock,
        ):
            response = self.client.post(self.url, format="json")

        self.assertEqual(response.status_code, status.HTTP_202_ACCEPTED)
        trigger_mock.assert_called_once()
        args, _ = trigger_mock.call_args
        self.assertEqual(args[0].pk, self.scenario.pk)
        self.assertEqual(args[1], self.user)

        data = response.json()
        self.assertEqual(data.get("id"), self.scenario.pk)

    def test_run_validation_errors_return_400(self):
        self.client.force_authenticate(self.user)
        with (
            mock.patch(
                "planning.views_v2.validate_scenario_configuration",
                return_value=["Provide either `max_budget` or `max_area`."],
            ) as validate_mock,  # noqa: F841
            mock.patch("planning.views_v2.trigger_scenario_run") as trigger_mock,
        ):
            response = self.client.post(self.url, format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            response.json(), {"errors": ["Provide either `max_budget` or `max_area`."]}
        )
        trigger_mock.assert_not_called()

    def test_run_skips_default_planning_approach(self):
        self.scenario.planning_approach = None
        self.scenario.save(update_fields=["planning_approach"])
        self.client.force_authenticate(self.user)
        with (
            mock.patch(
                "planning.views_v2.validate_scenario_configuration", return_value=[]
            ),
            mock.patch("planning.views_v2.trigger_scenario_run"),
        ):
            response = self.client.post(self.url, format="json")

        self.assertEqual(response.status_code, status.HTTP_202_ACCEPTED)
        self.scenario.refresh_from_db()
        self.assertIsNone(self.scenario.planning_approach)

    def test_run_unauthenticated_returns_401(self):
        response = self.client.post(self.url, format="json")
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_run_forbidden_for_other_user_returns_404(self):
        self.client.force_authenticate(self.other_user)
        response = self.client.post(self.url, format="json")
        # get_object() hides unauthorized scenarios as 404
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


class DeleteScenarioTest(APITestCase):
    def setUp(self):
        self.creator = UserFactory.create()
        self.owner = UserFactory.create()
        self.collaborator = UserFactory.create()
        self.viewer = UserFactory.create()

        self.planning_area = PlanningAreaFactory.create(
            user=self.creator,
            owners=[self.creator, self.owner],
            collaborators=[self.collaborator],
            viewers=[self.viewer],
        )

        self.creators_scenario = ScenarioFactory.create(
            planning_area=self.planning_area, user=self.creator
        )
        self.owners_scenario = ScenarioFactory.create(
            planning_area=self.planning_area, user=self.owner
        )
        self.collab_scenario = ScenarioFactory.create(
            planning_area=self.planning_area, user=self.collaborator
        )

    def test_delete_creators_scenario_as_creator(self):
        url = reverse("api:planning:scenarios-detail", args=[self.creators_scenario.pk])
        self.client.force_authenticate(self.creator)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 204)

    def test_delete_creators_scenario_as_owner(self):
        url = reverse("api:planning:scenarios-detail", args=[self.creators_scenario.pk])
        self.client.force_authenticate(self.owner)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 204)

    def test_delete_creators_scenario_as_collaborator(self):
        url = reverse("api:planning:scenarios-detail", args=[self.creators_scenario.pk])
        self.client.force_authenticate(self.collaborator)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 403)

    def test_delete_creators_scenario_as_viewer(self):
        url = reverse("api:planning:scenarios-detail", args=[self.creators_scenario.pk])
        self.client.force_authenticate(self.viewer)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 403)

    def test_delete_owners_scenario_as_creator(self):
        url = reverse("api:planning:scenarios-detail", args=[self.owners_scenario.pk])
        self.client.force_authenticate(self.creator)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 204)

    def test_delete_owners_scenario_as_owner(self):
        url = reverse("api:planning:scenarios-detail", args=[self.owners_scenario.pk])
        self.client.force_authenticate(self.owner)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 204)

    def test_delete_owners_scenario_as_collaborator(self):
        url = reverse("api:planning:scenarios-detail", args=[self.owners_scenario.pk])
        self.client.force_authenticate(self.collaborator)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 403)

    def test_delete_owners_scenario_as_viewer(self):
        url = reverse("api:planning:scenarios-detail", args=[self.owners_scenario.pk])
        self.client.force_authenticate(self.viewer)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 403)

    def test_delete_collab_scenario_as_creator(self):
        url = reverse("api:planning:scenarios-detail", args=[self.collab_scenario.pk])
        self.client.force_authenticate(self.creator)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 204)

    def test_delete_collab_scenario_as_owner(self):
        url = reverse("api:planning:scenarios-detail", args=[self.collab_scenario.pk])
        self.client.force_authenticate(self.owner)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 204)

    def test_delete_collab_scenario_as_collaborator(self):
        url = reverse("api:planning:scenarios-detail", args=[self.collab_scenario.pk])
        self.client.force_authenticate(self.collaborator)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 403)

    def test_delete_collab_scenario_as_viewer(self):
        url = reverse("api:planning:scenarios-detail", args=[self.collab_scenario.pk])
        self.client.force_authenticate(self.viewer)

        response = self.client.delete(url)

        self.assertEqual(response.status_code, 403)


class SubUnitsDetailsTest(APITestCase):
    def setUp(self):
        self.user = UserFactory.create()
        self.other_user = UserFactory.create()
        self.planning_area = PlanningAreaFactory.create(user=self.user)
        self.scenario = ScenarioFactory.create(
            planning_area=self.planning_area, user=self.user
        )
        self.sub_units_layer = DataLayerFactory.create(
            type=DataLayerType.VECTOR, geometry_type=GeometryType.POLYGON
        )

        self.scenario.configuration = {"sub_units_layer": self.sub_units_layer.pk}
        self.scenario.save()

    @mock.patch(
        "planning.views_v2.get_sub_units_details",
        return_value={"avg": 1, "max": 2, "min": 0},
    )
    def test_get_sub_units_details(self, mock):
        url = reverse(
            "api:planning:scenarios-get-sub-units-details", args=[self.scenario.pk]
        )
        self.client.force_authenticate(self.user)

        response = self.client.get(url)

        self.assertEqual(response.status_code, 200)

    def test_get_sub_units_details__sub_unit_not_selected(self):
        self.scenario.configuration = {}
        self.scenario.save()

        url = reverse(
            "api:planning:scenarios-get-sub-units-details", args=[self.scenario.pk]
        )
        self.client.force_authenticate(self.user)

        response = self.client.get(url)

        self.assertEqual(response.status_code, 412)

    @mock.patch(
        "planning.views_v2.get_sub_units_details",
        return_value=None,
    )
    def test_get_sub_units_details__no_result(self, mock):
        url = reverse(
            "api:planning:scenarios-get-sub-units-details", args=[self.scenario.pk]
        )
        self.client.force_authenticate(self.user)

        response = self.client.get(url)

        self.assertEqual(response.status_code, 404)

    @mock.patch(
        "planning.views_v2.get_sub_units_details",
        return_value={"avg": 1, "max": 2, "min": 0, "sum": 10, "targeted_value": None},
    )
    def test_get_sub_units_details__query_param_overrides_scenario_config(
        self, mock_service
    ):
        override_layer = DataLayerFactory.create(
            type=DataLayerType.VECTOR, geometry_type=GeometryType.POLYGON
        )
        url = reverse(
            "api:planning:scenarios-get-sub-units-details", args=[self.scenario.pk]
        )
        self.client.force_authenticate(self.user)

        response = self.client.get(url, {"sub_units_layer": override_layer.pk})

        self.assertEqual(response.status_code, 200)
        called_datalayer = mock_service.call_args[0][2]
        self.assertEqual(called_datalayer.pk, override_layer.pk)

    @mock.patch(
        "planning.views_v2.get_sub_units_details",
        return_value={"avg": 1, "max": 2, "min": 0, "sum": 10, "targeted_value": None},
    )
    def test_get_sub_units_details__query_param_works_without_scenario_config(
        self, mock_service
    ):
        self.scenario.configuration = {}
        self.scenario.save()

        override_layer = DataLayerFactory.create(
            type=DataLayerType.VECTOR, geometry_type=GeometryType.POLYGON
        )
        url = reverse(
            "api:planning:scenarios-get-sub-units-details", args=[self.scenario.pk]
        )
        self.client.force_authenticate(self.user)

        response = self.client.get(url, {"sub_units_layer": override_layer.pk})

        self.assertEqual(response.status_code, 200)
        mock_service.assert_called_once_with(
            self.scenario, self.scenario.get_stand_size(), override_layer, None, None
        )

    @mock.patch(
        "planning.views_v2.get_sub_units_details",
        return_value={"avg": 1, "max": 2, "min": 0, "sum": 10, "targeted_value": 8},
    )
    def test_get_sub_units_details__query_param_sub_units_targets(self, mock_service):
        self.scenario.configuration = {}
        self.scenario.save()

        override_layer = DataLayerFactory.create(
            type=DataLayerType.VECTOR, geometry_type=GeometryType.POLYGON
        )
        url = reverse(
            "api:planning:scenarios-get-sub-units-details", args=[self.scenario.pk]
        )
        self.client.force_authenticate(self.user)

        response = self.client.get(
            url,
            {
                "sub_units_layer": override_layer.pk,
                "sub_units_fixed_target": False,
                "sub_units_target_value": 80,
            },
        )

        self.assertEqual(response.status_code, 200)
        mock_service.assert_called_once_with(
            self.scenario, self.scenario.get_stand_size(), override_layer, False, 80
        )

    @mock.patch(
        "planning.views_v2.get_sub_units_details",
        return_value={
            "avg": 100,
            "max": 200,
            "min": 50,
            "sum": 350,
            "targeted_area": None,
        },
    )
    def test_get_sub_units_details__project_areas_child_without_sub_units_layer(
        self, mock_service
    ):
        parent = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.user,
            type=ScenarioType.PROJECT_AREAS,
        )
        child = ScenarioFactory.create(
            planning_area=self.planning_area,
            user=self.user,
            parent=parent,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
            configuration={"stand_size": "LARGE"},
        )

        url = reverse(
            "api:planning:scenarios-get-sub-units-details",
            args=[child.pk],
        )
        self.client.force_authenticate(self.user)

        response = self.client.get(url)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "avg": 100,
                "max": 200,
                "min": 50,
                "sum": 350,
                "targeted_area": None,
            },
        )
        mock_service.assert_called_once_with(
            child,
            child.get_stand_size(),
            None,
            None,
            None,
        )


class DownloadGeopackageTest(APITestCase):
    def setUp(self):
        self.user = UserFactory.create()
        self.planning_area = PlanningAreaFactory.create(user=self.user)
        self.scenario = ScenarioFactory.create(
            planning_area=self.planning_area, user=self.user
        )
        self.url = reverse(
            "api:planning:scenarios-download-geopackage", args=[self.scenario.pk]
        )

    @mock.patch("planning.views_v2.track_event")
    @mock.patch(
        "planning.models.create_download_url",
        return_value="http://example.com/download",
    )
    def test_download_returns_url_when_succeeded(
        self, mock_create_download_url, mock_track_event
    ):
        self.scenario.geopackage_status = GeoPackageStatus.SUCCEEDED
        self.scenario.geopackage_url = "gs://bucket/path/to/geopackage.gpkg"
        self.scenario.save()

        self.client.force_authenticate(self.user)
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["status"], "ready")
        self.assertEqual(data["download_url"], "http://example.com/download")

        mock_track_event.assert_called_once()
        _, kwargs = mock_track_event.call_args
        self.assertEqual(kwargs["name"], "planning.scenario.geopackage_downloaded")
        self.assertEqual(kwargs["properties"]["scenario_id"], self.scenario.pk)
        self.assertEqual(kwargs["properties"]["status"], "ready")
        self.assertEqual(kwargs["user_id"], self.user.pk)

    @mock.patch("planning.views_v2.track_event")
    def test_download_returns_processing_status_without_tracking(
        self, mock_track_event
    ):
        self.scenario.geopackage_status = GeoPackageStatus.PROCESSING
        self.scenario.save()

        self.client.force_authenticate(self.user)
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["status"], "processing")
        mock_track_event.assert_not_called()

    @mock.patch("planning.views_v2.async_generate_scenario_geopackage")
    @mock.patch("planning.views_v2.track_event")
    def test_download_returns_pending_status_without_retriggering(
        self, mock_track_event, mock_task
    ):
        # Already queued by a previous ask - a client polling for status
        # shouldn't re-track the ask or re-queue generation.
        self.scenario.geopackage_status = GeoPackageStatus.PENDING
        self.scenario.save()

        self.client.force_authenticate(self.user)
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["status"], "pending")
        mock_task.delay.assert_not_called()
        mock_track_event.assert_not_called()

    @mock.patch("planning.views_v2.async_generate_scenario_geopackage")
    @mock.patch("planning.views_v2.track_event")
    def test_download_triggers_generation_and_tracks_as_generating(
        self, mock_track_event, mock_task
    ):
        self.scenario.geopackage_status = None
        self.scenario.save()

        self.client.force_authenticate(self.user)
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["status"], "pending")
        mock_task.delay.assert_called_once_with(self.scenario.pk, regenerate=False)
        mock_track_event.assert_called_once()
        _, kwargs = mock_track_event.call_args
        self.assertEqual(kwargs["name"], "planning.scenario.geopackage_downloaded")
        self.assertEqual(kwargs["properties"]["status"], "generating")

        self.scenario.refresh_from_db()
        self.assertEqual(self.scenario.geopackage_status, GeoPackageStatus.PENDING)

    @mock.patch("planning.views_v2.async_generate_scenario_geopackage")
    @mock.patch("planning.views_v2.track_event")
    def test_download_retries_failed_generation_with_regenerate(
        self, mock_track_event, mock_task
    ):
        # `async_generate_scenario_geopackage` only proceeds for PENDING
        # scenarios unless `regenerate=True` is passed, so a FAILED retry
        # must force it - otherwise the task silently no-ops.
        self.scenario.geopackage_status = GeoPackageStatus.FAILED
        self.scenario.save()

        self.client.force_authenticate(self.user)
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["status"], "pending")
        mock_task.delay.assert_called_once_with(self.scenario.pk, regenerate=True)
        mock_track_event.assert_called_once()
        _, kwargs = mock_track_event.call_args
        self.assertEqual(kwargs["properties"]["status"], "generating")

        self.scenario.refresh_from_db()
        self.assertEqual(self.scenario.geopackage_status, GeoPackageStatus.PENDING)

    def test_download_requires_authentication(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)


class GetScenarioConfigurationTest(APITestCase):
    def setUp(self):
        self.creator = UserFactory()
        self.viewer = UserFactory()
        self.not_invited = UserFactory()
        self.planning_area = PlanningAreaFactory(
            user=self.creator,
            name="Sierra North",
            viewers=[self.viewer],
        )

        self.slope = DataLayerFactory(
            name="Slope", metadata={"modules": {"forsys": {"name": "slope"}}}
        )
        self.roads = DataLayerFactory(
            name="Distance from roads",
            metadata={"modules": {"forsys": {"name": "distance_from_roads"}}},
        )
        self.whp = DataLayerFactory(name="Wildfire Hazard Potential")
        self.included_area = DataLayerFactory(name="Included area")
        self.excluded_area = DataLayerFactory(name="Excluded area")
        self.priority = DataLayerFactory(name="Priority")
        self.other_priority = DataLayerFactory(name="Other priority")
        self.cobenefit = DataLayerFactory(name="Cobenefit")

    def _get(self, scenario, user=None):
        self.client.force_authenticate(user or self.creator)
        url = reverse("api:planning:scenarios-get-configuration", args=[scenario.pk])
        return self.client.get(url)

    def _named(self, instance):
        return {"id": instance.pk, "name": instance.name}

    def _datalayer(self, instance, deleted=False):
        return {**self._named(instance), "deleted": deleted}

    def _layer(self, instance, metric_column=None, deleted=False):
        return {**self._datalayer(instance, deleted), "metric_column": metric_column}

    def test_metric_column_of_datalayers(self):
        priority = DataLayerFactory(
            metadata={"modules": {"forsys": {"metric_column": "majority"}}}
        )
        cobenefit = DataLayerFactory(
            metadata={"modules": {"forsys": {"metric_column": "sum"}}}
        )
        constraint = DataLayerFactory(
            metadata={"modules": {"forsys": {"metric_column": "max"}}}
        )
        unknown = DataLayerFactory(
            metadata={"modules": {"forsys": {"metric_column": "mean"}}}
        )
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            type=ScenarioType.CUSTOM,
            treatment_goal=None,
            configuration={
                "targets": {"max_area": 100, "max_project_count": 2},
                "priorities": [{"datalayer": priority.pk, "weight": 1}],
                "cobenefits": [cobenefit.pk, unknown.pk],
                "constraints": [
                    {"datalayer": constraint.pk, "operator": "gt", "value": "0"}
                ],
            },
        )

        data = self._get(scenario).json()

        self.assertEqual(
            data["priority_objectives"],
            [{**self._layer(priority, "majority"), "weight": 1}],
        )
        self.assertEqual(
            data["cobenefits"],
            [self._layer(cobenefit, "sum"), self._layer(unknown)],
        )
        self.assertEqual(
            data["advanced_stand_level_constraints"][0]["datalayer"],
            self._layer(constraint, "max"),
        )

    def test_v3_preset_scenario(self):
        goal = TreatmentGoalFactory(name="Reduce wildfire risk")
        threshold_layer = DataLayerFactory(name="Threshold")
        TreatmentGoalUsesDataLayerFactory(
            treatment_goal=goal,
            datalayer=self.priority,
            usage_type=TreatmentGoalUsageType.PRIORITY,
            weight=2,
        )
        TreatmentGoalUsesDataLayerFactory(
            treatment_goal=goal,
            datalayer=self.cobenefit,
            usage_type=TreatmentGoalUsageType.SECONDARY_METRIC,
            weight=None,
        )
        TreatmentGoalUsesDataLayerFactory(
            treatment_goal=goal,
            datalayer=threshold_layer,
            usage_type=TreatmentGoalUsageType.THRESHOLD,
            threshold="value < 1",
            weight=None,
        )
        TreatmentGoalUsesDataLayerFactory(
            treatment_goal=goal,
            datalayer=self.other_priority,
            usage_type=TreatmentGoalUsageType.PRIORITY,
        ).delete()
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            type=ScenarioType.PRESET,
            treatment_goal=goal,
            planning_approach=ScenarioPlanningApproach.OPTIMIZE_PROJECT_AREAS,
            configuration={
                "stand_size": "SMALL",
                "targets": {
                    "max_area": 500,
                    "max_project_count": 5,
                    "estimated_cost": 2470,
                },
                "constraints": [
                    {"datalayer": self.slope.pk, "operator": "lte", "value": "40"},
                    {"datalayer": self.roads.pk, "operator": "lte", "value": "100"},
                    {"datalayer": self.whp.pk, "operator": "gt", "value": "0"},
                ],
                "included_areas_ids": [self.included_area.pk],
                "excluded_areas_ids": [self.excluded_area.pk],
                "priorities": [],
                "cobenefits": [],
            },
        )

        response = self._get(scenario)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.json(),
            {
                "version": ScenarioVersion.V3,
                "type": ScenarioType.PRESET,
                "planning_area": {
                    "id": self.planning_area.pk,
                    "name": "Sierra North",
                },
                "stand_size": {"key": "SMALL", "label": "Small", "acres": 10},
                "planning_approach": {
                    "key": "OPTIMIZE_PROJECT_AREAS",
                    "label": "Optimize Project Areas",
                },
                "sub_units_layer": None,
                "treatment_goal": {"id": goal.pk, "name": "Reduce wildfire risk"},
                "priority_objectives": [{**self._layer(self.priority), "weight": 2}],
                "cobenefits": [self._layer(self.cobenefit)],
                "treatment_goal_constraints": [
                    {
                        "datalayer": self._datalayer(threshold_layer),
                        "threshold": "value < 1",
                    }
                ],
                "included_areas": [self._datalayer(self.included_area)],
                "excluded_areas": [self._datalayer(self.excluded_area)],
                "stand_level_constraints": [
                    {
                        "datalayer": self._layer(self.slope),
                        "operator": "lte",
                        "value": "40",
                    },
                    {
                        "datalayer": self._layer(self.roads),
                        "operator": "lte",
                        "value": "100",
                    },
                ],
                "advanced_stand_level_constraints": [
                    {
                        "datalayer": self._layer(self.whp),
                        "operator": "gt",
                        "value": "0",
                    }
                ],
                "targets": {
                    "max_area": 500.0,
                    "max_project_count": 5,
                    "estimated_cost": 2470.0,
                    "max_budget": None,
                    "sub_units_fixed_target": None,
                    "sub_units_target_value": None,
                },
            },
        )

    def test_v3_custom_scenario(self):
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            type=ScenarioType.CUSTOM,
            treatment_goal=None,
            configuration={
                "stand_size": "MEDIUM",
                "targets": {"max_area": 100, "max_project_count": 2},
                "priorities": [
                    {"datalayer": self.priority.pk, "weight": 2},
                    {"datalayer": self.other_priority.pk, "weight": 1},
                ],
                "cobenefits": [self.cobenefit.pk, 999999],
            },
        )

        response = self._get(scenario)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["type"], ScenarioType.CUSTOM)
        self.assertIsNone(data["treatment_goal"])
        self.assertEqual(
            data["stand_size"], {"key": "MEDIUM", "label": "Medium", "acres": 100}
        )
        self.assertEqual(
            data["priority_objectives"],
            [
                {**self._layer(self.priority), "weight": 2},
                {**self._layer(self.other_priority), "weight": 1},
            ],
        )
        self.assertEqual(data["cobenefits"], [self._layer(self.cobenefit)])
        self.assertEqual(data["treatment_goal_constraints"], [])
        self.assertEqual(data["included_areas"], [])
        self.assertEqual(data["excluded_areas"], [])
        self.assertEqual(data["stand_level_constraints"], [])
        self.assertEqual(data["advanced_stand_level_constraints"], [])

    def test_v3_custom_scenario_with_legacy_priority_objectives(self):
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            type=ScenarioType.CUSTOM,
            treatment_goal=None,
            configuration={
                "targets": {"max_area": 100, "max_project_count": 2},
                "priority_objectives": [self.priority.pk],
            },
        )

        response = self._get(scenario)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(
            data["priority_objectives"],
            [{**self._layer(self.priority), "weight": 1}],
        )
        self.assertIsNone(data["stand_size"])

    def test_v3_custom_scenario_ignores_leftover_treatment_goal(self):
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            type=ScenarioType.CUSTOM,
            treatment_goal=TreatmentGoalFactory(with_datalayers=True),
            configuration={
                "targets": {"max_area": 100, "max_project_count": 2},
                "priorities": [{"datalayer": self.priority.pk, "weight": 1}],
            },
        )

        response = self._get(scenario)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertIsNone(data["treatment_goal"])
        self.assertEqual(
            data["priority_objectives"],
            [{**self._layer(self.priority), "weight": 1}],
        )
        self.assertEqual(data["cobenefits"], [])
        self.assertEqual(data["treatment_goal_constraints"], [])

    def test_v3_sub_units_scenario(self):
        sub_units_layer = DataLayerFactory(name="HUC12")
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS,
            configuration={
                "stand_size": "LARGE",
                "sub_units_layer": sub_units_layer.pk,
                "targets": {
                    "max_area": None,
                    "max_project_count": None,
                    "estimated_cost": 2470,
                    "sub_units_fixed_target": False,
                    "sub_units_target_value": 20,
                },
            },
        )

        response = self._get(scenario)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(
            data["planning_approach"],
            {"key": "PRIORITIZE_SUB_UNITS", "label": "Prioritize Sub-Units"},
        )
        self.assertEqual(data["sub_units_layer"], self._datalayer(sub_units_layer))
        self.assertEqual(
            data["targets"],
            {
                "max_area": None,
                "max_project_count": None,
                "estimated_cost": 2470.0,
                "max_budget": None,
                "sub_units_fixed_target": False,
                "sub_units_target_value": 20.0,
            },
        )

    def test_missing_datalayers_are_skipped(self):
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            configuration={
                "targets": {"max_area": 100, "max_project_count": 2},
                "included_areas_ids": [self.included_area.pk, 999999],
                "excluded_areas_ids": [999998],
                "constraints": [
                    {"datalayer": 999997, "operator": "gt", "value": "0"},
                ],
                "sub_units_layer": 999996,
            },
        )

        response = self._get(scenario)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["included_areas"], [self._datalayer(self.included_area)])
        self.assertEqual(data["excluded_areas"], [])
        self.assertEqual(data["stand_level_constraints"], [])
        self.assertEqual(data["advanced_stand_level_constraints"], [])
        self.assertIsNone(data["sub_units_layer"])

    def test_deleted_datalayers_are_flagged(self):
        sub_units_layer = DataLayerFactory(name="Sub units")
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            type=ScenarioType.CUSTOM,
            treatment_goal=None,
            configuration={
                "targets": {"max_area": 100, "max_project_count": 2},
                "priorities": [{"datalayer": self.priority.pk, "weight": 2}],
                "cobenefits": [self.cobenefit.pk],
                "constraints": [
                    {"datalayer": self.whp.pk, "operator": "gt", "value": "0"},
                ],
                "included_areas_ids": [self.included_area.pk],
                "excluded_areas_ids": [self.excluded_area.pk],
                "sub_units_layer": sub_units_layer.pk,
            },
        )
        for datalayer in (
            self.priority,
            self.cobenefit,
            self.whp,
            self.included_area,
            self.excluded_area,
            sub_units_layer,
        ):
            datalayer.delete()

        response = self._get(scenario)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(
            data["priority_objectives"],
            [{**self._layer(self.priority, deleted=True), "weight": 2}],
        )
        self.assertEqual(
            data["cobenefits"], [self._layer(self.cobenefit, deleted=True)]
        )
        self.assertEqual(
            data["advanced_stand_level_constraints"],
            [
                {
                    "datalayer": self._layer(self.whp, deleted=True),
                    "operator": "gt",
                    "value": "0",
                }
            ],
        )
        self.assertEqual(
            data["included_areas"], [self._datalayer(self.included_area, True)]
        )
        self.assertEqual(
            data["excluded_areas"], [self._datalayer(self.excluded_area, True)]
        )
        self.assertEqual(
            data["sub_units_layer"], self._datalayer(sub_units_layer, True)
        )

    def test_deleted_treatment_goal_datalayers_are_flagged(self):
        goal = TreatmentGoalFactory(datalayers=[self.priority])
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            treatment_goal=goal,
            configuration={"targets": {"max_area": 100, "max_project_count": 2}},
        )
        self.priority.delete()

        data = self._get(scenario).json()

        self.assertEqual(
            data["priority_objectives"],
            [{**self._layer(self.priority, deleted=True), "weight": 1}],
        )

    def test_v2_scenario(self):
        goal = TreatmentGoalFactory(datalayers=[self.priority])
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            treatment_goal=goal,
            configuration={
                "stand_size": "LARGE",
                "estimated_cost": 2470,
                "max_budget": 100000,
                "max_area": None,
                "max_project_count": 5,
                "max_slope": 30,
                "min_distance_from_road": 200,
                "excluded_areas_ids": [self.excluded_area.pk],
            },
        )

        response = self._get(scenario)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["version"], ScenarioVersion.V2)
        self.assertEqual(data["treatment_goal"], self._named(goal))
        self.assertEqual(
            data["priority_objectives"],
            [{**self._layer(self.priority), "weight": 1}],
        )
        self.assertEqual(data["excluded_areas"], [self._datalayer(self.excluded_area)])
        self.assertEqual(data["included_areas"], [])
        self.assertEqual(
            data["stand_level_constraints"],
            [
                {
                    "datalayer": self._layer(self.slope),
                    "operator": "lte",
                    "value": "30",
                },
                {
                    "datalayer": self._layer(self.roads),
                    "operator": "lte",
                    "value": "200",
                },
            ],
        )
        self.assertEqual(
            data["targets"],
            {
                "max_area": None,
                "max_project_count": 5,
                "estimated_cost": 2470.0,
                "max_budget": 100000.0,
                "sub_units_fixed_target": None,
                "sub_units_target_value": None,
            },
        )

    def test_v1_scenario(self):
        goal = TreatmentGoalFactory()
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            treatment_goal=None,
            # as left by backfill_scenario_configuration: the V2 keys next to
            # the V1 ones, and None for excluded area names it couldn't find
            configuration={
                "question_id": goal.pk,
                "stand_size": "MEDIUM",
                "est_cost": 2000,
                "estimated_cost": 2000,
                "max_treatment_area_ratio": 40000,
                "max_area": 40000,
                "max_slope": 25,
                "excluded_areas": ["national_forests", "private_land"],
                "excluded_areas_ids": [None, self.excluded_area.pk],
            },
        )

        response = self._get(scenario)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        data = response.json()
        self.assertEqual(data["version"], ScenarioVersion.V1)
        self.assertEqual(data["treatment_goal"], self._named(goal))
        self.assertEqual(
            data["excluded_areas"], [self._datalayer(self.excluded_area)]
        )
        self.assertEqual(
            data["stand_level_constraints"],
            [
                {
                    "datalayer": self._layer(self.slope),
                    "operator": "lte",
                    "value": "25",
                }
            ],
        )
        self.assertEqual(data["targets"]["max_area"], 40000.0)
        self.assertEqual(data["targets"]["estimated_cost"], 2000.0)
        self.assertIsNone(data["targets"]["max_budget"])

    def test_viewer_can_get_configuration(self):
        scenario = ScenarioFactory(planning_area=self.planning_area, user=self.creator)

        response = self._get(scenario, user=self.viewer)

        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_not_invited_cannot_get_configuration(self):
        scenario = ScenarioFactory(planning_area=self.planning_area, user=self.creator)

        response = self._get(scenario, user=self.not_invited)

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_anonymous_cannot_get_configuration(self):
        scenario = ScenarioFactory(planning_area=self.planning_area, user=self.creator)
        url = reverse("api:planning:scenarios-get-configuration", args=[scenario.pk])

        response = self.client.get(url)

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_other_users_draft_is_not_found(self):
        scenario = ScenarioFactory(
            planning_area=self.planning_area,
            user=self.creator,
            result_status=ScenarioResultStatus.DRAFT,
        )

        response = self._get(scenario, user=self.viewer)

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


class TreatableStandsEndpointTest(APITestCase):
    def setUp(self):
        self.user = UserFactory.create()
        self.planning_area = PlanningAreaFactory.create(user=self.user)

        geometry = Polygon(
            (
                (-121, 38),
                (-121, 38.01),
                (-120.99, 38.01),
                (-120.99, 38),
                (-121, 38),
            ),
            srid=4269,
        )

        self.stand1 = Stand.objects.create(
            size=StandSizeChoices.LARGE,
            geometry=geometry,
            area_m2=1_000_000,
            grid_key="plan4153-a",
        )
        self.stand2 = Stand.objects.create(
            size=StandSizeChoices.LARGE,
            geometry=geometry.clone(),
            area_m2=2_000_000,
            grid_key="plan4153-b",
        )

        self.scenario = ScenarioFactory.create(
            user=self.user,
            planning_area=self.planning_area,
            type=ScenarioType.PRESET,
            planning_approach=(ScenarioPlanningApproach.OPTIMIZE_PROJECT_AREAS),
            result_status=ScenarioResultStatus.SUCCESS,
            configuration={
                "stand_size": StandSizeChoices.LARGE,
                "targets": {
                    "max_project_count": 1,
                },
            },
            forsys_input={
                "stand_ids": [
                    self.stand2.pk,
                    self.stand1.pk,
                    self.stand1.pk,
                ],
                "eligible_stand_ids": [
                    self.stand1.pk,
                    self.stand1.pk,
                ],
                "datalayers": [],
                "variables": {},
            },
        )

        self.url = reverse(
            "api:planning:scenarios-treatable-stands",
            kwargs={"pk": self.scenario.pk},
        )
        self.client.force_authenticate(user=self.user)

    def test_returns_forsys_input_stands(self):
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)

        data = response.json()

        self.assertEqual(data["stand_ids"], [self.stand1.pk])
        self.assertEqual(data["stand_count"], 1)
        self.assertEqual(data["stand_size"], "LARGE")

        expected_acres = round(
            1_000_000 / settings.CONVERSION_SQM_ACRES,
            2,
        )
        self.assertEqual(data["total_area_acres"], expected_acres)

    def test_does_not_include_other_stands(self):
        other_stand = Stand.objects.create(
            size=StandSizeChoices.LARGE,
            geometry=self.stand1.geometry.clone(),
            area_m2=1_000_000,
            grid_key="plan4153-c",
        )

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn(
            other_stand.pk,
            response.json()["stand_ids"],
        )
        self.assertNotIn(
            self.stand2.pk,
            response.json()["stand_ids"],
        )

    def test_returns_stands_when_scenario_fails(self):
        failure_statuses = [
            ScenarioResultStatus.FAILURE,
            ScenarioResultStatus.PANIC,
            ScenarioResultStatus.TIMED_OUT,
        ]

        for result_status in failure_statuses:
            with self.subTest(result_status=result_status):
                self.scenario.result_status = result_status
                self.scenario.save(update_fields=["result_status"])

                response = self.client.get(self.url)

                self.assertEqual(
                    response.status_code,
                    status.HTTP_409_CONFLICT,
                )

    def test_no_forsys_inputs(self):
        self.scenario.forsys_input = None
        self.scenario.save(update_fields=["forsys_input"])

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

    def test_empty_stand_ids(self):
        self.scenario.forsys_input = {
            "stand_ids": [self.stand1.pk, self.stand2.pk],
            "eligible_stand_ids": [],
        }
        self.scenario.save(update_fields=["forsys_input"])

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["stand_ids"], [])
        self.assertEqual(response.json()["stand_count"], 0)
        self.assertEqual(response.json()["total_area_acres"], 0)

    def test_pending_scenario(self):
        self.scenario.result_status = ScenarioResultStatus.PENDING
        self.scenario.save(update_fields=["result_status"])

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

    def test_unauthenticated_user(self):
        self.client.force_authenticate(user=None)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_other_user_cannot_access_scenario(self):
        other_user = UserFactory.create()
        self.client.force_authenticate(user=other_user)

        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_clone_does_not_retain_forsys_inputs(self):
        with mock.patch("planning.services.publish_scenario_event"):
            clone = clone_scenario(
                original_scenario_id=self.scenario.pk,
                user=self.user,
            )

        self.assertIsNone(clone.forsys_input)
        self.assertEqual(
            clone.result_status,
            ScenarioResultStatus.PENDING,
        )

    def test_trigger_run_clears_previous_inputs(self):
        with (
            mock.patch(
                "planning.services.compute_scenario_capabilities",
                return_value=[],
            ),
            mock.patch("planning.services.track_event"),
            mock.patch("planning.services.action.send"),
            mock.patch("planning.services.publish_scenario_event"),
            self.captureOnCommitCallbacks(execute=False),
        ):
            trigger_scenario_run(
                scenario=self.scenario,
                user=self.user,
            )

        self.scenario.refresh_from_db()
        self.assertIsNone(self.scenario.forsys_input)

    def test_missing_eligible_stand_ids(self):
        self.scenario.forsys_input = {
            "stand_ids": [self.stand1.pk, self.stand2.pk],
        }
        self.scenario.save(update_fields=["forsys_input"])

        response = self.client.get(self.url)

        self.assertEqual(
            response.status_code,
            status.HTTP_409_CONFLICT,
        )


class ScenarioUsageTypesQueryCountTest(TestCase):
    def _scenario_with_usages(self, count):
        dataset = DatasetFactory.create()
        kwargs = {
            "organization": dataset.organization,
            "created_by": dataset.created_by,
            "dataset": dataset,
        }
        root = Category.add_root(name="Root", **kwargs)
        child = root.add_child(name="Child", **kwargs)
        grandchild = child.add_child(name="Grandchild", **kwargs)
        categories = [grandchild, child, root]
        usage_types = list(TreatmentGoalUsageType.values)

        goal = TreatmentGoalFactory.create()
        for i in range(count):
            TreatmentGoalUsesDataLayer.objects.create(
                usage_type=usage_types[i % len(usage_types)],
                treatment_goal=goal,
                # Distinct dataset per layer so a missing dataset
                # select_related shows up as an N+1.
                datalayer=DataLayerFactory.create(
                    dataset=DatasetFactory.create(),
                    category=categories[i % len(categories)],
                    style=StyleFactory.create() if i % 2 else None,
                ),
            )
        scenario = ScenarioFactory.create(
            treatment_goal=goal, type=ScenarioType.PRESET
        )
        return Scenario.objects.get(pk=scenario.pk)

    def _custom_scenario_with_layers(self, count):
        dataset = DatasetFactory.create()
        kwargs = {
            "organization": dataset.organization,
            "created_by": dataset.created_by,
            "dataset": dataset,
        }
        root = Category.add_root(name="Root", **kwargs)
        child = root.add_child(name="Child", **kwargs)
        grandchild = child.add_child(name="Grandchild", **kwargs)
        categories = [grandchild, child, root]
        layers = [
            DataLayerFactory.create(
                dataset=DatasetFactory.create(),
                category=categories[i % len(categories)],
                style=StyleFactory.create() if i % 2 else None,
            )
            for i in range(count)
        ]
        priorities, cobenefits = layers[::2], layers[1::2]
        scenario = ScenarioFactory.create(
            type=ScenarioType.CUSTOM,
            treatment_goal=None,
            configuration={
                "priorities": [{"datalayer": dl.pk, "weight": 1} for dl in priorities],
                "cobenefits": [dl.pk for dl in cobenefits],
            },
        )
        return Scenario.objects.get(pk=scenario.pk)

    def _count_queries(self, serializer_class, scenario):
        with CaptureQueriesContext(connection) as ctx:
            data = serializer_class(scenario).data
        return len(ctx.captured_queries), data

    def _assert_embedded_datasets(self, data):
        for usage in data["usage_types"]:
            datalayer = DataLayer.objects.get(pk=usage["datalayer"]["id"])
            self.assertEqual(
                usage["datalayer"]["dataset"],
                {
                    "id": datalayer.dataset.id,
                    "organization": datalayer.dataset.organization_id,
                    "name": datalayer.dataset.name,
                    "description": datalayer.dataset.description,
                },
            )

    def _assert_constant_queries(self, serializer_class):
        small = self._scenario_with_usages(1)
        large = self._scenario_with_usages(9)
        small_count, _ = self._count_queries(serializer_class, small)
        large_count, data = self._count_queries(serializer_class, large)
        self.assertEqual(small_count, large_count)
        self.assertEqual(len(data["usage_types"]), 9)
        return data

    def test_v2_usage_types_constant_queries(self):
        data = self._assert_constant_queries(ScenarioV2Serializer)
        nested = next(
            u["datalayer"]
            for u in data["usage_types"]
            if u["datalayer"]["category"]
            and u["datalayer"]["category"]["name"] == "Grandchild"
        )
        self.assertEqual(nested["category"]["parent"]["name"], "Child")
        self.assertEqual(nested["category"]["parent"]["parent"]["name"], "Root")
        self.assertTrue(any(u["datalayer"]["styles"] for u in data["usage_types"]))
        self._assert_embedded_datasets(data)

    def test_v3_usage_types_constant_queries(self):
        data = self._assert_constant_queries(ScenarioV3Serializer)
        self.assertTrue(all(isinstance(u["datalayer"], dict) for u in data["usage_types"]))
        self._assert_embedded_datasets(data)

    def test_v3_custom_usage_types_constant_queries(self):
        small = self._custom_scenario_with_layers(2)
        large = self._custom_scenario_with_layers(9)
        small_count, _ = self._count_queries(ScenarioV3Serializer, small)
        large_count, data = self._count_queries(ScenarioV3Serializer, large)
        self.assertEqual(small_count, large_count)
        self.assertEqual(len(data["usage_types"]), 9)
        self._assert_embedded_datasets(data)
        self.assertTrue(any(u["datalayer"]["styles"] for u in data["usage_types"]))

