from datasets.models import DataLayerType
from datasets.tests.factories import DataLayerFactory
from django.test import TestCase

from stands.models import StandSizeChoices
from stands.services import (
    get_missing_stand_ids_for_datalayer_within_geometry,
    get_missing_stand_ids_for_datalayer_from_stand_list,
)
from stands.tests.factories import StandMetricFactory

from planning.tests.factories import PlanningAreaFactory


class GetStandsWithoutMetricTestCase(TestCase):
    def setUp(self):
        self.planning_area = PlanningAreaFactory.create(with_stands=True)
        self.stand_ids = self.planning_area.get_stands(
            stand_size=StandSizeChoices.LARGE
        ).values_list("id", flat=True)
        self.datalayer = DataLayerFactory.create(
            url="impacts/tests/test_data/test_raster.tif",
            type=DataLayerType.RASTER,
            info={"nodata": -999},
        )

    def test_get_missing_stand_ids_with_geometry(self):
        geometry = self.planning_area.geometry
        missing_ids = get_missing_stand_ids_for_datalayer_within_geometry(
            geometry=geometry,
            stand_size=StandSizeChoices.LARGE,
            datalayer=self.datalayer,
        )

        self.assertEqual(set(self.stand_ids), missing_ids)

    def test_get_missing_stand_ids_with_geometry__no_missing_id(self):
        geometry = self.planning_area.geometry
        for stand in self.planning_area.get_stands(stand_size=StandSizeChoices.LARGE):
            StandMetricFactory.create(
                datalayer=self.datalayer,
                stand=stand,
                min=0,
                avg=1,
                max=2,
                sum=10,
                count=3,
                majority=1,
                minority=2,
            )
        missing_ids = get_missing_stand_ids_for_datalayer_within_geometry(
            geometry=geometry,
            stand_size=StandSizeChoices.LARGE,
            datalayer=self.datalayer,
        )

        self.assertEqual(set(), missing_ids)

    def test_get_missing_stand_ids_with_id_list(self):
        missing_ids = get_missing_stand_ids_for_datalayer_from_stand_list(
            stand_ids=self.stand_ids,
            datalayer=self.datalayer,
        )

        self.assertEqual(set(self.stand_ids), missing_ids)

    def test_get_missing_stand_ids_with_id_list__no_missing_id(self):
        for stand in self.planning_area.get_stands(stand_size=StandSizeChoices.LARGE):
            StandMetricFactory.create(
                datalayer=self.datalayer,
                stand=stand,
                min=0,
                avg=1,
                max=2,
                sum=10,
                count=3,
                majority=1,
                minority=2,
            )
        missing_ids = get_missing_stand_ids_for_datalayer_from_stand_list(
            stand_ids=self.stand_ids,
            datalayer=self.datalayer,
        )

        self.assertEqual(set(), missing_ids)

    def test_get_missing_stand_ids_with_id_list__empty_list(self):
        missing_ids = get_missing_stand_ids_for_datalayer_from_stand_list(
            stand_ids=[],
            datalayer=self.datalayer,
        )

        self.assertEqual(set(), missing_ids)
