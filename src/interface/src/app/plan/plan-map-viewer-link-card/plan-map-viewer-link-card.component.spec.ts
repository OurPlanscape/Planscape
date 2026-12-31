import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { MockProvider, MockProviders } from 'ng-mocks';
import { of } from 'rxjs';
import { AuthService } from '@services';
import { MapConfigService } from '@maplibre-map/map-config.service';
import { PlanState } from '../plan.state';
import { PlanMapViewerLinkCardComponent } from './plan-map-viewer-link-card.component';

describe('PlanMapViewerLinkCardComponent', () => {
  let fixture: ComponentFixture<PlanMapViewerLinkCardComponent>;
  let router: jasmine.SpyObj<Router>;

  beforeEach(async () => {
    router = jasmine.createSpyObj('Router', ['navigate']);

    await TestBed.configureTestingModule({
      imports: [PlanMapViewerLinkCardComponent],
      providers: [
        MockProviders(MapConfigService, AuthService),
        MockProvider(PlanState, {
          planningAreaGeometry$: of() as any,
          currentPlanSummary$: of(null),
        }),
        MockProvider(ActivatedRoute, {
          snapshot: { data: { planId: 24 }, params: {} } as any,
        }),
        { provide: Router, useValue: router },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PlanMapViewerLinkCardComponent);
    fixture.detectChanges();
  });

  it('navigates to the map viewer when clicked', () => {
    fixture.nativeElement
      .querySelector('app-map-viewer-link-card button')
      .click();
    expect(router.navigate).toHaveBeenCalled();
  });
});
