import copy
import csv
import json
import logging
import math
import os
import re
import zipfile
from collections.abc import Collection
from datetime import date, datetime, time
from functools import partial
from pathlib import Path
from typing import (  # noqa
    Any,
    Dict,
    List,
    Optional,
    Tuple,
    Type,
    Union,
)

import fiona
from actstream import action
from cacheops import cached
from celery import chord, group
from collaboration.permissions import PlanningAreaPermission, ScenarioPermission
from core.gcs import upload_file_via_cli
from datasets.dynamic_models import model_from_fiona
from datasets.models import DataLayer, DataLayerType
from django.conf import settings
from django.contrib.auth.models import User
from django.contrib.gis.db.models import Union as UnionOp
from django.contrib.gis.db.models.functions import Area, Centroid, Transform
from django.contrib.gis.geos import GEOSGeometry, MultiPolygon, Polygon
from django.contrib.gis.measure import A
from django.db import transaction
from django.db.models import Exists, OuterRef, QuerySet, Subquery
from django.db.models.aggregates import Sum
from django.db.models.functions import Substr
from django.utils.text import slugify
from django.utils.timezone import now
from fiona.crs import from_epsg
from gis.info import get_gdal_env
from impacts.calculator import truncate_result
from modules.base import (
    AdvancedStandLevelConstraintModule,
    ForsysModule,
    PrioritizeSubUnitsModule,
    compute_planning_area_capabilities,
    compute_scenario_capabilities,
)
from planscape.analytics import track_event
from planscape.exceptions import InvalidGeometry
from pyproj import Geod
from shapely import wkt
from stands.models import (
    STAND_DISPLAY_ACRES,
    Stand,
    StandMetric,
    StandSizeChoices,
    area_from_size,
)
from stands.services import (
    MODEL_AGGREGATION_MAP,
    get_datalayer_metric,
    get_stand_grid_key_search_precision,
)
from utils.geometry import to_multi
from workspaces.models import Workspace

from planning.events import (
    publish_planning_area_deleted,
    publish_planning_area_event,
    publish_scenario_deleted,
    publish_scenario_event,
)
from planning.geometry import (
    coerce_geojson,
    coerce_geometry,
    fix_geometry,
    to_multipolygon,
    to_polygonal_or_none,
)
from planning.models import (
    GeoPackageStatus,
    PlanningArea,
    PlanningAreaMapStatus,
    ProjectArea,
    Scenario,
    ScenarioOrigin,
    ScenarioPlanningApproach,
    ScenarioPostProcessingStatus,
    ScenarioResult,
    ScenarioResultStatus,
    ScenarioStatus,
    ScenarioType,
    ScenarioVersion,
    TreatmentGoal,
    TreatmentGoalUsageType,
)

logger = logging.getLogger(__name__)

DataLayerList = list[DataLayer]


def create_metrics_task(
    stand_ids: list[int],
    datalayer: DataLayer,
):
    from planning.tasks import (
        async_calculate_stand_metrics_with_stand_list,
        async_calculate_vector_metrics,
    )

    match datalayer.type:
        case DataLayerType.VECTOR:
            return async_calculate_vector_metrics.si(stand_ids, datalayer.pk)
        case _:
            return async_calculate_stand_metrics_with_stand_list.si(
                stand_ids, datalayer.pk
            )


def get_truncated_stands_grid_keys(
    planning_area: PlanningArea,
    stand_size: StandSizeChoices,
) -> list[str]:
    stands = planning_area.get_stands(stand_size=stand_size)
    precision = get_stand_grid_key_search_precision(stand_size)
    truncated_stand_grid_keys = (
        stands.annotate(trucated_hash=Substr("grid_key", 1, precision))
        .distinct("trucated_hash")
        .values_list("trucated_hash", flat=True)
    )
    return list(truncated_stand_grid_keys)


@transaction.atomic()
def create_planning_area(
    user: User,
    name: str,
    workspace: Workspace,
    region_name: str | None = None,
    geometry: Any = None,
    notes: str | None = None,
) -> PlanningArea:
    from planning.tasks import (
        async_create_stands,
        async_send_email_large_planning_area,
        async_set_planning_area_status,
        prepare_planning_area,
    )

    """Canonical method to create a new planning area."""

    # FIXME: this code path is temporary. once we migrate to v2
    # we can deprecate the `LooseGeomType` because serializers
    # will take care of the conversion correctly
    if not isinstance(geometry, GEOSGeometry):
        geometry = coerce_geojson(geometry)

    planning_area = PlanningArea.objects.create(
        user=user,
        name=name,
        region_name=region_name,
        geometry=geometry,
        notes=notes,
        workspace=workspace,
        map_status=PlanningAreaMapStatus.PENDING,
    )
    planning_area.capabilities = compute_planning_area_capabilities(planning_area)
    planning_area.save(update_fields=["capabilities"])
    acres = get_acreage(planning_area.geometry)
    if acres > settings.OVERSIZE_PLANNING_AREA_ACRES:
        planning_area.map_status = PlanningAreaMapStatus.OVERSIZE
        planning_area.save(update_fields=["map_status"])
        action.send(user, verb="created", action_object=planning_area)
        publish_planning_area_event(
            "planning.planning_area.created", planning_area, actor=user
        )
        track_event(
            name="planning.planning_area.created",
            properties={"region": region_name, "email": user.email if user else None},
            user_id=user.pk,
        )
        transaction.on_commit(
            lambda: async_send_email_large_planning_area.delay(planning_area.pk)
        )
        return planning_area

    set_map_status_stands_done = async_set_planning_area_status.si(
        planning_area.pk,
        PlanningAreaMapStatus.STANDS_DONE,
    )
    set_map_status_stands_failed = async_set_planning_area_status.si(
        planning_area.pk,
        PlanningAreaMapStatus.FAILED,
    )

    stands_workflow = chord(
        header=group(
            [
                async_create_stands.si(planning_area.pk, StandSizeChoices.LARGE),
                async_create_stands.si(planning_area.pk, StandSizeChoices.MEDIUM),
                async_create_stands.si(planning_area.pk, StandSizeChoices.SMALL),
            ]
        ),
        body=group(
            [set_map_status_stands_done, prepare_planning_area.si(planning_area.pk)]
        ),
    ).on_error(set_map_status_stands_failed)

    track_event(
        name="planning.planning_area.created",
        properties={
            "region": region_name,
            "email": user.email if user else None,
        },
        user_id=user.pk,
    )
    action.send(user, verb="created", action_object=planning_area)
    publish_planning_area_event(
        "planning.planning_area.created", planning_area, actor=user
    )
    transaction.on_commit(lambda: stands_workflow.apply_async())
    return planning_area


@transaction.atomic
def delete_planning_area(
    user: User,
    planning_area: PlanningArea,
):
    if not PlanningAreaPermission.can_remove(user, planning_area):
        logger.error(f"User {user} has no permission to delete {planning_area.pk}")
        return (
            False,
            f"User does not have permission to delete planning area {planning_area.pk}.",
        )

    action.send(user, verb="deleted", action_object=planning_area)
    planning_area.delete()
    publish_planning_area_deleted(planning_area, actor=user)
    soft_delete_planning_areas(
        PlanningArea.dead_or_alive.filter(pk=planning_area.pk),
        planning_area.deleted_at,
    )
    track_event(
        name="planning.planning_area.deleted",
        properties={
            "soft": True,
            "email": user.email if user else None,
        },
        user_id=user.pk,
    )
    return (True, "deleted")


def soft_delete_planning_areas(
    planning_areas: QuerySet[PlanningArea],
    deleted_at: datetime | None = None,
) -> None:
    """Soft-deletes the planning areas along with their scenarios, scenario
    results and project areas. No permission checks or events."""
    deleted_at = deleted_at or now()
    ids = list(planning_areas.values_list("pk", flat=True))
    PlanningArea.dead_or_alive.filter(pk__in=ids, deleted_at=None).update(
        deleted_at=deleted_at
    )
    Scenario.objects.filter(planning_area_id__in=ids).update(deleted_at=deleted_at)
    ScenarioResult.objects.filter(scenario__planning_area_id__in=ids).update(
        deleted_at=deleted_at
    )
    ProjectArea.objects.filter(scenario__planning_area_id__in=ids).update(
        deleted_at=deleted_at
    )


def get_treatment_goal_from_configuration(
    configuration: dict[str, Any],
) -> TreatmentGoal | None:
    """Get the treatment goal from the configuration."""
    question_id = configuration.get("question_id")
    if not question_id:
        return None

    try:
        treatment_goal = TreatmentGoal.objects.get(id=question_id)
    except TreatmentGoal.DoesNotExist:
        treatment_goal = None
        logger.warning(
            "Create-Scenario: Treatment goal with id %s does not exist.", question_id
        )
    return treatment_goal


def create_config(
    *,
    stand_size: StandSizeChoices | None = None,
    targets: dict[str, Any],
    constraints: list[dict[str, Any]],
    included_areas: DataLayerList,
    excluded_areas: DataLayerList,
    priorities: list[dict[str, Any]],
    cobenefits: DataLayerList,
    seed: int | None = None,
    planning_approach: ScenarioPlanningApproach | None = None,
    sub_units_layer: int | None = None,
) -> dict[str, Any]:
    config: dict[str, Any] = {}

    if stand_size is not None:
        config["stand_size"] = stand_size
    config["targets"] = targets
    config["constraints"] = [{**c, "datalayer": c["datalayer"].pk} for c in constraints]
    config["included_areas_ids"] = [area.pk for area in included_areas]
    config["excluded_areas_ids"] = [area.pk for area in excluded_areas]

    config["priorities"] = [{**p, "datalayer": p["datalayer"].pk} for p in priorities]
    config["cobenefits"] = [benefit.pk for benefit in cobenefits]
    if seed is not None:
        config["seed"] = seed
    if planning_approach is not None:
        config["planning_approach"] = planning_approach
        if planning_approach == ScenarioPlanningApproach.OPTIMIZE_PROJECT_AREAS:
            config["sub_units_layer"] = None
    if sub_units_layer is not None:
        config["sub_units_layer"] = sub_units_layer

    return config


def _get_unique_clone_name(planning_area_id: int, base_name: str) -> str:
    """
    Guarantees a unique scenario name within the planning area
    if the provided name conflicts with an existing active scenario.
    """
    existing = set(
        Scenario.objects.filter(
            planning_area_id=planning_area_id,
            name__startswith=base_name,
            deleted_at__isnull=True,
        ).values_list("name", flat=True)
    )
    if base_name not in existing:
        return base_name
    counter = 2
    while f"{base_name} ({counter})" in existing:
        counter += 1
    return f"{base_name} ({counter})"


def migrate_configuration(
    old_config: dict[str, Any], current_version: ScenarioVersion
) -> dict[str, Any]:
    new_config = copy.deepcopy(old_config or {})
    new_config["constraints"] = []
    new_config["targets"] = {}

    # old configs that become targets
    for old_key, new_key in (
        ("est_cost", "estimated_cost"),
        ("estimated_cost", "estimated_cost"),
        ("max_project_count", "max_project_count"),
    ):
        if old_key in new_config:
            new_config["targets"][new_key] = new_config.pop(old_key)

    # old configs that become constraint items
    if "max_slope" in new_config:
        slope_value = new_config.pop("max_slope")
        slope_layer = DataLayer.objects.all().by_meta_name("slope")
        if slope_layer is None:
            logger.warning("slope layer not found")
        else:
            new_config["constraints"].append(
                {
                    "datalayer": slope_layer.pk,
                    "operator": "lt",
                    "value": slope_value,
                }
            )

    if "min_distance_from_road" in new_config:
        roads_value = new_config.pop("min_distance_from_road")
        roads_layer = DataLayer.objects.all().by_meta_name("distance_from_roads")
        if roads_layer is None:
            logger.warning("min_distance_from_road layer not found")
        else:
            new_config["constraints"].append(
                {
                    "datalayer": roads_layer.pk,
                    "operator": "lte",
                    "value": roads_value,
                }
            )

    return new_config


# Clones the scenario configuration and sets to DRAFT
@transaction.atomic
def clone_scenario(
    original_scenario_id: int, user: User, name: str | None = None
) -> Scenario:

    original = Scenario.objects.select_for_update().get(pk=original_scenario_id)

    # if we didn't get a name, we still create a new one
    new_name = _get_unique_clone_name(
        original.planning_area_id,
        name or f"{original.name} (Copy)",
    )

    if original.version in (ScenarioVersion.V1, ScenarioVersion.V2):
        new_config = migrate_configuration(original.configuration, original.version)
    else:
        new_config = copy.deepcopy(original.configuration)

    # never clone these fields
    _CLONE_EXCLUDE = {
        "uuid",
        "created_at",
        "updated_at",
        "geopackage_url",
        "ready_email_sent_at",
    }

    # Fields that are replaced or reset rather than copied
    overrides = {
        "user": user,  # whoever copies the scenario is the new owner
        "name": new_name,
        "forsys_input": None,
        "configuration": new_config,
        "treatable_area": (
            original.treatable_area.clone() if original.treatable_area else None
        ),
        "status": ScenarioStatus.ACTIVE,
        "result_status": ScenarioResultStatus.PENDING,  # remember this is not results.status
        "geopackage_status": GeoPackageStatus.PENDING,
        "post_process_status": ScenarioPostProcessingStatus.PENDING,
    }

    # Everything else is copied
    copied = {
        f.attname: copy.deepcopy(getattr(original, f.attname))
        for f in original._meta.concrete_fields
        if not f.primary_key and f.name not in _CLONE_EXCLUDE | overrides.keys()
    }

    clone = Scenario.objects.create(**copied, **overrides)
    ScenarioResult.objects.create(scenario=clone, status=ScenarioResultStatus.DRAFT)
    publish_scenario_event("planning.scenario.created", clone, actor=user)

    return clone


@transaction.atomic()
def create_scenario(user: User, **kwargs) -> Scenario:
    from planning.tasks import prepare_scenarios_for_forsys_and_run

    planning_area = kwargs.get("planning_area")
    parent = kwargs.get("parent")

    if isinstance(parent, int):
        parent = Scenario.objects.get(pk=parent)
        kwargs["parent"] = parent

    if parent:
        if parent.type != ScenarioType.PROJECT_AREAS:
            raise ValueError("Parent scenario must be a Project Areas scenario.")

        planning_area = parent.planning_area
        kwargs["planning_area"] = planning_area

    if isinstance(planning_area, int):
        planning_area = PlanningArea.objects.get(pk=planning_area)
        kwargs["planning_area"] = planning_area

    if planning_area and planning_area.map_status == PlanningAreaMapStatus.OVERSIZE:
        raise ValueError(
            f"Planning area is oversize (>{settings.OVERSIZE_PLANNING_AREA_ACRES:,} acres); scenarios are disabled."
        )

    # precedence here to the `kwargs`. if you supply `origin` here
    # your origin will be used instead of this default one.
    treatment_goal = kwargs.pop("treatment_goal", None)
    if not treatment_goal:
        treatment_goal = get_treatment_goal_from_configuration(
            kwargs.get("configuration", {})
        )
    data = {
        "user": user,
        "origin": ScenarioOrigin.SYSTEM,
        "result_status": ScenarioResultStatus.PENDING,
        "geopackage_status": GeoPackageStatus.PENDING,
        "treatment_goal": treatment_goal,
        **kwargs,
    }
    scenario = Scenario.objects.create(**data)
    scenario.capabilities = compute_scenario_capabilities(scenario)
    scenario.save(update_fields=["capabilities"])
    planning_area = scenario.planning_area
    planning_area.save(update_fields=["updated_at"])
    ScenarioResult.objects.create(scenario=scenario)
    # george created scenario 1234 on planning area XYZ
    action.send(
        user,
        verb="created",
        action_object=scenario,
        target=scenario.planning_area,
    )
    publish_scenario_event("planning.scenario.created", scenario, actor=user)
    if (
        scenario.treatment_goal is not None
    ):  # scenarios in 'draft' wont have a treatment_goal
        track_event(
            name="planning.scenario.created",
            properties={
                "origin": scenario.origin,
                "treatment_goal_id": treatment_goal.pk if treatment_goal else None,
                "treatment_goal_category": (
                    treatment_goal.category.name
                    if treatment_goal and treatment_goal.category
                    else None
                ),
                "treatment_goal_name": treatment_goal.name if treatment_goal else None,
                "email": user.email if user else None,
            },
            user_id=user.pk,
        )
        transaction.on_commit(
            lambda: prepare_scenarios_for_forsys_and_run.delay(scenario_id=scenario.pk)
        )
    else:
        track_event(
            name="planning.scenario.draft_created",
            properties={
                "origin": scenario.origin,
                "email": user.email if user else None,
            },
            user_id=user.pk,
        )
    return scenario


def union_geojson(uploaded_geojson) -> GEOSGeometry:
    geometries = []
    if "features" in uploaded_geojson:
        for feature in uploaded_geojson["features"]:
            try:
                geom = GEOSGeometry(json.dumps(feature["geometry"]), srid=4326)
                if isinstance(geom, (Polygon, MultiPolygon)):
                    geometries.append(geom)
            except Exception as e:
                print(f"Error processing feature: {e}")
    else:
        geometries.append(GEOSGeometry(json.dumps(uploaded_geojson), srid=4326))
    if not geometries:
        raise ValueError("No valid polygon geometries found")
    unioned_geometry = geometries[0]
    for geom in geometries[1:]:
        unioned_geometry = unioned_geometry.union(geom)

    return unioned_geometry


def feature_to_project_area(
    scenario: Scenario,
    geometry_dict: dict[str, Any],
    idx: int = 1,
):
    """Creates a ProjectArea from an uploaded geometry. The stored geometry is
    always the intersection with the Scenario's Planning Area - returns None
    (no ProjectArea is created) if the uploaded shape doesn't overlap the
    planning area at all."""
    user = scenario.user
    stand_size = scenario.get_stand_size()
    try:
        area_name = f"Project Area {idx}"
        logger.info("creating project area %s %s", area_name, geometry_dict)
        _bbox = geometry_dict.pop("bbox", None)
        geometry = coerce_geometry(geometry_dict)

        geometry = geometry.intersection(scenario.planning_area.geometry)
        if geometry.empty:
            logger.info("%s does not overlap the planning area, skipping", area_name)
            return None
        geometry = to_multipolygon(fix_geometry(geometry))

        stand_count = Stand.objects.within_polygon(
            geometry,
            stand_size,
        ).count()

        project_area = {
            "geometry": geometry,
            "name": area_name,
            "created_by": user,
            "scenario": scenario,
        }
        data = {"treatment_rank": idx, "stand_count": stand_count}
        proj_area_obj = ProjectArea.objects.create(**project_area)
        proj_area_obj.data = {**data, "project_id": proj_area_obj.pk}
        proj_area_obj.save()

        action.send(
            user,
            verb="created",
            action_object=proj_area_obj,
            target=scenario,
        )

        return proj_area_obj

    except Exception as e:
        logger.exception("Unable to create project area for scenario %s", scenario.name)
        raise e


@transaction.atomic()
def create_scenario_from_upload(validated_data, user) -> Scenario:
    planning_area = PlanningArea.objects.get(pk=validated_data["planning_area"])
    feature_collection = validated_data["geometry"]

    if planning_area.map_status == PlanningAreaMapStatus.OVERSIZE:
        raise ValueError(
            f"Planning area is oversize (>{settings.OVERSIZE_PLANNING_AREA_ACRES:,} acres); scenarios are disabled."
        )

    scenario = Scenario.objects.create(
        name=validated_data["name"],
        planning_area=planning_area,
        user=user,
        configuration={
            k: v
            for k, v in {"stand_size": validated_data.get("stand_size")}.items()
            if v is not None
        },
        origin=ScenarioOrigin.USER,
        type=ScenarioType.PROJECT_AREAS,
    )
    scenario.capabilities = compute_scenario_capabilities(scenario)
    scenario.save(update_fields=["capabilities"])
    planning_area.updated_at = now()
    planning_area.updated_at = now()
    planning_area.save(update_fields=["updated_at"])
    transaction.on_commit(
        partial(
            action.send,
            sender=scenario.user,
            verb="created",
            action_object=scenario,
            target=scenario.planning_area,
        )
    )
    publish_scenario_event("planning.scenario.created", scenario, actor=user)
    project_areas = [
        project_area
        for project_area in (
            feature_to_project_area(
                scenario=scenario,
                idx=idx,
                geometry_dict=feature.get("geometry", {}),
            )
            for idx, feature in enumerate(feature_collection.get("features"), 1)
        )
        if project_area is not None
    ]
    if not project_areas:
        raise ValueError(
            "Upload was unsuccessful. The uploaded geometry is not within the "
            "selected planning area."
        )
    result = {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "geometry": json.loads(pa.geometry.json),
                "properties": pa.data,
            }
            for pa in project_areas
        ],
    }
    ScenarioResult.objects.create(
        scenario=scenario,
        result=result,
        status="SUCCESS",
    )
    track_event(
        name="planning.scenario.created",
        properties={
            "origin": ScenarioOrigin.USER,
            "treatment_goal_id": None,
            "treatment_goal_category": None,
            "treatment_goal_name": None,
            "email": user.email if user else None,
        },
        user_id=user.pk,
    )
    return scenario


@transaction.atomic
def delete_scenario(
    user: User,
    scenario: type[Scenario],
):
    if not ScenarioPermission.can_remove(user, scenario):
        logger.error(f"User {user} has no permission to delete {scenario.pk}")
        return (
            False,
            f"User does not have permission to delete planning area {scenario.pk}.",
        )
    # george deleted scenario 12345 on planning area XYZ
    action.send(
        user,
        verb="deleted",
        action_object=scenario,
        target=scenario.planning_area,
    )
    right_now = now()
    planning_area: PlanningArea = scenario.planning_area

    scenario.delete()
    publish_scenario_deleted(scenario, actor=user)

    planning_area.updated_at = right_now
    planning_area.save(update_fields=["updated_at"])

    ScenarioResult.objects.filter(scenario__pk=scenario.pk).update(deleted_at=right_now)
    ProjectArea.objects.filter(scenario__pk=scenario.pk).update(deleted_at=right_now)
    track_event(
        name="planning.scenario.deleted",
        properties={
            "soft": True,
            "email": user.email if user else None,
        },
        user_id=user.pk,
    )
    return (True, "deleted")


def zip_directory(file_obj, source_dir):
    with zipfile.ZipFile(file_obj, "w", zipfile.ZIP_DEFLATED) as zipf:
        for root, _, files in os.walk(source_dir):
            for file in files:
                zipf.write(
                    os.path.join(root, file),
                    os.path.relpath(
                        os.path.join(root, file), os.path.join(source_dir, "..")
                    ),
                )


def is_project_areas_child(scenario: Scenario) -> bool:
    return (
        scenario.parent_id is not None
        and scenario.parent is not None
        and scenario.parent.type == ScenarioType.PROJECT_AREAS
    )


def get_project_areas_child_stands(
    scenario: Scenario,
    project_area: ProjectArea,
    stand_size: str,
) -> QuerySet[Stand]:
    geometry = project_area.geometry

    if scenario.treatable_area:
        geometry = geometry.intersection(scenario.treatable_area)

        if geometry.empty:
            return Stand.objects.none()

        geometry = to_multipolygon(geometry)

    return Stand.objects.within_polygon(
        geometry,
        stand_size,
    )


def get_project_areas_stands_lookup_table(
    scenario: Scenario,
) -> dict[str, list[int]]:
    parent = scenario.parent
    if not parent:
        return {}

    lookup_table = {}
    stand_size = scenario.get_stand_size()

    for project_area in parent.project_areas.all():
        stand_ids = get_project_areas_child_stands(
            scenario=scenario,
            project_area=project_area,
            stand_size=stand_size,
        ).values_list("id", flat=True)

        lookup_table[str(project_area.pk)] = list(stand_ids)

    return lookup_table


def get_project_areas_child_stand_ids(
    scenario: Scenario,
    stand_size: str,
) -> list[int]:
    parent = scenario.parent
    if not parent:
        return []

    stand_ids = set()

    for project_area in parent.project_areas.all():
        stand_ids.update(
            get_project_areas_child_stands(
                scenario=scenario,
                project_area=project_area,
                stand_size=stand_size,
            ).values_list("id", flat=True)
        )

    return list(stand_ids)


@transaction.atomic()
def calculate_child_project_areas(scenario: Scenario) -> list[ProjectArea]:
    if not is_project_areas_child(scenario):
        return []

    parent = scenario.parent
    if not parent:
        return []

    stand_size = (scenario.configuration or {}).get("stand_size")
    if not stand_size:
        return []

    project_areas = []

    for idx, parent_project_area in enumerate(
        parent.project_areas.all(),
        start=1,
    ):
        stands = get_project_areas_child_stands(
            scenario=scenario,
            project_area=parent_project_area,
            stand_size=stand_size,
        )
        stand_count = stands.count()

        if stand_count == 0:
            continue

        geometry = parent_project_area.geometry

        if scenario.treatable_area:
            geometry = geometry.intersection(scenario.treatable_area)

        if geometry.empty:
            continue

        geometry = to_multipolygon(geometry)

        if not geometry:
            continue

        geometry = to_multipolygon(geometry)

        treatment_rank = (parent_project_area.data or {}).get(
            "treatment_rank",
            idx,
        )

        project_area, _ = ProjectArea.objects.update_or_create(
            scenario=scenario,
            name=parent_project_area.name,
            defaults={
                "created_by": scenario.user,
                "geometry": geometry,
                "data": {
                    "proj_id": parent_project_area.pk,
                    "treatment_rank": treatment_rank,
                    "stand_count": stand_count,
                },
            },
        )

        project_area.data = {
            **(project_area.data or {}),
            "project_id": project_area.pk,
        }
        project_area.save(update_fields=["data"])

        project_areas.append(project_area)

    return project_areas


R_OPERATOR_MAP = {
    "eq": "==",
    "dne": "!=",
    "lt": "<",
    "lte": "<=",
    "gt": ">",
    "gte": ">=",
}
R_OPERATOR_REVERSE_MAP = {v: k for k, v in R_OPERATOR_MAP.items()}


_NUMBER_PATTERN = r"-?(?:\d+(?:\.\d*)?|\.\d+)"


def _format_in_value(value: str) -> str:
    # numbers are kept as is, words are quoted
    if re.match(rf"^{_NUMBER_PATTERN}$", value):
        return value
    return f'"{value}"'


def _get_operation(operator: str, value: str) -> str:
    match operator:
        case "btw":
            values = value.strip().replace(" ", "").split(",", maxsplit=1)
            values.sort()
            min_value, max_value = values
            return f"value >= {min_value} & value <= {max_value}"
        case "in" | "nin":
            items = [item.strip() for item in value.split(",") if item.strip()]
            rendered = ", ".join(_format_in_value(item) for item in items)
            expression = f"value %in% c({rendered})"
            return expression if operator == "in" else f"!({expression})"
        case _:
            # normal cases
            # constraints datalayers from scenario configuration
            return f"value {R_OPERATOR_MAP.get(operator, operator)} {value}"


_THRESHOLD_COMPARISON_RE = re.compile(
    rf"""^value\s*(>=|<=|==|!=|>|<)\s*({_NUMBER_PATTERN}|"[^"]*"|'[^']*'|\w+)$"""
)
_THRESHOLD_IN_RE = re.compile(r"^value\s*%in%\s*c\((.*)\)$")
_THRESHOLD_NIN_RE = re.compile(r"^!\(\s*value\s*%in%\s*c\((.*)\)\s*\)$")


def _parse_threshold_literal(raw: str) -> int | float | str:
    raw = raw.strip()
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in ("'", '"'):
        return raw[1:-1]
    if re.match(r"^-?\d+$", raw):
        return int(raw)
    try:
        return float(raw)
    except ValueError:
        return raw


def _parse_threshold_list(raw: str) -> str:
    items = [str(_parse_threshold_literal(item)) for item in raw.split(",")]
    return ",".join(item for item in items if item)


def parse_threshold_expression(
    expression: str | None,
) -> list[dict[str, Any]] | None:
    """
    Converts an R-like threshold expression (e.g. `value >= 60 & value <= 61`)
    into a list of constraint-like conditions, e.g.
    `[{"operator": "gte", "value": 60}, {"operator": "lte", "value": 61}]`.

    Returns None when the expression is empty or cannot be parsed.
    """
    if not expression or not expression.strip():
        return None

    conditions = []
    for clause in expression.split("&"):
        clause = clause.strip()
        if match := _THRESHOLD_NIN_RE.match(clause):
            conditions.append(
                {"operator": "nin", "value": _parse_threshold_list(match.group(1))}
            )
        elif match := _THRESHOLD_IN_RE.match(clause):
            conditions.append(
                {"operator": "in", "value": _parse_threshold_list(match.group(1))}
            )
        elif match := _THRESHOLD_COMPARISON_RE.match(clause):
            r_operator, raw_value = match.groups()
            conditions.append(
                {
                    "operator": R_OPERATOR_REVERSE_MAP[r_operator],
                    "value": _parse_threshold_literal(raw_value),
                }
            )
        else:
            logger.warning("Unable to parse threshold expression: %s", expression)
            return None

    return conditions


def build_run_configuration(scenario: "Scenario") -> dict[str, Any]:
    tx_goal = scenario.treatment_goal
    datalayers = []

    if tx_goal:
        for usage in tx_goal.datalayer_usages.all():
            item = {
                "id": usage.datalayer.id,
                "name": usage.datalayer.name,
                "metric": get_datalayer_metric(usage.datalayer),
                "type": usage.datalayer.type,
                "geometry_type": usage.datalayer.geometry_type,
                "threshold": usage.threshold,
                "usage_type": usage.usage_type,
                "weight": usage.weight,
            }

            datalayers.append(item)

    cfg = getattr(scenario, "configuration", {}) or {}
    constraints = cfg.get("constraints") or []
    priorities = cfg.get("priorities") or []
    priorities_datalayers = [priority.get("datalayer") for priority in priorities]
    cobenefits = cfg.get("cobenefits") or []
    sub_units_layer_id = cfg.get("sub_units_layer")
    custom_datalayer_ids = set([*priorities_datalayers, *cobenefits])
    custom_thresholds = {}

    for constraint in constraints:
        datalayer_id = constraint.get("datalayer")
        operator = constraint.get("operator")
        value = constraint.get("value")

        if datalayer_id and operator and value is None:
            continue

        # Defer custom objectives/cobenefits so their thresholds get applied later.
        if datalayer_id in custom_datalayer_ids:
            custom_thresholds[datalayer_id] = _get_operation(operator, value)
            continue

        dl = DataLayer.objects.get(pk=datalayer_id)
        datalayers.append(
            {
                "id": dl.pk,
                "name": dl.name,
                "metric": get_datalayer_metric(dl),
                "type": dl.type,
                "geometry_type": dl.geometry_type,
                "threshold": _get_operation(operator, value),
                "usage_type": "THRESHOLD",
                "weight": None,
            }
        )

    for priority in priorities:
        datalayer = DataLayer.objects.get(pk=priority.get("datalayer"))
        datalayers.append(
            {
                "id": datalayer.id,
                "name": datalayer.name,
                "metric": get_datalayer_metric(datalayer),
                "type": datalayer.type,
                "geometry_type": datalayer.geometry_type,
                "threshold": custom_thresholds.get(datalayer.id),
                "usage_type": TreatmentGoalUsageType.PRIORITY,
                "weight": priority.get("weight"),
            }
        )

    if cobenefits:
        cobenefits = DataLayer.objects.filter(pk__in=cobenefits)
        datalayers.extend(
            [
                {
                    "id": benefit.id,
                    "name": benefit.name,
                    "metric": get_datalayer_metric(benefit),
                    "type": benefit.type,
                    "geometry_type": benefit.geometry_type,
                    "threshold": custom_thresholds.get(benefit.id),
                    "usage_type": TreatmentGoalUsageType.SECONDARY_METRIC,
                    "weight": None,
                }
                for benefit in cobenefits
            ]
        )

    sub_units_stand_lookup_table = {}

    if is_project_areas_child(scenario):
        sub_units_stand_lookup_table = get_project_areas_stands_lookup_table(
            scenario=scenario
        )
    elif scenario.planning_approach == ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS:
        sub_units_datalayer = DataLayer.objects.get(pk=sub_units_layer_id)
        sub_units_stand_lookup_table = get_sub_units_stands_lookup_table(
            scenario=scenario,
            datalayer=sub_units_datalayer,
        )

    targets = cfg.get("targets", {})
    number_of_projects = targets.get("max_project_count", 1)

    min_area_project = get_min_project_area(scenario.get_stand_size())
    max_area_project = get_max_area_project(scenario=scenario)

    sdw = settings.FORSYS_SDW
    epw = settings.FORSYS_EPW
    exclusion_limit = settings.FORSYS_EXCLUSION_LIMIT
    sample_fraction = settings.FORSYS_SAMPLE_FRACTION
    seed = cfg.get("seed")
    sub_units_fixed_target = targets.get("sub_units_fixed_target")
    sub_units_target_value = targets.get("sub_units_target_value")
    if sub_units_fixed_target is False:
        sub_units_target_value = sub_units_target_value / 100

    variables = {
        "min_area_project": min_area_project,
        "max_area_project": max_area_project,
        "number_of_projects": number_of_projects,
        "spatial_distribution_weight": sdw,
        "edge_proximity_weight": epw,
        "exclusion_limit": exclusion_limit,
        "sample_fraction": sample_fraction,
        "seed": seed,
        "sub_units_fixed_target": sub_units_fixed_target,
        "sub_units_target_value": sub_units_target_value,
    }

    return {
        "stand_size": scenario.get_stand_size(),
        "datalayers": datalayers,
        "variables": variables,
        "run_with_patchmax": True
        if scenario.planning_approach
        in (ScenarioPlanningApproach.OPTIMIZE_PROJECT_AREAS, None)
        else False,
        "projects_data": sub_units_stand_lookup_table,
    }


def validate_scenario_configuration(scenario: "Scenario") -> list[str]:
    errors: list[str] = []

    if scenario.result_status not in {
        ScenarioResultStatus.PENDING,
        ScenarioResultStatus.DRAFT,
    }:
        return [f"Scenario cannot be run on status {scenario.result_status}."]

    if scenario.status == ScenarioStatus.ARCHIVED:
        errors.append("Archived scenarios cannot be run.")

    cfg = dict(getattr(scenario, "configuration", {}) or {})
    targets = cfg.get("targets") or {}
    project_areas_child = is_project_areas_child(scenario)

    stand_size = cfg.get("stand_size")
    excluded_areas_ids = cfg.get("excluded_areas_ids", [])
    excluded_areas = None
    if excluded_areas_ids:
        excluded_areas = DataLayer.objects.filter(pk__in=excluded_areas_ids)

    if not stand_size:
        errors.append("Configuration field `stand_size` is required.")

    # Expensive validations below
    try:
        available_stand_ids = get_available_stand_ids(
            scenario=scenario,
            stand_size=stand_size or StandSizeChoices.LARGE,
            excludes=excluded_areas,
        )
        available_count = len(available_stand_ids)
    except Exception as exc:
        errors.append(f"Failed to compute available stands: {exc}")
    else:
        if available_count == 0:
            errors.append("No stands are available with the current configuration.")

    # Scenario checks by its `type`
    if scenario.type == ScenarioType.PRESET:
        if not scenario.treatment_goal:
            errors.append("Scenario has no Treatment Goal assigned.")

    elif scenario.type == ScenarioType.CUSTOM:
        if not cfg.get("priorities"):
            errors.append(
                "Configuration field `priorities` is required for Custom Scenarios."
            )

    elif scenario.type == ScenarioType.PROJECT_AREAS:
        errors.append("Project Areas parent scenarios cannot be run directly.")

    # Scenario checks by its `planning_approach`
    if scenario.planning_approach == ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS:
        sub_units_layer_id = cfg.get("sub_units_layer")
        sub_units_fixed_target = targets.get("sub_units_fixed_target")
        sub_units_target_value = targets.get("sub_units_target_value")

        if project_areas_child:
            if not scenario.parent.project_areas.exists():
                errors.append("Parent Project Areas scenario has no project areas.")

            if sub_units_fixed_target is None or sub_units_target_value is None:
                errors.append(
                    "It is necessary to set `sub_units_fixed_target` and "
                    "`sub_units_target_value` fields in Targets for this Scenario."
                )

            elif sub_units_fixed_target is False and (
                sub_units_target_value <= 0 or sub_units_target_value > 100
            ):
                errors.append(
                    "Field `sub_units_target_value` fields in Targets needs to be "
                    "greater than zero and lower or equals to 100."
                )

            elif sub_units_fixed_target is True:
                min_area = get_min_project_area(stand_size or StandSizeChoices.LARGE)

                if sub_units_target_value < min_area:
                    errors.append(
                        "`sub_units_target_value` cannot be smaller than 1 Stand."
                    )
        else:
            if not sub_units_layer_id:
                errors.append(
                    "Configuration field `sub_units_layer` is required for this Scenario."
                )

            elif (
                not DataLayer.objects.all()
                .by_meta_module(PrioritizeSubUnitsModule.name)
                .filter(pk=sub_units_layer_id)
                .exists()
            ):
                errors.append("Invalid `sub_units_layer`.")

            elif sub_units_fixed_target is None or sub_units_target_value is None:
                errors.append(
                    "It is necessary to set `sub_units_fixed_target` and "
                    "`sub_units_target_value` fields in Targets for this Scenario."
                )

            elif sub_units_fixed_target is False and (
                sub_units_target_value <= 0 or sub_units_target_value > 100
            ):
                errors.append(
                    "Field `sub_units_target_value` fields in Targets needs to be "
                    "greater than zero and lower or equals to 100."
                )

            elif sub_units_fixed_target is True:
                sub_units_layer = DataLayer.objects.get(pk=sub_units_layer_id)
                min_area = get_min_project_area(stand_size or StandSizeChoices.LARGE)
                max_area = get_sub_units_details(
                    scenario=scenario,
                    stand_size=scenario.get_stand_size(),
                    datalayer=sub_units_layer,
                ).get("max")

                if sub_units_target_value < min_area:
                    errors.append(
                        "`sub_units_target_value` cannot be smaller than 1 Stand."
                    )
                elif sub_units_target_value > max_area:
                    errors.append(
                        f"`sub_units_target_value` cannot be larger than {max_area}."
                    )

    else:  # scenario.planning_approach == ScenarioPlanningApproach.OPTIMIZE_PROJECT_AREAS
        max_area = targets.get("max_area")
        max_project_count = targets.get("max_project_count")

        if max_area is None:
            errors.append(
                "Configuration target `max_area` (number of acres) is required."
            )

        if max_area is not None:
            min_area_project = get_min_project_area(
                stand_size or StandSizeChoices.LARGE
            )
            if max_area < min_area_project:
                errors.append(
                    f"Target `max_area` must be at least {min_area_project} acres "
                    f"for stand size `{stand_size}`."
                )

        if max_project_count is None:
            errors.append("Configuration field `max_project_count` is required.")

        elif max_project_count > available_count:
            errors.append(
                f"Not enough stands are available: {available_count} stand(s) "
                f"available for {max_project_count} requested project(s)."
            )

    return errors


@transaction.atomic()
def trigger_scenario_run(scenario: "Scenario", user: User) -> "Scenario":
    from planning.tasks import prepare_scenarios_for_forsys_and_run

    if scenario.planning_area.map_status == PlanningAreaMapStatus.OVERSIZE:
        raise ValueError(
            f"Planning area is oversize (>{settings.OVERSIZE_PLANNING_AREA_ACRES:,} acres); scenarios are disabled."
        )

    capabilities = compute_scenario_capabilities(scenario)
    scenario.capabilities = capabilities
    scenario.forsys_input = None
    scenario.save(
        update_fields=[
            "capabilities",
            "forsys_input",
            "updated_at",
        ]
    )

    if hasattr(scenario, "results"):
        scenario.results.status = ScenarioResultStatus.PENDING
        scenario.results.save()

    # schedule: metrics → pre-forsys → forsys
    tx_goal = scenario.treatment_goal
    track_event(
        name="planning.scenario.triggered",
        properties={
            "origin": scenario.origin,
            "treatment_goal_id": tx_goal.pk if tx_goal else None,
            "treatment_goal_category": (
                tx_goal.category.name if tx_goal and tx_goal.category else None
            ),
            "treatment_goal_name": (tx_goal.name if tx_goal else None),
            "email": user.email if user else None,
        },
        user_id=user.pk,
    )

    action.send(
        user, verb="triggered", action_object=scenario, target=scenario.planning_area
    )
    publish_scenario_event("planning.scenario.status_changed", scenario, actor=user)

    transaction.on_commit(
        lambda: prepare_scenarios_for_forsys_and_run.delay(scenario_id=scenario.pk)
    )
    return scenario


def get_cost_per_acre(configuration: dict) -> float:
    return configuration.get("est_cost") or settings.DEFAULT_ESTIMATED_COST


def get_max_treatable_area(configuration: dict[str, Any]) -> float:
    max_budget = configuration.get("max_budget") or None
    cost_per_acre = get_cost_per_acre(configuration=configuration)
    if max_budget:
        return max_budget / cost_per_acre

    return float(configuration.get("max_treatment_area_ratio"))


def get_max_area_project(scenario: Scenario) -> float:
    targets = (scenario.configuration or {}).get("targets") or {}
    max_area = targets.get("max_area")
    return (
        float(max_area)
        if max_area is not None
        else float(get_min_project_area(scenario.get_stand_size()))
    )


def get_max_treatable_stand_count(
    max_treatable_area: float,
    stand_size: StandSizeChoices,
) -> int:
    stand_area = area_from_size(stand_size)
    return math.floor(max_treatable_area / stand_area)


def get_acreage(geometry: GEOSGeometry) -> float:
    try:
        shapely_geom = wkt.loads(geometry.wkt)
        geod = Geod(ellps="WGS84")
        area_sq_meters, *_ = geod.geometry_area_perimeter(shapely_geom)
        area_sq_meters = abs(area_sq_meters)
        acres = area_sq_meters / settings.CONVERSION_SQM_ACRES
        return acres
    except Exception:
        raise InvalidGeometry("Could not calculate area")


def validate_scenario_treatment_ratio(
    planning_area: PlanningArea,
    configuration: dict[str, Any],
) -> tuple[bool, str]:
    planning_area_acres = get_acreage(planning_area.geometry)
    max_treatable_area = get_max_treatable_area(configuration)

    min_acreage = math.floor(planning_area_acres * 0.2)
    max_acreage = math.ceil(planning_area_acres * 0.8)

    # the user has not provided a budget
    if "max_budget" not in configuration:
        if max_treatable_area <= min_acreage:
            return (
                False,
                f"Treatment area is {round(max_treatable_area, 2)} acres. This should be at least {min_acreage} acres, or 20% of {int(planning_area_acres)} acres.",
            )
        if max_treatable_area >= max_acreage:
            return (
                False,
                f"Treatment area is {round(max_treatable_area, 2)} acres. This should be less than {max_acreage} acres, or 80% of {int(planning_area_acres)} acres.",
            )

    # the user has provided a budget, but the budget isn't sufficient to treat > 20% of the area
    if "max_budget" in configuration and max_treatable_area <= min_acreage:
        min_req_budget = math.ceil(min_acreage * configuration["est_cost"])
        return (
            False,
            f"Your budget can only treat {math.floor(max_treatable_area)} acres. It should be at least ${min_req_budget} to treat 20% of the planning area.",
        )

    return (True, "Treatment ratio is valid.")


def map_property(key_value_pair):
    key, value = key_value_pair
    type = ""
    match value:
        case int():
            type = "int64"
        case str():
            type = "str:128"
        case float():
            type = "float"
        case datetime():
            type = "str:64"
        case date():
            type = "date"
        case time():
            type = "time"
        case dict():
            type = "json"
    return (key, type)


def map_property_for_numeric_export(key_value_pair):
    key, value = key_value_pair
    if value is None:
        return (key, "float")
    return map_property(key_value_pair)


def get_schema(
    geojson: Collection[dict[str, Any]] | dict[str, Any],
    extra_properties: dict[str, Any] = {},
) -> dict[str, Any]:
    feature = {}
    match geojson:
        case {"type": "FeatureCollection", "features": features}:
            feature = features[0]
        case {"properties": _properties, "geometry": _geometry}:
            feature = geojson
        case list() as features:
            feature = features[0]

    merged_properties = feature.get("properties", {}) | extra_properties
    field_type_pairs = list(map(map_property, merged_properties.items()))
    schema = {
        "geometry": feature.get("geometry", {}).get("type", "MultiPolygon")
        or "MultiPolygon",
        "properties": field_type_pairs,
    }
    return schema


def sanitize_shp_field_name(name: str) -> str:
    """
    Replace spaces with underscores so exported attribute/column names
    are safe when users convert GeoPackages to Shapefiles in GIS tools.
    """
    return slugify(name)


def _get_datalayers_id_lookup_table(scenario):
    # Lookup table to rename datalayer fields to their names
    # e.g. datalayer_1 -> datalaye_Elevation
    datalayers = scenario.get_raster_datalayers()  # type: ignore
    dl_lookup = dict()
    for dl in datalayers:
        safe_name = sanitize_shp_field_name(dl.name)
        dl_lookup[f"datalayer_{dl.pk}"] = f"datalayer_{safe_name}"
        dl_lookup[f"datalayer_{dl.pk}_SMP"] = f"datalayer_{safe_name}_SMP"
        dl_lookup[f"datalayer_{dl.pk}_SPM"] = f"datalayer_{safe_name}_SPM"
        dl_lookup[f"datalayer_{dl.pk}_PCP"] = f"datalayer_{safe_name}_PCP"
    return dl_lookup


def _get_sub_units_lookup_table(scenario: Scenario) -> dict[int, Any] | None:
    if (
        scenario.planning_approach != ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        and not is_project_areas_child(scenario)
    ):
        return None
    geojson = get_flatten_geojson(scenario)
    ret = {}
    for feature in geojson.get("features", []):
        proj_id = feature["properties"].get("proj_id")
        ret[proj_id] = {**feature}
    return ret


def get_flatten_geojson(scenario: Scenario) -> dict[str, Any]:
    """
    Get the geojson result of a scenario.
    This function modifies the properties of the geojson features
    to flatten nested dictionaries by appending the keys.
    """
    geojson = scenario.get_geojson_result()
    dl_lookup = _get_datalayers_id_lookup_table(scenario)
    features = geojson.get("features", [])
    for feature in features:
        properties = feature.get("properties", {})
        new_properties = {}
        for prop, value in properties.items():
            if isinstance(value, dict):
                for k, v in value.items():
                    if isinstance(v, float):
                        v = truncate_result(v, quantize=".000001")
                    flat_key = sanitize_shp_field_name(f"{prop}_{k}")
                    new_properties[flat_key] = v
            else:
                if isinstance(value, float):
                    value = truncate_result(value, quantize=".000001")
                key = dl_lookup.get(prop, prop)
                key = sanitize_shp_field_name(key)
                new_properties[key] = value
        feature["properties"] = new_properties
    return geojson


def get_weighing_from_input(stand_inputs: dict[int, dict]):
    weighting_data = {}
    if stand_inputs:
        sample_stand_data = dict(list(stand_inputs.values())[0])
        weighting_data = {
            k: v
            for k, v in sample_stand_data.items()
            if k.lower().endswith("_weighting")
        }
    return weighting_data


def export_to_shapefile(scenario: Scenario) -> Path:
    """
    Given a scenario, export it to shapefile
    and return the path of the folder containing all files.
    """
    if scenario.results.status != ScenarioResultStatus.SUCCESS:
        raise ValueError("Cannot export a scenario if it's result failed.")
    geojson = get_flatten_geojson(scenario)
    schema = get_schema(geojson)
    shapefile_folder = scenario.get_shapefile_folder()
    shapefile_file = f"{scenario.name}.shp"
    shapefile_path = shapefile_folder / shapefile_file
    if not shapefile_folder.exists():
        shapefile_folder.mkdir(parents=True)
    if shapefile_path.exists():
        shapefile_path.unlink()
    try:
        with fiona.Env(**get_gdal_env(allowed_extensions=".shp")):
            crs = from_epsg(settings.DEFAULT_CRS)
            with fiona.open(
                str(shapefile_path),
                "w",
                crs=crs,
                driver="ESRI Shapefile",
                schema=schema,
            ) as c:
                for feature in geojson.get("features", []):
                    geometry = to_multi(feature.get("geometry"))
                    feature = {**feature, "geometry": geometry}
                    c.write(feature)
    except Exception as e:
        logger.exception("Error exporting scenario %s to shapefile: %s", scenario.pk, e)
        raise e
    return shapefile_folder


def export_scenario_stand_outputs_to_geopackage(
    scenario: Scenario, geopackage_path: Path, stand_inputs: dict[int, dict]
) -> None:
    forsys_folder = scenario.get_forsys_folder()
    stnd_file = forsys_folder / f"stnd_{scenario.uuid}.csv"
    scenario_outputs = {}
    dl_lookup = _get_datalayers_id_lookup_table(scenario)
    stand_size = scenario.get_stand_size()
    is_sub_units = (
        scenario.planning_approach != ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        and not is_project_areas_child(scenario)
    )

    sub_units_lookup_table = (
        _get_sub_units_lookup_table(scenario=scenario) if is_sub_units else None
    )

    with open(stnd_file, "r") as csvfile:
        reader = csv.DictReader(csvfile)
        for row in reader:
            properties = {}
            for key, value in row.items():
                match key:
                    case "stand_id", "proj_id", "Pr_1_priority", "ETrt_YR":
                        properties[key] = int(value)
                    case "DoTreat", "selected":
                        properties[key] = bool(int(value))
                    case "sub_unit_id":
                        if is_sub_units:
                            properties[key] = int(value)
                            if sub_units_lookup_table:
                                properties["treatment_rank"] = (
                                    sub_units_lookup_table.get(int(value), {})
                                    .get("properties", {})
                                    .get("treatment_rank")
                                )
                        else:
                            properties["proj_id"] = int(value)
                    case _:
                        try:
                            f = float(value)
                            if math.isfinite(f):
                                f = truncate_result(f, quantize=".000001")
                            else:
                                logger.warning(
                                    "Non-finite value %s for key %s in scenario %s. Exporting as NULL.",
                                    value,
                                    key,
                                    scenario.pk,
                                )
                                f = None
                        except ValueError:
                            logger.warning(
                                "Value %s for key %s in scenario %s is not a float.",
                                value,
                                key,
                                scenario.pk,
                            )
                            f = None
                        prop = dl_lookup.get(key, key)
                        prop = sanitize_shp_field_name(prop)
                        properties[prop] = f
            stand_id = int(row.get("stand_id"))  # type: ignore
            geometry = stand_inputs.get(stand_id, {}).get("WKT")
            properties["WKT"] = geometry
            properties["stand_size"] = stand_size
            fields_from_inputs = [
                key
                for key in stand_inputs.get(stand_id, {})
                if key.lower().endswith("_pcp") or key.lower().endswith("_weighting")
            ]
            for inputed_field in fields_from_inputs:
                properties[inputed_field] = stand_inputs.get(stand_id, {}).get(
                    inputed_field
                )
            scenario_outputs[stand_id] = properties

    if scenario_outputs:
        features = []
        for stand_id, properties in scenario_outputs.items():
            geometry = properties.pop("WKT", None)
            if geometry:
                feature = {
                    "geometry": geometry,
                    "properties": properties,
                }
                features.append(feature)
            else:
                logger.warning(
                    "Stand %s in scenario %s has no geometry. Skipping.",
                    stand_id,
                    scenario.pk,
                )

        properties = features[0].get("properties", {})
        field_type_pairs = list(
            map(map_property_for_numeric_export, properties.items())
        )
        schema = {
            "geometry": "MultiPolygon",
            "properties": field_type_pairs,
        }

        crs = from_epsg(settings.CRS_GEOPACKAGE_EXPORT)
        try:
            with fiona.Env(**get_gdal_env(allowed_extensions=".gpkg,.gpkg-journal")):
                with fiona.open(
                    geopackage_path,
                    "w",
                    layer="stand_outputs",
                    crs=crs,
                    driver="GPKG",
                    schema=schema,
                    allow_unsupported_drivers=True,
                ) as out:
                    for feature in features:
                        out.write(feature)
        except Exception as e:
            logger.exception(
                "Error exporting scenario %s outputs to geopackage: %s", scenario.pk, e
            )
            raise e


def export_scenario_inputs_to_geopackage(
    scenario: Scenario, geopackage_path: Path
) -> dict[int, dict]:
    configuration = scenario.configuration
    tx_goal = scenario.treatment_goal
    if tx_goal:
        weighted_datalayers = []
        for usage in tx_goal.datalayer_usages.filter(
            usage_type=TreatmentGoalUsageType.PRIORITY
        ):
            item = {
                "datalayer": usage.datalayer.id,
                "name": usage.datalayer.name,
                "weight": usage.weight,
            }
            weighted_datalayers.append(item)
    else:
        weighted_datalayers = configuration.get("priorities")

        for wd in weighted_datalayers:
            datalayer = DataLayer.dead_or_alive.get(pk=wd.get("datalayer"))
            wd["name"] = datalayer.name

    forsys_folder = scenario.get_forsys_folder()
    inputs_file = forsys_folder / "inputs.csv"
    scenario_inputs = dict()
    dl_lookup = _get_datalayers_id_lookup_table(scenario)
    stand_size = scenario.get_stand_size()
    with open(inputs_file, "r") as csvfile:
        reader = csv.DictReader(csvfile)
        for row in reader:
            properties = {}
            for key, value in row.items():
                match key:
                    case "stand_id":
                        properties[key] = int(value)
                    case "WKT":
                        try:
                            geom = GEOSGeometry(value, srid=settings.AREA_SRID)
                            geom_json = geom.transform(
                                settings.CRS_GEOPACKAGE_EXPORT, clone=True
                            ).json
                            geom_json = json.loads(geom_json)
                            properties[key] = to_multi(geom_json)
                        except Exception as e:
                            logger.error(
                                "Invalid WKT for scenario %s: %s", scenario.pk, e
                            )
                            raise InvalidGeometry(f"Invalid WKT: {value}")
                    case _:
                        try:
                            f = float(value)
                            if math.isfinite(f):
                                f = truncate_result(f, quantize=".000001")
                            else:
                                logger.warning(
                                    "Non-finite value %s for key %s in scenario %s. Exporting as NULL.",
                                    value,
                                    key,
                                    scenario.pk,
                                )
                                f = None
                        except ValueError:
                            logger.warning(
                                "Value %s for key %s in scenario %s is not a float.",
                                value,
                                key,
                                scenario.pk,
                            )
                            f = None
                        prop_key = dl_lookup.get(key, key)
                        prop_key = sanitize_shp_field_name(prop_key)
                        properties[prop_key] = f
            properties["stand_size"] = stand_size
            for wd in weighted_datalayers:
                wd_key = sanitize_shp_field_name(f"{wd.get('name')}_weighting")
                properties[wd_key] = float(wd.get("weight"))  # type: ignore
            stand_id = int(row.get("stand_id"))  # type: ignore
            scenario_inputs[stand_id] = properties

    if scenario_inputs:
        stand_id = next(iter(scenario_inputs))
        feature = scenario_inputs[stand_id].copy()
        feature.pop("WKT", None)  # Remove WKT if present
        field_type_pairs = list(map(map_property_for_numeric_export, feature.items()))
        schema = {
            "geometry": "MultiPolygon",
            "properties": field_type_pairs,
        }
        crs = from_epsg(settings.CRS_GEOPACKAGE_EXPORT)
        try:
            with fiona.Env(**get_gdal_env(allowed_extensions=".gpkg,.gpkg-journal")):
                with fiona.open(
                    geopackage_path,
                    "w",
                    layer="stand_inputs",
                    crs=crs,
                    driver="GPKG",
                    schema=schema,
                    allow_unsupported_drivers=True,
                ) as out:
                    for stand_id, feature in scenario_inputs.items():
                        copyed_feature = feature.copy()
                        geometry = copyed_feature.pop("WKT", None)
                        copyed_feature = {
                            "properties": copyed_feature,
                            "geometry": geometry,
                        }
                        out.write(copyed_feature)

        except Exception as e:
            logger.exception(
                "Error exporting scenario %s to geopackage: %s", scenario.pk, e
            )
            raise e
    return scenario_inputs


def export_scenario_project_areas_outputs_to_geopackage(
    scenario: Scenario,
    geopackage_path: Path,
    stand_inputs: dict[int, dict],
) -> None:
    geojson = get_flatten_geojson(scenario)

    weighting_data = get_weighing_from_input(stand_inputs)

    schema = get_schema(geojson, weighting_data)
    crs = from_epsg(settings.CRS_GEOPACKAGE_EXPORT)
    try:
        with fiona.Env(**get_gdal_env(allowed_extensions=".gpkg,.gpkg-journal")):
            with fiona.open(
                geopackage_path,
                "w",
                layer="project_areas_outputs",
                crs=crs,
                driver="GPKG",
                schema=schema,
                allow_unsupported_drivers=True,
            ) as out:
                for feature in geojson.get("features", []):
                    geometry = to_multi(feature.get("geometry"))
                    feature["properties"] = {**feature["properties"], **weighting_data}
                    feature = {**feature, "geometry": geometry}
                    out.write(feature)
    except Exception as e:
        logger.exception(
            "Error exporting scenario %s to geopackage: %s", scenario.pk, e
        )
        raise e


def export_scenario_sub_units_outputs_to_geopackage(
    scenario: Scenario,
    geopackage_path: Path,
    stand_inputs: dict[int, dict],
) -> None:
    geojson = get_flatten_geojson(scenario)

    is_child_scenario = is_project_areas_child(scenario)

    schema_geojson = copy.deepcopy(geojson)
    if not is_child_scenario:
        # rename proj_id to subunit_id on schema
        proj_id = schema_geojson["features"][0]["properties"].pop("proj_id")
        proj_id = schema_geojson["features"][0]["properties"]["subunit_id"] = proj_id

    weighting_data = get_weighing_from_input(stand_inputs)

    schema = get_schema(schema_geojson, weighting_data)

    crs = from_epsg(settings.CRS_GEOPACKAGE_EXPORT)

    planning_area = scenario.planning_area

    project_areas = None
    sub_units = None

    if is_child_scenario:
        project_areas = scenario.parent.project_areas.all()
    else:
        sub_units_layer_id = scenario.configuration.get("sub_units_layer")
        datalayer = DataLayer.dead_or_alive.get(pk=sub_units_layer_id)
        DynamicModel = model_from_fiona(datalayer=datalayer)
        sub_units = DynamicModel.objects.filter(
            geometry__bboverlaps=planning_area.geometry
        ).filter(geometry__intersects=planning_area.geometry)

    try:
        with fiona.Env(**get_gdal_env(allowed_extensions=".gpkg,.gpkg-journal")):
            with fiona.open(
                geopackage_path,
                "w",
                layer="subunits_outputs",
                crs=crs,
                driver="GPKG",
                schema=schema,
                allow_unsupported_drivers=True,
            ) as out:
                for feature in geojson.get("features", []):
                    if is_child_scenario:
                        proj_id = feature["properties"].get("proj_id")
                    else:
                        # rename proj_id to subunit_id on features
                        proj_id = feature["properties"].pop("proj_id")
                        feature["properties"]["subunit_id"] = proj_id

                    feature["properties"] = {**feature["properties"], **weighting_data}
                    if project_areas is not None:
                        source_area = project_areas.get(pk=proj_id)
                    else:
                        source_area = sub_units.get(pk=proj_id)
                    geometry = source_area.geometry.intersection(planning_area.geometry)
                    geom_geojson = json.loads(geometry.geojson)
                    geometry = to_multi(geom_geojson)
                    feature = {**feature, "geometry": geometry}
                    out.write(feature)
    except Exception as e:
        logger.exception(
            "Error exporting scenario %s to geopackage: %s", scenario.pk, e
        )
        raise e


def export_treatable_area_to_geopackage(
    scenario: Scenario, geopackage_path: Path
) -> None:
    if not scenario.treatable_area or not scenario.configuration.get(
        "included_areas_ids"
    ):
        logger.warning("Scenario has no treatable area (Legacy). Skipping.")
        return

    treatable_area_geometry = scenario.treatable_area

    included_areas_ids = scenario.configuration.get("included_areas_ids")

    includes = DataLayer.dead_or_alive.filter(pk__in=included_areas_ids)

    crs = from_epsg(settings.CRS_GEOPACKAGE_EXPORT)
    datalayer = DataLayer.dead_or_alive.get(pk=included_areas_ids[0])
    schema = datalayer.info.get(list(datalayer.info.keys())[0], {}).get("schema")
    schema["geometry"] = {}
    extended_schema = get_schema(schema, {"ownership": "str:254"})

    try:
        with fiona.Env(**get_gdal_env(allowed_extensions=".gpkg,.gpkg-journal")):
            with fiona.open(
                geopackage_path,
                "w",
                layer="treatable_area",
                crs=crs,
                driver="GPKG",
                schema=extended_schema,
                allow_unsupported_drivers=True,
            ) as out:
                for included in includes:
                    if included.type != DataLayerType.VECTOR:
                        # skip RASTER layers
                        continue

                    DynamicModel = model_from_fiona(included)
                    queryset = DynamicModel.objects.filter(
                        geometry__bboverlaps=treatable_area_geometry
                    ).filter(geometry__intersects=treatable_area_geometry)

                    for feature in queryset.all():
                        feature_geometry = treatable_area_geometry.intersection(
                            feature.geometry
                        )
                        geometry_json = json.loads(
                            feature_geometry.transform(
                                settings.CRS_GEOPACKAGE_EXPORT, clone=True
                            ).json
                        )
                        properties = {
                            p: getattr(feature, p.lower())
                            if hasattr(feature, p.lower())
                            else None
                            for p in list(schema.get("properties").keys())
                        }
                        properties["ownership"] = included.name
                        feature = {
                            "geometry": to_multi(geometry_json),
                            "properties": properties,
                        }
                        out.write(feature)
    except Exception as e:
        logger.exception(
            "Error exporting Scenario's Treatable Area %s to geopackage: %s",
            scenario.pk,
            e,
        )
        raise e


def export_planning_area_to_geopackage(
    planning_area: PlanningArea, geopackage_path: Path
) -> None:
    """Given a planning area, export it to geopackage"""

    geometry = planning_area.geometry
    if not geometry:
        raise ValueError("Planning area has no geometry")

    crs = from_epsg(settings.CRS_GEOPACKAGE_EXPORT)
    schema = {
        "geometry": "MultiPolygon",
        "properties": [("id", "int"), ("name", "str:128"), ("region_name", "str:128")],
    }
    try:
        with fiona.Env(**get_gdal_env(allowed_extensions=".gpkg,.gpkg-journal")):
            with fiona.open(
                geopackage_path,
                "w",
                layer="planning_area",
                crs=crs,
                driver="GPKG",
                schema=schema,
                allow_unsupported_drivers=True,
            ) as out:
                geometry_json = json.loads(
                    geometry.transform(settings.CRS_GEOPACKAGE_EXPORT, clone=True).json
                )
                feature = {
                    "geometry": to_multi(geometry_json),
                    "properties": {
                        "id": planning_area.pk,
                        "name": planning_area.name,
                        "region_name": planning_area.region_name or "",
                    },
                }
                out.write(feature)
    except Exception as e:
        logger.exception(
            "Error exporting planning area %s to geopackage: %s", planning_area.pk, e
        )
        raise e


def export_datalayer_names_file(scenario: Scenario) -> Path:
    datalayers = scenario.get_raster_datalayers()
    translation_dict = {
        f"datalayer_{datalayer.pk}": datalayer.name for datalayer in datalayers
    }
    temp_folder = Path(settings.TEMP_GEOPACKAGE_FOLDER)
    if not temp_folder.exists():
        temp_folder.mkdir(parents=True)
    temp_file = temp_folder / f"datalayers_{scenario.pk}.json"
    with open(temp_file, "w", encoding="utf-8") as file:
        json.dump(translation_dict, file, indent=4, ensure_ascii=False)

    return temp_file


def export_to_geopackage(scenario: Scenario, regenerate=False) -> str | None:
    temp_file: Path | None = None
    datalayers_names_file: Path | None = None
    try:
        if not regenerate and scenario.geopackage_url:
            logger.info(
                "Scenario %s already has a geopackage URL: %s",
                scenario.pk,
                scenario.geopackage_url,
            )
            return scenario.geopackage_url

        temp_folder = Path(settings.TEMP_GEOPACKAGE_FOLDER)
        if not temp_folder.exists():
            temp_folder.mkdir(parents=True)
        temp_file = temp_folder / f"{scenario.uuid}.gpkg"
        if temp_file.exists():
            temp_file.unlink()

        scenario.geopackage_status = GeoPackageStatus.PROCESSING
        scenario.save(update_fields=["geopackage_status", "updated_at"])
        publish_scenario_event("planning.scenario.geopackage_status_changed", scenario)

        export_planning_area_to_geopackage(scenario.planning_area, temp_file)
        export_treatable_area_to_geopackage(scenario, temp_file)
        stand_inputs = export_scenario_inputs_to_geopackage(scenario, temp_file)

        if scenario.result_status == ScenarioResultStatus.SUCCESS:
            export_scenario_project_areas_outputs_to_geopackage(
                scenario, temp_file, stand_inputs
            )

            if (
                scenario.planning_approach
                == ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
            ):
                export_scenario_sub_units_outputs_to_geopackage(
                    scenario, temp_file, stand_inputs
                )

            export_scenario_stand_outputs_to_geopackage(
                scenario, temp_file, stand_inputs
            )

        geopackage_path = f"gs://{settings.GCS_MEDIA_BUCKET}/{settings.GEOPACKAGES_FOLDER}/{scenario.uuid}.gpkg.zip"
        zip_file = temp_folder / f"{scenario.uuid}.gpkg.zip"
        if zip_file.exists():
            zip_file.unlink()
        forsys_inputs_file = scenario.get_forsys_folder() / f"{scenario.uuid}.json"
        datalayers_names_file = export_datalayer_names_file(scenario=scenario)
        with zipfile.ZipFile(zip_file, "w", zipfile.ZIP_DEFLATED) as zipf:
            zipf.write(temp_file, arcname=temp_file.name)
            if forsys_inputs_file.exists():
                zipf.write(forsys_inputs_file, arcname="forsys-inputs.json")
            else:
                logger.warning(
                    "Forsys inputs file not found for scenario %s at %s",
                    scenario.pk,
                    forsys_inputs_file,
                )

            zipf.write(datalayers_names_file, arcname="datalayer_names.json")

        upload_file_via_cli(
            object_name=geopackage_path.replace(
                f"gs://{settings.GCS_MEDIA_BUCKET}/", ""
            ),
            input_file=str(zip_file),
            bucket_name=settings.GCS_MEDIA_BUCKET,
        )

        scenario.geopackage_url = geopackage_path
        scenario.geopackage_status = GeoPackageStatus.SUCCEEDED
        scenario.save(
            update_fields=["geopackage_url", "geopackage_status", "updated_at"]
        )
        publish_scenario_event("planning.scenario.geopackage_status_changed", scenario)

        return str(geopackage_path)
    except Exception:
        logger.exception("Failed to export to geopackage")
        scenario.geopackage_url = None
        scenario.geopackage_status = GeoPackageStatus.FAILED
        scenario.save(
            update_fields=["geopackage_url", "geopackage_status", "updated_at"]
        )
        publish_scenario_event("planning.scenario.geopackage_status_changed", scenario)
        raise
    finally:
        if temp_file is not None:
            temp_file.unlink(missing_ok=True)
        if datalayers_names_file is not None:
            datalayers_names_file.unlink(missing_ok=True)


@transaction.atomic()
def toggle_scenario_status(scenario: Scenario, user: User) -> Scenario:
    pa = scenario.planning_area
    archiving = scenario.status == ScenarioStatus.ACTIVE

    if archiving:
        new_status = ScenarioStatus.ARCHIVED
        verb = "archived"
    else:
        new_status = ScenarioStatus.ACTIVE
        verb = "activated"

    pa.updated_at = now()
    pa.save(update_fields=["updated_at"])

    scenario.status = new_status
    scenario.save(update_fields=["status"])

    action.send(user, verb=verb, action_object=scenario)
    publish_scenario_event("planning.scenario.status_changed", scenario, actor=user)
    track_event(
        name="planning.scenario.status_toggled",
        properties={
            "new_status": new_status,
            "email": user.email if user else None,
        },
        user_id=user.pk,
    )
    return scenario


def get_excluded_stands(stands_qs, datalayer: DataLayer):
    return stands_qs.filter(
        metrics__datalayer_id=datalayer.pk, metrics__majority=1
    ).values_list("id", flat=True)


def get_constrained_stands(
    stands_qs,
    datalayer: DataLayer,
    operator: str | None = None,
    value: str | float = 1.0,
    metric_column: str | None = None,
    usage_type: TreatmentGoalUsageType = TreatmentGoalUsageType.THRESHOLD,
):
    if not metric_column:
        modules = (datalayer.metadata or {}).get("modules", {})

        metric_column = (
            modules.get("forsys", {}).get("metric_column")
            or modules.get(AdvancedStandLevelConstraintModule.name, {}).get(
                "metric_column"
            )
            or "avg"
        )

    if usage_type != TreatmentGoalUsageType.THRESHOLD:
        raise ValueError("Invalid usage_type for get_constrained_stands.")

    metrics = StandMetric.objects.filter(
        stand_id=OuterRef("pk"),
        datalayer_id=datalayer.pk,
    )

    if operator == "btw":
        values = [v.strip() for v in str(value).split(",")]
        if len(values) != 2:
            raise ValueError("Between operator requires two values.")

        lower, upper = sorted(float(v) for v in values)
        matching_metrics = metrics.filter(**{f"{metric_column}__range": (lower, upper)})

    elif operator in ("in", "nin"):
        values = [v.strip() for v in str(value).split(",") if v.strip()]
        if not values:
            raise ValueError("In operator requires at least one value.")

        lookup = {f"{metric_column}__in": values}

        if operator == "nin":
            matching_metrics = metrics.filter(
                **{f"{metric_column}__isnull": False}
            ).exclude(**lookup)
        else:
            matching_metrics = metrics.filter(**lookup)

    elif operator == "dne":
        matching_metrics = metrics.filter(
            **{f"{metric_column}__isnull": False}
        ).exclude(**{f"{metric_column}__exact": value})

    else:
        operator_map = {
            "eq": "exact",
            "gt": "gt",
            "gte": "gte",
            "lt": "lt",
            "lte": "lte",
        }

        lookup = operator_map.get(operator or "eq")
        if lookup is None:
            raise ValueError(f"Unsupported operator: {operator}")

        matching_metrics = metrics.filter(**{f"{metric_column}__{lookup}": value})

    return stands_qs.exclude(Exists(matching_metrics)).values_list("id", flat=True)


def get_intersection_from_sub_units(
    planning_area: PlanningArea,
    datalayer: DataLayer,
) -> GEOSGeometry | None:
    geometry = planning_area.geometry
    DynamicModel = model_from_fiona(datalayer)

    queryset = DynamicModel.objects.filter(geometry__bboverlaps=geometry).filter(
        geometry__intersects=geometry
    )

    merged_geometry = None
    for sub_unit in queryset.all():
        if merged_geometry is None:
            merged_geometry = sub_unit.geometry
        else:
            merged_geometry = merged_geometry.union(sub_unit.geometry)

    if merged_geometry is None:
        return None

    return to_polygonal_or_none(geometry.intersection(merged_geometry))


@cached(timeout=settings.SUB_UNITS_DETAILS_TTL)
def get_stands_from_sub_units(
    stands: QuerySet[Stand],
    planning_area: PlanningArea,
    stand_size: str,
    datalayer: DataLayer,
) -> QuerySet[Stand]:
    intersection = get_intersection_from_sub_units(
        planning_area=planning_area,
        datalayer=datalayer,
    )

    if intersection is not None:
        return stands.within_polygon(intersection, stand_size)

    return stands.none()


def get_available_stands(
    scenario: Scenario,
    *,
    stand_size: str = "LARGE",
    includes: list[DataLayer] | None = None,
    excludes: list[DataLayer] | None = None,
    constraints: list[dict[str, Any]] | None = None,
    sub_unit: DataLayer | None = None,
    **kwargs,
):
    if not includes:
        includes = list()
    if not excludes:
        excludes = list()
    if not constraints:
        constraints = list()

    planning_area = scenario.planning_area
    area_transform = Area(Transform("geometry", settings.AREA_SRID))
    planning_area_geometry = PlanningArea.objects.filter(pk=planning_area.pk).values(
        "geometry"
    )
    uses_treatable_area = scenario.treatable_area is not None and sub_unit is None
    if uses_treatable_area:
        geometry = Scenario.objects.filter(pk=scenario.pk).values("treatable_area")
    else:
        geometry = planning_area_geometry

    if not sub_unit:
        sub_unit = scenario.sub_unit_datalayer

    # the database reads the geometry, so it is not sent with every query below
    stands = Stand.objects.within_geometry(Subquery(geometry[:1]), stand_size)
    stands = stands.annotate(area=area_transform)

    potential_area = stands.aggregate(total_area_m2=Sum("area"))["total_area_m2"]
    # the total is always the whole planning area, whatever the treatable area is
    if uses_treatable_area:
        total_area = (
            Stand.objects.within_geometry(
                Subquery(planning_area_geometry[:1]), stand_size
            )
            .annotate(area=area_transform)
            .aggregate(total_area_m2=Sum("area"))["total_area_m2"]
        )
    else:
        total_area = potential_area

    if is_project_areas_child(scenario):
        project_area_stand_ids = get_project_areas_child_stand_ids(
            scenario=scenario,
            stand_size=stand_size,
        )
        stands = stands.filter(id__in=project_area_stand_ids)
        potential_area = stands.aggregate(total_area_m2=Sum("area"))["total_area_m2"]

    excluded_ids = []
    constrained_ids = []
    for exclude in excludes:
        stands_queryset = stands.all()
        excluded_stands = get_excluded_stands(stands_queryset, exclude)
        excluded_ids.extend(list(excluded_stands.values_list("id", flat=True)))

    if (
        not is_project_areas_child(scenario)
        and scenario.planning_approach == ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        and sub_unit
    ):
        stands_queryset = stands.all()
        sub_units_stands = get_stands_from_sub_units(
            stands_queryset,
            planning_area,
            scenario.get_stand_size(),
            sub_unit,
        )
        sub_units_stands_ids = set(sub_units_stands.values_list("id", flat=True))
        stand_ids = stands_queryset.exclude(id__in=sub_units_stands_ids).values_list(
            "id", flat=True
        )

        excluded_ids.extend(list(stand_ids))

    constraints = [
        constraint
        for constraint in constraints
        if (
            (datalayer := constraint.get("datalayer"))
            and (
                datalayer.has_module(ForsysModule.name)
                or datalayer.has_module(AdvancedStandLevelConstraintModule.name)
            )
        )
    ]
    for constraint in constraints:
        stands_queryset = stands.all()
        constrained_stands = get_constrained_stands(
            stands_queryset,
            constraint.get("datalayer"),
            constraint.get("operator"),
            constraint.get("value"),
            usage_type=TreatmentGoalUsageType.THRESHOLD,
        )
        constrained_ids.extend(list(constrained_stands))
    excluded_ids = set(excluded_ids)
    constrained_ids = set(constrained_ids)
    only_constrained_ids = constrained_ids - excluded_ids
    treatable_stand_count = (
        stands.count() - len(excluded_ids) - len(only_constrained_ids)
    )
    total_excluded_area = (
        Stand.objects.filter(id__in=excluded_ids)
        .annotate(area=area_transform)
        .aggregate(total_area_m2=Sum("area"))["total_area_m2"]
    )
    total_constrained_area = (
        Stand.objects.filter(id__in=only_constrained_ids)
        .annotate(area=area_transform)
        .aggregate(total_area_m2=Sum("area"))["total_area_m2"]
    )
    if not total_area:
        total_area = A(sq_m=0)
    if not potential_area:
        potential_area = A(sq_m=0)
    if not total_excluded_area:
        total_excluded_area = A(sq_m=0)
    if not total_constrained_area:
        total_constrained_area = A(sq_m=0)

    available_area = potential_area - total_excluded_area
    treatable_area = available_area - total_constrained_area
    total_unavailable_area = total_excluded_area + total_constrained_area
    return {
        "unavailable": {
            "by_inclusions": [],
            "by_exclusions": excluded_ids,
            "by_thresholds": constrained_ids,
        },
        "summary": {
            "total_area": total_area.sq_m / settings.CONVERSION_SQM_ACRES,
            "available_area": available_area.sq_m / settings.CONVERSION_SQM_ACRES,
            "treatable_area": max(treatable_area.sq_m, 0)
            / settings.CONVERSION_SQM_ACRES,
            "unavailable_area": total_unavailable_area.sq_m
            / settings.CONVERSION_SQM_ACRES,
            "treatable_stand_count": max(treatable_stand_count, 0),
        },
    }


def get_available_stand_ids(
    scenario: Scenario,
    stand_size: str = "LARGE",
    excludes: QuerySet[DataLayer] | None = None,
) -> list[int]:
    planning_area = scenario.planning_area

    if is_project_areas_child(scenario):
        stands = Stand.objects.filter(
            id__in=get_project_areas_child_stand_ids(
                scenario=scenario,
                stand_size=stand_size,
            )
        )
    else:
        stands = scenario.get_treatable_area_stands(stand_size=stand_size)

    if (
        not is_project_areas_child(scenario)
        and scenario.planning_approach == ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        and scenario.configuration.get("sub_units_layer")
    ):
        stands_queryset = stands.all()
        datalayer = DataLayer.objects.get(
            pk=scenario.configuration.get("sub_units_layer")
        )
        stands = get_stands_from_sub_units(
            stands_queryset, planning_area, stand_size, datalayer
        )

    excluded_ids = []
    if excludes:
        for exclude in excludes:
            stands_queryset = stands.all()
            excluded_stands = get_excluded_stands(stands_queryset, exclude)
            excluded_ids.extend(list(excluded_stands.values_list("id", flat=True)))

    stand_ids = stands.values_list("id", flat=True)

    stand_ids = set(stand_ids) - set(excluded_ids)
    return list(stand_ids)


def get_eligible_stand_ids(scenario: Scenario) -> list[int]:
    forsys_input = scenario.forsys_input or {}
    original_ids = forsys_input.get("stand_ids")

    if not isinstance(original_ids, list):
        raise ValueError("ForSys input stands are missing.")

    constraints = [
        {
            **constraint,
            "datalayer": DataLayer.objects.get(pk=constraint["datalayer"]),
        }
        for constraint in ((scenario.configuration or {}).get("constraints") or [])
    ]

    unavailable = get_available_stands(
        scenario,
        stand_size=scenario.get_stand_size(),
        constraints=constraints,
    )["unavailable"]

    return sorted(set(original_ids) - set(unavailable["by_thresholds"]))


def get_forsys_input_stands(
    scenario: Scenario,
) -> dict[str, Any] | None:

    if scenario.result_status != ScenarioResultStatus.SUCCESS:
        return None

    forsys_input = scenario.forsys_input or {}
    stand_ids = forsys_input.get("eligible_stand_ids")

    if not isinstance(stand_ids, list):
        return None

    stand_ids = sorted(set(stand_ids))

    total_area_m2 = (
        Stand.objects.filter(id__in=stand_ids).aggregate(total=Sum("area_m2"))["total"]
        or 0.0
    )

    return {
        "stand_ids": stand_ids,
        "stand_count": len(stand_ids),
        "stand_size": scenario.get_stand_size(),
        "total_area_acres": round(
            total_area_m2 / settings.CONVERSION_SQM_ACRES,
            2,
        ),
    }


def calculate_scenario_treatable_area(
    scenario: Scenario,
    includes: QuerySet[DataLayer] | None = None,
) -> MultiPolygon | None:
    planning_area = scenario.planning_area
    pa_geometry = planning_area.geometry

    useful_geometry = pa_geometry
    if (
        not is_project_areas_child(scenario)
        and scenario.planning_approach == ScenarioPlanningApproach.PRIORITIZE_SUB_UNITS
        and scenario.sub_unit_datalayer
    ):
        useful_geometry = get_intersection_from_sub_units(
            planning_area=planning_area,
            datalayer=scenario.sub_unit_datalayer,
        )

    if useful_geometry is None:
        return None

    included_geometry = None
    if includes:
        for included in includes:
            if included.type != DataLayerType.VECTOR:
                # skip RASTER layers
                continue

            DynamicModel = model_from_fiona(included)
            queryset = DynamicModel.objects.filter(
                geometry__bboverlaps=useful_geometry
            ).filter(geometry__intersects=useful_geometry)
            layer_geometry = queryset.all().aggregate(geometry=UnionOp("geometry"))[
                "geometry"
            ]
            if not layer_geometry:
                continue
            layer_geometry = layer_geometry.intersection(useful_geometry)

            if not included_geometry:
                included_geometry = layer_geometry
            else:
                included_geometry = included_geometry.union(layer_geometry)

    return to_multipolygon(included_geometry) if included_geometry else None


def get_min_project_area(stand_size: StandSizeChoices) -> float:
    match stand_size:
        case StandSizeChoices.SMALL:
            return settings.MIN_AREA_PROJECT_SMALL
        case StandSizeChoices.MEDIUM:
            return settings.MIN_AREA_PROJECT_MEDIUM
        case _:
            return settings.MIN_AREA_PROJECT_LARGE


@cached(timeout=settings.SUB_UNITS_DETAILS_TTL)
def get_sub_units_areas(
    scenario: Scenario, stand_size: StandSizeChoices, datalayer: DataLayer
) -> list[int] | None:
    planning_area = scenario.planning_area
    geometry = planning_area.geometry
    DynamicModel = model_from_fiona(datalayer)
    stands = planning_area.get_stands(stand_size).annotate(
        centroid=Centroid("geometry")
    )
    stand_area = get_min_project_area(stand_size)

    queryset = DynamicModel.objects.filter(geometry__bboverlaps=geometry).filter(
        geometry__intersects=geometry
    )

    areas = []
    for sub_unit in queryset.all():
        geo_intersection = geometry.intersection(sub_unit.geometry)
        sub_unit_stands_count = stands.within_polygon(
            geo_intersection, stand_size
        ).count()
        if sub_unit_stands_count > 0:
            acreage = sub_unit_stands_count * stand_area
            areas.append(acreage)

    if len(areas) == 0:
        return None

    return areas


def get_project_areas_child_areas(
    scenario: Scenario,
) -> list[float] | None:
    parent = scenario.parent
    if not parent:
        return None

    areas = [
        get_acreage(project_area.geometry)
        for project_area in parent.project_areas.all()
    ]

    return areas or None


def get_sub_units_details(
    scenario: Scenario,
    stand_size: StandSizeChoices,
    datalayer: DataLayer | None = None,
    fixed_target: bool | None = None,
    target_value: float | None = None,
) -> dict[str, float | None] | None:
    if is_project_areas_child(scenario):
        areas = get_project_areas_child_areas(
            scenario=scenario,
        )
    elif datalayer:
        areas = get_sub_units_areas(
            scenario,
            stand_size,
            datalayer,
        )
    else:
        return None

    if areas is None:
        return

    targeted_area = None
    if fixed_target is True and target_value is not None:
        targeted_area = 0
        for area in areas:
            if area > target_value:
                # area is bigger than target, then use target value
                targeted_area += target_value
            else:
                # area is equal or smaller than target, then use area
                targeted_area += area
    elif fixed_target is False and target_value is not None:
        targeted_area = sum(areas) * (target_value / 100)

    return {
        "avg": truncate_result(sum(areas) / len(areas)),
        "max": truncate_result(max(areas)),
        "min": truncate_result(min(areas)),
        "sum": sum(areas),
        "targeted_area": targeted_area,
    }


def get_sub_units_stands_lookup_table(
    scenario: Scenario, datalayer: DataLayer
) -> dict[int, list[int]]:
    stand_size = scenario.get_stand_size()
    planning_area = scenario.planning_area
    geometry = planning_area.geometry
    stands = planning_area.get_stands(stand_size).annotate(
        centroid=Centroid("geometry")
    )

    DynamicModel = model_from_fiona(datalayer)
    queryset = DynamicModel.objects.filter(geometry__bboverlaps=geometry).filter(
        geometry__intersects=geometry
    )

    lookup_table = {}
    for sub_unit in queryset.all():
        sub_unit_id = sub_unit.pk
        geo_intersection = geometry.intersection(sub_unit.geometry)
        stand_ids = stands.within_polygon(
            geo_intersection, scenario.get_stand_size()
        ).values_list("id", flat=True)
        lookup_table.update({str(sub_unit_id): list(stand_ids)})

    return lookup_table


def calculate_and_update_scenario_result(scenario: Scenario):
    results = scenario.results
    features = results.result.get("features")

    features = calculate_and_update_rx_leverage(scenario=scenario, features=features)
    features = calculate_and_update_pct_treatable_area(
        scenario=scenario, features=features
    )

    results.result["features"] = features
    results.save(update_fields=["result"])


def get_rx_leverage_priority_names(
    scenario: Scenario,
    features: list,
) -> list[str]:
    stored_names = {
        name
        for feature in features
        for name in (((feature.get("properties") or {}).get("attainment") or {}).keys())
    }

    historical_names = [
        datalayer.get("name")
        for datalayer in (scenario.forsys_input or {}).get("datalayers", [])
        if datalayer.get("usage_type") == TreatmentGoalUsageType.PRIORITY
        and datalayer.get("name")
    ]

    if historical_names and all(name in stored_names for name in historical_names):
        return historical_names

    if scenario.type == ScenarioType.CUSTOM:
        configuration = scenario.configuration or {}
        priorities = configuration.get("priorities") or []

        if priorities:
            priority_ids = [
                priority.get("datalayer")
                for priority in priorities
                if priority.get("datalayer")
            ]
        else:
            priority_ids = configuration.get("priority_objectives") or []

        current_names = list(
            DataLayer.objects.filter(pk__in=priority_ids).values_list(
                "name",
                flat=True,
            )
        )
        expected_count = len(priority_ids)

    elif scenario.treatment_goal:
        current_names = list(
            scenario.treatment_goal.datalayer_usages.filter(
                usage_type=TreatmentGoalUsageType.PRIORITY
            ).values_list("datalayer__name", flat=True)
        )
        expected_count = len(current_names)

    else:
        return []

    matching_names = [name for name in current_names if name in stored_names]

    if len(matching_names) == expected_count:
        return matching_names

    if expected_count > 0 and len(stored_names) == expected_count:
        logger.warning(
            "Using stored attainment names for legacy scenario %s. "
            "Current names: %s. Stored names: %s.",
            scenario.pk,
            current_names,
            sorted(stored_names),
        )
        return sorted(stored_names)

    raise ValueError(
        f"Could not safely match priority names for scenario {scenario.pk}. "
        f"Expected {expected_count} priority value(s), but found "
        f"{sorted(stored_names)}."
    )


def calculate_and_update_rx_leverage(
    scenario: Scenario,
    features: list,
) -> list:
    if not features:
        return features
    names = get_rx_leverage_priority_names(
        scenario=scenario,
        features=features,
    )
    if not names:
        return features
    for feature in features:
        properties = feature.get("properties") or {}
        attainment = properties.get("attainment") or {}
        att_values = [attainment.get(name) or 0 for name in names]
        area_acres = properties.get("area_acres")
        properties["rx_leverage"] = (
            (sum(att_values) / area_acres) * 10000 if area_acres else None
        )
        feature["properties"] = properties
    return features


def calculate_and_update_pct_treatable_area(scenario: Scenario, features: list) -> list:
    forsys_input = scenario.forsys_input or {}

    number_of_stands = len(forsys_input.get("stand_ids", []))
    stand_area = get_min_project_area(scenario.get_stand_size())

    treatable_area = number_of_stands * stand_area

    for feature in features:
        proj_area_acres = feature.get("properties").get("area_acres")
        pct_treatable_area = (
            proj_area_acres / treatable_area if treatable_area else None
        )
        feature["properties"]["pct_treatable_area"] = pct_treatable_area

    return features


STAND_LEVEL_CONSTRAINT_LAYERS = ("slope", "distance_from_roads")
LEGACY_STAND_LEVEL_CONSTRAINTS = (
    ("max_slope", "slope"),
    ("min_distance_from_road", "distance_from_roads"),
)


def _to_datalayer_id(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _get_datalayers_by_id(ids: list[Any]) -> dict[int, DataLayer]:
    parsed_ids = {pk for pk in map(_to_datalayer_id, ids) if pk is not None}
    if not parsed_ids:
        return {}
    # a finished scenario still shows the layers deleted since
    datalayers = DataLayer.dead_or_alive.filter(pk__in=parsed_ids).only(
        "id", "name", "metadata", "deleted_at"
    )
    return {datalayer.pk: datalayer for datalayer in datalayers}


def get_forsys_name(datalayer: DataLayer) -> str | None:
    modules = (datalayer.metadata or {}).get("modules") or {}
    return (modules.get("forsys") or {}).get("name")


def _named(instance: Any) -> dict[str, Any]:
    return {"id": instance.pk, "name": instance.name}


def _named_datalayer(datalayer: DataLayer) -> dict[str, Any]:
    return {**_named(datalayer), "deleted": datalayer.deleted_at is not None}


def _named_metric(datalayer: DataLayer) -> dict[str, Any]:
    """`metric_column` is only set when the datalayer overrides the default."""
    modules = (datalayer.metadata or {}).get("modules") or {}
    metric = (modules.get("forsys") or {}).get("metric_column")
    return {
        **_named_datalayer(datalayer),
        "metric_column": metric if metric in MODEL_AGGREGATION_MAP else None,
    }


def _resolve_datalayers(
    ids: list[Any], datalayers: dict[int, DataLayer], named=_named_datalayer
) -> list[dict[str, Any]]:
    resolved = [datalayers.get(_to_datalayer_id(pk)) for pk in ids]
    return [named(datalayer) for datalayer in resolved if datalayer]


def _resolve_legacy_areas(
    values: list[Any], datalayers: dict[int, DataLayer]
) -> list[dict[str, Any]]:
    """
    Legacy (V1) excluded areas are stored as names instead of datalayer ids.
    """
    areas = []
    for value in values:
        datalayer_id = _to_datalayer_id(value)
        if datalayer_id is None:
            areas.append({"id": None, "name": str(value)})
        elif datalayer_id in datalayers:
            areas.append(_named(datalayers[datalayer_id]))
    return areas


def _get_stand_size_details(stand_size: Any) -> dict[str, Any] | None:
    if stand_size not in StandSizeChoices.values:
        return None
    choice = StandSizeChoices(stand_size)
    return {
        "key": choice.value,
        "label": choice.label,
        "acres": STAND_DISPLAY_ACRES[choice],
    }


def _get_planning_approach_details(planning_approach: Any) -> dict[str, Any] | None:
    if planning_approach not in ScenarioPlanningApproach.values:
        return None
    choice = ScenarioPlanningApproach(planning_approach)
    return {"key": choice.value, "label": choice.label}


def _get_treatment_goal_usages_details(
    treatment_goal: TreatmentGoal | None,
) -> dict[str, list[dict[str, Any]]]:
    details: dict[str, list[dict[str, Any]]] = {
        "priority_objectives": [],
        "cobenefits": [],
        "treatment_goal_constraints": [],
    }
    if not treatment_goal:
        return details

    usages = treatment_goal.datalayer_usages.select_related("datalayer").order_by(
        "id"
    )
    for usage in usages:
        match usage.usage_type:
            case TreatmentGoalUsageType.PRIORITY:
                details["priority_objectives"].append(
                    {**_named_metric(usage.datalayer), "weight": usage.weight}
                )
            case TreatmentGoalUsageType.SECONDARY_METRIC:
                details["cobenefits"].append(_named_metric(usage.datalayer))
            case TreatmentGoalUsageType.THRESHOLD:
                details["treatment_goal_constraints"].append(
                    {
                        "datalayer": _named_datalayer(usage.datalayer),
                        "threshold": usage.threshold,
                    }
                )
    return details


def _get_v3_configuration_details(
    scenario: Scenario,
    configuration: dict[str, Any],
    treatment_goal: TreatmentGoal | None,
) -> dict[str, Any]:
    priorities = [
        priority
        for priority in configuration.get("priorities") or []
        if isinstance(priority, dict)
    ] or [
        {"datalayer": datalayer_id, "weight": 1}
        for datalayer_id in configuration.get("priority_objectives") or []
    ]
    cobenefit_ids = configuration.get("cobenefits") or []
    constraints = [
        constraint
        for constraint in configuration.get("constraints") or []
        if isinstance(constraint, dict)
    ]
    included_areas_ids = configuration.get("included_areas_ids") or []
    excluded_areas_ids = configuration.get("excluded_areas_ids") or []
    sub_units_layer_id = configuration.get("sub_units_layer")

    datalayers = _get_datalayers_by_id(
        [
            *(priority.get("datalayer") for priority in priorities),
            *cobenefit_ids,
            *(constraint.get("datalayer") for constraint in constraints),
            *included_areas_ids,
            *excluded_areas_ids,
            sub_units_layer_id,
        ]
    )

    if scenario.type == ScenarioType.CUSTOM:
        goal_details = {
            "priority_objectives": [
                {
                    **_named_metric(datalayers[datalayer_id]),
                    "weight": priority.get("weight", 1),
                }
                for priority in priorities
                if (datalayer_id := _to_datalayer_id(priority.get("datalayer")))
                in datalayers
            ],
            "cobenefits": _resolve_datalayers(
                cobenefit_ids, datalayers, named=_named_metric
            ),
            "treatment_goal_constraints": [],
        }
    else:
        goal_details = _get_treatment_goal_usages_details(treatment_goal)

    stand_level_constraints = []
    advanced_stand_level_constraints = []
    for constraint in constraints:
        datalayer = datalayers.get(_to_datalayer_id(constraint.get("datalayer")))
        if not datalayer:
            continue
        item = {
            "datalayer": _named_metric(datalayer),
            "operator": constraint.get("operator"),
            "value": constraint.get("value"),
        }
        if get_forsys_name(datalayer) in STAND_LEVEL_CONSTRAINT_LAYERS:
            stand_level_constraints.append(item)
        else:
            advanced_stand_level_constraints.append(item)

    sub_units_layer = datalayers.get(_to_datalayer_id(sub_units_layer_id))
    targets = configuration.get("targets") or {}

    return {
        **goal_details,
        "sub_units_layer": (
            _named_datalayer(sub_units_layer) if sub_units_layer else None
        ),
        "included_areas": _resolve_datalayers(included_areas_ids, datalayers),
        "excluded_areas": _resolve_datalayers(excluded_areas_ids, datalayers),
        "stand_level_constraints": stand_level_constraints,
        "advanced_stand_level_constraints": advanced_stand_level_constraints,
        "targets": {
            "max_area": targets.get("max_area"),
            "max_project_count": targets.get("max_project_count"),
            "estimated_cost": targets.get("estimated_cost"),
            "max_budget": None,
            "sub_units_fixed_target": targets.get("sub_units_fixed_target"),
            "sub_units_target_value": targets.get("sub_units_target_value"),
        },
    }


def _get_legacy_configuration_details(
    configuration: dict[str, Any],
    treatment_goal: TreatmentGoal | None,
) -> dict[str, Any]:
    # V2 stores datalayer ids under `excluded_areas_ids`, V1 stores names
    # under `excluded_areas`.
    excluded_areas = (
        configuration.get("excluded_areas_ids")
        or configuration.get("excluded_areas")
        or []
    )
    datalayers = _get_datalayers_by_id(excluded_areas)

    stand_level_constraints = []
    for key, layer_name in LEGACY_STAND_LEVEL_CONSTRAINTS:
        value = configuration.get(key)
        if value is None:
            continue
        datalayer = DataLayer.objects.all().by_meta_name(layer_name)
        if not datalayer:
            continue
        stand_level_constraints.append(
            {
                "datalayer": _named_metric(datalayer),
                "operator": "lte",
                "value": str(value),
            }
        )

    return {
        **_get_treatment_goal_usages_details(treatment_goal),
        "sub_units_layer": None,
        "included_areas": [],
        "excluded_areas": _resolve_legacy_areas(excluded_areas, datalayers),
        "stand_level_constraints": stand_level_constraints,
        "advanced_stand_level_constraints": [],
        "targets": {
            "max_area": configuration.get("max_area")
            or configuration.get("max_treatment_area_ratio"),
            "max_project_count": configuration.get("max_project_count"),
            "estimated_cost": configuration.get("estimated_cost")
            or configuration.get("est_cost"),
            "max_budget": configuration.get("max_budget"),
            "sub_units_fixed_target": None,
            "sub_units_target_value": None,
        },
    }


def get_scenario_configuration_details(scenario: Scenario) -> dict[str, Any]:
    """
    Returns the scenario configuration with every referenced entity resolved
    (names and labels), so clients can display it without extra requests.
    Supports V1, V2 and V3 configurations.
    """
    configuration = scenario.configuration or {}
    version = scenario.version
    treatment_goal = scenario.treatment_goal
    if treatment_goal is None and version == ScenarioVersion.V1:
        treatment_goal = get_treatment_goal_from_configuration(configuration)
    # Custom scenarios define their own priorities, a leftover goal is not used.
    if version == ScenarioVersion.V3 and scenario.type == ScenarioType.CUSTOM:
        treatment_goal = None

    if version == ScenarioVersion.V3:
        details = _get_v3_configuration_details(scenario, configuration, treatment_goal)
    else:
        details = _get_legacy_configuration_details(configuration, treatment_goal)

    return {
        "version": version,
        "type": scenario.type,
        "planning_area": _named(scenario.planning_area),
        "stand_size": _get_stand_size_details(configuration.get("stand_size")),
        "planning_approach": _get_planning_approach_details(scenario.planning_approach),
        "treatment_goal": _named(treatment_goal) if treatment_goal else None,
        **details,
    }
