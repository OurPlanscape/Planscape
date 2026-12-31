import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MapViewerLinkCardComponent } from './map-viewer-link-card.component';

describe('MapViewerLinkCardComponent', () => {
  let component: MapViewerLinkCardComponent;
  let fixture: ComponentFixture<MapViewerLinkCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MapViewerLinkCardComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(MapViewerLinkCardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('emits navigate when clicked', () => {
    const spy = spyOn(component.navigate, 'emit');
    fixture.nativeElement.querySelector('button').click();
    expect(spy).toHaveBeenCalled();
  });
});
