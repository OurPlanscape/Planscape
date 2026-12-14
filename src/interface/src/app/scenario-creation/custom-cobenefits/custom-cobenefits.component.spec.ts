import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { DataLayersStateService } from '@data-layers/data-layers.state.service';
import { CustomCobenefitsComponent } from './custom-cobenefits.component';
import { MockProvider } from 'ng-mocks';
import { of } from 'rxjs';
import { NewScenarioState } from '../new-scenario.state';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('CustomCobenefitsComponent', () => {
  let component: CustomCobenefitsComponent;
  let fixture: ComponentFixture<CustomCobenefitsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CustomCobenefitsComponent, NoopAnimationsModule],
      providers: [
        MockProvider(NewScenarioState, {
          scenarioConfig$: of({}),
          excludedStands$: of([]),
          doesNotMeetConstraintsStands$: of([]),
          currentStep$: of(null),
        }),
        MockProvider(DataLayersStateService, {
          viewedDataLayer$: of(null),
          selectedDataLayers$: of([]),
          selectedLayersCount$: of(0),
          searchTerm$: of(''),
          selection$: of(null),
          dataTree$: of(null),
          searchResults$: of(null),
          canUploadDataLayers$: of(false),
          dataSets$: of([]),
          categories$: of([]),
          isBrowsing$: of(true),
          hasNoTreeData$: of(false),
          favoritesEnabled$: of(false),
          paths$: of([]),
          loading$: of(false),
          loadError$: of(false),
        }),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CustomCobenefitsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
