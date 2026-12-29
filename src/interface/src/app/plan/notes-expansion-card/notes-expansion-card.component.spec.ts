import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { NotesExpansionCardComponent } from './notes-expansion-card.component';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { MockProvider } from 'ng-mocks';
import { BehaviorSubject, EMPTY } from 'rxjs';
import { PlanState } from '../plan.state';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('NotesExpansionCardComponent', () => {
  let component: NotesExpansionCardComponent;
  let fixture: ComponentFixture<NotesExpansionCardComponent>;
  let http: HttpTestingController;
  let currentPlanId$: BehaviorSubject<number | null>;

  const title = () =>
    fixture.nativeElement
      .querySelector('h3')
      .textContent.replace(/\s+/g, ' ')
      .trim();
  const notesRequest = (planId: number) =>
    http.expectOne((req) =>
      req.url.endsWith(`/planning/planning_area/${planId}/note`)
    );

  beforeEach(async () => {
    currentPlanId$ = new BehaviorSubject<number | null>(1);
    await TestBed.configureTestingModule({
      imports: [MatDialogModule, NotesExpansionCardComponent],
      providers: [
        MockProvider(PlanState, { currentPlan$: EMPTY, currentPlanId$ }),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(NotesExpansionCardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('counts the notes without waiting for the plan', () => {
    notesRequest(1).flush([{ id: 10 }]);
    fixture.detectChanges();

    expect(title()).toBe('Notes (1)');
  });

  it('does not show the notes of the previous planning area', () => {
    notesRequest(1).flush([{ id: 10 }]);
    fixture.detectChanges();

    currentPlanId$.next(2);
    fixture.detectChanges();
    expect(title()).toBe('Notes');

    notesRequest(2).flush([{ id: 20 }, { id: 21 }]);
    fixture.detectChanges();
    expect(title()).toBe('Notes (2)');
  });
});
