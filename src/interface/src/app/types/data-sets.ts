import { Geometry } from 'geojson';
import { IdNamePair } from './general';

export type RasterColorType = 'RAMP' | 'INTERVALS' | 'VALUES';

export interface BaseDataSet {
  id: number;
  name: string;
  organization: IdNamePair | null;
}

export interface SimpleCategory {
  id: number;
  name: string;
  icon: string | null;
}

export interface DataSet extends BaseDataSet {
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  created_by: number;
  description: string | null;
  visibility: string;
  version: string;
}

export interface InfoStats {
  max: number;
  min: number;
  std: number;
  mean: number;
}

export interface Info {
  crs: string;
  res: number[];
  count: number;
  dtype: string;
  shape: number[];
  stats: InfoStats[];
  tiled: boolean;
  units: Array<string | null>;
  width: number;
  bounds: number[];
  driver: string;
  height: number;
  lnglat: number[];
  nodata: number;
  indexes: number[];
  checksum: number[];
  compress: string;
  transform: number[];
  blockxsize: number;
  blockysize: number;
  interleave: string;
  mask_flags: string[][];
  colorinterp: string[];
  descriptions: Array<string | null>;
}

export interface Metadata {
  // Add specific fields once we start using this
  [key: string]: any;

  modules?: {
    map?: any;
    toc?: any;
    forsys?: { capabilities: string[]; metric_column?: StandMetricColumn };
  };
  map?: {
    arcgis?: any;
  };
}

export interface LayerStyleEntry {
  colorHex: string;
  entryLabel: string;
}

export interface NoData {
  // The API encodes a NaN sentinel as the string 'nan', and numeric sentinels
  // may arrive as either numbers or numeric strings — read paths return
  // style.data verbatim, so nothing normalizes these on the way out.
  values: Array<number | string>;
  color?: string;
  opacity?: number;
  label?: string;
}

export interface Entry {
  value: number;
  color: string;
  opacity?: number;
  label?: string | null;
}

export interface StyleJson {
  map_type: RasterColorType;
  no_data?: NoData;
  entries: Entry[];
}

export interface Styles {
  id: number;
  data: StyleJson;
}

export interface DataLayer {
  id: number;
  organization: IdNamePair | null;
  dataset: IdNamePair;
  simple_categories?: SimpleCategory[];
  path: string[]; // Array of category names describing the tree path
  name: string;
  type: string;
  geometry_type: string;
  status: string;
  info: Info;
  metadata: Metadata | null;
  styles: Styles[];
  geometry?: Geometry | string;
  map_service_type: 'VECTORTILES' | 'COG' | 'ESRI_GEOJSON';
  public_url: string | null;
  map_url: string | null;
  is_favorite?: boolean | null;
}

export type WorkspaceDataLayerStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'READY'
  | 'FAILED';

export interface WorkspaceDataLayer {
  id: number;
  uuid: string;
  name: string;
  type: string;
  status: WorkspaceDataLayerStatus;
  failure_reason: string | null;
  original_name: string | null;
  file_size: number | null;
  created_at: string;
  updated_at: string;
  created_by: number;
  creator_name: string;
}

export interface WorkspaceDataLayerMetadata {
  description: string;
  units: string;
  vintage: string;
  geographic_coverage: string;
  source_url: string;
}

// how a stand's value is aggregated from the raster pixels it covers
export type StandMetricColumn =
  | 'min'
  | 'avg'
  | 'median'
  | 'max'
  | 'sum'
  | 'count'
  | 'majority'
  | 'minority';

export interface WorkspaceDataLayerDetail
  extends WorkspaceDataLayer,
    WorkspaceDataLayerMetadata {
  metric_column: StandMetricColumn;
  // [west, south, east, north] in lon/lat
  bbox: [number, number, number, number] | null;
  custom_style: boolean;
  // what the layer is drawn with: its custom style or the automatic one
  style: StyleJson;
  default_style: StyleJson;
}

export interface WorkspaceDataLayerStylePayload {
  map_type: RasterColorType;
  entries: { value: number; color: string; label: string }[];
}

export type WorkspaceDataLayerUpdate = Partial<
  WorkspaceDataLayerMetadata & {
    name: string;
    metric_column: StandMetricColumn;
  }
> & {
  // null goes back to the automatic style
  style?: WorkspaceDataLayerStylePayload | null;
};

export interface WorkspaceDataLayerCreated {
  datalayer: WorkspaceDataLayer;
  upload_to: { url: string };
}

/**
 * Lightweight DataLayer preview used in list responses.
 * Signed URLs are omitted to avoid slow GCS requests.
 * Fetch the full layer or signed URLs from their respective endpoints when needed
 */
export type EmbeddedDataLayer = Pick<
  DataLayer,
  'id' | 'name' | 'dataset' | 'type' | 'styles' | 'info' | 'metadata'
>;

export interface BaseLayer extends Omit<DataLayer, 'styles'> {
  map_url: string;
  storage_type?: string;
  styles: [
    {
      id?: number;
      data: {
        [key: string]: string;
      };
    },
  ];
}

export interface ColorLegendInfo {
  title: string;
  type: RasterColorType;
  entries: LayerStyleEntry[];
}

export interface SearchResult {
  id: number;
  name: string;
  type: 'DATASET' | 'DATALAYER' | 'SIMPLE_CATEGORY';
  url: string;
  data: DataLayer | DataSet | SimpleCategory;
}

export interface SearchQuery {
  term: string;
  type?: 'RASTER' | 'VECTOR';
  limit: number;
  offset?: number;
  module?: string;
  geometry?: Geometry;
  workspaceId?: number | null;
  searchTab?: SearchTab;
  groupBy?: SearchGroupBy;
}

export type SearchTab = 'general' | 'favorites' | 'uploaded';

export type SearchGroupBy = 'simple_category' | 'dataset';

export interface DataSetSearchResult extends SearchResult {
  type: 'DATASET';
  data: DataSet;
}

export interface DataLayerSearchResult extends SearchResult {
  type: 'DATALAYER';
  data: DataLayer;
}

export interface SimpleCategorySearchResult extends SearchResult {
  type: 'SIMPLE_CATEGORY';
  data: SimpleCategory;
}
