import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DataLayer, ScenarioResult, UsageType } from '@types';
import { ScenarioMetricsLegendComponent } from './scenario-metrics-legend.component';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MockProvider } from 'ng-mocks';
import { FeatureService } from '@features/feature.service';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

function layer(id: number, name: string) {
  return { id, name } as DataLayer;
}

describe('ScenarioMetricsLegendComponent', () => {
  let component: ScenarioMetricsLegendComponent;
  let fixture: ComponentFixture<ScenarioMetricsLegendComponent>;

  const mockScenarioResult: ScenarioResult = {
    status: 'PENDING',
    completed_at: '0',
    result: {
      features: [
        {
          properties: {
            area_acres: 10,
            attainment: { X: 10, Y: 5 },
          },
        },
        {
          properties: {
            area_acres: 20,
            attainment: { X: 20, Y: 10 },
          },
        },
      ] as any,
      type: 'polygon',
    },
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ScenarioMetricsLegendComponent],
      providers: [
        MockProvider(FeatureService),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ScenarioMetricsLegendComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('scenarioResult', mockScenarioResult);

    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('splitting the metrics of the run', () => {
    function renderWith(usageTypes: UsageType[]) {
      fixture.componentRef.setInput('usageTypes', usageTypes);
      component.ngOnInit();
    }

    it('counts a metric as a priority when its layer is one', () => {
      renderWith([
        { usage_type: 'PRIORITY', datalayer: layer(1, 'X'), weight: 3 },
      ]);

      expect(component.priorities).toEqual(['X']);
      expect(component.cobenefits).toEqual(['Y']);
      expect(component.priorityWeights).toEqual({ X: 3 });
    });

    it('weighs a priority the run gave no weight evenly', () => {
      renderWith([{ usage_type: 'PRIORITY', datalayer: layer(1, 'X') }]);

      expect(component.priorityWeights).toEqual({ X: 1 });
    });

    it('leaves every metric a co-benefit when no layer matches', () => {
      renderWith([{ usage_type: 'PRIORITY', datalayer: layer(9, 'Water') }]);

      expect(component.priorities).toEqual([]);
      expect(component.cobenefits).toEqual(['X', 'Y']);
    });

    it('shows the metric column of a layer next to its name', () => {
      renderWith([
        {
          usage_type: 'PRIORITY',
          datalayer: {
            ...layer(1, 'X'),
            metadata: {
              modules: {
                forsys: { capabilities: [], metric_column: 'majority' },
              },
            },
          },
        },
        { usage_type: 'SECONDARY_METRIC', datalayer: layer(2, 'Y') },
      ]);
      fixture.detectChanges();

      const columns = fixture.nativeElement.querySelectorAll('.metric-column');
      expect(component.metricColumns).toEqual({ X: 'majority' });
      expect(columns.length).toBe(1);
      expect(columns[0].textContent.trim()).toBe('(majority)');
    });
  });
});
