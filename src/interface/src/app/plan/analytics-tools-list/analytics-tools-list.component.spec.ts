import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { MockProvider } from 'ng-mocks';
import { BreadcrumbService } from '@services/breadcrumb.service';
import { AnalyticsToolsListComponent } from './analytics-tools-list.component';

describe('AnalyticsToolsListComponent', () => {
  let fixture: ComponentFixture<AnalyticsToolsListComponent>;
  let router: jasmine.SpyObj<Router>;

  beforeEach(async () => {
    router = jasmine.createSpyObj('Router', ['navigate']);

    await TestBed.configureTestingModule({
      imports: [AnalyticsToolsListComponent],
      providers: [
        { provide: Router, useValue: router },
        MockProvider(ActivatedRoute, {
          snapshot: { data: { planId: 12 }, params: {} } as any,
        }),
        MockProvider(BreadcrumbService),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AnalyticsToolsListComponent);
  });

  it('renders nothing without the climate foresight capability', () => {
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.analytics-tools')).toBeNull();
  });

  it('navigates to climate foresight when the tool is clicked', () => {
    fixture.componentInstance.planningAreaCapabilities = ['CLIMATE_FORESIGHT'];
    fixture.detectChanges();

    fixture.nativeElement.querySelector('app-tool-link button').click();

    expect(router.navigate).toHaveBeenCalled();
    const [commands] = router.navigate.calls.mostRecent().args;
    expect(commands[commands.length - 1]).toBe('climate-foresight');
  });

  it('does not show a coming soon tile', () => {
    fixture.componentInstance.planningAreaCapabilities = ['CLIMATE_FORESIGHT'];
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Coming Soon');
  });
});
