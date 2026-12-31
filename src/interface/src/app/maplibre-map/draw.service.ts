import { Injectable, inject } from '@angular/core';
import {
  TerraDraw,
  TerraDrawPolygonMode,
  TerraDrawSelectMode,
} from 'terra-draw';
import { TerraDrawExtend } from 'terra-draw';

type FeatureId = TerraDrawExtend.FeatureId;
type TerraDrawBaseDrawMode<T extends TerraDrawExtend.CustomStyling> =
  TerraDrawExtend.TerraDrawBaseDrawMode<T>;
import bbox from '@turf/bbox';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';
import { Map as MapLibreMap } from 'maplibre-gl';
import { acresForFeature } from './maplibre.helper';
import { feature } from '@turf/helpers';
import { Feature, MultiPolygon, Polygon } from 'geojson';
import {
  BehaviorSubject,
  catchError,
  Observable,
  of,
  tap,
  shareReplay,
} from 'rxjs';
import { FeatureCollection, GeoJSON } from 'geojson';
import booleanWithin from '@turf/boolean-within';
import { HttpClient } from '@angular/common/http';
import area from '@turf/area';
import union from '@turf/union';
import Decimal from 'decimal.js';
import * as Sentry from '@sentry/angular';

export type DrawMode = 'polygon' | 'select' | 'none';

export const DefaultSelectConfig = {
  flags: {
    polygon: {
      feature: {
        draggable: true,
        coordinates: {
          midpoints: {
            draggable: true,
          },
          draggable: true,
          snappable: true,
          deletable: true,
        },
      },
    },
  },
};

@Injectable()
export class DrawService {
  private http = inject(HttpClient);

  private _terraDraw: TerraDraw | null = null;
  private _currentDrawingMode$ = new BehaviorSubject<string>('');

  // Observable that components can subscribe to
  currentDrawingMode$: Observable<string> =
    this._currentDrawingMode$.asObservable();

  private _selectedFeatureId$ = new BehaviorSubject<FeatureId | null>(null);
  selectedFeatureId$: Observable<FeatureId | null> =
    this._selectedFeatureId$.asObservable();

  private _totalAcres$ = new BehaviorSubject<number>(0);
  totalAcres$: Observable<number> = this._totalAcres$.asObservable();

  private _boundaryShape$ = new BehaviorSubject<GeoJSON | null>(null);

  private _mapRef: MapLibreMap | null = null;

  private _uploadedShape: GeoJSON.GeoJSON | null = null;

  createDefaultModes(): TerraDrawBaseDrawMode<any>[] {
    const polygonMode = new TerraDrawPolygonMode({
      styles: {
        fillColor: '#A5C8D7',
        fillOpacity: 0.5,
        outlineColor: '#000000',
        outlineWidth: 2,
        closingPointColor: '#ffffff',
        closingPointWidth: 6,
        closingPointOutlineColor: '#0000ee',
        closingPointOutlineWidth: 2,
      },
      pointerDistance: 10, // reduce snap distance / auto-finish sensitivity
    });
    const selectMode = new TerraDrawSelectMode(DefaultSelectConfig);
    return [polygonMode, selectMode];
  }

  initializeTerraDraw(map: MapLibreMap, modes?: TerraDrawBaseDrawMode<any>[]) {
    this._mapRef = map;

    const modesToSet = modes ? modes : this.createDefaultModes();

    const mapLibreAdapter = new TerraDrawMapLibreGLAdapter({
      map: map,
      renderBelowLayerId: 'drawing-hook',
    });
    if (!this._terraDraw) {
      this._terraDraw = new TerraDraw({
        adapter: mapLibreAdapter,
        modes: modesToSet,
      });
      this._terraDraw.start();
    }
    this._terraDraw?.on('select', (selectedFeatureId) => {
      this._selectedFeatureId$.next(selectedFeatureId);
    });
    this._terraDraw?.on('deselect', () => {
      this._selectedFeatureId$.next(null);
    });
    this._terraDraw?.on('finish', (featureId: FeatureId) => {
      this.setMode('select');
      this.selectFeature(featureId);
      this.updateTotalAcreage();
    });
    // a shape uploaded while the map was still loading is waiting to be drawn
    this.renderUploadedShape();
  }

  //idempotent - start if not started
  start() {
    if (this._terraDraw && !this._terraDraw.enabled) {
      this._terraDraw.start();
      this.setMode('polygon'); // force initial state to be 'polygon', no matter what
    }
  }

  stop() {
    if (!this._terraDraw || !this._terraDraw.enabled) {
      return;
    }
    this._terraDraw.stop();
    this._totalAcres$.next(0);
  }

  getMode() {
    return this._terraDraw?.getMode();
  }

  setMode(mode: DrawMode) {
    if (!this._terraDraw || !this._terraDraw.enabled) {
      return;
    }
    this._terraDraw.setMode(mode);
    this._currentDrawingMode$.next(this._terraDraw.getMode());
  }

  deleteSelectedFeature() {
    const curSelectedId = this._selectedFeatureId$.getValue();
    if (curSelectedId) {
      this._terraDraw?.removeFeatures([curSelectedId]);
    }
    this.updateTotalAcreage();
  }

  getTerraDraw(): TerraDraw | null {
    return this._terraDraw;
  }

  registerFinish(finishCallback: Function) {
    this._terraDraw?.on('finish', (featureId: FeatureId) => {
      this.setMode('select');
      this.selectFeature(featureId);
      this.updateTotalAcreage();
      finishCallback(featureId);
    });
  }

  registerChangeCallback(changeCallback: Function) {
    this._terraDraw?.on('change', (changedFeatureIds, type, context) => {
      changeCallback(changedFeatureIds, type, context);
    });
  }

  getPolygonPointCount(featureId: FeatureId) {
    const snapshot = this._terraDraw?.getSnapshotFeature(featureId);
    if (snapshot?.geometry.type === 'Polygon') {
      return snapshot?.geometry.coordinates[0].length;
    }
    return 0;
  }

  getPolygonBottomCenterCoords(featureId: FeatureId) {
    const featureCopy = this._terraDraw?.getSnapshotFeature(featureId);
    if (featureCopy) {
      const bboxResult = bbox(featureCopy);
      if (!bboxResult) {
        return null;
      }
      const [minLng, minLat, maxLng, _] = bboxResult;
      const centerLng = (minLng + maxLng) / 2;
      const bottomLat = minLat;
      return [centerLng, bottomLat];
    } else {
      return null;
    }
  }

  getBboxFromUploadedShape() {
    const shape = this.getUploadedShape();
    return shape ? bbox(shape) : null;
  }

  getBboxFromDrawingContext() {
    return bbox(this.getDrawingGeoJSON());
  }

  selectFeature(featureId: FeatureId) {
    this._terraDraw?.selectFeature(featureId);
  }

  currentSelectedFeature() {
    this._terraDraw?.getFeatureId;
  }

  hasPolygonFeatures() {
    if (!this._terraDraw) {
      return false;
    } else if (this._uploadedShape) {
      return true;
    }
    return (
      this._terraDraw.getSnapshot().filter((f) => f.geometry.type === 'Polygon')
        .length > 0
    );
  }

  private isMapOperable(): boolean {
    return !!(this._mapRef && this._mapRef.style);
  }

  clearFeatures() {
    if (!this._mapRef) return;
    if (this.isMapOperable()) {
      this.removeUploadedShapeLayer();
    } else {
      // waiting for map to be ready for operations
      this._mapRef.once('styledata', () => {
        if (this.isMapOperable()) {
          this.removeUploadedShapeLayer();
        }
      });
    }
  }

  private removeUploadedShapeLayer(): void {
    try {
      if (this._terraDraw?.enabled) {
        this._terraDraw.clear();
      }
      const map = this._mapRef;
      if (map?.style) {
        const layers = ['uploaded-shape-outline', 'uploaded-shape-fill'];
        layers.forEach((id) => {
          if (map.getLayer(id)) map.removeLayer(id);
        });
        if (map.getSource('uploaded-shape')) {
          map.removeSource('uploaded-shape');
        }
      }
    } catch (error) {
      // quietly log this issue for analysis but don't interrupt the cleanup
      Sentry.captureException(error);
    } finally {
      this._totalAcres$.next(0);
      this._uploadedShape = null;
    }
  }

  isDrawingWithinBoundary(): boolean {
    const polygons = this.getPolygonsSnapshot();
    const shape = this._boundaryShape$.value;
    if (polygons && shape?.type === 'FeatureCollection' && shape.features) {
      // all polygons must be within at least one of the shape features
      const result = polygons.every((p) => {
        return shape.features.some((f) => booleanWithin(p.geometry, f));
      });
      return result;
    }
    return false;
  }

  getPolygonsSnapshot() {
    return this._terraDraw
      ?.getSnapshot()
      .filter((f) => f.geometry.type === 'Polygon');
  }

  updateTotalAcreage() {
    const geoJSON = this.getDrawingGeoJSON();
    if (this._uploadedShape) {
      this._totalAcres$.next(this.calculateUploadedAcres());
    } else if (geoJSON.geometry.coordinates.length > 0) {
      const acres = acresForFeature(geoJSON);
      this._totalAcres$.next(acres);
    } else {
      this._totalAcres$.next(0);
    }
  }

  loadDrawingBoundary(): Observable<GeoJSON | null> {
    if (this._boundaryShape$.value !== null) {
      return this._boundaryShape$.asObservable();
    }
    return this.http.get<GeoJSON>('assets/geojson/conus-census.geojson').pipe(
      catchError((error) => {
        console.error('Failed to load shape:', error);
        return of(null); // Return null on error
      }),
      tap((shape) => this._boundaryShape$.next(shape)),
      shareReplay(1)
    );
  }

  getDrawingGeoJSON() {
    const polygons = this.getPolygonsSnapshot();
    const polygonFeatures = polygons as Feature<Polygon>[];
    const coordinates = polygonFeatures.map(
      (feature) => feature.geometry.coordinates
    );
    const combinedGeometry: MultiPolygon = {
      type: 'MultiPolygon',
      coordinates,
    };
    return feature(combinedGeometry);
  }

  getCurrentAcreageValue() {
    return this._totalAcres$.value;
  }

  hasUploadedData() {
    return !!this._uploadedShape;
  }

  getUploadedShape() {
    if (!this._uploadedShape) {
      return null;
    }
    if (this._uploadedShape?.type === 'Feature') {
      return this._uploadedShape?.geometry;
    }
    if (this._uploadedShape.type === 'FeatureCollection') {
      const polygonFeatures = this._uploadedShape.features.filter(
        (f) =>
          f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'
      );
      // check feature count after filtering
      if (polygonFeatures.length === 0) return null;
      if (polygonFeatures.length === 1) {
        return this._uploadedShape.features[0].geometry;
      }
      // Use turf/union to consolidate the features if we have more than one
      const polyCollection = {
        type: 'FeatureCollection',
        features: polygonFeatures,
      } as FeatureCollection<Polygon | MultiPolygon>;
      const unioned = union(polyCollection);
      return unioned ? unioned.geometry : null;
    }
    return this._uploadedShape as GeoJSON.Geometry;
  }

  addUploadedFeatures(geoJSONShape: GeoJSON.GeoJSON) {
    this._uploadedShape = geoJSONShape;
    this.renderUploadedShape();
    this.updateTotalAcreage();
  }

  /**
   * Draws the uploaded shape, if there is one and the map is ready. A shape
   * uploaded before the map finishes loading is painted on initialization
   * instead of being dropped.
   */
  private renderUploadedShape() {
    if (!this._mapRef || !this._uploadedShape) return;

    let source = this._mapRef.getSource('uploaded-shape') as
      | maplibregl.GeoJSONSource
      | undefined;
    if (!source) {
      this.initializeUploadedShapeLayer();
      source = this._mapRef.getSource(
        'uploaded-shape'
      ) as maplibregl.GeoJSONSource;
    }
    source.setData(this._uploadedShape);
  }

  private initializeUploadedShapeLayer(): void {
    if (!this._mapRef) {
      return;
    }
    this._mapRef.addSource('uploaded-shape', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: [],
      },
    });
    this._mapRef.addLayer(
      {
        id: 'uploaded-shape-fill',
        type: 'fill',
        source: 'uploaded-shape',
        paint: {
          'fill-color': '#A5C8D7',
          'fill-opacity': 0.5,
        },
      },
      'drawing-hook' // adding this on the map just "before" this layer
    );
    this._mapRef.addLayer(
      {
        id: 'uploaded-shape-outline',
        type: 'line',
        source: 'uploaded-shape',
        paint: {
          'line-color': '#000',
          'line-width': 2,
        },
      },
      'drawing-hook' // adding this on the map just "before" this layer
    );
  }

  calculateUploadedAcres() {
    if (!this._uploadedShape) {
      return 0;
    }

    const conversionAcresToSqMeters = Decimal('4046.8564213562374');
    let areaInSquareMeters: number;
    if (this._uploadedShape.type === 'FeatureCollection') {
      areaInSquareMeters = area(
        this._uploadedShape as GeoJSON.FeatureCollection
      );
    } else if (this._uploadedShape.type === 'Feature') {
      areaInSquareMeters = area(this._uploadedShape as GeoJSON.Feature);
    } else {
      areaInSquareMeters = area({
        type: 'Feature',
        geometry: this._uploadedShape as GeoJSON.Geometry,
        properties: {},
      });
    }
    const areaInAcres = Decimal(areaInSquareMeters).div(
      conversionAcresToSqMeters
    );
    return areaInAcres.toNumber();
  }
}
