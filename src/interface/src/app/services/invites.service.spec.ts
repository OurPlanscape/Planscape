import { TestBed } from '@angular/core/testing';
import { InvitesService } from './invites.service';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('InvitesService', () => {
  let service: InvitesService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(InvitesService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
