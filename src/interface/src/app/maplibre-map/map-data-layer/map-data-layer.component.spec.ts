import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MapDataLayerComponent } from './map-data-layer.component';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MockBuilder, MockRender } from 'ng-mocks';
import { BehaviorSubject, of } from 'rxjs';
import { StyleJson } from '@types';
import { DataLayersStateService } from '@data-layers/data-layers.state.service';
import { MapConfigState } from '../map-config.state';
import { createMapLibreMock } from '@testing/maplibre-gl.mock';

describe('MapDataLayerComponent', () => {
  let component: MapDataLayerComponent;
  let mockMap: ReturnType<typeof createMapLibreMock>;
  const dataLayerWithUrl$ = new BehaviorSubject<any>(null);
  const draftStyle$ = new BehaviorSubject<StyleJson | null>(null);
  const ownStyle: StyleJson = {
    map_type: 'RAMP',
    entries: [
      { value: 0, color: '#000000' },
      { value: 1, color: '#ffffff' },
    ],
  };

  beforeEach(() =>
    MockBuilder(MapDataLayerComponent)
      .provide([provideHttpClient(), provideHttpClientTesting()])
      .keep(MatSnackBarModule)
      .keep(NoopAnimationsModule)
      .mock(DataLayersStateService, {
        dataLayerWithUrl$: dataLayerWithUrl$,
        draftStyle$: draftStyle$,
      })
      .mock(MapConfigState, {
        dataLayersOpacity$: of(0.75),
      })
  );

  beforeEach(() => {
    dataLayerWithUrl$.next(null);
    draftStyle$.next(null);
    mockMap = createMapLibreMock();
    const fixture = MockRender(MapDataLayerComponent, {
      mapLibreMap: mockMap as any,
    });
    component = fixture.point.componentInstance;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('recolors with a draft style without fetching the URL again', () => {
    const colorFunctions = spyOn(component as any, 'applyColorFunction');
    const layer = {
      id: 9,
      info: { blockxsize: 256 },
      styles: [{ id: 1, data: ownStyle }],
    };
    dataLayerWithUrl$.next({ layer, url: 'https://cog.example/layer.tif' });
    const draft: StyleJson = { ...ownStyle, map_type: 'INTERVALS' };
    draftStyle$.next(draft);

    expect(colorFunctions.calls.allArgs()).toEqual([
      ['https://cog.example/layer.tif', ownStyle],
      ['https://cog.example/layer.tif', draft],
    ]);
  });

  describe('a layer whose style has no colors', () => {
    const url = 'https://cog.example/layer.tif';
    const layerWith = (data: unknown) => ({
      id: 9,
      info: {},
      styles: [{ id: 1, data }],
    });
    let openSnackBar: jasmine.Spy;

    beforeEach(() => {
      openSnackBar = spyOn(TestBed.inject(MatSnackBar), 'open');
      spyOn(component, 'addRasterLayer');
    });

    function message() {
      return openSnackBar.calls.mostRecent()?.args[0] ?? null;
    }

    it('says so instead of drawing nothing in silence', () => {
      dataLayerWithUrl$.next({ layer: layerWith({ map_type: 'VALUES' }), url });

      expect(message()).toBe(
        '[Error] Unable to display data layer: its style has no colors.'
      );
    });

    it('still finishes loading', () => {
      dataLayerWithUrl$.next({ layer: layerWith({ map_type: 'VALUES' }), url });

      expect(component.cogUrl).toBe(`cog://${url}`);
    });

    it('says nothing about a style that does have colors', () => {
      dataLayerWithUrl$.next({ layer: layerWith(ownStyle), url });

      expect(openSnackBar).not.toHaveBeenCalled();
    });

    it('leaves a draft the user is still editing alone', () => {
      dataLayerWithUrl$.next({ layer: layerWith(ownStyle), url });
      draftStyle$.next({ map_type: 'VALUES' } as unknown as StyleJson);

      expect(openSnackBar).not.toHaveBeenCalled();
    });
  });

  describe('a layer whose style cannot be drawn', () => {
    const url = 'https://cog.example/layer.tif';
    const broken = { id: 9, info: {}, styles: [{ id: 1, data: null }] };

    let setLoading: jasmine.Spy;

    beforeEach(() => {
      const state = TestBed.inject(DataLayersStateService);
      setLoading = jasmine.isSpy(state.setDataLayerLoading)
        ? (state.setDataLayerLoading as jasmine.Spy)
        : spyOn(state, 'setDataLayerLoading');
      setLoading.calls.reset();
      spyOn(component as any, 'applyColorFunction').and.throwError('bad style');
    });

    it('stops loading instead of spinning forever', () => {
      dataLayerWithUrl$.next({ layer: broken, url });

      expect(setLoading.calls.mostRecent().args[0]).toBeFalse();
    });

    it('keeps listening for the next layer', () => {
      const redraws = spyOn(component, 'addRasterLayer');
      dataLayerWithUrl$.next({ layer: broken, url });

      (component as any).applyColorFunction.and.stub();
      dataLayerWithUrl$.next({
        layer: { id: 10, info: {}, styles: [{ id: 2, data: ownStyle }] },
        url: 'https://cog.example/other.tif',
      });

      expect(redraws).toHaveBeenCalledTimes(1);
    });
  });

  describe('redrawing', () => {
    const url = 'https://cog.example/layer.tif';
    const draft: StyleJson = { ...ownStyle, map_type: 'INTERVALS' };
    const layerWith = (style: StyleJson) => ({
      id: 9,
      info: { blockxsize: 256 },
      styles: [{ id: 1, data: style }],
    });
    let redraws: jasmine.Spy;

    beforeEach(() => {
      redraws = spyOn(component, 'addRasterLayer');
      mockMap.getLayer.and.returnValue({} as any);
      dataLayerWithUrl$.next({ layer: layerWith(ownStyle), url });
      draftStyle$.next(draft);
      redraws.calls.reset();
    });

    it('skips the redraw when the saved style replaces an identical draft', () => {
      dataLayerWithUrl$.next({ layer: layerWith(draft), url });
      draftStyle$.next(null);

      expect(redraws).not.toHaveBeenCalled();
    });

    it('redraws when the saved style differs from the draft', () => {
      dataLayerWithUrl$.next({ layer: layerWith(draft), url });
      draftStyle$.next({ ...ownStyle, map_type: 'VALUES' });

      expect(redraws).toHaveBeenCalledTimes(1);
    });

    it('redraws when the same layer comes back to retry', () => {
      const current = dataLayerWithUrl$.value;
      dataLayerWithUrl$.next({ layer: current.layer, url });

      expect(redraws).toHaveBeenCalledTimes(1);
    });
  });

  describe('a data layer that fails to load', () => {
    let setLoading: jasmine.Spy;
    let reload: jasmine.Spy;
    let openSnackBar: jasmine.Spy;

    // what MapLibre delivers when the source URL cannot be opened. Version 4
    // sent the same event with `isSourceLoaded` false; version 5 sends true.
    const sourceFailed = () =>
      ({
        sourceId: 'rasterImage',
        isSourceLoaded: true,
        source: { url: 'cog://cog.example/layer.tif' },
        error: new Error('File not found (404)'),
      }) as any;

    // a single tile failing comes with the tile that failed
    const tileFailed = () => ({ ...sourceFailed(), tile: {} }) as any;

    const fail = (event: any) => (component as any).onErrorListener(event);

    beforeEach(() => {
      const state = TestBed.inject(DataLayersStateService);
      setLoading = jasmine.isSpy(state.setDataLayerLoading)
        ? (state.setDataLayerLoading as jasmine.Spy)
        : spyOn(state, 'setDataLayerLoading');
      reload = jasmine.isSpy(state.reloadDataLayerUrl)
        ? (state.reloadDataLayerUrl as jasmine.Spy)
        : spyOn(state, 'reloadDataLayerUrl');
      setLoading.calls.reset();
      reload.calls.reset();
      openSnackBar = spyOn(TestBed.inject(MatSnackBar), 'open');
      mockMap.getSource.and.returnValue({} as any);
    });

    it('retries the first two times', () => {
      fail(sourceFailed());
      fail(sourceFailed());

      expect(reload).toHaveBeenCalledTimes(2);
    });

    it('gives up on the third and stops loading', () => {
      fail(sourceFailed());
      fail(sourceFailed());
      fail(sourceFailed());

      expect(reload).toHaveBeenCalledTimes(2);
      expect(setLoading.calls.mostRecent().args[0]).toBeFalse();
    });

    it('says so instead of spinning forever', () => {
      fail(sourceFailed());
      fail(sourceFailed());
      fail(sourceFailed());

      expect(openSnackBar.calls.mostRecent().args[0]).toBe(
        '[Error] Unable to load data layer.'
      );
    });

    // a fetch that 404s throws a plain Error, with no `errors` to report
    it('reports a failure whose error carries no list of causes', () => {
      fail(sourceFailed());
      fail(sourceFailed());

      expect(() => fail(sourceFailed())).not.toThrow();
      expect(setLoading.calls.mostRecent().args[0]).toBeFalse();
    });

    it('leaves the layer alone when a single tile fails', () => {
      fail(tileFailed());
      fail(tileFailed());
      fail(tileFailed());

      expect(reload).not.toHaveBeenCalled();
      expect(openSnackBar).not.toHaveBeenCalled();
    });

    it('ignores an error from another source', () => {
      fail({ ...sourceFailed(), sourceId: 'somethingElse' });

      expect(reload).not.toHaveBeenCalled();
    });

    it('starts counting again once a layer loads', () => {
      fail(sourceFailed());
      fail(sourceFailed());
      (component as any).onDataListener({
        sourceId: 'rasterImage',
        isSourceLoaded: true,
      });
      reload.calls.reset();
      fail(sourceFailed());

      expect(reload).toHaveBeenCalledTimes(1);
    });
  });
});
