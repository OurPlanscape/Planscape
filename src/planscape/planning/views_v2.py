import logging

from core.serializers import MultiSerializerMixin
from datasets.models import DataLayer, hydrate_category_ancestors
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Prefetch, Q
from django.db.models.expressions import RawSQL
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from funding_report.events import publish_report_event
from funding_report.models import (
    FundingOpportunityReport,
    FundingOpportunityReportInvite,
    FundingOpportunityReportRun,
    FundingOpportunityReportSharedLink,
    FundingOpportunityReportStatus,
)
from funding_report.openapi_examples import (
    FLAME_LENGTH_REDUCTION_RESPONSE_EXAMPLE,
    FUNDING_OPPORTUNITY_REPORT_RESPONSE_EXAMPLE,
)
from funding_report.serializers import (
    FundingOpportunityReportInviteSharedLinkRequestSerializer,
    FundingOpportunityReportInviteSharedLinkResponseSerializer,
    FundingOpportunityReportPublicUrlResponseSerializer,
    FundingOpportunityReportSerializer,
    FundingOpportunityReportSharedLinkQuerySerializer,
    FundingReportAETImprovementRequestSerializer,
    FundingReportAETImprovementResponseSerializer,
    FundingReportFlameLengthReductionRequestSerializer,
    FundingReportFlameLengthReductionResponseSerializer,
)
from funding_report.services import (
    calculate_aet_improvement,
    calculate_funding_report_flame_length_reduction,
    merge_aet_improvement_into_results,
)
from core.flags import feature_enabled
from funding_report.tasks import (
    async_generate_funding_report_geopackage,
    run_funding_opportunity_report,
    run_funding_opportunity_report_with_burn_emmulator,
    send_funding_opportunity_report_shared_link,
)
from modules.base import compute_scenario_capabilities
from planscape.analytics import track_event
from planscape.filters import TrackedFilterBackend
from planscape.serializers import BaseErrorMessageSerializer
from rest_framework import mixins, pagination, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.filters import OrderingFilter
from rest_framework.response import Response
from rest_framework.viewsets import ReadOnlyModelViewSet

from planning.events import publish_planning_area_event, publish_scenario_event
from planning.filters import (
    PlanningAreaFilter,
    PlanningAreaOrderingFilter,
    ScenarioFilter,
    ScenarioOrderingFilter,
    TreatmentGoalFilter,
)
from planning.models import (
    GeoPackageStatus,
    PlanningArea,
    ProjectArea,
    Scenario,
    ScenarioPlanningApproach,
    ScenarioResultStatus,
    ScenarioType,
    ScenarioVersion,
    TreatmentGoal,
    TreatmentGoalUsesDataLayer,
)
from planning.permissions import PlanningAreaViewPermission, ScenarioViewPermission
from planning.serializers import (
    AvailableStandsSerializer,
    CreatePlanningAreaSerializer,
    CreateScenarioV2Serializer,
    GetAvailableStandsSerializer,
    ListCreatorSerializer,
    ListPlanningAreaSerializer,
    ListScenarioSerializer,
    PatchScenarioV3Serializer,
    PlanningAreaSerializer,
    ProjectAreaSerializer,
    ScenarioAndProjectAreasSerializer,
    ScenarioConfigurationDetailsSerializer,
    ScenarioSerializer,
    ScenarioV2Serializer,
    ScenarioV3Serializer,
    SubUnitsDetailsParamsSerializer,
    TreatableStandsSerializer,
    TreatmentGoalSerializer,
    UpdatePlanningAreaSerializer,
    UploadedScenarioDataSerializer,
    UpsertConfigurationV2Serializer,
    UpsertScenarioV3Serializer,
)
from planning.services import (
    calculate_child_project_areas,
    clone_scenario,
    create_config,
    create_planning_area,
    create_scenario,
    create_scenario_from_upload,
    delete_planning_area,
    delete_scenario,
    get_available_stands,
    get_forsys_input_stands,
    get_scenario_configuration_details,
    get_sub_units_details,
    is_project_areas_child,
    toggle_scenario_status,
    trigger_scenario_run,
    validate_scenario_configuration,
)
from planning.tasks import async_generate_scenario_geopackage

User = get_user_model()
logger = logging.getLogger(__name__)


@extend_schema_view(
    list=extend_schema(description="List Planning Area."),
    retrieve=extend_schema(
        description="Detail a Planning Area.",
        responses={200: PlanningAreaSerializer, 404: BaseErrorMessageSerializer},
    ),
    destroy=extend_schema(
        description="Delete a Planning Area.",
        responses={204: None, 404: BaseErrorMessageSerializer},
    ),
    update=extend_schema(
        description="Update Planning Area.",
        responses={200: PlanningAreaSerializer, 404: BaseErrorMessageSerializer},
    ),
    partial_update=extend_schema(
        description="Update Planning Area.",
        responses={200: PlanningAreaSerializer, 404: BaseErrorMessageSerializer},
    ),
)
class PlanningAreaViewSet(viewsets.ModelViewSet):
    # this member is configured for instrospection and swagger automcatic generation
    queryset = PlanningArea.objects.none()
    permission_classes = [PlanningAreaViewPermission]
    ordering_fields = [
        "area_acres",
        "created_at",
        "creator",
        "full_name",
        "name",
        "region_name",
        "latest_updated",
        "updated_at",
        "user",
    ]
    serializer_class = PlanningAreaSerializer
    serializer_classes = {
        "create": CreatePlanningAreaSerializer,
        "list": ListPlanningAreaSerializer,
        "retrieve": PlanningAreaSerializer,
        "update": UpdatePlanningAreaSerializer,
        "partial_update": UpdatePlanningAreaSerializer,
    }
    pagination_class = pagination.LimitOffsetPagination
    filterset_class = PlanningAreaFilter
    filter_backends = [
        TrackedFilterBackend,
        PlanningAreaOrderingFilter,
        OrderingFilter,
    ]

    def get_serializer_class(self):
        return (
            self.serializer_classes.get(self.action, self.serializer_class)
            or self.serializer_class
        )

    def get_queryset(self):
        user = self.request.user
        qs = PlanningArea.objects.list_for_api(user=user).select_related(
            "user", "workspace"
        )
        return qs

    def perform_update(self, serializer):
        instance = self.get_object()
        instance.updated_at = timezone.now()
        instance.save(update_fields=["updated_at"])
        super().perform_update(serializer)
        publish_planning_area_event(
            "planning.planning_area.updated",
            serializer.instance,
            actor=self.request.user,
        )

    @extend_schema(description="Create Planning Area.")
    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        planning_area = create_planning_area(**serializer.validated_data)
        out_serializer = PlanningAreaSerializer(
            instance=planning_area,
            context={
                "request": request,
            },
        )
        headers = self.get_success_headers(out_serializer.data)
        return Response(
            out_serializer.data,
            status=status.HTTP_201_CREATED,
            headers=headers,
        )

    def perform_destroy(self, instance):
        delete_planning_area(
            user=self.request.user,
            planning_area=instance,
        )


@extend_schema_view(
    list=extend_schema(description="List Scenarios."),
    retrieve=extend_schema(
        description="Detail a Scenario.",
        responses={200: ScenarioSerializer, 404: BaseErrorMessageSerializer},
    ),
    destroy=extend_schema(
        description="Delete a Scenario.",
        responses={204: None, 404: BaseErrorMessageSerializer},
    ),
    update=extend_schema(
        description="Update Scenario.",
        responses={200: ScenarioSerializer, 404: BaseErrorMessageSerializer},
    ),
    partial_update=extend_schema(
        description="Update Scenario.",
        responses={200: ScenarioSerializer, 404: BaseErrorMessageSerializer},
    ),
    create=extend_schema(
        description=(
            "Create a Scenario. "
            "In the `configuration` JSON, users can include a `seed` (integer) "
            "to make ForSys runs reproducible."
        ),
        responses={
            201: ScenarioSerializer,
            400: BaseErrorMessageSerializer,
        },
    ),
)
class ScenarioViewSet(MultiSerializerMixin, viewsets.ModelViewSet):
    queryset = Scenario.objects.none()
    permission_classes = [ScenarioViewPermission]
    ordering_fields = [
        "name",
        "created_at",
        "id",
        "status",
        "budget",
        "acres",
        "completed_at",
    ]
    serializer_class = ScenarioSerializer
    serializer_classes = {
        "list": ListScenarioSerializer,
        "create": CreateScenarioV2Serializer,
        "partial_update": UpsertScenarioV3Serializer,
        "create_draft": UpsertScenarioV3Serializer,
    }

    filterset_class = ScenarioFilter
    filter_backends = [
        TrackedFilterBackend,
        ScenarioOrderingFilter,
    ]

    def get_queryset(self):
        user = self.request.user
        draft_status = Q(result_status=ScenarioResultStatus.DRAFT) | Q(
            results__status=ScenarioResultStatus.DRAFT
        )

        qs = (
            Scenario.objects.list_by_user(user=user)
            .filter(Q(user=user) | ~draft_status)
            .select_related(
                "planning_area",
                "user",
                "results",
            )
            .prefetch_related("project_areas")
        )
        if self.action == "list":
            qs = qs.filter(parent__isnull=True)
        return qs

    @action(methods=["get"], detail=True, url_path="children")
    def children(self, request, pk=None):
        parent = self.get_object()

        children = self.filter_queryset(self.get_queryset().filter(parent=parent))

        serializer = ListScenarioSerializer(
            children,
            many=True,
            context={"request": request},
        )
        return Response(serializer.data, status=status.HTTP_200_OK)

    def validate_parent_scenario(self, parent):
        if not parent:
            return None

        parent = get_object_or_404(
            self.get_queryset().filter(parent__isnull=True),
            pk=parent.pk,
        )

        if parent.type != ScenarioType.PROJECT_AREAS:
            raise DRFValidationError(
                {"parent": ["Parent scenario must be a Project Areas scenario."]}
            )

        return parent

    @extend_schema(description="Retrieve a Scenario (auto-detects version).")
    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        version = getattr(instance, "version", None)
        if version == ScenarioVersion.V3:
            serializer = ScenarioV3Serializer(instance, context={"request": request})
        else:
            serializer = ScenarioV2Serializer(instance, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)

    @extend_schema(description="Create a Scenario.")
    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        scenario = create_scenario(**serializer.validated_data)

        out_serializer = ScenarioV2Serializer(instance=scenario)

        headers = self.get_success_headers(out_serializer.data)
        return Response(
            out_serializer.data,
            status=status.HTTP_201_CREATED,
            headers=headers,
        )

    @action(detail=False, methods=["post"], url_path="draft")
    def create_draft(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        parent = self.validate_parent_scenario(serializer.validated_data.get("parent"))

        scenario_type = serializer.validated_data.get("type") or ScenarioType.PRESET

        configuration_data = create_config(
            targets=serializer.validated_data.get("targets") or {},
            constraints=[],
            included_areas=[],
            excluded_areas=[],
            priorities=[],
            cobenefits=[],
            planning_approach=ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
            if parent
            else None,
        )

        validated_data = {
            **serializer.validated_data,
            "configuration": configuration_data,
            "type": scenario_type,
        }

        if parent:
            validated_data["parent"] = parent
            validated_data["planning_area"] = parent.planning_area
            validated_data["planning_approach"] = (
                ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
            )

        # one transaction, so the created event carries the draft status
        with transaction.atomic():
            scenario = create_scenario(**validated_data)

            if hasattr(scenario, "result_status"):
                scenario.results.status = ScenarioResultStatus.DRAFT
                scenario.results.save()
                scenario.refresh_from_db()

        out_serializer = ScenarioV3Serializer(instance=scenario)

        headers = self.get_success_headers(out_serializer.data)
        return Response(
            out_serializer.data,
            status=status.HTTP_201_CREATED,
            headers=headers,
        )

    def perform_destroy(self, instance):
        delete_scenario(
            user=self.request.user,
            scenario=instance,
        )

    def update(self, request, *args, **kwargs):
        response = super().update(request, *args, **kwargs)
        publish_scenario_event(
            "planning.scenario.updated", self.get_object(), actor=request.user
        )
        return response

    def get_serializer_class(self):
        return (
            self.serializer_classes.get(self.action, self.serializer_class)
            or self.serializer_class
        )

    @extend_schema(description="Toggle status of a Scenario.")
    @action(methods=["post"], detail=True)
    def toggle_status(self, request, pk=None):
        scenario = self.get_object()
        toggle_scenario_status(scenario, self.request.user)
        serializer = ScenarioSerializer(instance=scenario)
        return Response(data=serializer.data)

    @action(methods=["POST"], detail=False)
    def upload_shapefiles(self, request, pk=None, *args, **kwargs):
        from planscape.exceptions import InvalidGeometry
        from rest_framework.exceptions import ValidationError as DRFValidationError

        serializer = UploadedScenarioDataSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        try:
            new_scenario = create_scenario_from_upload(
                validated_data=serializer.validated_data,
                user=request.user,
            )
        except (InvalidGeometry, ValueError) as e:
            raise DRFValidationError({"global": [str(e)]})
        out_serializer = ScenarioAndProjectAreasSerializer(instance=new_scenario)
        return Response(
            out_serializer.data,
            status=status.HTTP_201_CREATED,
        )

    @extend_schema(description="Clone a scenario by id")
    @action(methods=["POST"], detail=True, url_path="clone")
    def clone(self, request, pk=None):
        source = self.get_object()

        name = request.data.get("name")

        new_scenario = clone_scenario(
            original_scenario_id=source.pk, user=request.user, name=name
        )

        out = ScenarioV3Serializer(
            instance=new_scenario,
            context=self.get_serializer_context(),
        )
        return Response(
            out.data,
            status=status.HTTP_201_CREATED,
            headers=self.get_success_headers(out.data),
        )

    @extend_schema(description="Update Scenario's configuration.")
    @action(
        methods=["patch"],
        detail=True,
        url_path="configuration",
        serializer_class=UpsertConfigurationV2Serializer,
    )
    def patch_configuration(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = UpsertConfigurationV2Serializer(
            instance, data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        instance.refresh_from_db()
        instance.capabilities = compute_scenario_capabilities(instance)
        instance.save(update_fields=["capabilities"])
        response_serializer = ScenarioV2Serializer(instance)
        planning_area = instance.planning_area
        planning_area.updated_at = timezone.now()
        planning_area.save(update_fields=["updated_at"])
        publish_scenario_event(
            "planning.scenario.updated", instance, actor=request.user
        )
        return Response(response_serializer.data)

    @extend_schema(
        description=(
            "Retrieve the Scenario's configuration with every referenced entity "
            "resolved (datalayer names, labels), ready to be displayed."
        ),
        responses={200: ScenarioConfigurationDetailsSerializer},
    )
    @action(methods=["get"], detail=True, url_path="get-configuration")
    def get_configuration(self, request, pk=None):
        scenario = self.get_object()
        details = get_scenario_configuration_details(scenario)
        serializer = ScenarioConfigurationDetailsSerializer(details)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @action(methods=["patch"], detail=True, url_path="draft")
    def patch_draft(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = PatchScenarioV3Serializer(
            instance, data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        if "parent" in serializer.validated_data:
            parent = self.validate_parent_scenario(
                serializer.validated_data.get("parent")
            )
            serializer.validated_data["parent"] = parent

            if parent:
                serializer.validated_data["planning_approach"] = (
                    ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
                )
        configuration_data = serializer.validated_data.get("configuration")
        should_calculate_child_project_areas = (
            "parent" in serializer.validated_data
            or (
                configuration_data is not None
                and (
                    "stand_size" in configuration_data
                    or "included_areas_ids" in configuration_data
                )
            )
        )
        if configuration_data:
            existing = instance.configuration or {}
            incoming_config = create_config(
                stand_size=configuration_data.get("stand_size"),
                targets=configuration_data.get("targets") or {},
                constraints=configuration_data.get("constraints") or [],
                included_areas=configuration_data.get("included_areas_ids") or [],
                excluded_areas=configuration_data.get("excluded_areas_ids") or [],
                priorities=configuration_data.get("priorities") or [],
                cobenefits=configuration_data.get("cobenefits") or [],
                seed=configuration_data.get("seed"),
                planning_approach=configuration_data.get("planning_approach"),
                sub_units_layer=configuration_data.get("sub_units_layer"),
            )
            updated_config = dict(existing)
            for key in configuration_data.keys():
                updated_config[key] = incoming_config.get(key)
            serializer.validated_data["configuration"] = updated_config
        self.perform_update(serializer)
        instance.refresh_from_db()
        if should_calculate_child_project_areas:
            calculate_child_project_areas(instance)
        instance.capabilities = compute_scenario_capabilities(instance)
        instance.save(update_fields=["capabilities"])
        response_serializer = ScenarioV3Serializer(instance)
        planning_area = instance.planning_area
        planning_area.updated_at = timezone.now()
        planning_area.save(update_fields=["updated_at"])
        publish_scenario_event(
            "planning.scenario.updated", instance, actor=request.user
        )
        return Response(response_serializer.data)

    @extend_schema(
        description="Run a Scenario's funding opportunity report.",
        responses={202: FundingOpportunityReportSerializer},
        examples=[FUNDING_OPPORTUNITY_REPORT_RESPONSE_EXAMPLE],
    )
    @action(methods=["post"], detail=True, url_path="run-report")
    def run_report(self, request, pk=None):
        scenario = self.get_object()
        report, created = FundingOpportunityReport.objects.get_or_create(
            scenario=scenario,
            defaults={"created_by": request.user},
        )

        if not created and report.created_by_id != request.user.pk:
            report.created_by = request.user
            report.save(update_fields=["created_by", "updated_at"])

        FundingOpportunityReportRun.objects.create(
            report=report,
            user=request.user,
            email=request.user.email or "",
        )
        publish_report_event(
            "funding_report.report.created", report, actor=request.user
        )

        if feature_enabled("CATASTROPHIC_REDUCTION"):
            run_funding_opportunity_report_with_burn_emmulator.delay(report.pk)
        else:
            run_funding_opportunity_report.delay(report.pk)
        track_event(
            name="planning.funding_report.run",
            properties={
                "scenario_id": scenario.pk,
                "email": request.user.email if request.user else None,
            },
            user_id=request.user.pk,
        )
        serializer = FundingOpportunityReportSerializer(instance=report)
        return Response(serializer.data, status=status.HTTP_202_ACCEPTED)

    @extend_schema(
        description="Get a Scenario's funding opportunity report.",
        responses={200: FundingOpportunityReportSerializer},
        examples=[FUNDING_OPPORTUNITY_REPORT_RESPONSE_EXAMPLE],
    )
    @action(methods=["get"], detail=True, url_path="get-report")
    def get_report(self, request, pk=None):
        scenario = self.get_object()
        report = get_object_or_404(FundingOpportunityReport, scenario=scenario)
        serializer = FundingOpportunityReportSerializer(instance=report)
        return Response(serializer.data)

    @extend_schema(
        description="Get the download URL for a Scenario's funding opportunity report geopackage.",
        responses={
            200: OpenApiTypes.OBJECT,
            404: BaseErrorMessageSerializer,
        },
    )
    @action(
        methods=["get"],
        detail=True,
        url_path="funding-report-download",
        filterset_class=None,
    )
    def funding_report_download_geopackage(self, request, pk=None):
        scenario = self.get_object()
        report = get_object_or_404(FundingOpportunityReport, scenario=scenario)

        if report.geopackage_status == GeoPackageStatus.SUCCEEDED:
            download_url = report.get_geopackage_url()
            if download_url:
                track_event(
                    name="planning.funding_report.geopackage_downloaded",
                    properties={
                        "scenario_id": scenario.pk,
                        "report_id": report.pk,
                        "status": "ready",
                        "email": request.user.email if request.user else None,
                    },
                    user_id=request.user.pk,
                )
                return Response({"status": "ready", "download_url": download_url})
            return Response(
                {"status": "error", "message": "Download URL generation failed"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        elif report.geopackage_status == GeoPackageStatus.PROCESSING:
            return Response(
                {
                    "status": "processing",
                    "message": "Geopackage is being generated. Please try again later.",
                }
            )

        elif report.geopackage_status == GeoPackageStatus.PENDING:
            # Already queued by a previous ask; the client is just polling for
            # status, not making a new request - don't re-track or re-queue.
            return Response(
                {
                    "status": "pending",
                    "message": "Geopackage generation has been queued.",
                }
            )

        else:
            # None or FAILED: this is a genuine new (or retried) ask.
            if report.geopackage_status == GeoPackageStatus.FAILED:
                logger.warning(
                    f"Previous geopackage generation failed for funding report {report.pk}. Trying again."
                )

            report.geopackage_status = GeoPackageStatus.PENDING
            report.save(update_fields=["geopackage_status", "updated_at"])

            async_generate_funding_report_geopackage.delay(report.pk)

            track_event(
                name="planning.funding_report.geopackage_downloaded",
                properties={
                    "scenario_id": scenario.pk,
                    "report_id": report.pk,
                    "status": "generating",
                    "email": request.user.email if request.user else None,
                },
                user_id=request.user.pk,
            )

            return Response(
                {
                    "status": "pending",
                    "message": "Geopackage generation has been queued.",
                }
            )

    @extend_schema(
        description=(
            "Calculate the AET (Actual Evapotranspiration) improvement for a "
            "Scenario's funding report."
        ),
        request=FundingReportAETImprovementRequestSerializer,
        responses={
            200: FundingReportAETImprovementResponseSerializer,
            400: BaseErrorMessageSerializer,
            409: BaseErrorMessageSerializer,
        },
    )
    @action(methods=["post"], detail=True, url_path="aet-improvement")
    def aet_improvement(self, request, pk=None):
        scenario = self.get_object()
        serializer = FundingReportAETImprovementRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        report = FundingOpportunityReport.objects.filter(scenario=scenario).first()
        if not report or report.status != FundingOpportunityReportStatus.SUCCESS:
            return Response(
                {
                    "detail": (
                        "AET improvement can only be calculated after the "
                        "funding report completes successfully."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )

        try:
            aet_result = calculate_aet_improvement(
                report=report,
                percentage=serializer.validated_data["percentage"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        should_regenerate_geopackage = False
        with transaction.atomic():
            locked_report = FundingOpportunityReport.objects.select_for_update().get(
                pk=report.pk
            )
            if locked_report.status == FundingOpportunityReportStatus.SUCCESS:
                locked_report.results = merge_aet_improvement_into_results(
                    locked_report.results, aet_result
                )
                locked_report.save(update_fields=["results", "updated_at"])
                should_regenerate_geopackage = True

        if should_regenerate_geopackage:
            async_generate_funding_report_geopackage.delay(report.pk)
            track_event(
                name="planning.funding_report.aet_improvement_recomputed",
                properties={
                    "scenario_id": scenario.pk,
                    "percentage": serializer.validated_data["percentage"],
                    "email": request.user.email if request.user else None,
                },
                user_id=request.user.pk,
            )

        return Response(aet_result)

    @extend_schema(
        description=(
            "Calculate the flame length reduction for a Scenario's funding "
            "report, given a 'from' and 'to' flame length interval in feet."
        ),
        request=FundingReportFlameLengthReductionRequestSerializer,
        responses={
            200: FundingReportFlameLengthReductionResponseSerializer,
            400: BaseErrorMessageSerializer,
            409: BaseErrorMessageSerializer,
        },
        examples=[FLAME_LENGTH_REDUCTION_RESPONSE_EXAMPLE],
    )
    @action(methods=["post"], detail=True, url_path="flame-length-reduction")
    def flame_length_reduction(self, request, pk=None):
        scenario = self.get_object()
        serializer = FundingReportFlameLengthReductionRequestSerializer(
            data=request.data
        )
        serializer.is_valid(raise_exception=True)

        report = FundingOpportunityReport.objects.filter(scenario=scenario).first()
        if not report or report.status != FundingOpportunityReportStatus.SUCCESS:
            return Response(
                {
                    "detail": (
                        "Flame length reduction can only be calculated after "
                        "the funding report completes successfully."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )

        try:
            results = calculate_funding_report_flame_length_reduction(
                report=report,
                from_ft=serializer.validated_data["from_ft"],
                to_ft=serializer.validated_data["to_ft"],
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        track_event(
            name="planning.funding_report.flame_length_recomputed",
            properties={
                "scenario_id": scenario.pk,
                "from_ft": serializer.validated_data["from_ft"],
                "to_ft": serializer.validated_data["to_ft"],
                "email": request.user.email if request.user else None,
            },
            user_id=request.user.pk,
        )
        return Response(results)

    @extend_schema(description="Trigger a ForSys run for this Scenario (V3 rules).")
    @action(methods=["post"], detail=True, url_path="run")
    def run(self, request, pk=None):
        scenario = self.get_object()

        errors = validate_scenario_configuration(scenario)
        if errors:
            return Response({"errors": errors}, status=status.HTTP_400_BAD_REQUEST)

        # trigger
        trigger_scenario_run(scenario, request.user)

        serializer = ScenarioV3Serializer(instance=scenario)
        return Response(serializer.data, status=status.HTTP_202_ACCEPTED)

    @extend_schema(
        description="Get the download URL for a Scenario's geopackage export.",
        responses={
            200: OpenApiTypes.OBJECT,
            404: BaseErrorMessageSerializer,
        },
    )
    @action(
        methods=["get"],
        detail=True,
        url_path="download-geopackage",
        filterset_class=None,
    )
    def download_geopackage(self, request, pk=None):
        scenario = self.get_object()

        if scenario.geopackage_status == GeoPackageStatus.SUCCEEDED:
            download_url = scenario.get_geopackage_url()
            if download_url:
                track_event(
                    name="planning.scenario.geopackage_downloaded",
                    properties={
                        "scenario_id": scenario.pk,
                        "status": "ready",
                        "email": request.user.email if request.user else None,
                    },
                    user_id=request.user.pk,
                )
                return Response({"status": "ready", "download_url": download_url})
            return Response(
                {"status": "error", "message": "Download URL generation failed"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        elif scenario.geopackage_status == GeoPackageStatus.PROCESSING:
            return Response(
                {
                    "status": "processing",
                    "message": "Geopackage is being generated. Please try again later.",
                }
            )

        elif scenario.geopackage_status == GeoPackageStatus.PENDING:
            # Already queued by a previous ask; the client is just polling for
            # status, not making a new request - don't re-track or re-queue.
            return Response(
                {
                    "status": "pending",
                    "message": "Geopackage generation has been queued.",
                }
            )

        else:
            # None or FAILED: this is a genuine new (or retried) ask.
            retrying_failed = scenario.geopackage_status == GeoPackageStatus.FAILED
            if retrying_failed:
                logger.warning(
                    f"Previous geopackage generation failed for scenario {scenario.pk}. Trying again."
                )

            scenario.geopackage_status = GeoPackageStatus.PENDING
            scenario.save(update_fields=["geopackage_status", "updated_at"])
            publish_scenario_event(
                "planning.scenario.geopackage_status_changed",
                scenario,
                actor=request.user,
            )

            # `async_generate_scenario_geopackage` only proceeds for scenarios
            # already in PENDING status unless told to regenerate - force it
            # here since a FAILED scenario was just reset to PENDING above,
            # not by the periodic task that normally makes that transition.
            async_generate_scenario_geopackage.delay(
                scenario.pk, regenerate=retrying_failed
            )

            track_event(
                name="planning.scenario.geopackage_downloaded",
                properties={
                    "scenario_id": scenario.pk,
                    "status": "generating",
                    "email": request.user.email if request.user else None,
                },
                user_id=request.user.pk,
            )

            return Response(
                {
                    "status": "pending",
                    "message": "Geopackage generation has been queued.",
                }
            )

    @extend_schema(
        description="Sub-Units areas details.",
        parameters=[
            OpenApiParameter(
                name="sub_units_layer",
                type=int,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Override the scenario's sub_units_layer with this DataLayer ID.",
            ),
            OpenApiParameter(
                name="sub_units_fixed_target",
                type=int,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Flag that determine the Sub-Units Prioritization target (false = percentage | true = fixed value).",
            ),
            OpenApiParameter(
                name="sub_units_target_value",
                type=int,
                location=OpenApiParameter.QUERY,
                required=False,
                description="Absolute value or relative percent of project area sum.",
            ),
        ],
    )
    @action(methods=["GET"], detail=True, url_path="sub_units_details")
    def get_sub_units_details(self, request, pk=None):
        scenario = self.get_object()
        query_params_serializer = SubUnitsDetailsParamsSerializer(
            data=request.query_params
        )
        query_params_serializer.is_valid(raise_exception=True)

        datalayer = None

        if not is_project_areas_child(scenario):
            datalayer_pk = query_params_serializer.validated_data.get(
                "sub_units_layer"
            ) or scenario.configuration.get("sub_units_layer")

            if not datalayer_pk:
                return Response(
                    {"errors": "Sub-Unit layer not selected."},
                    status=status.HTTP_412_PRECONDITION_FAILED,
                )

            datalayer = DataLayer.objects.get(pk=datalayer_pk)

        sub_units_fixed_target = query_params_serializer.validated_data.get(
            "sub_units_fixed_target"
        )
        sub_units_target_value = query_params_serializer.validated_data.get(
            "sub_units_target_value"
        )

        stand_size = scenario.get_stand_size()
        details = get_sub_units_details(
            scenario,
            stand_size,
            datalayer,
            sub_units_fixed_target,
            sub_units_target_value,
        )
        if not details:
            return Response(status=status.HTTP_404_NOT_FOUND)

        return Response(details, status=status.HTTP_200_OK)

    @extend_schema(description="List all Project Areas for a Scenario.")
    @action(methods=["get"], detail=True, url_path="project-areas")
    def project_areas(self, request, pk=None):
        scenario = self.get_object()
        queryset = scenario.project_areas.all()
        serializer = ProjectAreaSerializer(queryset, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @action(
        methods=["POST"], detail=True, serializer_class=GetAvailableStandsSerializer
    )
    def available_stands(self, request, pk=None):
        scenario = self.get_object()
        serializer = GetAvailableStandsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = get_available_stands(scenario, **serializer.validated_data)
        out_serializer = AvailableStandsSerializer(instance=result)
        return Response(
            out_serializer.data,
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        description=(
            "Return the stand IDs saved in a "
            "scenario's ForSys inputs, together "
            "with their count and acreage."
        ),
        responses={200: TreatableStandsSerializer},
    )
    @action(
        methods=["get"],
        detail=True,
        url_path="treatable-stands",
        serializer_class=TreatableStandsSerializer,
    )
    def treatable_stands(self, request, pk=None):
        scenario = self.get_object()

        result = get_forsys_input_stands(scenario)

        if result is None:
            return Response(
                {
                    "detail": (
                        "ForSys input stands are not available for this scenario."
                    )
                },
                status=status.HTTP_409_CONFLICT,
            )

        serializer = TreatableStandsSerializer(instance=result)
        return Response(
            serializer.data,
            status=status.HTTP_200_OK,
        )

    @extend_schema(
        methods=["GET"],
        description="List funding opportunity report invite emails.",
        responses={200: FundingOpportunityReportInviteSharedLinkResponseSerializer},
    )
    @extend_schema(
        methods=["POST"],
        description=(
            "Create funding opportunity report invites for the submitted emails "
            "and send a shared report link."
        ),
        request=FundingOpportunityReportInviteSharedLinkRequestSerializer,
        responses={201: FundingOpportunityReportInviteSharedLinkResponseSerializer},
    )
    @action(methods=["GET", "POST"], detail=True, url_path="funding-report-invites")
    def create_funding_opportunity_report_invites(self, request, pk=None):
        scenario = self.get_object()
        report = get_object_or_404(FundingOpportunityReport, scenario=scenario)

        active_invites = FundingOpportunityReportInvite.objects.filter(
            report=report,
            deleted_at__isnull=True,
        )

        if request.method == "GET":
            emails = list(active_invites.values_list("invitee_email", flat=True))
            return Response({"emails": emails}, status=status.HTTP_200_OK)

        serializer = FundingOpportunityReportInviteSharedLinkRequestSerializer(
            data=request.data
        )
        serializer.is_valid(raise_exception=True)
        validated_data = serializer.validated_data

        emails = validated_data["emails"]
        configuration = {
            "aet": validated_data["aet"],
            "total_flame_severity": validated_data["total_flame_severity"],
        }

        User = get_user_model()
        with transaction.atomic():
            shared_link, _ = FundingOpportunityReportSharedLink.objects.get_or_create(
                report=report,
                configuration=configuration,
            )
            for email in emails:
                invite_exists = FundingOpportunityReportInvite.objects.filter(
                    report=report,
                    invitee_email=email,
                    deleted_at__isnull=True,
                ).exists()
                if invite_exists:
                    continue

                invitee = User.objects.filter(email__iexact=email).first()
                FundingOpportunityReportInvite.objects.create(
                    report=report,
                    inviter=request.user,
                    invitee_email=email,
                    invitee=invitee,
                )

        recipient_emails = emails
        if validated_data["resent_to_all_invitees"]:
            recipient_emails = emails + list(
                active_invites.values_list("invitee_email", flat=True)
            )
            recipient_emails = list(dict.fromkeys(recipient_emails))

        public_url = shared_link.get_public_url()
        inviter_name = request.user.get_full_name() or request.user.email
        for email in recipient_emails:
            send_funding_opportunity_report_shared_link.delay(
                email,
                public_url,
                inviter_name,
                scenario.name,
            )

        track_event(
            name="planning.funding_report.shared",
            properties={
                "scenario_id": scenario.pk,
                "report_id": report.pk,
                "shared_link_uuid": str(shared_link.uuid),
                # `emails` are the addresses submitted now; `recipient_emails`
                # also includes previous invitees when resending to all.
                "new_invites": len(emails),
                "recipients": len(recipient_emails),
                "resent_to_all": validated_data["resent_to_all_invitees"],
                "aet": configuration["aet"],
                "total_flame_severity": configuration["total_flame_severity"],
                # Recipient addresses are deliberately left out - only counts.
                "email": request.user.email,
            },
            user_id=request.user.pk,
        )

        return Response({"emails": emails}, status=status.HTTP_201_CREATED)

    @extend_schema(
        parameters=[FundingOpportunityReportSharedLinkQuerySerializer],
        responses={200: FundingOpportunityReportPublicUrlResponseSerializer},
    )
    @action(methods=["GET"], detail=True, url_path="funding-report-public-url")
    def funding_opportunity_report_public_url(self, request, pk=None):
        scenario = self.get_object()

        query_serializer = FundingOpportunityReportSharedLinkQuerySerializer(
            data=request.query_params
        )
        query_serializer.is_valid(raise_exception=True)

        report = get_object_or_404(FundingOpportunityReport, scenario=scenario)

        shared_link, created = FundingOpportunityReportSharedLink.objects.get_or_create(
            report=report,
            configuration=query_serializer.validated_data,
        )
        if created:
            track_event(
                name="planning.funding_report.public_link_created",
                properties={
                    "scenario_id": scenario.pk,
                    "email": request.user.email if request.user else None,
                },
                user_id=request.user.pk,
            )
        return Response({"public_url": shared_link.get_public_url()})


# TODO: migrate this to an action inside the planning area viewset
@extend_schema_view(
    list=extend_schema(description="List creators of Planning Areas."),
    retrieve=extend_schema(description="Retrieve the creator of a Planning Areas."),
)
class CreatorViewSet(ReadOnlyModelViewSet):
    queryset = User.objects.none()
    permission_classes = [PlanningAreaViewPermission]
    serializer_class = ListCreatorSerializer
    pagination_class = None

    def get_queryset(self):
        user = self.request.user
        pas = PlanningArea.objects.list_by_user(user=user).values_list("id", flat=True)
        return User.objects.filter(planning_areas__id__in=pas).distinct()


@extend_schema_view(
    retrieve=extend_schema(description="Project Area of a Planning Areas.")
)
class ProjectAreaViewSet(mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    queryset = (
        ProjectArea.objects.all()
        .annotate(
            treatment_rank=RawSQL("COALESCE((data->>'treatment_rank')::int, 1)", [])
        )
        .order_by("treatment_rank")
    )
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]
    serializer_class = ProjectAreaSerializer
    serializer_classes = {
        "retrieve": ProjectAreaSerializer,
    }


@extend_schema_view(
    list=extend_schema(description="List Treatment Goals."),
    retrieve=extend_schema(description="Detail Treatment Goal."),
)
class TreatmentGoalViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet
):
    """
    A viewset for viewing and editing TreatmentGoal instances.
    """

    serializer_class = TreatmentGoalSerializer
    # filterset_class = TreatmentGoalFilter
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]
    filter_backends = [TrackedFilterBackend, OrderingFilter]
    ordering_fields = ["category__name", "name"]
    ordering = ["category__name", "name"]

    def get_queryset(self):
        user = self.request.user if self.request else None
        usages_qs = TreatmentGoalUsesDataLayer.objects.select_related(
            "datalayer",
            "datalayer__category",
            "datalayer__dataset",
        )
        qs = (
            TreatmentGoal.objects.accessible_by(user)
            .select_related("category")
            .prefetch_related(
                Prefetch("datalayer_usages", queryset=usages_qs),
                "datalayer_usages__datalayer__styles",
            )
        )
        return qs

    def get_serializer(self, *args, **kwargs):
        if args and feature_enabled("IMPROVED_TREATMENT_GOAL"):
            instance = args[0]
            goals = list(instance) if kwargs.get("many") else [instance]
            args = (goals if kwargs.get("many") else instance, *args[1:])
            hydrate_category_ancestors(
                usage.datalayer.category
                for goal in goals
                for usage in goal.datalayer_usages.all()
            )
        return super().get_serializer(*args, **kwargs)
