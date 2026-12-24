import { ComponentFixture, TestBed } from '@angular/core/testing';

import { TreatedStandsComponent } from './treated-stands.component';
import { ActivatedRoute } from '@angular/router';
import { MockDeclarations, MockProvider, ngMocks } from 'ng-mocks';
import {
  ImageComponent,
  LayerComponent,
  MapService,
  VectorSourceComponent,
} from '@maplibre/ngx-maplibre-gl';
import { MARTIN_SOURCES } from '@app/treatments/map.sources';
import { BASE_COLORS } from '@app/treatments/map.styles';
import { FrontendConstants } from '@app/map/map.constants';

describe('TreatedStandsComponent', () => {
  let component: TreatedStandsComponent;
  let fixture: ComponentFixture<TreatedStandsComponent>;

  // `ngMocks.input` reads the value MapLibre's component was handed, whichever
  // way the library declares its inputs.
  const sourceInput = (name: string) =>
    ngMocks.input(
      ngMocks.find(fixture.debugElement, VectorSourceComponent),
      name
    );
  const layerInput = (name: string) =>
    ngMocks.input(ngMocks.find(fixture.debugElement, LayerComponent), name);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        TreatedStandsComponent,
        MockDeclarations(LayerComponent, VectorSourceComponent, ImageComponent),
      ],
      providers: [
        MockProvider(MapService),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { data: { scenarioId: 42 } } },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TreatedStandsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('asks martin for the project areas of the current scenario', () => {
    expect(component.vectorLayer).toBe(
      MARTIN_SOURCES.projectAreasByScenario.tilesUrl + '?scenario_id=42'
    );
    expect(sourceInput('tiles')).toEqual([component.vectorLayer]);
  });

  it('promotes the feature id so stands can be addressed by id', () => {
    expect(sourceInput('promoteId')).toBe('id');
  });

  it('fills the stands from the geometry source layer', () => {
    expect(layerInput('sourceLayer')).toBe(
      MARTIN_SOURCES.projectAreasByScenario.sources.geometry
    );
  });

  it('paints treated stands yellow at the data layer opacity', () => {
    expect(layerInput('paint')).toEqual({
      'fill-color': BASE_COLORS.yellow,
      'fill-outline-color': BASE_COLORS.yellow,
      'fill-opacity-transition': { duration: 0 },
      'fill-opacity': FrontendConstants.MAPLIBRE_MAP_DATA_LAYER_OPACITY,
    });
  });

  it('renders one fill layer wired to its own source', () => {
    const layers = ngMocks.findAll(fixture.debugElement, LayerComponent);

    expect(layers.length).toBe(1);
    expect(ngMocks.input(layers[0], 'id')).toBe('projectAreasFill');
    expect(ngMocks.input(layers[0], 'type')).toBe('fill');
    expect(ngMocks.input(layers[0], 'source')).toBe(
      'scenarioProjectAreasLayer'
    );
  });
});
