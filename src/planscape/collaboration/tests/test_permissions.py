from django.test import TestCase
from django.contrib.auth.models import User
from collaboration.permissions import (
    CollaboratorPermission,
    PlanningAreaPermission,
    ScenarioPermission,
)
from collaboration.models import Role
from planning.models import PlanningArea, Scenario
from planning.tests.factories import PlanningAreaFactory
from workspaces.access import PLANNING_AREA_ROLES
from workspaces.tests.factories import UserAccessWorkspaceFactory, WorkspaceFactory


class PermissionsTest(TestCase):
    def setUp(self):
        # create user
        self.user = self.setUser("test-user")
        # create second user (invitee)
        self.invitee = self.setUser("test-invitee")

        # create planning area
        self.planning_area = PlanningArea.objects.create(
            user=self.user,
            workspace=WorkspaceFactory.create(created_by=self.user),
            name="Test Planning Area",
            region_name="sierra-nevada",
            geometry=None,
            notes="",
        )
        self.planning_area.save()

        # create scenario
        self.scenario = Scenario.objects.create(
            user=self.user, planning_area=self.planning_area, name="a scenario"
        )
        self.scenario.save()

    def setUser(self, username):
        user = User.objects.create(username=username)
        user.set_password("12345")
        user.save()
        return user

    def create_collaborator_record(self, role: Role):
        workspace_role = {
            planning_area_role: workspace_role
            for workspace_role, planning_area_role in PLANNING_AREA_ROLES.items()
        }[role]
        UserAccessWorkspaceFactory(
            user=self.invitee,
            workspace=self.planning_area.workspace,
            role=workspace_role,
        )

    # Viewing Planning Area

    def test_creator_can_view_planning_area(self):
        self.assertTrue(PlanningAreaPermission.can_view(self.user, self.planning_area))

    def test_not_invited_cannot_view_planning_area(self):
        self.assertFalse(
            PlanningAreaPermission.can_view(self.invitee, self.planning_area)
        )

    def test_viewer_can_view_planning_area(self):
        self.create_collaborator_record(Role.VIEWER)
        self.assertTrue(
            PlanningAreaPermission.can_view(self.invitee, self.planning_area)
        )

    def test_collaborator_can_view_planning_area(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        self.assertTrue(
            PlanningAreaPermission.can_view(self.invitee, self.planning_area)
        )

    def test_owner_can_view_planning_area(self):
        self.create_collaborator_record(Role.OWNER)
        self.assertTrue(
            PlanningAreaPermission.can_view(self.invitee, self.planning_area)
        )

    # Changing Planning Area

    def test_creator_can_change_planning_area(self):
        self.assertTrue(
            PlanningAreaPermission.can_change(self.user, self.planning_area)
        )

    def test_not_invited_cannot_change_planning_area(self):
        self.assertFalse(
            PlanningAreaPermission.can_change(self.invitee, self.planning_area)
        )

    def test_viewer_cannot_change_planning_area(self):
        self.create_collaborator_record(Role.VIEWER)
        self.assertFalse(
            PlanningAreaPermission.can_change(self.invitee, self.planning_area)
        )

    def test_collaborator_cannot_change_planning_area(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        self.assertFalse(
            PlanningAreaPermission.can_change(self.invitee, self.planning_area)
        )

    def test_owner_can_change_planning_area(self):
        self.create_collaborator_record(Role.OWNER)
        self.assertTrue(
            PlanningAreaPermission.can_change(self.invitee, self.planning_area)
        )

    # Viewing Scenarios

    def test_creator_can_view_scenario(self):
        self.assertTrue(ScenarioPermission.can_view(self.user, self.scenario))

    def test_not_invited_cannot_view_scenario(self):
        self.assertFalse(ScenarioPermission.can_view(self.invitee, self.scenario))

    def test_viewer_can_view_scenario(self):
        self.create_collaborator_record(Role.VIEWER)
        self.assertTrue(ScenarioPermission.can_view(self.invitee, self.scenario))

    def test_collaborator_can_view_scenario(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        self.assertTrue(ScenarioPermission.can_view(self.invitee, self.scenario))

    def test_owner_can_view_scenario(self):
        self.create_collaborator_record(Role.OWNER)
        self.assertTrue(ScenarioPermission.can_view(self.invitee, self.scenario))

    # Adding Scenarios

    def test_creator_can_add_scenario(self):
        self.assertTrue(ScenarioPermission.can_add(self.user, self.scenario))

    def test_not_invited_cannot_add_scenario(self):
        self.assertFalse(ScenarioPermission.can_add(self.invitee, self.scenario))

    def test_viewer_cannot_add_scenario(self):
        self.create_collaborator_record(Role.VIEWER)
        self.assertFalse(ScenarioPermission.can_add(self.invitee, self.scenario))

    def test_collaborator_can_add_scenario(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        self.assertTrue(ScenarioPermission.can_add(self.invitee, self.scenario))

    def test_owner_can_add_scenario(self):
        self.create_collaborator_record(Role.OWNER)
        self.assertTrue(ScenarioPermission.can_add(self.invitee, self.scenario))

    # Change (Archive/Rename) Scenarios

    def test_creator_can_change_scenario(self):
        self.assertTrue(ScenarioPermission.can_change(self.user, self.scenario))

    def test_not_invited_cannot_change_scenario(self):
        self.assertFalse(ScenarioPermission.can_change(self.invitee, self.scenario))

    def test_viewer_cannot_change_scenario(self):
        self.create_collaborator_record(Role.VIEWER)
        self.assertFalse(ScenarioPermission.can_change(self.invitee, self.scenario))

    def test_collaborator_cannot_change_scenario(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        self.assertFalse(ScenarioPermission.can_change(self.invitee, self.scenario))

    def test_owner_and_scenario_creator_can_change_scenario(self):
        self.create_collaborator_record(Role.OWNER)
        # create a scenario with this user
        scenario = Scenario.objects.create(
            user=self.invitee,
            planning_area=self.planning_area,
            name="a different scenario",
        )
        scenario.save()
        # assert that it can archive as it created the scenario
        self.assertTrue(ScenarioPermission.can_change(self.invitee, scenario))

    def test_collaborator_and_scenario_creator_can_change_scenario(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        # create a scenario with this user
        scenario = Scenario.objects.create(
            user=self.invitee,
            planning_area=self.planning_area,
            name="a different scenario",
        )
        scenario.save()
        # assert that it can archive even as collaborator
        self.assertTrue(ScenarioPermission.can_change(self.invitee, scenario))

    # Delete scenarios
    def test_creator_can_delete_scenarios(self):
        self.assertTrue(ScenarioPermission.can_remove(self.user, self.scenario))

    def test_not_invited_cannot_delete_scenarios(self):
        self.assertFalse(ScenarioPermission.can_remove(self.invitee, self.scenario))

    def test_viewer_cannot_delete_scenarios(self):
        self.create_collaborator_record(Role.VIEWER)
        self.assertFalse(ScenarioPermission.can_remove(self.invitee, self.scenario))

    def test_collaborator_cannot_delete_scenarios(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        self.assertFalse(ScenarioPermission.can_remove(self.invitee, self.scenario))

    def test_collaborator_cannot_delete_own_scenario(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        scenario = Scenario.objects.create(
            user=self.invitee,
            planning_area=self.planning_area,
            name="collaborator owned scenario",
        )
        self.assertFalse(ScenarioPermission.can_remove(self.invitee, scenario))

    def test_owner_can_delete_scenarios(self):
        self.create_collaborator_record(Role.OWNER)
        self.assertTrue(ScenarioPermission.can_remove(self.invitee, self.scenario))

    # View Collaborators

    def test_creator_can_view_collaborators(self):
        self.assertTrue(CollaboratorPermission.can_view(self.user, self.planning_area))

    def test_not_invited_cannot_view_collaborator(self):
        self.assertFalse(
            CollaboratorPermission.can_view(self.invitee, self.planning_area)
        )

    def test_viewer_cannot_view_collaborator(self):
        self.create_collaborator_record(Role.VIEWER)
        self.assertFalse(
            CollaboratorPermission.can_view(self.invitee, self.planning_area)
        )

    def test_collaborator_cannot_view_collaborator(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        self.assertFalse(
            CollaboratorPermission.can_view(self.invitee, self.planning_area)
        )

    def test_owner_can_view_collaborator(self):
        self.create_collaborator_record(Role.OWNER)
        self.assertTrue(
            CollaboratorPermission.can_view(self.invitee, self.planning_area)
        )

    # Add Collaborators

    def test_creator_can_add_collaborators(self):
        self.assertTrue(CollaboratorPermission.can_add(self.user, self.planning_area))

    def test_not_invited_cannot_add_collaborator(self):
        self.assertFalse(
            CollaboratorPermission.can_add(self.invitee, self.planning_area)
        )

    def test_viewer_cannot_add_collaborator(self):
        self.create_collaborator_record(Role.VIEWER)
        self.assertFalse(
            CollaboratorPermission.can_add(self.invitee, self.planning_area)
        )

    def test_collaborator_cannot_add_collaborator(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        self.assertFalse(
            CollaboratorPermission.can_add(self.invitee, self.planning_area)
        )

    def test_owner_can_add_collaborator(self):
        self.create_collaborator_record(Role.OWNER)
        self.assertTrue(
            CollaboratorPermission.can_add(self.invitee, self.planning_area)
        )

    # Change Collaborators

    def test_creator_can_change_collaborators(self):
        self.assertTrue(
            CollaboratorPermission.can_change(self.user, self.planning_area)
        )

    def test_not_invited_cannot_change_collaborator(self):
        self.assertFalse(
            CollaboratorPermission.can_change(self.invitee, self.planning_area)
        )

    def test_viewer_cannot_change_collaborator(self):
        self.create_collaborator_record(Role.VIEWER)
        self.assertFalse(
            CollaboratorPermission.can_change(self.invitee, self.planning_area)
        )

    def test_collaborator_cannot_change_collaborator(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        self.assertFalse(
            CollaboratorPermission.can_change(self.invitee, self.planning_area)
        )

    def test_owner_can_change_collaborator(self):
        self.create_collaborator_record(Role.OWNER)
        self.assertTrue(
            CollaboratorPermission.can_change(self.invitee, self.planning_area)
        )

    # Delete Collaborators

    def test_creator_can_delete_collaborators(self):
        self.assertTrue(
            CollaboratorPermission.can_remove(self.user, self.planning_area)
        )

    def test_not_invited_cannot_delete_collaborator(self):
        self.assertFalse(
            CollaboratorPermission.can_remove(self.invitee, self.planning_area)
        )

    def test_viewer_cannot_delete_collaborator(self):
        self.create_collaborator_record(Role.VIEWER)
        self.assertFalse(
            CollaboratorPermission.can_remove(self.invitee, self.planning_area)
        )

    def test_collaborator_cannot_delete_collaborator(self):
        self.create_collaborator_record(Role.COLLABORATOR)
        self.assertFalse(
            CollaboratorPermission.can_remove(self.invitee, self.planning_area)
        )

    def test_owner_can_delete_collaborator(self):
        self.create_collaborator_record(Role.OWNER)
        self.assertTrue(
            CollaboratorPermission.can_remove(self.invitee, self.planning_area)
        )


class PlanningAreaPermisssionsTest(TestCase):
    def setUp(self):
        # create user
        self.user = self.setUser("test-creator")
        # create second user (invitee)
        self.invitee = self.setUser("test-invitee")

        # create multiple planning areas...
        self.planning_area_created = PlanningAreaFactory.create(
            user=self.invitee,
            name="User Created This Planning Area",
            region_name="sierra-nevada",
            geometry=None,
            notes="",
        )

        self.planning_area_owned = PlanningAreaFactory.create(
            user=self.user,
            name="User is an Owner of This Area",
            region_name="sierra-nevada",
            geometry=None,
            notes="",
            owners=[self.invitee],
        )

        self.planning_area_editable = PlanningAreaFactory.create(
            user=self.user,
            name="User Can Edit This Area",
            region_name="sierra-nevada",
            geometry=None,
            notes="",
            collaborators=[self.invitee],
        )

        self.planning_area_viewable = PlanningAreaFactory.create(
            user=self.user,
            name="User Can View This Area",
            region_name="sierra-nevada",
            geometry=None,
            notes="",
            viewers=[self.invitee],
        )

        self.planning_area_noperms = PlanningAreaFactory.create(
            user=self.user,
            name="User Has no Access to Area",
            region_name="sierra-nevada",
            geometry=None,
            notes="",
        )

    def setUser(self, username):
        user = User.objects.create(username=username)
        user.set_password("12345")
        user.save()
        return user

    def test_get_planningareas_for_user(self):
        areas = PlanningArea.objects.list_by_user(self.invitee)
        self.assertEqual(len(areas), 4)

        view_name = "User Can View This Area"
        view_result = next((a for a in areas if a.name == view_name), None)
        self.assertIsNotNone(view_result)

        edit_name = "User Can Edit This Area"
        edit_result = next((a for a in areas if a.name == edit_name), None)
        self.assertIsNotNone(edit_result)

        noperms_name = "User Has no Access to Area"
        noperms_result = next((a for a in areas if a.name == noperms_name), None)
        self.assertIsNone(noperms_result)
