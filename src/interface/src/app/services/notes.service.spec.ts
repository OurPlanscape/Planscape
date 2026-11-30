import { TestBed } from '@angular/core/testing';
import { PlanningAreaNotesService } from './notes.service';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('PlanningAreaNotesService', () => {
  let service: PlanningAreaNotesService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        PlanningAreaNotesService,
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(PlanningAreaNotesService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
