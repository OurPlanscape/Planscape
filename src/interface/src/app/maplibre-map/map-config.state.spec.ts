import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { take, toArray } from 'rxjs/operators';

import { MapConfigState } from './map-config.state';
import { baseMapStyles } from './map-base-layers';
import { DEFAULT_BASE_MAP } from '@types';
import { FrontendConstants } from '@map/map.constants';

describe('MapConfigState', () => {
  let state: MapConfigState;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [MapConfigState] });
    state = TestBed.inject(MapConfigState);
  });

  describe('base map', () => {
    it('starts on the default base map', async () => {
      expect(await firstValueFrom(state.baseMap$)).toBe(DEFAULT_BASE_MAP);
    });

    it('resolves the base map to its style url', async () => {
      state.updateBaseMap('satellite');

      expect(await firstValueFrom(state.baseMapUrl$)).toBe(
        baseMapStyles['satellite']
      );
    });

    it('emits every base map the user picks', async () => {
      const seen = firstValueFrom(state.baseMap$.pipe(take(3), toArray()));

      state.updateBaseMap('terrain');
      state.updateBaseMap('satellite');

      expect(await seen).toEqual([DEFAULT_BASE_MAP, 'terrain', 'satellite']);
    });
  });

  describe('layer visibility', () => {
    it('shows the project areas layer by default', async () => {
      expect(await firstValueFrom(state.showProjectAreasLayer$)).toBe(true);
    });

    it('hides the project areas layer when asked', async () => {
      state.updateShowProjectAreas(false);

      expect(await firstValueFrom(state.showProjectAreasLayer$)).toBe(false);
    });

    it('hides the map controls and the treatment legend by default', async () => {
      expect(await firstValueFrom(state.showMapControls$)).toBe(false);
      expect(await firstValueFrom(state.showTreatmentLegend$)).toBe(false);
    });

    it('shows the map controls and the treatment legend when asked', async () => {
      state.setShowMapControls(true);
      state.setTreatmentLegendVisible(true);

      expect(await firstValueFrom(state.showMapControls$)).toBe(true);
      expect(await firstValueFrom(state.showTreatmentLegend$)).toBe(true);
    });
  });

  describe('opacity', () => {
    it('starts vector layers at the shared default', async () => {
      expect(await firstValueFrom(state.opacity$)).toBe(
        FrontendConstants.MAPLIBRE_MAP_VECTOR_LAYER_OPACITY
      );
    });

    it('starts data layers at the shared default', async () => {
      expect(await firstValueFrom(state.dataLayersOpacity$)).toBe(
        FrontendConstants.MAPLIBRE_MAP_DATA_LAYER_OPACITY
      );
    });

    it('starts treated stands at their own default', async () => {
      expect(await firstValueFrom(state.treatedStandsOpacity$)).toBe(0.8);
    });

    it('keeps the three opacities independent', async () => {
      state.setOpacity(0.1);
      state.updateDataLayersOpacity(0.2);
      state.setTreatedStandsOpacity(0.3);

      expect(await firstValueFrom(state.opacity$)).toBe(0.1);
      expect(await firstValueFrom(state.dataLayersOpacity$)).toBe(0.2);
      expect(await firstValueFrom(state.treatedStandsOpacity$)).toBe(0.3);
    });
  });

  describe('stand selection', () => {
    it('is disabled, with no cursor, by default', async () => {
      expect(state.isStandSelectionEnabled()).toBe(false);
      expect(await firstValueFrom(state.cursor$)).toBe('');
    });

    it('turns the cursor into a crosshair while selecting stands', async () => {
      state.setStandSelectionEnabled(true);

      expect(state.isStandSelectionEnabled()).toBe(true);
      expect(await firstValueFrom(state.cursor$)).toBe('crosshair');
    });

    it('drops the crosshair when stand selection is turned off', async () => {
      state.setStandSelectionEnabled(true);
      state.setStandSelectionEnabled(false);

      expect(await firstValueFrom(state.cursor$)).toBe('');
    });

    it('resets a one-off cursor back to the selection cursor', async () => {
      state.setStandSelectionEnabled(true);
      state.setCursor('pointer');
      expect(await firstValueFrom(state.cursor$)).toBe('pointer');

      state.resetCursor();

      expect(await firstValueFrom(state.cursor$)).toBe('crosshair');
    });
  });

  describe('interaction mode', () => {
    it('starts in view mode', async () => {
      expect(await firstValueFrom(state.mapInteractionMode$)).toBe('view');
    });

    it('follows the mode the map is put into', async () => {
      state.enterDrawingMode();
      expect(await firstValueFrom(state.mapInteractionMode$)).toBe('draw');

      state.enterUploadMode();
      expect(await firstValueFrom(state.mapInteractionMode$)).toBe('upload');

      state.enterViewMode();
      expect(await firstValueFrom(state.mapInteractionMode$)).toBe('view');
    });
  });

  describe('map extent', () => {
    it('says nothing until an extent is known', () => {
      const seen: unknown[] = [];
      state.mapExtent$.subscribe((extent) => seen.push(extent));

      expect(seen).toEqual([]);
    });

    it('emits the extent once it is set', async () => {
      const extent = [0, 1, 2, 3] as const;
      state.updateMapCenter(extent);

      expect(await firstValueFrom(state.mapExtent$)).toEqual(extent as any);
    });
  });

  it('starts at the default zoom level', () => {
    expect(state.zoomLevel$.value).toBe(7);
  });
});
