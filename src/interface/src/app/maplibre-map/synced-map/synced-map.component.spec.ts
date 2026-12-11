import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SyncedMapComponent } from './synced-map.component';
import { MockProvider, MockProviders } from 'ng-mocks';
import { MultiMapConfigState } from '../multi-map-config.state';
import { MapConfigState, MapInteractionMode } from '../map-config.state';
import { AuthService, DataLayersService } from '@services';
import { WorkspacesService } from '@services/workspaces.service';
import { WorkspaceState } from '@app/workspaces/workspace.state';
import { DrawService } from '../draw.service';
import { BehaviorSubject, EMPTY, firstValueFrom, of } from 'rxjs';
import { PlanState } from '@plan/plan.state';
import { DataLayersStateService } from '@data-layers/data-layers.state.service';
import { MapModuleService } from '@services/map-module.service';
import { FeaturesModule } from '@features/features.module';
import { MOCK_GEOMETRY, MOCK_PLAN, MOCK_SCENARIO } from '@services/mocks';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { ActivatedRoute } from '@angular/router';
import { ScenarioState } from '@app/scenario/scenario.state';

describe('SyncedMapComponent', () => {
  let component: SyncedMapComponent;
  let fixture: ComponentFixture<SyncedMapComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SyncedMapComponent, FeaturesModule, MatSnackBarModule],
      providers: [
        MockProvider(DataLayersService),
        MockProvider(WorkspacesService),
        MockProvider(WorkspaceState, {
          currentWorkspaceIdValue: null,
          currentWorkspaceId$: of(null),
          currentWorkspace$: EMPTY,
        }),
        MockProviders(MultiMapConfigState, AuthService, DrawService),
        // alias the abstract token
        { provide: MapConfigState, useExisting: MultiMapConfigState },
        MockProvider(MultiMapConfigState, {
          selectedMapId$: new BehaviorSubject(3),
        }),
        MockProvider(MapConfigState, {
          mapInteractionMode$: new BehaviorSubject<MapInteractionMode>('view'),
          baseMapUrl$: of(''),
        }),
        MockProvider(PlanState, {
          currentPlanId$: of(null),
        }),
        MockProvider(DataLayersStateService),
        MockProvider(MapModuleService, {
          datasets$: of({
            main_datasets: [],
            base_datasets: [],
            categories: [],
          }),
        }),
        MockProvider(PlanState, {
          currentPlan$: of(MOCK_PLAN),
          currentPlanId$: of(123),
          planningAreaGeometry$: of(MOCK_GEOMETRY),
        }),
        MockProvider(ActivatedRoute, {
          snapshot: { data: { planId: 24 } } as any,
        }),
        MockProvider(ScenarioState, {
          currentScenario$: new BehaviorSubject(MOCK_SCENARIO),
        }),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SyncedMapComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('mapLoaded', () => {
    it('enables polygon drawing when already in draw mode', () => {
      const mapInteractionMode$ = TestBed.inject(MapConfigState)
        .mapInteractionMode$ as BehaviorSubject<MapInteractionMode>;
      mapInteractionMode$.next('draw');
      const enableSpy = spyOn(component, 'enablePolygonDrawingMode');

      component.mapLoaded({} as any);

      expect(enableSpy).toHaveBeenCalled();
    });

    it('does not enable polygon drawing in view mode', () => {
      const enableSpy = spyOn(component, 'enablePolygonDrawingMode');

      component.mapLoaded({} as any);

      expect(enableSpy).not.toHaveBeenCalled();
    });
  });

  it('should have isSelected$ as TRUE if map is selected', async () => {
    fixture.componentRef.setInput('mapNumber', 3);
    fixture.detectChanges();
    const isSelected = await firstValueFrom(component.isSelected$);
    expect(isSelected).toBeTrue();
  });

  it('should have isSelected$ as FALSE if map is NOT selected', async () => {
    fixture.componentRef.setInput('mapNumber', 1);
    fixture.detectChanges();
    const isSelected = await firstValueFrom(component.isSelected$);
    expect(isSelected).toBeFalse();
  });
});
