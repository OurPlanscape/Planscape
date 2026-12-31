from collaboration.models import Role
from datasets.models import DataLayerType
from datasets.tests.factories import DataLayerFactory
from django.db.utils import IntegrityError
from django.test import TestCase
from planscape.tests.factories import UserFactory
from workspaces.tests.factories import PlanningWorkspaceFactory

from planning.models import PlanningArea, RegionChoices, ScenarioType
from planning.tests.factories import (
    share_planning_area,
    PlanningAreaFactory,
    ScenarioFactory,
    TreatmentGoalFactory,
    TreatmentGoalUsesDataLayerFactory,
)


class PlanningAreaModelTest(TestCase):
    def test_cannot_create_two_planning_areas_with_same_name_in_workspace(self):
        user = UserFactory()
        workspace = PlanningWorkspaceFactory(created_by=user)
        PlanningAreaFactory(name="foo", user=user, workspace=workspace)

        with self.assertRaises(IntegrityError):
            PlanningArea.objects.create(user=user, name="foo", workspace=workspace)

    def test_same_name_in_different_workspaces(self):
        user = UserFactory()
        PlanningAreaFactory(
            name="foo", user=user, workspace=PlanningWorkspaceFactory(created_by=user)
        )
        PlanningArea.objects.create(
            user=user, name="foo", workspace=PlanningWorkspaceFactory(created_by=user)
        )

        self.assertEqual(2, PlanningArea.objects.filter(name="foo").count())

    def test_use_name_of_a_deleted_planning_area(self):
        try:
            user = UserFactory()
            deleted_planning_area = PlanningAreaFactory(
                name="foo", region_name=RegionChoices.SIERRA_NEVADA, user=user
            )
            deleted_planning_area.delete()

            PlanningArea.objects.create(
                user=user,
                name="foo",
                region_name=RegionChoices.SIERRA_NEVADA,
                workspace=deleted_planning_area.workspace,
            )
        except Exception as e:
            self.fail(f"Test failed {e}.")

    def test_list_by_user_does_not_duplicate_areas(self):
        user1 = UserFactory()
        user2 = UserFactory()
        _ = PlanningAreaFactory(user=user1)
        planning_area2 = PlanningAreaFactory(user=user2)
        _ = share_planning_area(planning_area2, user1, Role.OWNER)

        planning_areas = PlanningArea.objects.list_for_api(user1)
        self.assertEqual(planning_areas.count(), 2)


class TreatmentGoalUsesDataLayerTest(TestCase):
    def test_treatment_goal_with_datalayers(self):
        tx_goal = TreatmentGoalFactory.create()
        for _ in range(5):
            datalayer = DataLayerFactory.create()
            TreatmentGoalUsesDataLayerFactory.create(
                treatment_goal=tx_goal, datalayer=datalayer
            )

        tx_goal.refresh_from_db()

        self.assertEqual(tx_goal.datalayers.count(), 5)
        self.assertEqual(tx_goal.active_datalayers.count(), 5)

    def test_treatment_goal_with_datalayers_soft_deleted(self):
        tx_goal = TreatmentGoalFactory.create()
        for _ in range(5):
            datalayer = DataLayerFactory.create()
            tgudl = TreatmentGoalUsesDataLayerFactory.create(
                treatment_goal=tx_goal, datalayer=datalayer
            )
            tgudl.delete()

        tx_goal.refresh_from_db()

        self.assertEqual(tx_goal.datalayers.count(), 5)
        self.assertEqual(tx_goal.active_datalayers.count(), 0)


class ScenarioModelTest(TestCase):
    def setUp(self):
        self.datalayers = DataLayerFactory.create_batch(
            size=5, type=DataLayerType.RASTER
        )
        self.treatment_goal = TreatmentGoalFactory.create(datalayers=self.datalayers)

    def test_get_raster_datalayers_preset_scenario(self):
        scenario = ScenarioFactory(
            type=ScenarioType.PRESET, treatment_goal=self.treatment_goal
        )
        datalayers = scenario.get_raster_datalayers()
        self.assertEqual(len(datalayers), 5)

    def test_get_raster_datalayers_preset_scenario_with_constraints(self):
        constraints_datalayers = DataLayerFactory.create_batch(
            size=2, type=DataLayerType.RASTER
        )
        scenario = ScenarioFactory(
            type=ScenarioType.PRESET, 
            treatment_goal=self.treatment_goal,
            with_constraints=constraints_datalayers,
        )
        datalayers = scenario.get_raster_datalayers()
        self.assertEqual(len(datalayers), 7)

    def test_get_raster_datalayers_custom_scenario(self):
        scenario = ScenarioFactory(
            type=ScenarioType.CUSTOM,
            with_priorities=self.datalayers[:2],
            with_cobenefits=self.datalayers[2:],
        )
        datalayers = scenario.get_raster_datalayers()
        self.assertEqual(len(datalayers), 5)

    def test_get_raster_datalayers_custom_scenario_with_constraints(self):
        constraints_datalayers = DataLayerFactory.create_batch(
            size=2, type=DataLayerType.RASTER
        )
        scenario = ScenarioFactory(
            type=ScenarioType.CUSTOM,
            with_priorities=self.datalayers[:2],
            with_cobenefits=self.datalayers[2:],
            with_constraints=constraints_datalayers,
        )
        datalayers = scenario.get_raster_datalayers()
        self.assertEqual(len(datalayers), 7)

    def test_get_raster_datalayers_keeps_deleted_preset_datalayers(self):
        scenario = ScenarioFactory(
            type=ScenarioType.PRESET, treatment_goal=self.treatment_goal
        )
        self.datalayers[0].delete()

        self.assertEqual(len(scenario.get_raster_datalayers()), 5)
        # running a new scenario still leaves them out
        self.assertEqual(len(self.treatment_goal.get_raster_datalayers()), 4)

    def test_get_raster_datalayers_keeps_deleted_custom_datalayers(self):
        constraints_datalayers = DataLayerFactory.create_batch(
            size=2, type=DataLayerType.RASTER
        )
        scenario = ScenarioFactory(
            type=ScenarioType.CUSTOM,
            with_priorities=self.datalayers[:2],
            with_cobenefits=self.datalayers[2:],
            with_constraints=constraints_datalayers,
        )
        self.datalayers[0].delete()
        self.datalayers[3].delete()
        constraints_datalayers[0].delete()

        self.assertEqual(len(scenario.get_raster_datalayers()), 7)

    def test_get_raster_datalayers_skips_usages_removed_from_the_goal(self):
        scenario = ScenarioFactory(
            type=ScenarioType.PRESET, treatment_goal=self.treatment_goal
        )
        self.treatment_goal.datalayer_usages.filter(
            datalayer=self.datalayers[0]
        ).first().delete()

        self.assertEqual(len(scenario.get_raster_datalayers()), 4)

    def test_scenario_can_have_parent(self):
        parent = ScenarioFactory.create()
        child = ScenarioFactory.create(parent=parent)

        self.assertEqual(child.parent, parent)
        self.assertIn(child, parent.children.all())

    def test_sub_unit_datalayer_returns_none_without_config_value(self):
        scenario = ScenarioFactory(configuration={})

        self.assertIsNone(scenario.sub_unit_datalayer)

    def test_sub_unit_datalayer_returns_configured_datalayer(self):
        datalayer = DataLayerFactory.create(type=DataLayerType.VECTOR)
        scenario = ScenarioFactory(configuration={"sub_units_layer": datalayer.pk})

        self.assertEqual(scenario.sub_unit_datalayer, datalayer)

    def test_sub_unit_datalayer_returns_none_for_missing_datalayer_id(self):
        scenario = ScenarioFactory(configuration={"sub_units_layer": 99999999})

        self.assertIsNone(scenario.sub_unit_datalayer)
