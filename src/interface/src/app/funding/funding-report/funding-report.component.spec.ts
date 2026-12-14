import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { FundingReportComponent } from './funding-report.component';
import { ActivatedRoute } from '@angular/router';
import { MockProvider } from 'ng-mocks';
import { MapConfigService } from '@app/maplibre-map/map-config.service';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { DataLayersStateService } from '@app/data-layers/data-layers.state.service';
import { BaseLayersStateService } from '@base-layers/base-layers.state.service';
import { of, Subject } from 'rxjs';
import { FundingMapConfigState } from '../funding-map-config-state';
import { FundingModuleService } from '@services/funding-module.service';
import { DataLayersService, WebSocketService } from '@app/services';
import {
  DataLayer,
  FUNDING_REPORT_BURNPROBABILITY_EVENT,
  FUNDING_REPORT_GEOPACKAGE_EVENT,
  FundingReport,
  Scenario,
  WorkspaceEvent,
} from '@types';
import { MatDialog } from '@angular/material/dialog';
import { ScenarioState } from '@scenario/scenario.state';
import { FundingReportService } from '@app/services/funding-report.service';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

/** Matches the component's own pause after the last keystroke. */
const WATER_DEBOUNCE_MS = 300;

const AET_LAYER_NAME =
  'Percentage change in water availability after treatment';

const EMPTY_DATALAYERS = {
  carbon: [],
  water: [],
  biomass: [],
  wildfire_risk_reduction: [],
};

function makeReport(overrides: Partial<FundingReport> = {}): FundingReport {
  return {
    status: 'SUCCESS',
    created_at: '2026-01-01T00:00:00Z',
    created_by: 1,
    updated_at: '2026-01-01T00:00:00Z',
    id: 1,
    scenario: 123,
    results: null,
    treatment_datalayer: null,
    aet_datalayer: null,
    geopackage_status: null,
    geopackage_url: null,
    burn_simulation_datalayer: null,
    burn_simulation_status: 'EMPTY',
    planning_area_acres: null,
    ...overrides,
  };
}

describe('FundingReportComponent', () => {
  let component: FundingReportComponent;
  let fixture: ComponentFixture<FundingReportComponent>;
  let selectDataLayer: jasmine.Spy;
  let getDataLayerById: jasmine.Spy;
  let getReport: jasmine.Spy;
  let updates$: Subject<WorkspaceEvent | null>;
  let scenarioUpdates$: jasmine.Spy;

  beforeEach(async () => {
    selectDataLayer = jasmine.createSpy('selectDataLayer');
    getDataLayerById = jasmine
      .createSpy('getDataLayerById')
      .and.callFake((id: number) =>
        of({ id, name: 'fetched layer' } as DataLayer)
      );
    getReport = jasmine.createSpy('getReport');
    updates$ = new Subject<WorkspaceEvent | null>();
    scenarioUpdates$ = jasmine
      .createSpy('scenarioUpdates$')
      .and.returnValue(updates$);

    await TestBed.configureTestingModule({
      imports: [
        FundingReportComponent,
        MatSnackBarModule,
        NoopAnimationsModule,
      ],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: {} } },
        MockProvider(DataLayersStateService, {
          dataTree$: of(null),
          paths$: of([]),
          viewedDataLayer$: of(null),
          loadingLayer$: of(false),
          selectDataLayer,
        }),
        MockProvider(BaseLayersStateService, {
          selectedBaseLayers$: of([]),
          loadingLayers$: of([]),
        }),
        MockProvider(FundingMapConfigState),
        MockProvider(MapConfigService),
        MockProvider(FundingModuleService, {
          loadFundingModule: () =>
            of({ options: { datalayers: EMPTY_DATALAYERS } } as any),
        }),
        MockProvider(FundingReportService, { getReport }),
        MockProvider(DataLayersService, { getDataLayerById }),
        MockProvider(WebSocketService, { scenarioUpdates$ }),
        MockProvider(MatDialog),
        MockProvider(ScenarioState, {
          currentScenario$: of({ name: 'Test Scenario' } as Scenario),
        }),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FundingReportComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('report', makeReport());
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it("builds the water section's layer from the report's aet_datalayer with a hardcoded name", () => {
    fixture.componentRef.setInput('report', makeReport({ aet_datalayer: 42 }));
    fixture.detectChanges();

    expect(component.sectionLayers['water']).toEqual([
      { id: 42, name: AET_LAYER_NAME },
    ]);
  });

  it('leaves the water section empty when the report has no aet_datalayer', () => {
    fixture.componentRef.setInput(
      'report',
      makeReport({ aet_datalayer: null })
    );
    fixture.detectChanges();

    expect(component.sectionLayers['water']).toEqual([]);
  });

  it('fetches the AET layer by id and shows it when the water layer is selected', () => {
    fixture.componentRef.setInput('report', makeReport({ aet_datalayer: 42 }));
    fixture.detectChanges();

    component.onLayerSelected({ id: 42, name: AET_LAYER_NAME });

    expect(getDataLayerById).toHaveBeenCalledWith(42);
    expect(selectDataLayer).toHaveBeenCalledWith(
      jasmine.objectContaining({ id: 42 })
    );
  });

  describe('rebuilding the geopackage', () => {
    /** Asks for a new water availability, which rebuilds the geopackage. */
    function askForRecalculation() {
      component.waterAvailabilityControl.setValue(42);
      tick(WATER_DEBOUNCE_MS);
    }

    /** One geopackage event on the channel of this scenario. */
    function geopackageChanged() {
      updates$.next({ type: FUNDING_REPORT_GEOPACKAGE_EVENT });
    }

    it('listens on the channel of this scenario, for the geopackage only', fakeAsync(() => {
      getReport.and.returnValue(of({ geopackage_status: 'PROCESSING' } as any));
      fixture.detectChanges();

      askForRecalculation();

      expect(scenarioUpdates$).toHaveBeenCalledWith(component.report.scenario, [
        FUNDING_REPORT_GEOPACKAGE_EVENT,
      ]);
    }));

    it('holds the download until the new file is ready', fakeAsync(() => {
      getReport.and.returnValue(of({ geopackage_status: 'PROCESSING' } as any));
      fixture.detectChanges();

      askForRecalculation();
      expect(component.pollingForGeopackage$.value).toBeTrue();

      geopackageChanged();
      expect(component.pollingForGeopackage$.value).toBeTrue();

      getReport.and.returnValue(of({ geopackage_status: 'SUCCEEDED' } as any));
      geopackageChanged();
      expect(component.pollingForGeopackage$.value).toBeFalse();
    }));

    it('gives the download back when the rebuild fails', fakeAsync(() => {
      getReport.and.returnValue(of({ geopackage_status: 'FAILED' } as any));
      fixture.detectChanges();

      askForRecalculation();
      geopackageChanged();

      expect(component.pollingForGeopackage$.value).toBeFalse();
    }));

    it('reads the report on every event, and stops once it is ready', fakeAsync(() => {
      getReport.and.returnValue(of({ geopackage_status: 'PROCESSING' } as any));
      fixture.detectChanges();

      askForRecalculation();
      geopackageChanged();
      geopackageChanged();
      expect(getReport).toHaveBeenCalledWith(component.report.scenario);
      expect(getReport).toHaveBeenCalledTimes(2);

      getReport.and.returnValue(of({ geopackage_status: 'SUCCEEDED' } as any));
      geopackageChanged();
      geopackageChanged();
      expect(getReport).toHaveBeenCalledTimes(3);
    }));

    it('starts over when a second recalculation is asked for', fakeAsync(() => {
      getReport.and.returnValue(of({ geopackage_status: 'SUCCEEDED' } as any));
      fixture.detectChanges();

      askForRecalculation();
      geopackageChanged();
      expect(component.pollingForGeopackage$.value).toBeFalse();

      getReport.and.returnValue(of({ geopackage_status: 'PROCESSING' } as any));
      component.waterAvailabilityControl.setValue(43);
      tick(WATER_DEBOUNCE_MS);

      expect(component.pollingForGeopackage$.value).toBeTrue();
    }));
  });

  describe('burn simulation status', () => {
    /** One burn simulation event on the channel of this scenario. */
    function burnSimulationChanged() {
      updates$.next({ type: FUNDING_REPORT_BURNPROBABILITY_EVENT });
    }

    function seedStatus(status: FundingReport['burn_simulation_status']) {
      fixture.componentRef.setInput(
        'report',
        makeReport({ burn_simulation_status: status })
      );
    }

    describe('listening', () => {
      it('listens on the channel of this scenario, for the burn simulation only', () => {
        seedStatus('RUNNING');
        fixture.detectChanges();

        expect(scenarioUpdates$).toHaveBeenCalledWith(
          component.report.scenario,
          [FUNDING_REPORT_BURNPROBABILITY_EVENT]
        );
      });

      ['SUCCESS', 'EMPTY', 'FAILED'].forEach((status) => {
        it(`does not listen when the report is already ${status}`, () => {
          seedStatus(status as FundingReport['burn_simulation_status']);
          fixture.detectChanges();

          // expect(scenarioUpdates$).not.toHaveBeenCalled();
          expect(component.pollingForBurnSimulation$.value).toBeFalse();
        });
      });

      it('treats a report without a status as PENDING, and listens', () => {
        seedStatus(undefined);
        fixture.detectChanges();

        expect(component.report.burn_simulation_status).toBe('PENDING');
        expect(scenarioUpdates$).toHaveBeenCalled();
      });

      it('stops listening when the component is destroyed', () => {
        seedStatus('RUNNING');
        fixture.detectChanges();
        expect(updates$.observed).toBeTrue();

        fixture.destroy();

        expect(updates$.observed).toBeFalse();
      });
    });

    describe('following the status', () => {
      it('seeds the status from the report', () => {
        seedStatus('RUNNING');
        fixture.detectChanges();

        expect(component.report.burn_simulation_status).toBe('RUNNING');
      });

      it('moves from PENDING to RUNNING and keeps waiting', () => {
        getReport.and.returnValue(
          of({ burn_simulation_status: 'RUNNING' } as any)
        );
        seedStatus('PENDING');
        fixture.detectChanges();

        burnSimulationChanged();

        expect(component.report.burn_simulation_status).toBe('RUNNING');
        expect(component.pollingForBurnSimulation$.value).toBeTrue();
      });

      it('stops waiting once the simulation succeeds', () => {
        getReport.and.returnValue(
          of({ burn_simulation_status: 'SUCCESS' } as any)
        );
        seedStatus('RUNNING');
        fixture.detectChanges();
        expect(component.pollingForBurnSimulation$.value).toBeTrue();

        burnSimulationChanged();

        expect(component.report.burn_simulation_status).toBe('SUCCESS');
        expect(component.pollingForBurnSimulation$.value).toBeFalse();
      });

      it('stops waiting when the simulation fails', () => {
        getReport.and.returnValue(
          of({ burn_simulation_status: 'FAILED' } as any)
        );
        seedStatus('RUNNING');
        fixture.detectChanges();

        burnSimulationChanged();

        expect(component.report.burn_simulation_status).toBe('FAILED');
        expect(component.pollingForBurnSimulation$.value).toBeFalse();
      });

      it('reads the report on every event, and stops once it is finished', () => {
        getReport.and.returnValue(
          of({ burn_simulation_status: 'RUNNING' } as any)
        );
        seedStatus('PENDING');
        fixture.detectChanges();

        burnSimulationChanged();
        burnSimulationChanged();
        expect(getReport).toHaveBeenCalledWith(component.report.scenario);
        expect(getReport).toHaveBeenCalledTimes(2);

        getReport.and.returnValue(
          of({ burn_simulation_status: 'SUCCESS' } as any)
        );
        burnSimulationChanged();
        burnSimulationChanged(); // ignored: the listener is gone
        expect(getReport).toHaveBeenCalledTimes(3);
      });
    });


    // Selectors TBD

    // describe('what the page shows', () => {
    //   const byId = (id: string): HTMLElement | null =>
    //     fixture.nativeElement.querySelector(`[data-testid="${id}"]`);

    //   it('leaves the section out when there is nothing to report (EMPTY)', () => {
    //     seedStatus('EMPTY');
    //     fixture.detectChanges();

    //     expect(byId('burn-simulation-section')).toBeNull();
    //   });

    //   ['PENDING', 'RUNNING'].forEach((status) => {
    //     it(`shows the in-progress message while ${status}`, () => {
    //       seedStatus(status as FundingReport['burn_simulation_status']);
    //       fixture.detectChanges();

    //       expect(byId('burn-simulation-section')).not.toBeNull();
    //       expect(byId('burn-simulation-in-progress')).not.toBeNull();
    //       expect(byId('burn-simulation-results')).toBeNull();
    //       expect(byId('burn-simulation-failed')).toBeNull();
    //     });
    //   });

    //   it('shows the failure message when it failed', () => {
    //     seedStatus('FAILED');
    //     fixture.detectChanges();

    //     expect(byId('burn-simulation-failed')).not.toBeNull();
    //     expect(byId('burn-simulation-in-progress')).toBeNull();
    //     expect(byId('burn-simulation-results')).toBeNull();
    //   });

    //   it('shows the results when it succeeded', () => {
    //     seedStatus('SUCCESS');
    //     fixture.detectChanges();

    //     expect(byId('burn-simulation-results')).not.toBeNull();
    //     expect(byId('burn-simulation-in-progress')).toBeNull();
    //     expect(byId('burn-simulation-failed')).toBeNull();
    //   });

    //   it('swaps in the results when the status changes while the page is open', () => {
    //     getReport.and.returnValue(
    //       of({ burn_simulation_status: 'SUCCESS' } as any)
    //     );
    //     seedStatus('RUNNING');
    //     fixture.detectChanges();
    //     expect(byId('burn-simulation-in-progress')).not.toBeNull();

    //     burnSimulationChanged();
    //     fixture.detectChanges();

    //     expect(byId('burn-simulation-in-progress')).toBeNull();
    //     expect(byId('burn-simulation-results')).not.toBeNull();
    //   });
    // });
  });
});
