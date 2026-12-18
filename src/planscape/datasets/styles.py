import colorsys
import itertools
import math
from copy import deepcopy
from typing import Any, Dict, List, Optional

from datasets.models import DataLayer, Style

NODATA_NAN = "nan"

# Transparent NaN; the raster's own nodata value gets merged in on read
DEFAULT_NO_DATA = {
    "values": [NODATA_NAN],
    "color": None,
    "opacity": 0,
    "label": "",
}


def _nodata_style_value(nodata: Any) -> Any:
    if isinstance(nodata, float):
        if math.isnan(nodata):
            return NODATA_NAN
        if not math.isfinite(nodata):
            return None
    if isinstance(nodata, str) and nodata.lower() == NODATA_NAN:
        return NODATA_NAN
    return nodata


def get_default_vector_style(**kwargs) -> Dict[str, Any]:
    # for now uses maplibre default stuff
    return {
        "id": 0,
        "data": {
            "fill-color": "#0096FF",
            "fill-outline-color": "#0000FF",
            "fill-opacity": 0.0,
        },
    }


def get_raster_style(datalayer: DataLayer, style: Style) -> Dict[str, Any]:
    nodata = datalayer.info.get("nodata") if datalayer.info else None
    style_data = deepcopy(style.data)
    if nodata is not None:
        nodata_value = _nodata_style_value(nodata)
        if nodata_value is None:
            return {"id": style.id, "data": style_data}
        previous = style_data.get("no_data", {}) or {}
        values = previous.get("values", []) or []
        style_data["no_data"] = {**previous, "values": [*values, nodata_value]}
    return {"id": style.id, "data": style_data}


def get_default_raster_style(
    min: Optional[float] = None,
    max: Optional[float] = None,
    nodata: Optional[float] = None,
    **kwargs,
) -> Dict[str, Any]:
    # min/max can be None when the raster's stats couldn't be computed
    # (e.g. an all-nodata band gets sanitized from NaN to None before
    # being stored). Fall back to a 0-1 range so we still produce a style.
    if min is None or max is None:
        min, max = 0.0, 1.0

    steps = 7
    delta = max - min
    interval = delta / (steps - 1)
    breakpoints = list([round((i * interval) + min, 2) for i in range(steps + 1)])
    colors = [
        "#7a0403",
        "#d93807",
        "#fe992c",
        "#d3e835",
        "#64fd6a",
        "#4777ef",
        "#30123b",
    ]

    tuples = zip(breakpoints, colors)
    if min == max:
        entries = [{"value": min, "color": colors[0], "opacity": 1, "label": f"{min:g}"}]
    else:
        entries = list(
            [
                {"value": value, "color": color, "opacity": 1, "label": f"{value:g}"}
                for value, color in tuples
            ]
        )

    # merge no data from the layer
    nodata_dict = deepcopy(DEFAULT_NO_DATA)
    if nodata is not None:
        nodata_value = _nodata_style_value(nodata)
        if nodata_value is not None and nodata_value not in nodata_dict["values"]:
            nodata_dict["values"].append(nodata_value)

    return {
        "id": 0,
        "data": {
            "map_type": "RAMP",
            "no_data": nodata_dict,
            "entries": entries,
        },
    }


def get_default_raster_style_for(datalayer: DataLayer) -> Dict[str, Any]:
    """The automatic ramp a raster shows while it has no style of its own."""
    info = datalayer.info or {}
    stats = dict((info.get("stats") or [{"min": 0, "max": 1}])[0])
    if info.get("nodata") is not None:
        stats["nodata"] = info["nodata"]
    return get_default_raster_style(**stats)


def get_upload_style(datalayer: DataLayer) -> Optional[Style]:
    """The style a workspace upload was given, if any."""
    return Style.objects.filter(
        workspace_id=datalayer.workspace_id,
        rel_styles__datalayer=datalayer,
    ).first()


# Tableau 20: distinct qualitative colors for the first classes
CATEGORICAL_COLORS = [
    "#4e79a7",
    "#f28e2b",
    "#e15759",
    "#76b7b2",
    "#59a14f",
    "#edc948",
    "#b07aa1",
    "#ff9da7",
    "#9c755f",
    "#bab0ac",
    "#a0cbe8",
    "#ffbe7d",
    "#ff9d9a",
    "#86bcb6",
    "#8cd17d",
    "#f1ce63",
    "#d4a6c8",
    "#fabfd2",
    "#d7b5a6",
    "#79706e",
]

GOLDEN_ANGLE = 137.508


def _categorical_color(index: int) -> str:
    if index < len(CATEGORICAL_COLORS):
        return CATEGORICAL_COLORS[index]
    # past the palette, spread hues by the golden angle so neighbours differ
    hue = (index * GOLDEN_ANGLE) % 360 / 360
    lightness = 0.45 if index % 2 else 0.6
    r, g, b = colorsys.hls_to_rgb(hue, lightness, 0.65)
    return "#{:02x}{:02x}{:02x}".format(round(r * 255), round(g * 255), round(b * 255))


def get_categorical_style(
    values: List[int], colormap: Optional[Dict[str, str]] = None
) -> Dict[str, Any]:
    """A VALUES style, one entry per class, in the shape `set_upload_style`
    takes. Classes keep the file's own palette color when it has one."""
    colormap = colormap or {}
    fallback = (_categorical_color(index) for index in itertools.count())
    return {
        "map_type": "VALUES",
        "entries": [
            {
                "value": value,
                "color": colormap.get(str(value)) or next(fallback),
                "label": str(value),
            }
            for value in values
        ],
    }
