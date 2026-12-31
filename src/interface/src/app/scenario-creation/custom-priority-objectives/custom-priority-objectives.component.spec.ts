import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { CustomPriorityObjectivesComponent } from './custom-priority-objectives.component';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { DataLayersStateService } from '@data-layers/data-layers.state.service';
import { MockProvider } from 'ng-mocks';
import { NewScenarioState } from '../new-scenario.state';
import { of } from 'rxjs';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('CustomPriorityObjectivesComponent', () => {
  let component: CustomPriorityObjectivesComponent;
  let fixture: ComponentFixture<CustomPriorityObjectivesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CustomPriorityObjectivesComponent, NoopAnimationsModule],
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
          favoritesEnabled$: of(false),
          paths$: of([]),
          dataSets$: of([]),
          categories$: of([]),
          isBrowsing$: of(true),
          hasNoTreeData$: of(false),
          loading$: of(false),
          loadError$: of(false),
        }),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CustomPriorityObjectivesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
