import json
import re
from typing import List, Optional  # noqa

import markdown
from datasets.models import (
    DataLayer,
    DataLayerStatus,
    DataLayerType,
    GeometryType,
    hydrate_category_ancestors,
)
from datasets.serializers import METRIC_COLUMN_CHOICES, DataLayerEmbedSerializer
from django.conf import settings
from django.contrib.gis.geos import GEOSGeometry, MultiPolygon, Polygon
from django.db import models
from django.utils import timezone
from planscape.analytics import track_event
from planscape.exceptions import InvalidGeometry
from rest_framework import serializers
from rest_framework.settings import api_settings
from rest_framework_gis import serializers as gis_serializers
from stands.models import Stand, StandSizeChoices
from workspaces.access import get_planning_area_permissions, get_planning_area_role
from workspaces.models import Workspace
from workspaces.permissions import WorkspacePermission

from planning.geometry import coerce_geojson, coerce_geometry
from planning.models import (
    PlanningArea,
    PlanningAreaNote,
    ProjectArea,
    Scenario,
    ScenarioPlanningApproach,
    ScenarioResult,
    ScenarioResultErrorCode,
    ScenarioType,
    ScenarioVersion,
    SharedLink,
    TreatmentGoal,
    TreatmentGoalGroup,
    TreatmentGoalUsageType,
    TreatmentGoalUsesDataLayer,
    User,
    UserPrefs,
)
from planning.services import (
    calculate_scenario_treatable_area,
    get_acreage,
    get_min_project_area,
    parse_threshold_expression,
    union_geojson,
)


NO_STANDS_IN_INCLUDED_AREAS_ERROR = (
    "There are no stands with the selected ownership in your planning area.  "
    "Please 'View' ownership options to see what area is available in your planning area."
)


class ScenarioResultErrorSerializer(serializers.Serializer):
    error_code = serializers.ChoiceField(
        choices=ScenarioResultErrorCode.choices,
        help_text="Scenario result error code.",
    )
    description = serializers.CharField(help_text="Human-readable error description.")


class ListPlanningAreaSerializer(serializers.ModelSerializer):
    region_name = serializers.SerializerMethodField(
        help_text="Region choice name of the Planning Area."
    )
    # latest_updated takes into account the plan's scenario's updated timestamps and should
    # be used by clients rather than the row-level updated_at field.
    latest_updated = serializers.SerializerMethodField(
        help_text="Last update date and time in UTC."
    )
    notes = serializers.CharField(
        required=False, help_text="Notes of the Planning Area."
    )
    created_at = serializers.DateTimeField(
        required=False, help_text="Creation date and time in UTC."
    )

    area_acres = serializers.SerializerMethodField(
        help_text="Area of the Planning Area represented in Acres."
    )
    bbox = serializers.SerializerMethodField(
        help_text="Bounding box of the Planning Area as [xmin, ymin, xmax, ymax]."
    )
    creator = serializers.CharField(
        source="creator_name", help_text="User ID that created the Planning Area."
    )
    permissions = serializers.SerializerMethodField(
        help_text="Requester permissions for the Planning Area."
    )
    role = serializers.SerializerMethodField(
        help_text="Requester role in the Planning Area."
    )

    def get_region_name(self, instance):
        return instance.get_region_name_display()

    def get_area_acres(self, instance):
        return get_acreage(instance.geometry)

    def get_bbox(self, instance) -> list[float] | None:
        if not instance.geometry:
            return None
        return list(instance.geometry.extent)

    def get_latest_updated(self, instance):
        return instance.updated_at

    def get_role(self, instance):
        user = self.context["request"].user or self.request.user
        return get_planning_area_role(user, instance) or False

    def get_permissions(self, instance):
        user = self.context["request"].user or self.request.user
        return get_planning_area_permissions(user, instance)

    class Meta:
        fields = (
            "id",
            "user",
            "name",
            "notes",
            "region_name",
            "capabilities",
            "latest_updated",
            "created_at",
            "area_acres",
            "bbox",
            "creator",
            "role",
            "permissions",
            "map_status",
            "workspace",
        )
        model = PlanningArea


class RealtimePlanningAreaSerializer(ListPlanningAreaSerializer):
    """
    Planning area as pushed over the workspace socket. `role` and
    `permissions` depend on who is looking, so the socket adds them per
    connection.
    """

    role = None
    permissions = None

    class Meta(ListPlanningAreaSerializer.Meta):
        fields = tuple(
            field
            for field in ListPlanningAreaSerializer.Meta.fields
            if field not in ("role", "permissions")
        )


class CreatePlanningAreaSerializer(serializers.ModelSerializer):
    user = serializers.HiddenField(default=serializers.CurrentUserDefault())
    geometry = serializers.JSONField()
    region_name = serializers.ChoiceField(
        choices=PlanningArea._meta.get_field("region_name").choices,
        required=False,
        allow_null=True,
    )
    workspace = serializers.PrimaryKeyRelatedField(
        queryset=Workspace.objects.all(),
        help_text="Workspace to create the Planning Area in.",
    )

    def validate_workspace(self, workspace):
        user = self.context["request"].user
        if not WorkspacePermission.can_add(user, workspace):
            raise serializers.ValidationError(
                "You do not have permission to add planning areas to this workspace."
            )
        return workspace

    def validate(self, attrs):
        if PlanningArea.objects.filter(
            workspace=attrs["workspace"],
            name=attrs["name"],
        ).exists():
            raise serializers.ValidationError(
                {"name": "A planning area with this name already exists."}
            )
        if "region_name" not in self.initial_data:
            attrs.pop("region_name", None)
        return attrs

    def validate_geometry(self, geom):
        if not isinstance(geom, GEOSGeometry):
            try:
                geom = coerce_geojson(geom)

            except InvalidGeometry as exc:
                if "exactly one feature" in str(exc):
                    merged = union_geojson(geom)

                    if isinstance(merged, GEOSGeometry):
                        geom = merged
                    else:
                        geom = coerce_geojson(merged)
                else:
                    raise

        if geom.srid != settings.DEFAULT_CRS:
            geom = geom.transform(settings.DEFAULT_CRS, clone=True)

        try:
            return coerce_geometry(geom)
        except (InvalidGeometry, ValueError) as exc:
            raise serializers.ValidationError(str(exc))

    class Meta:
        model = PlanningArea
        fields = (
            "user",
            "name",
            "region_name",
            "geometry",
            "notes",
            "workspace",
        )
        validators = []


class UpdatePlanningAreaSerializer(serializers.ModelSerializer):
    def validate(self, attrs):
        if not attrs.get("name"):
            raise serializers.ValidationError(
                {"name": "A planning area name is required."}
            )
        instance = self.instance
        if (
            PlanningArea.objects.filter(
                workspace_id=instance.workspace_id,
                name=attrs["name"],
            )
            .exclude(id=instance.pk)
            .exists()
        ):
            raise serializers.ValidationError(
                {"name": "A planning area with this name already exists."}
            )
        return attrs

    class Meta:
        model = PlanningArea
        fields = ("name",)

    def update(self, instance, validated_data):
        instance.name = validated_data.get("name")
        instance.updated_at = timezone.now()
        instance.save(update_fields=["name", "updated_at"])
        return instance


class PlanningAreaSerializer(
    ListPlanningAreaSerializer,
    gis_serializers.GeoModelSerializer,
):
    class Meta:
        fields = (
            "id",
            "user",
            "name",
            "notes",
            "region_name",
            "capabilities",
            "latest_updated",
            "created_at",
            "area_acres",
            "bbox",
            "creator",
            "role",
            "permissions",
            "geometry",
            "map_status",
            "workspace",
        )
        model = PlanningArea
        geo_field = "geometry"


class ValidatePlanningAreaSerializer(gis_serializers.GeoModelSerializer):
    geometry = gis_serializers.GeometryField()

    def validate_geometry(self, geometry):
        try:
            geometry = coerce_geometry(geometry)
        except (InvalidGeometry, ValueError) as valEx:
            raise serializers.ValidationError(str(valEx))

        if not geometry.valid:
            raise serializers.ValidationError(str(geometry.valid_reason))

        if geometry.srid != settings.DEFAULT_CRS:
            geometry = geometry.transform(settings.DEFAULT_CRS, clone=True)

        return geometry

    class Meta:
        model = PlanningArea
        fields = ("geometry",)


class ValidatePlanningAreaOutputSerializer(serializers.Serializer):
    area_acres = serializers.FloatField()


class PlanningAreaNoteSerializer(serializers.ModelSerializer):
    def create(self, validated_data):
        validated_data["user"] = self.context["user"] or None
        return super().create(validated_data)

    class Meta:
        fields = (
            "id",
            "created_at",
            "updated_at",
            "content",
            "planning_area",
            "user_id",
            "user_name",
        )
        model = PlanningAreaNote


class PlanningAreaNoteListSerializer(serializers.ModelSerializer):
    can_delete = serializers.SerializerMethodField()

    def get_can_delete(self, obj):
        user = self.context.get("user")
        if user:
            return (user == obj.user) or (user == obj.planning_area.user)
        return False

    class Meta:
        fields = (
            "id",
            "created_at",
            "updated_at",
            "content",
            "planning_area",
            "user_id",
            "user_name",
            "can_delete",
        )
        model = PlanningAreaNote


class ScenarioResultSerializer(serializers.ModelSerializer):
    result = serializers.SerializerMethodField()
    errors = ScenarioResultErrorSerializer(many=True, allow_null=True, required=False)

    class Meta:
        fields = (
            "id",
            "created_at",
            "updated_at",
            "started_at",
            "completed_at",
            "status",
            "result",
            "run_details",
            "errors",
        )
        model = ScenarioResult

    def get_result(self, instance):
        # the project area GeoJSON is too large to push over the socket
        if self.context.get("exclude_result"):
            return None
        result = instance.result
        if not result:
            return None
        features = result.get("features")
        scenario = instance.scenario

        request = self.context.get("request")
        number_of_features = (
            request.query_params.get("number_of_features") if request else None
        )

        if number_of_features is not None:
            try:
                number_of_features = int(number_of_features)
                features = features[:number_of_features]
            except ValueError:
                if (
                    number_of_features.lower() != "all"
                    and scenario.planning_approach
                    == ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
                ):
                    features = features[
                        : settings.DEFAULT_NUMBER_OF_FEATURES_PRIORITIZE_SUB_UNITS
                    ]
        elif (
            scenario.planning_approach == ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        ):
            features = features[
                : settings.DEFAULT_NUMBER_OF_FEATURES_PRIORITIZE_SUB_UNITS
            ]

        for feature in features:
            feature["properties"].pop("text_geometry", None)
        result["features"] = features
        return result


class ConfigurationSerializer(serializers.Serializer):
    question_id = serializers.IntegerField(allow_null=True, required=False)
    weights = serializers.ListField(
        child=serializers.IntegerField(),
        allow_empty=True,
        required=False,
    )
    est_cost = serializers.FloatField(
        min_value=1,
        default=2470,
        required=False,
    )
    max_budget = serializers.FloatField(
        allow_null=True,
        required=False,
    )
    max_slope = serializers.FloatField(
        min_value=0,
        max_value=100,
        allow_null=True,
        required=False,
    )
    min_distance_from_road = serializers.FloatField(
        min_value=0,
        max_value=100000,
        allow_null=True,
        required=False,
    )
    stand_size = serializers.ChoiceField(
        choices=StandSizeChoices.choices,
        default=StandSizeChoices.LARGE,
        required=False,
    )
    excluded_areas = serializers.ListField(
        child=serializers.CharField(max_length=256),
        allow_empty=True,
        min_length=0,
        required=False,
    )
    stand_thresholds = serializers.ListField(
        child=serializers.CharField(max_length=512),
        allow_empty=True,
        min_length=0,
        required=False,
    )
    global_thresholds = serializers.ListField(
        child=serializers.CharField(max_length=512),
        allow_empty=True,
        min_length=0,
        required=False,
    )
    scenario_priorities = serializers.ListField(
        child=serializers.CharField(max_length=256),
        min_length=1,
        required=False,
    )
    scenario_output_fields = serializers.ListField(
        child=serializers.CharField(max_length=256),
        min_length=1,
        required=False,
    )
    max_treatment_area_ratio = serializers.FloatField(
        min_value=100,
        required=False,
    )

    seed = serializers.IntegerField(
        required=False,
        allow_null=True,
        help_text="Optional seed for reproducible randomization.",
    )

    def validate(self, attrs):
        budget = attrs.get("max_budget")
        max_area = attrs.get("max_treatment_area_ratio")

        if budget and max_area:
            raise serializers.ValidationError(
                "You should only provide `max_budget` or `max_treatment_area_ratio`."
            )

        if not budget and not max_area:
            raise serializers.ValidationError(
                "You should provide one of `max_budget` or `max_treatment_area_ratio`."
            )
        return attrs


class ConfigurationV2Serializer(serializers.Serializer):
    stand_size = serializers.ChoiceField(
        choices=StandSizeChoices.choices,
        default=StandSizeChoices.LARGE,
        required=False,
    )
    estimated_cost = serializers.FloatField(
        min_value=1,
        default=settings.DEFAULT_ESTIMATED_COST,
    )
    max_budget = serializers.FloatField(
        allow_null=True,
        required=False,
        help_text="Maximum budget, in USD, that can be used for calculating possible treatments. Either max_budget or max_area needs to be specified.",
    )
    max_area = serializers.FloatField(
        allow_null=True,
        required=False,
        help_text="Maximum area, in acres that can be treated for the entire scenario. Either max_budget or max_area needs to be specified.",
    )

    max_project_count = serializers.IntegerField(
        min_value=2,
        max_value=10,
        default=settings.DEFAULT_MAX_PROJECT_COUNT,
        help_text="Maximum number of areas that can be generated by Forsys.",
    )
    max_slope = serializers.FloatField(
        min_value=0,
        max_value=100,
        allow_null=True,
        required=False,
        help_text="Constraints areas where the maximum slope is higher than specified.",
    )
    min_distance_from_road = serializers.FloatField(
        min_value=0,
        max_value=100000,
        allow_null=True,
        required=False,
        help_text="Constraints areas where the minimum distance from a road is higher than specified.",
    )

    excluded_areas = serializers.ListField(
        source="excluded_areas_ids",
        child=serializers.IntegerField(),
        allow_empty=True,
        min_length=0,
        required=False,
    )

    seed = serializers.IntegerField(
        required=False,
        allow_null=True,
        help_text="Optional seed for reproducible randomization.",
    )


class UpsertConfigurationV2Serializer(ConfigurationV2Serializer):
    excluded_areas = serializers.ListField(
        source="excluded_areas_ids",
        child=serializers.PrimaryKeyRelatedField(
            queryset=DataLayer.objects.filter(
                type=DataLayerType.VECTOR,
                geometry_type__in=[GeometryType.POLYGON, GeometryType.MULTIPOLYGON],
            ),
        ),
        allow_empty=True,
        min_length=0,
        required=False,
    )

    def validate_excluded_areas(self, excluded_areas):
        return [excluded_area.pk for excluded_area in excluded_areas]

    def update(self, instance, validated_data):
        instance.configuration = {
            **(instance.configuration or {}),
            **validated_data,
        }
        instance.save(update_fields=["configuration"])
        return instance


CONSTRAINT_OPERATORS = ["eq", "dne", "lt", "lte", "gt", "gte", "btw", "in", "nin"]
CONSTRAINT_NUMBER_RE = re.compile(r"^-?\d+(\.\d+)?$")
CONSTRAINT_WORD_RE = re.compile(r"^\w+$")


def _is_number(value: str) -> bool:
    try:
        float(value)
        return True
    except ValueError:
        return False


class ConstraintSerializer(serializers.Serializer):
    datalayer = serializers.PrimaryKeyRelatedField(
        queryset=DataLayer.objects.all(),
        required=True,
    )

    operator = serializers.ChoiceField(
        choices=CONSTRAINT_OPERATORS,
        required=True,
    )

    value = serializers.CharField(
        max_length=256,
        required=True,
    )

    def validate(self, attrs):
        operator = attrs.get("operator")
        value = str(attrs.get("value"))

        match operator:
            case "btw":
                attrs["value"] = self._validate_between_value(value)
            case "in" | "nin":
                attrs["value"] = self._validate_list_value(value)
            case _:
                attrs["value"] = self._validate_single_value(value)

        return attrs

    def _validate_between_value(self, value):
        if "," not in value:
            return self._validate_single_value(value)

        values = value.strip().replace(" ", "").split(",", maxsplit=1)
        values.sort()
        min_value, max_value = values
        try:
            float(min_value)
            float(max_value)
            return f"{min_value},{max_value}"
        except ValueError:
            raise serializers.ValidationError({"value": "Invalid constraint value(s)"})

    def _validate_list_value(self, value):
        # numbers or words separated by comma, e.g. "1, 2,abc"
        items = [item.strip() for item in value.split(",")]
        for item in items:
            if not (CONSTRAINT_NUMBER_RE.match(item) or CONSTRAINT_WORD_RE.match(item)):
                raise serializers.ValidationError(
                    {"value": "Invalid constraint value(s)"}
                )
        return ",".join(items)

    def _validate_single_value(self, value):
        if not _is_number(value):
            raise serializers.ValidationError({"value": "Invalid constraint value"})
        return value


class ConstraintReadSerializer(serializers.Serializer):
    datalayer = serializers.IntegerField()
    operator = serializers.ChoiceField(choices=CONSTRAINT_OPERATORS)
    value = serializers.CharField(max_length=256)


class TargetsSerializer(serializers.Serializer):
    max_area = serializers.FloatField(
        allow_null=True,
        required=True,
        help_text="Maximum area, in acres that can be treated for the entire scenario.",
    )
    max_project_count = serializers.IntegerField(
        min_value=1,
        required=True,
        allow_null=True,
        help_text="Maximum number of areas that can be generated by Forsys.",
    )
    estimated_cost = serializers.FloatField(
        min_value=1,
        default=settings.DEFAULT_ESTIMATED_COST,
    )

    sub_units_fixed_target = serializers.BooleanField(
        allow_null=True,
        required=False,
        help_text="Flag to determine the Sub-Units Prioritization target (false = percentage | true = fixed value)",
    )
    sub_units_target_value = serializers.FloatField(
        allow_null=True,
        required=False,
        help_text="Absolute value or relative percent of project area sum",
    )

    def validate(self, attrs):
        sub_units_fixed_target = attrs.get("sub_units_fixed_target")
        sub_units_target_value = attrs.get("sub_units_target_value")

        if sub_units_fixed_target is not None:
            if sub_units_target_value is None:
                raise serializers.ValidationError(
                    "`sub_units_target_value` cannot be null."
                )

            if sub_units_target_value <= 0:
                raise serializers.ValidationError(
                    "`sub_units_target_value` cannot be zero or lower."
                )

            if sub_units_fixed_target is False and sub_units_target_value > 100:
                raise serializers.ValidationError(
                    "`sub_units_target_value` cannot be bigger than 100 percent."
                )

            if sub_units_fixed_target is True:
                instance = self.parent.parent.instance

                initial_data = getattr(self.root, "initial_data", {})
                configuration = initial_data.get("configuration", initial_data)
                incoming_stand_size = configuration.get("stand_size")

                stand_size = incoming_stand_size or (
                    instance.get_stand_size() if instance else StandSizeChoices.LARGE
                )
                stand_area = get_min_project_area(stand_size)

                if sub_units_target_value < stand_area:
                    raise serializers.ValidationError(
                        "`sub_units_target_value` cannot be smaller than 1 Stand."
                    )

        return super().validate(attrs)


class WeighedPriorityObjectiveField(serializers.Serializer):
    datalayer = serializers.IntegerField()
    weight = serializers.IntegerField()

    def validate_weight(self, value):
        if value < 0 or value > 100:
            raise serializers.ValidationError("Invalid priority objective weight.")

        return value


class UpsertWeighedPriorityObjectiveField(WeighedPriorityObjectiveField):
    datalayer = serializers.PrimaryKeyRelatedField(queryset=DataLayer.objects.all())


class ConfigurationV3Serializer(serializers.Serializer):
    stand_size = serializers.ChoiceField(
        choices=StandSizeChoices.choices,
        required=False,
    )

    included_areas = serializers.ListField(
        source="included_areas_ids",
        child=serializers.IntegerField(),
        allow_empty=True,
        min_length=0,
        required=False,
    )

    excluded_areas = serializers.ListField(
        source="excluded_areas_ids",
        child=serializers.IntegerField(),
        allow_empty=True,
        min_length=0,
        required=False,
    )

    constraints = serializers.ListField(
        child=ConstraintReadSerializer(),
        allow_empty=True,
        required=False,
    )

    priorities = serializers.ListField(
        child=WeighedPriorityObjectiveField(),
        allow_empty=True,
        min_length=1,
        max_length=2,
        required=False,
    )

    cobenefits = serializers.ListField(
        child=serializers.IntegerField(),
        allow_empty=True,
        min_length=0,
        max_length=10,
        required=False,
    )

    sub_units_layer = serializers.IntegerField(
        required=False,
        help_text="Vector Layer ID that contains Sub Units.",
    )

    targets = TargetsSerializer(
        required=False,
        help_text="Scenario targets: max_area, max_project_count, estimated_cost.",
    )

    seed = serializers.IntegerField(
        required=False,
        allow_null=True,
        help_text="Optional seed for reproducible randomization.",
    )

    def to_representation(self, instance):
        data = super().to_representation(instance)
        for field in [
            "included_areas",
            "excluded_areas",
            "constraints",
            "cobenefits",
        ]:
            if field not in data or data[field] is None:
                data[field] = []
        return data


class UpsertConfigurationV3Serializer(ConfigurationV3Serializer):
    included_areas = serializers.ListField(
        source="included_areas_ids",
        child=serializers.PrimaryKeyRelatedField(
            queryset=DataLayer.objects.filter(
                type=DataLayerType.VECTOR,
                geometry_type__in=[GeometryType.POLYGON, GeometryType.MULTIPOLYGON],
            ),
        ),
        allow_empty=True,
        min_length=0,
        required=False,
    )
    excluded_areas = serializers.ListField(
        source="excluded_areas_ids",
        child=serializers.PrimaryKeyRelatedField(
            queryset=DataLayer.objects.filter(
                type=DataLayerType.VECTOR,
                geometry_type__in=[GeometryType.POLYGON, GeometryType.MULTIPOLYGON],
            ),
        ),
        allow_empty=True,
        min_length=0,
        required=False,
    )
    constraints = serializers.ListField(
        child=ConstraintSerializer(),
        allow_empty=True,
        required=False,
    )
    priorities = serializers.ListField(
        child=UpsertWeighedPriorityObjectiveField(),
        allow_empty=True,
        min_length=1,
        max_length=2,
        required=False,
    )
    cobenefits = serializers.ListField(
        child=serializers.PrimaryKeyRelatedField(queryset=DataLayer.objects.all()),
        allow_empty=True,
        min_length=0,
        max_length=10,
        required=False,
    )
    sub_units_layer = serializers.PrimaryKeyRelatedField(
        queryset=DataLayer.objects.filter(
            type=DataLayerType.VECTOR, status=DataLayerStatus.READY
        ).all(),
        required=False,
        help_text="Vector Layer ID that contains Sub Units.",
    )

    def validate_sub_units_layer(self, sub_units_layer):
        return sub_units_layer.pk

    def validate_included_areas(self, included_areas):
        if included_areas is None:
            return None

        if len(included_areas) == 0:
            raise serializers.ValidationError(
                "Cannot set an empty list of included_areas."
            )

        return included_areas

    def update(self, instance, validated_data):
        instance.configuration = {
            **(instance.configuration or {}),
            **validated_data,
        }
        instance.save(update_fields=["configuration"])
        return instance


class TreatmentGoalUsageListSerializer(serializers.ListSerializer):
    """
    Avoids N+1 queries when serializing usages: loads each usage's data layer,
    category and styles in bulk, and batch-loads category ancestors when the
    full DataLayer is embedded. Usages that were already prefetched (e.g. by
    TreatmentGoalViewSet) are used as they are.
    """

    def to_representation(self, data):
        if isinstance(data, models.manager.BaseManager):
            data = data.all()
        if isinstance(data, models.QuerySet) and data._result_cache is None:
            data = data.select_related(
                "datalayer", "datalayer__category", "datalayer__dataset"
            ).prefetch_related("datalayer__styles")
        usages = list(data)
        hydrate_category_ancestors(usage.datalayer.category for usage in usages)
        return super().to_representation(usages)


class TreatmentGoalUsageSerializer(serializers.ModelSerializer):
    datalayer = serializers.SerializerMethodField()
    threshold = serializers.SerializerMethodField(
        help_text=(
            "Threshold as a list of constraint-like conditions, e.g. "
            '`[{"operator": "gte", "value": 60}, {"operator": "lte", "value": 61}]` '
            "for `value >= 60 & value <= 61`."
        )
    )

    def get_threshold(self, instance):
        return parse_threshold_expression(instance.threshold)

    def get_datalayer(self, instance):
        return DataLayerEmbedSerializer(instance.datalayer, context=self.context).data

    class Meta:
        model = TreatmentGoalUsesDataLayer
        fields = ("usage_type", "datalayer", "threshold")
        list_serializer_class = TreatmentGoalUsageListSerializer


class TreatmentGoalSerializer(serializers.ModelSerializer):
    description = serializers.SerializerMethodField(
        help_text="Description of the Treatment Goal on HTML format.",
    )
    category = serializers.SerializerMethodField(
        help_text="Name of the Treatment Goal Category.",
    )
    group_text = serializers.SerializerMethodField(
        read_only=True,
        help_text="Text format of Treatment Goal Group.",
    )
    usage_types = TreatmentGoalUsageSerializer(
        source="datalayer_usages", many=True, read_only=True
    )

    class Meta:
        model = TreatmentGoal
        fields = (
            "id",
            "name",
            "description",
            "category",
            "group",
            "group_text",
            "usage_types",
        )

    def get_description(self, instance):
        if instance.description:
            return markdown.markdown(instance.description)
        return None

    def get_category(self, instance):
        if instance.category:
            return instance.category.name
        return None

    def get_group_text(self, instance):
        if instance.group:
            group = TreatmentGoalGroup(instance.group)
            return group.label
        return None


class TreatmentGoalSimpleSerializer(serializers.ModelSerializer):
    category = serializers.SerializerMethodField(
        help_text="Name of the Treatment Goal Category.",
    )

    class Meta:
        model = TreatmentGoal
        fields = ("id", "name", "category")

    def get_category(self, instance):
        if instance.category:
            return instance.category.name
        return None


class ListScenarioSerializer(serializers.ModelSerializer):
    notes = serializers.CharField(required=False, help_text="Notes of the Scenario.")
    updated_at = serializers.DateTimeField(
        required=False, help_text="Last update date and time in UTC."
    )
    created_at = serializers.DateTimeField(
        required=False, help_text="Scenario creation date and time in UTC."
    )
    creator = serializers.CharField(
        source="creator_name",
        read_only=True,
        help_text="Name of the creator of the Scenario.",
    )
    planning_approach = serializers.ChoiceField(
        choices=ScenarioPlanningApproach.choices,
        required=False,
        allow_null=True,
        help_text="Scenario's Planning Approach.",
    )
    tx_plan_count = serializers.SerializerMethodField(help_text="Number of treatments.")
    treatment_goal = TreatmentGoalSimpleSerializer(
        read_only=True,
        help_text="Treatment goal of the scenario.",
    )
    scenario_result = ScenarioResultSerializer(
        required=False,
        read_only=True,
        source="results",
        help_text="Results of the scenario.",
    )

    max_budget = serializers.ReadOnlyField(
        source="configuration.max_budget", help_text="Max budget."
    )

    max_treatment_area = serializers.SerializerMethodField()

    bbox = serializers.SerializerMethodField()

    def get_max_treatment_area(self, obj):
        cfg = obj.configuration
        if not isinstance(cfg, dict):
            return None
        targets = cfg.get("targets")
        if isinstance(targets, dict):
            return targets.get("max_area")
        return cfg.get("max_treatment_area_ratio")

    def get_bbox(self, instance) -> list[float] | None:
        geometries = list(
            [
                Polygon.from_bbox(pa.extent)
                for pa in instance.project_areas.all().values_list(
                    "geometry", flat=True
                )
            ]
        )
        try:
            polygons = MultiPolygon(*geometries, srid=geometries[0].srid)
            if polygons.empty:
                return None
            geometry = polygons.unary_union
        except IndexError:
            return None
        if not geometry:
            return None
        if geometry.empty:
            return None
        return geometry.extent

    def get_tx_plan_count(self, obj):
        return obj.tx_plans.count()

    class Meta:
        fields = (
            "id",
            "updated_at",
            "created_at",
            "planning_area",
            "max_treatment_area",
            "max_budget",
            "name",
            "notes",
            "user",
            "creator",
            "status",
            "treatment_goal",
            "scenario_result",
            "tx_plan_count",
            "bbox",
            "origin",
            "type",
            "version",
            "capabilities",
            "planning_approach",
            "parent",
        )
        model = Scenario


class ScenarioV2Serializer(ListScenarioSerializer, serializers.ModelSerializer):
    configuration = ConfigurationV2Serializer()
    geopackage_url = serializers.SerializerMethodField(
        help_text="URL to download the scenario's geopackage file.",
    )
    usage_types = TreatmentGoalUsageSerializer(
        source="treatment_goal.datalayer_usages", many=True, read_only=True
    )

    def get_geopackage_url(self, scenario: Scenario) -> str | None:
        """
        Returns the URL to download the scenario's geopackage file.
        If the scenario is currently being exported, returns None.
        """
        return scenario.get_geopackage_url()

    class Meta:
        fields = (
            "id",
            "updated_at",
            "created_at",
            "planning_area",
            "name",
            "origin",
            "type",
            "notes",
            "configuration",
            "treatment_goal",
            "usage_types",
            "scenario_result",
            "user",
            "creator",
            "status",
            "version",
            "geopackage_url",
            "geopackage_status",
            "capabilities",
            "parent",
        )
        model = Scenario


class CreateScenarioV2Serializer(serializers.ModelSerializer):
    user = serializers.HiddenField(default=serializers.CurrentUserDefault())
    treatment_goal = serializers.PrimaryKeyRelatedField(
        queryset=TreatmentGoal.objects.all(),
        required=True,
        help_text="Treatment goal of the scenario.",
    )
    configuration = UpsertConfigurationV2Serializer()

    class Meta:
        model = Scenario
        fields = (
            "user",
            "planning_area",
            "name",
            "origin",
            "type",
            "notes",
            "configuration",
            "treatment_goal",
            "parent",
        )


class ScenarioV3Serializer(ListScenarioSerializer, serializers.ModelSerializer):
    configuration = ConfigurationV3Serializer()
    geopackage_url = serializers.SerializerMethodField()
    usage_types = serializers.SerializerMethodField()

    def get_geopackage_url(self, scenario: Scenario) -> str | None:
        """
        Returns the URL to download the scenario's geopackage file.
        If the scenario is currently being exported, returns None.
        """
        return scenario.get_geopackage_url()

    def get_usage_types(self, scenario: Scenario) -> list[dict]:
        if scenario.type == ScenarioType.CUSTOM:
            cfg = scenario.configuration or {}
            priorities = cfg.get("priorities") or []
            priority_entries = [
                (p.get("datalayer"), p.get("weight", 1))
                for p in priorities
                if isinstance(p, dict) and p.get("datalayer") is not None
            ]
            priority_ids = [pid for pid, _ in priority_entries]
            cobenefit_ids = cfg.get("cobenefits") or []
            ids = [*priority_ids, *cobenefit_ids]
            if not ids:
                return []
            datalayers = (
                DataLayer.objects.filter(pk__in=ids)
                .select_related("dataset", "category")
                .prefetch_related("styles")
                .in_bulk()
            )
            hydrate_category_ancestors(dl.category for dl in datalayers.values())

            def embed(datalayer: DataLayer) -> dict:
                return DataLayerEmbedSerializer(datalayer, context=self.context).data

            return [
                *(
                    {
                        "usage_type": TreatmentGoalUsageType.PRIORITY,
                        "datalayer": embed(datalayers[pid]),
                        "weight": weight,
                    }
                    for pid, weight in priority_entries
                    if pid in datalayers
                ),
                *(
                    {
                        "usage_type": TreatmentGoalUsageType.SECONDARY_METRIC,
                        "datalayer": embed(datalayers[cid]),
                    }
                    for cid in cobenefit_ids
                    if cid in datalayers
                ),
            ]
        if scenario.treatment_goal:
            return TreatmentGoalUsageSerializer(
                scenario.treatment_goal.datalayer_usages.all(),
                many=True,
            ).data
        return []

    class Meta:
        fields = (
            "id",
            "updated_at",
            "created_at",
            "planning_area",
            "name",
            "origin",
            "type",
            "notes",
            "configuration",
            "treatment_goal",
            "usage_types",
            "scenario_result",
            "user",
            "creator",
            "status",
            "version",
            "geopackage_url",
            "geopackage_status",
            "capabilities",
            "planning_approach",
            "parent",
        )
        model = Scenario


class IdNameSerializer(serializers.Serializer):
    id = serializers.IntegerField(allow_null=True)
    name = serializers.CharField()


class ChoiceDetailsSerializer(serializers.Serializer):
    key = serializers.CharField()
    label = serializers.CharField()


class StandSizeDetailsSerializer(ChoiceDetailsSerializer):
    acres = serializers.IntegerField(help_text="Approximate stand area, in acres.")


class DataLayerDetailsSerializer(IdNameSerializer):
    deleted = serializers.BooleanField(
        default=False,
        help_text="The datalayer was deleted after the scenario was configured.",
    )


class MetricDataLayerSerializer(DataLayerDetailsSerializer):
    metric_column = serializers.ChoiceField(
        choices=METRIC_COLUMN_CHOICES,
        allow_null=True,
        help_text="Stand metric set on the datalayer, `null` when it uses the default.",
    )


class WeightedDataLayerSerializer(MetricDataLayerSerializer):
    weight = serializers.IntegerField(allow_null=True)


class ConstraintDetailsSerializer(serializers.Serializer):
    datalayer = MetricDataLayerSerializer()
    operator = serializers.ChoiceField(choices=CONSTRAINT_OPERATORS)
    value = serializers.CharField(
        help_text=(
            "Constraint value. For `btw`, a comma separated `min,max` pair. "
            "For `in` and `nin`, a comma separated list of numbers or words."
        )
    )


class TreatmentGoalConstraintDetailsSerializer(serializers.Serializer):
    datalayer = DataLayerDetailsSerializer()
    threshold = serializers.CharField(
        allow_null=True, help_text="Threshold expression, e.g. `value < 1`."
    )


class TargetsDetailsSerializer(serializers.Serializer):
    max_area = serializers.FloatField(allow_null=True)
    max_project_count = serializers.IntegerField(allow_null=True)
    estimated_cost = serializers.FloatField(allow_null=True)
    max_budget = serializers.FloatField(
        allow_null=True, help_text="Only available for legacy (V1/V2) scenarios."
    )
    sub_units_fixed_target = serializers.BooleanField(allow_null=True)
    sub_units_target_value = serializers.FloatField(allow_null=True)


class ScenarioConfigurationDetailsSerializer(serializers.Serializer):
    version = serializers.ChoiceField(choices=ScenarioVersion.choices)
    type = serializers.ChoiceField(choices=ScenarioType.choices, allow_null=True)
    planning_area = IdNameSerializer()
    stand_size = StandSizeDetailsSerializer(allow_null=True)
    planning_approach = ChoiceDetailsSerializer(allow_null=True)
    sub_units_layer = DataLayerDetailsSerializer(allow_null=True)
    treatment_goal = IdNameSerializer(allow_null=True)
    priority_objectives = WeightedDataLayerSerializer(many=True)
    cobenefits = MetricDataLayerSerializer(many=True)
    treatment_goal_constraints = TreatmentGoalConstraintDetailsSerializer(many=True)
    included_areas = DataLayerDetailsSerializer(many=True)
    excluded_areas = DataLayerDetailsSerializer(
        many=True,
        help_text="Legacy (V1) areas stored by name are returned with a null `id`.",
    )
    stand_level_constraints = ConstraintDetailsSerializer(
        many=True, help_text="Slope and distance from roads constraints."
    )
    advanced_stand_level_constraints = ConstraintDetailsSerializer(many=True)
    targets = TargetsDetailsSerializer()


class UpsertScenarioV3Serializer(serializers.ModelSerializer):
    user = serializers.HiddenField(default=serializers.CurrentUserDefault())
    name = serializers.CharField(max_length=100, required=True)
    type = serializers.ChoiceField(
        choices=ScenarioType.choices,
        required=True,
        write_only=True,
    )
    parent = serializers.PrimaryKeyRelatedField(
        queryset=Scenario.objects.all(),
        required=False,
        allow_null=True,
    )

    class Meta:
        model = Scenario
        fields = (
            "user",
            "planning_area",
            "name",
            "type",
            "origin",
            "notes",
            "parent",
        )

    def validate(self, attrs):
        attrs = super().validate(attrs)
        # DRF skips the `unique_scenario` constraint because its condition uses
        # `deleted_at`, which is not a field of this serializer.
        name = attrs.get("name", getattr(self.instance, "name", None))
        planning_area = attrs.get(
            "planning_area", getattr(self.instance, "planning_area", None)
        )
        parent = attrs.get("parent")
        if parent and not self.instance:
            # new child scenarios are created in the planning area of the parent
            planning_area = parent.planning_area

        duplicates = Scenario.objects.filter(name=name, planning_area=planning_area)
        if self.instance:
            duplicates = duplicates.exclude(pk=self.instance.pk)

        if duplicates.exists():
            raise serializers.ValidationError(
                {"name": "A scenario with this name already exists."}
            )
        return attrs

    def update(self, instance, validated_data):
        validated_data.pop("user", None)
        return super().update(instance, validated_data)


class PatchScenarioV3Serializer(serializers.ModelSerializer):
    planning_approach = serializers.ChoiceField(
        choices=ScenarioPlanningApproach.choices,
        required=False,
        allow_null=True,
        help_text="Scenario's Planning Approach.",
    )

    treatment_goal = serializers.PrimaryKeyRelatedField(
        queryset=TreatmentGoal.objects.all(),
        required=False,
        allow_null=True,
        help_text="Treatment goal of the scenario.",
    )

    parent = serializers.PrimaryKeyRelatedField(
        queryset=Scenario.objects.all(),
        required=False,
        allow_null=True,
    )

    configuration = UpsertConfigurationV3Serializer()

    class Meta:
        model = Scenario
        fields = ("planning_approach", "treatment_goal", "configuration", "parent")

    def _get_pending_scenario(self, attrs) -> Scenario:
        """
        Unsaved copy of the scenario with this request's changes applied, so
        the treatable area is validated against the planning approach, parent
        and sub-units layer that will actually be saved.
        """
        instance = self.instance
        parent = attrs["parent"] if "parent" in attrs else instance.parent
        return Scenario(
            planning_area=parent.planning_area if parent else instance.planning_area,
            planning_approach=attrs.get(
                "planning_approach", instance.planning_approach
            ),
            parent=parent,
            configuration={
                **(instance.configuration or {}),
                **(attrs.get("configuration") or {}),
            },
        )

    def validate(self, attrs):
        configuration = attrs.get("configuration") or {}
        included_areas = configuration.get("included_areas_ids")
        if included_areas and self.instance is not None:
            scenario = self._get_pending_scenario(attrs)
            treatable_area = calculate_scenario_treatable_area(
                scenario=scenario, includes=included_areas
            )
            stand_size = configuration.get("stand_size") or scenario.get_stand_size()

            if (
                not treatable_area
                or treatable_area.area == 0
                or not Stand.objects.within_polygon(treatable_area, stand_size).exists()
            ):
                raise serializers.ValidationError(
                    {
                        "configuration": {
                            api_settings.NON_FIELD_ERRORS_KEY: [
                                NO_STANDS_IN_INCLUDED_AREAS_ERROR
                            ]
                        }
                    }
                )

        return super().validate(attrs)

    def update(self, instance: Scenario, validated_data):
        if "treatment_goal" in validated_data:
            instance.treatment_goal = validated_data["treatment_goal"]

        # Planning approach and parent must be applied before the treatable
        # area is calculated, since both change which geometry it is clipped to.
        if "planning_approach" in validated_data:
            instance.planning_approach = validated_data["planning_approach"]

        if "parent" in validated_data:
            instance.parent = validated_data["parent"]
            if instance.parent:
                instance.planning_area = instance.parent.planning_area

        if "configuration" in validated_data:
            cfg = instance.configuration or {}
            incoming = validated_data["configuration"]
            cfg.update(incoming)
            instance.configuration = cfg
            # `sub_unit_datalayer` is a cached_property derived from configuration.
            instance.__dict__.pop("sub_unit_datalayer", None)

            included_areas_ids = incoming.get("included_areas_ids")
            if included_areas_ids:
                included_areas = DataLayer.objects.filter(pk__in=included_areas_ids)
                treatable_area = calculate_scenario_treatable_area(
                    scenario=instance, includes=included_areas
                )
                instance.treatable_area = treatable_area

        instance.save(
            update_fields=[
                "treatment_goal",
                "configuration",
                "planning_approach",
                "treatable_area",
                "parent",
                "planning_area",
            ]
        )
        instance.refresh_from_db()
        serializer = ScenarioV3Serializer(instance)
        return serializer.data


class CreateScenarioSerializer(serializers.ModelSerializer):
    user = serializers.HiddenField(default=serializers.CurrentUserDefault())
    treatment_goal = serializers.PrimaryKeyRelatedField(
        queryset=TreatmentGoal.objects.all(),
        required=False,
        help_text="Treatment goal of the scenario.",
    )
    configuration = ConfigurationSerializer()

    class Meta:
        model = Scenario
        fields = (
            "user",
            "planning_area",
            "name",
            "origin",
            "type",
            "notes",
            "configuration",
            "treatment_goal",
        )

    def validate(self, attrs):
        treatment_goal = attrs.get("treatment_goal")
        question_id = attrs.get("configuration", {}).get("question_id")
        if not any([question_id, treatment_goal]):
            raise serializers.ValidationError(
                "You must provide either a treatment goal or a question ID."
            )
        if question_id and not treatment_goal:
            try:
                tg = TreatmentGoal.objects.get(id=question_id)
                attrs["treatment_goal"] = tg
            except TreatmentGoal.DoesNotExist:
                raise serializers.ValidationError("Invalid treatment goal id")
        return super().validate(attrs)


class UploadedConfigurationSerializer(serializers.Serializer):
    stand_size = serializers.ChoiceField(choices=StandSizeChoices.choices)


class ScenarioSerializer(
    ListScenarioSerializer,
    serializers.ModelSerializer,
):
    configuration = serializers.SerializerMethodField()
    geopackage_url = serializers.SerializerMethodField(
        help_text="URL to download the scenario's geopackage file.",
    )

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)

        origin = None
        instance = kwargs.get("instance", None)
        if hasattr(self, "initial_data") and self.initial_data:
            origin = self.initial_data.get("origin")
        elif instance and hasattr(instance, "origin"):
            origin = instance.origin

        if origin == "USER":
            self.fields["configuration"] = UploadedConfigurationSerializer()
        else:
            self.fields["configuration"] = ConfigurationSerializer()

    def create(self, validated_data):
        validated_data["user"] = self.context["user"] or None
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data["user"] = self.context["user"] or None
        return super().update(instance, validated_data)

    def get_geopackage_url(self, scenario: Scenario) -> str | None:
        """
        Returns the URL to download the scenario's geopackage file.
        If the scenario is currently being exported, returns None.
        """
        return scenario.get_geopackage_url()

    class Meta:
        fields = (
            "id",
            "updated_at",
            "created_at",
            "planning_area",
            "name",
            "origin",
            "type",
            "notes",
            "configuration",
            "treatment_goal",
            "scenario_result",
            "user",
            "creator",
            "status",
            "version",
            "geopackage_url",
            "capabilities",
        )
        model = Scenario


class ProjectAreaSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProjectArea
        fields = (
            "id",
            "scenario",
            "name",
            "data",
            "geometry",
            "created_by",
        )


class ScenarioAndProjectAreasSerializer(serializers.ModelSerializer):
    project_areas = ProjectAreaSerializer(many=True, read_only=True)

    class Meta:
        fields = (
            "id",
            "updated_at",
            "created_at",
            "origin",
            "type",
            "planning_area",
            "name",
            "notes",
            "user",
            "status",
            "project_areas",
            "capabilities",
        )
        model = Scenario


class SharedLinkSerializer(serializers.ModelSerializer):
    def create(self, validated_data):
        user = self.context["user"] or None
        # allow anonymous link creation, but don't include a user record on creation
        if user.is_anonymous or user is None:
            link_obj = SharedLink.objects.create(**validated_data)
        else:
            link_obj = SharedLink.objects.create(**validated_data, user=user)
        return link_obj

    class Meta:
        model = SharedLink
        fields = ("updated_at", "created_at", "link_code", "view_state", "user_id")


class UserPrefsSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserPrefs
        fields = ("updated_at", "created_at", "preferences", "user_id")


class ListCreatorSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField(
        help_text="Name of the creator of the Scenario.",
    )

    def get_full_name(self, obj):
        return f"{obj.first_name} {obj.last_name}"

    class Meta:
        model = User
        fields = ("id", "email", "full_name")


class GeoJSONSerializer(serializers.Serializer):
    type = serializers.ChoiceField(
        choices=[
            "Feature",
            "FeatureCollection",
            "GeometryCollection",
            "LineString",
            "MultiLineString",
            "MultiPoint",
            "MultiPolygon",
            "Point",
            "Polygon",
        ]
    )
    bbox = serializers.ListField(child=serializers.FloatField(), required=False)
    coordinates = serializers.ListField(required=False)
    geometry = serializers.JSONField(required=False)
    features = serializers.ListField(child=serializers.JSONField(), required=False)
    properties = serializers.JSONField(required=False)

    def validate(self, data):
        geojson_type = data.get("type")
        if geojson_type == "Feature":
            self._validate_feature(data)
        elif geojson_type == "FeatureCollection":
            self._validate_feature_collection(data)
        elif geojson_type in [
            "Polygon",
            "MultiPolygon",
            "LineString",
            "MultiLineString",
            "Point",
            "MultiPoint",
        ]:
            self._validate_geometry(data)
        return data

    def _validate_feature(self, data):
        if "geometry" not in data:
            raise serializers.ValidationError("Feature must have a geometry field.")
        if "features" in data:
            raise serializers.ValidationError("Feature cannot have a features field.")
        self._validate_geometry(data["geometry"])

    def _validate_feature_collection(self, data):
        if "features" not in data:
            raise serializers.ValidationError(
                "FeatureCollection must have a features field."
            )
        if "geometry" in data:
            raise serializers.ValidationError(
                "FeatureCollection cannot have a geometry field."
            )
        for feature in data["features"]:
            if "geometry" in feature:
                self._validate_geometry(feature["geometry"])

    def _validate_geometry(self, value):
        try:
            GEOSGeometry(json.dumps(value) if isinstance(value, dict) else value)
        except Exception as e:
            raise serializers.ValidationError(f"Invalid geometry: {e!s}")


class UploadedScenarioDataSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100, required=True)
    stand_size = serializers.ChoiceField(
        choices=["SMALL", "MEDIUM", "LARGE"],
        required=False,
        allow_null=True,
        default=None,
    )
    planning_area = serializers.IntegerField(min_value=1, required=True)
    geometry = serializers.JSONField(required=True)

    def validate(self, attrs):
        planning_area_id = attrs.get("planning_area")
        stand_size = attrs.get("stand_size")
        name = attrs.get("name")

        exists = Scenario.objects.filter(
            name=name,
            planning_area=planning_area_id,
            deleted_at=None,
        )
        if self.instance:
            exists = exists.exclude(pk=self.instance.pk)

        if exists.exists():
            self._track_upload_validation(
                stage="duplicate_name",
                status="failed",
                planning_area_id=planning_area_id,
                stand_size=stand_size,
                error="A scenario with this name already exists.",
            )
            raise serializers.ValidationError(
                {"name": "A scenario with this name already exists."}
            )

        if not PlanningArea.objects.filter(pk=planning_area_id).exists():
            self._track_upload_validation(
                stage="planning_area_lookup",
                status="failed",
                planning_area_id=planning_area_id,
                stand_size=stand_size,
                error="Planning area does not exist.",
            )
            raise serializers.ValidationError("Planning area does not exist.")

        # Containment is no longer validated here: project areas are always
        # clipped to the planning area's geometry (see
        # planning.services.feature_to_project_area), and
        # create_scenario_from_upload raises if that leaves nothing behind.
        self._track_upload_validation(
            stage="upload",
            status="passed",
            planning_area_id=planning_area_id,
            stand_size=stand_size,
        )
        return attrs

    def validate_geometry(self, value):
        # consolidate a list of feature collections into one object
        ## TODO: use built-in approaches for this
        if isinstance(value, list):
            merged_feature_collection = {"type": "FeatureCollection", "features": []}
            for fc in value:
                if fc.get("type") == "FeatureCollection":
                    merged_feature_collection["features"].extend(fc.get("features", []))
                else:
                    self._track_upload_validation(
                        stage="geometry_format",
                        status="failed",
                        error="All items must be GeoJSON FeatureCollection objects",
                    )
                    raise ValueError(
                        "All items must be GeoJSON FeatureCollection objects"
                    )
            value = merged_feature_collection

        # convert if neither dict nor list
        if not isinstance(value, (dict, list)):
            try:
                value = json.loads(value)
            except ValueError as e:
                self._track_upload_validation(
                    stage="geometry_format",
                    status="failed",
                    error=str(e),
                )
                raise e

        geojson_serializer = GeoJSONSerializer(data=value)
        if not geojson_serializer.is_valid():
            self._track_upload_validation(
                stage="geometry_format",
                status="failed",
                error=geojson_serializer.errors,
            )
            raise serializers.ValidationError(geojson_serializer.errors)
        return geojson_serializer.validated_data

    def _track_upload_validation(
        self,
        stage: str,
        status: str,
        planning_area_id: int | None = None,
        stand_size: str | None = None,
        error=None,
    ) -> None:
        request = self.context.get("request")
        user = getattr(request, "user", None)
        properties = {
            "stage": stage,
            "status": status,
            "planning_area_id": planning_area_id
            or self.initial_data.get("planning_area"),
            "stand_size": stand_size or self.initial_data.get("stand_size"),
            "scenario_name": self.initial_data.get("name"),
            "email": getattr(user, "email", None),
        }
        if error:
            properties["error"] = str(error)

        track_event(
            name="planning.project_areas_upload.validation",
            properties=properties,
            user_id=getattr(user, "pk", None),
        )


class GetAvailableStandsSerializer(serializers.Serializer):
    stand_size = serializers.ChoiceField(
        choices=StandSizeChoices.choices,
        default=StandSizeChoices.LARGE,
        required=False,
    )
    includes = serializers.ListField(
        child=serializers.PrimaryKeyRelatedField(
            queryset=DataLayer.objects.all(),
        ),
        required=False,
    )
    excludes = serializers.ListField(
        child=serializers.PrimaryKeyRelatedField(
            queryset=DataLayer.objects.all(),
        ),
        required=False,
    )
    constraints = serializers.ListField(
        child=ConstraintSerializer(),
        required=False,
    )
    sub_unit = serializers.PrimaryKeyRelatedField(
        queryset=DataLayer.objects.filter(
            type=DataLayerType.VECTOR, status=DataLayerStatus.READY
        ).all(),
        required=False,
        help_text="Vector Layer ID that contains Sub Units.",
    )


class UnavailableStandsSerializer(serializers.Serializer):
    by_inclusions = serializers.ListField(child=serializers.IntegerField())

    by_exclusions = serializers.ListField(child=serializers.IntegerField())

    by_thresholds = serializers.ListField(child=serializers.IntegerField())


class AvailableStandsSummarySerializer(serializers.Serializer):
    total_area = serializers.FloatField()

    available_area = serializers.FloatField()

    treatable_area = serializers.FloatField()

    unavailable_area = serializers.FloatField()

    treatable_stand_count = serializers.IntegerField()


class AvailableStandsSerializer(serializers.Serializer):
    unavailable = UnavailableStandsSerializer()

    summary = AvailableStandsSummarySerializer()


class TreatableStandsSerializer(serializers.Serializer):
    stand_ids = serializers.ListField(
        child=serializers.IntegerField(),
        help_text="Stand IDs saved in the ForSys inputs.",
    )
    stand_count = serializers.IntegerField()
    stand_size = serializers.ChoiceField(
        choices=StandSizeChoices.choices,
    )
    total_area_acres = serializers.FloatField()


class SubUnitsDetailsParamsSerializer(serializers.Serializer):
    sub_units_layer = serializers.IntegerField(required=False)

    sub_units_fixed_target = serializers.BooleanField(required=False, allow_null=True)

    sub_units_target_value = serializers.FloatField(required=False, allow_null=True)
