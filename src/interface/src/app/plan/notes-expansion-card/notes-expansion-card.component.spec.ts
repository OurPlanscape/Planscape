import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule } from '@angular/material/dialog';
import { NotesExpansionCardComponent } from './notes-expansion-card.component';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MockProvider } from 'ng-mocks';
import { EMPTY } from 'rxjs';
import { PlanState } from '../plan.state';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('NotesExpansionCardComponent', () => {
  let component: NotesExpansionCardComponent;
  let fixture: ComponentFixture<NotesExpansionCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MatDialogModule, NotesExpansionCardComponent],
      providers: [
        MockProvider(PlanState, { currentPlan$: EMPTY }),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(NotesExpansionCardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
