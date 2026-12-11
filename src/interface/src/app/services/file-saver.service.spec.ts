import { TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { FileSaverService } from './file-saver.service';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('FileSaverService', () => {
  let service: FileSaverService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(FileSaverService);
  });

  it('Should call saveAs with the expected params', async () => {
    const mockSaveAs = jasmine.createSpy('saveAs');
    spyOn(service as any, 'loadFileSaver').and.returnValue(
      Promise.resolve(mockSaveAs)
    );

    const blob = new Blob(['contenido'], { type: 'text/plain' });
    const filename = 'archivo.txt';

    await service.saveAs(blob, filename);

    expect(mockSaveAs).toHaveBeenCalledWith(blob, filename);
  });
});
