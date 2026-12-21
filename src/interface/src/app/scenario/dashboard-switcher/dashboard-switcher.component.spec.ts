import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DashboardSwitcherComponent } from './dashboard-switcher.component';
import { ActivatedRoute } from '@angular/router';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('DashboardSwitcherComponent', () => {
  let component: DashboardSwitcherComponent;
  let fixture: ComponentFixture<DashboardSwitcherComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DashboardSwitcherComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: {} } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DashboardSwitcherComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('in progress modal flag', () => {
    afterEach(() => history.replaceState({}, document.title));

    it('reads the flag and clears it from the history state', () => {
      history.replaceState(
        { showInProgressModal: true, foo: 'bar' },
        document.title
      );

      const switcher = TestBed.createComponent(
        DashboardSwitcherComponent
      ).componentInstance;

      expect(switcher.showInProgressModal).toBeTrue();
      expect(history.state).toEqual({ foo: 'bar' });
    });

    it('is off when the flag is not set', () => {
      history.replaceState({ foo: 'bar' }, document.title);

      const switcher = TestBed.createComponent(
        DashboardSwitcherComponent
      ).componentInstance;

      expect(switcher.showInProgressModal).toBeFalse();
      expect(history.state).toEqual({ foo: 'bar' });
    });
  });
});
