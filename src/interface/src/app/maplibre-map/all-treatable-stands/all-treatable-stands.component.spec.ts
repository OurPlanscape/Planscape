import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AllTreatableStandsComponent } from './all-treatable-stands.component';
import { ActivatedRoute } from '@angular/router';
import { MockDeclarations, MockProvider, ngMocks } from 'ng-mocks';
import {
  LayerComponent,
  MapService,
  VectorSourceComponent,
} from '@maplibre/ngx-maplibre-gl';
import { MARTIN_SOURCES } from '@app/treatments/map.sources';
import { BASE_COLORS } from '@app/treatments/map.styles';

describe('AllTreatableStandsComponent', () => {
  let component: AllTreatableStandsComponent;
  let fixture: ComponentFixture<AllTreatableStandsComponent>;
  const mockRouteSnapshotData: { planId?: number; scenarioId?: number } = {
    planId: 100,
    scenarioId: 120,
  };

  const layers = () => ngMocks.findAll(fixture.debugElement, LayerComponent);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        AllTreatableStandsComponent,
        MockDeclarations(LayerComponent, VectorSourceComponent),
      ],
      providers: [
        MockProvider(MapService),
        MockProvider(ActivatedRoute, {
          snapshot: { data: mockRouteSnapshotData } as any,
        }),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AllTreatableStandsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('asks martin for the treatable stands of the current scenario', () => {
    expect(component.vectorLayer).toBe(
      MARTIN_SOURCES.treatableStandsByScenario.tilesUrl + '?scenario_id=120'
    );

    const source = ngMocks.find(fixture.debugElement, VectorSourceComponent);
    expect(ngMocks.input(source, 'tiles')).toEqual([component.vectorLayer]);
    expect(ngMocks.input(source, 'promoteId')).toBe('id');
  });

  it('draws the stands as a fill and an outline over the same source', () => {
    const sourceLayer =
      MARTIN_SOURCES.treatableStandsByScenario.sources
        .treatableStandsByScenario;

    expect(layers().length).toBe(2);
    layers().forEach((layer) => {
      expect(ngMocks.input(layer, 'source')).toBe('allTreatableStandsLayer');
      expect(ngMocks.input(layer, 'sourceLayer')).toBe(sourceLayer);
    });
    expect(layers().map((layer) => ngMocks.input(layer, 'type'))).toEqual([
      'fill',
      'line',
    ]);
  });

  it('paints the fill magenta and barely visible', () => {
    expect(ngMocks.input(layers()[0], 'id')).toBe('treatableStandsFill');
    expect(ngMocks.input(layers()[0], 'paint')).toEqual({
      'fill-color': BASE_COLORS.dark_magenta,
      'fill-opacity-transition': { duration: 0 },
      'fill-opacity': 0.1,
    });
  });

  it('paints the outline magenta and fully opaque', () => {
    expect(ngMocks.input(layers()[1], 'id')).toBe('treatableStandsOutline');
    expect(ngMocks.input(layers()[1], 'paint')).toEqual({
      'line-color': BASE_COLORS.dark_magenta,
      'line-width': 1.5,
      'line-opacity': 1,
    });
  });
});
