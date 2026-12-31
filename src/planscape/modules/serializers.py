from core.fields import GeometryTypeField
from datasets.models import DataLayer, Dataset, SimpleCategory
from datasets.serializers import BrowseDataLayerSerializer
from organizations.models import Organization
from rest_framework import serializers


class OrganizationMapOptionsSerializer(serializers.ModelSerializer):
    class Meta:
        model = Organization
        fields = (
            "id",
            "name",
        )


class DatasetMapOptionsSerializer(serializers.ModelSerializer):
    organization = OrganizationMapOptionsSerializer()

    class Meta:
        model = Dataset
        fields = (
            "id",
            "organization",
            "name",
            "preferred_display_type",
            "selection_type",
        )


class SimpleCategoryMapOptionsSerializer(serializers.ModelSerializer):
    class Meta:
        model = SimpleCategory
        fields = (
            "id",
            "name",
            "icon",
        )


class DatasetsOptionsSerializers(serializers.Serializer):
    main_datasets = serializers.ListField(child=DatasetMapOptionsSerializer())
    base_datasets = serializers.ListField(child=DatasetMapOptionsSerializer())
    categories = serializers.ListField(child=SimpleCategoryMapOptionsSerializer())


class BaseModuleOptionsSerializer(serializers.Serializer):
    datasets = DatasetsOptionsSerializers()
    datalayers = serializers.DictField(
        child=serializers.ListField(child=BrowseDataLayerSerializer())
    )


class OptionDataLayerSerializer(serializers.ModelSerializer):
    class Meta:
        fields = (
            "id",
            "name",
        )
        model = DataLayer


class OptionThresholdsSerializer(serializers.Serializer):
    slope = OptionDataLayerSerializer()
    distance_from_roads = OptionDataLayerSerializer()


class ForsysOptionsSerializer(BaseModuleOptionsSerializer):
    inclusions = serializers.ListField(child=BrowseDataLayerSerializer())
    exclusions = serializers.ListField(child=BrowseDataLayerSerializer())
    thresholds = OptionThresholdsSerializer()
    oversize_planning_area_acres = serializers.IntegerField()


class MapOptionsSerializer(BaseModuleOptionsSerializer):
    pass


class PrioritizeSubUnitsOptionsSerializer(BaseModuleOptionsSerializer):
    sub_units = serializers.ListField(child=BrowseDataLayerSerializer())


class InputModuleSerializer(serializers.Serializer):
    geometry = GeometryTypeField(
        geometry_type="MultiPolygon",
        destination_srid=4269,
        coerce_multi=True,
        required=False,
    )


class BaseModuleSerializer(serializers.Serializer):
    name = serializers.CharField()
    options = BaseModuleOptionsSerializer()


class ForsysModuleSerializer(BaseModuleSerializer):
    options = ForsysOptionsSerializer()


class MapModuleSerializer(BaseModuleSerializer):
    options = MapOptionsSerializer()


class PrioritizeSubUnitsModuleSerializer(BaseModuleSerializer):
    options = PrioritizeSubUnitsOptionsSerializer()


class FundingReportOptionsSerializer(BaseModuleOptionsSerializer):
    pass


class FundingReportModuleSerializer(BaseModuleSerializer):
    options = FundingReportOptionsSerializer()


class AdvancedStandLevelConstraintOptionsSerializer(BaseModuleOptionsSerializer):
    datalayers = serializers.ListField(child=BrowseDataLayerSerializer())


class AdvancedStandLevelConstraintSerializer(BaseModuleSerializer):
    options = AdvancedStandLevelConstraintOptionsSerializer()
