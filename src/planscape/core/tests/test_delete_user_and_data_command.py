from io import StringIO
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from planning.models import ProjectArea, Scenario
from workspaces.models import UserAccessWorkspace, Workspace

from planning.tests.factories import (
    ProjectAreaFactory,
    ScenarioFactory,
    UserFactory,
)
from workspaces.tests.factories import WorkspaceFactory, UserAccessWorkspaceFactory


User = get_user_model()


def run_command(*args, **kwargs) -> str:
    out = StringIO()
    call_command("delete_user_and_records", *args, stdout=out, **kwargs)
    return out.getvalue()


class DeleteUserDataTest(TestCase):
    def setUp(self):
        self.deletable_user = UserFactory.create(email="delete-me@example.example")
        self.other_user = UserFactory.create(email="keep-me@example.example")

        self.scenario = ScenarioFactory.create(user=self.deletable_user)

        self.project_area = ProjectAreaFactory.create(scenario=self.scenario)
        self.workspace = WorkspaceFactory.create()
        UserAccessWorkspaceFactory.create(
            user=self.deletable_user, workspace=self.workspace, role="OWNER"
        )

        self.other_scenario = ScenarioFactory.create(user=self.other_user)
        self.other_project_area = ProjectAreaFactory.create(
            scenario=self.other_scenario
        )
        self.other_workspace = WorkspaceFactory.create()
        self.other_access = UserAccessWorkspaceFactory.create(
            user=self.other_user, workspace=self.other_workspace, role="OWNER"
        )

    # 

    def test_resolves_by_username_field(self):
        run_command(getattr(self.deletable_user, User.USERNAME_FIELD), "--yes")
        self.assertFalse(User.objects.filter(pk=self.deletable_user.pk).exists())

    def test_resolves_by_numeric_id(self):
        run_command(str(self.deletable_user.pk), "--yes")
        self.assertFalse(User.objects.filter(pk=self.deletable_user.pk).exists())

    def test_unknown_user_raises(self):
        with self.assertRaisesMessage(CommandError, "No user matching"):
            run_command("nobody@example.com", "--yes")

    # Test that the dry run is really just a dry run

    def test_dry_run_deletes_nothing(self):
        output = run_command(str(self.deletable_user.pk), "--dry-run")

        self.assertIn("Dry run: nothing deleted.", output)
        self.assertTrue(User.objects.filter(pk=self.deletable_user.pk).exists())
        self.assertTrue(ProjectArea.objects.filter(pk=self.project_area.pk).exists())
        self.assertTrue(Scenario.objects.filter(pk=self.scenario.pk).exists())
        self.assertTrue(Workspace.objects.filter(pk=self.workspace.pk).exists())

    def test_dry_run_lists_counts_per_group(self):
        output = run_command(str(self.deletable_user.pk), "--dry-run")

        self.assertIn("Project areas: 1", output)
        self.assertIn("Scenarios: 1", output)
        self.assertIn("Workspaces: 1", output)

    def test_dry_run_prints_zero_counts_for_empty_groups(self):
        empty_user = UserFactory.create(email="empty@example.example")

        output = run_command(str(empty_user.pk), "--dry-run")

        self.assertIn("Project areas: 0", output)
        self.assertIn("Scenarios: 0", output)
        self.assertIn("Workspaces: 0", output)

    def test_dry_run_does_not_prompt(self):
        with mock.patch("builtins.input") as fake_input:
            run_command(str(self.deletable_user.pk), "--dry-run")
        fake_input.assert_not_called()

    # Test various args and non-args

    def test_declining_confirmation_aborts(self):
        with mock.patch("builtins.input", return_value="n"):
            output = run_command(str(self.deletable_user.pk))

        self.assertIn("Aborted.", output)
        self.assertTrue(User.objects.filter(pk=self.deletable_user.pk).exists())
        self.assertTrue(Workspace.objects.filter(pk=self.workspace.pk).exists())

    def test_empty_answer_defaults_to_no(self):
        with mock.patch("builtins.input", return_value=""):
            run_command(str(self.deletable_user.pk))
        self.assertTrue(User.objects.filter(pk=self.deletable_user.pk).exists())

    def test_accepting_confirmation_deletes(self):
        with mock.patch("builtins.input", return_value="y"):
            output = run_command(str(self.deletable_user.pk))

        self.assertIn("Done.", output)
        self.assertFalse(User.objects.filter(pk=self.deletable_user.pk).exists())

    def test_yes_flag_skips_prompt(self):
        with mock.patch("builtins.input") as fake_input:
            run_command(str(self.deletable_user.pk), "--yes")
        fake_input.assert_not_called()

    # Test that we delete what we expect to delete

    def test_deletes_user_and_all_owned_records(self):
        run_command(str(self.deletable_user.pk), "--yes")

        self.assertFalse(User.objects.filter(pk=self.deletable_user.pk).exists())
        self.assertFalse(ProjectArea.objects.filter(pk=self.project_area.pk).exists())
        self.assertFalse(Scenario.objects.filter(pk=self.scenario.pk).exists())
        self.assertFalse(Workspace.objects.filter(pk=self.workspace.pk).exists())

    def test_deletes_access_rows_of_deleted_workspace(self):
        run_command(str(self.deletable_user.pk), "--yes")

        self.assertFalse(
            UserAccessWorkspace.objects.filter(workspace_id=self.workspace.pk).exists()
        )

    def test_leaves_other_users_data_untouched(self):
        run_command(str(self.deletable_user.pk), "--yes")

        self.assertTrue(User.objects.filter(pk=self.other_user.pk).exists())
        self.assertTrue(
            ProjectArea.objects.filter(pk=self.other_project_area.pk).exists()
        )
        self.assertTrue(Scenario.objects.filter(pk=self.other_scenario.pk).exists())
        self.assertTrue(Workspace.objects.filter(pk=self.other_workspace.pk).exists())
        self.assertTrue(
            UserAccessWorkspace.objects.filter(pk=self.other_access.pk).exists()
        )

    def test_reports_totals(self):
        output = run_command(str(self.deletable_user.pk), "--yes")

        # keys come from QuerySet.delete(), i.e. "app_label.ModelName"
        self.assertIn("planning.ProjectArea: 1", output)
        self.assertIn("planning.Scenario: 1", output)
        self.assertIn("workspaces.Workspace: 1", output)
        self.assertIn("workspaces.UserAccessWorkspace: 1", output)

    def test_rolls_back_everything_if_user_delete_fails(self):
        with mock.patch.object(User, "delete", side_effect=RuntimeError("boom")):
            with self.assertRaises(RuntimeError):
                run_command(str(self.deletable_user.pk), "--yes")

        # the leaf deletes ran first, but the transaction should have undone them
        self.assertTrue(User.objects.filter(pk=self.deletable_user.pk).exists())
        self.assertTrue(ProjectArea.objects.filter(pk=self.project_area.pk).exists())
        self.assertTrue(Scenario.objects.filter(pk=self.scenario.pk).exists())
        self.assertTrue(Workspace.objects.filter(pk=self.workspace.pk).exists())

    # Test workspace deletions -- maybe reassign to a collaborator?

    def test_shared_owned_workspace_is_kept(self):
        UserAccessWorkspaceFactory.create(
            user=self.other_user, workspace=self.workspace, role="COLLABORATOR"
        )

        output = run_command(str(self.deletable_user.pk), "--yes")

        self.assertIn("Skipping shared workspaces", output)
        self.assertFalse(User.objects.filter(pk=self.deletable_user.pk).exists())
        self.assertTrue(Workspace.objects.filter(pk=self.workspace.pk).exists())
        # the other user keeps access; only the deleted user's row cascades away
        self.assertTrue(
            UserAccessWorkspace.objects.filter(
                workspace_id=self.workspace.pk, user=self.other_user
            ).exists()
        )
        self.assertFalse(
            UserAccessWorkspace.objects.filter(user_id=self.deletable_user.pk).exists()
        )

    def test_dry_run_reports_skipped_shared_workspace(self):
        UserAccessWorkspaceFactory.create(
            user=self.other_user, workspace=self.workspace, role="VIEWER"
        )

        output = run_command(str(self.deletable_user.pk), "--dry-run")

        self.assertIn("Skipping shared workspaces", output)
        self.assertIn("Workspaces: 0", output)
        self.assertTrue(Workspace.objects.filter(pk=self.workspace.pk).exists())

    def test_non_owner_access_does_not_delete_workspace(self):
        UserAccessWorkspaceFactory.create(
            user=self.deletable_user, workspace=self.other_workspace, role="COLLABORATOR"
        )

        run_command(str(self.deletable_user.pk), "--yes")

        self.assertTrue(Workspace.objects.filter(pk=self.other_workspace.pk).exists())
        self.assertFalse(
            UserAccessWorkspace.objects.filter(user_id=self.deletable_user.pk).exists()
        )
