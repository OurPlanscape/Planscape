import { GeoJSONFeature } from 'maplibre-gl';

export type DisplayType = 'FORESTED' | 'NON_FORESTED' | 'NON_BURNABLE';

export function standIsForested(stand: GeoJSONFeature | null) {
  return (
    stand && (stand.properties['display_type'] as DisplayType) === 'FORESTED'
  );
}

export function standIsNonBurnable(stand: GeoJSONFeature | null) {
  return (
    stand &&
    (stand.properties['display_type'] as DisplayType) === 'NON_BURNABLE'
  );
}
