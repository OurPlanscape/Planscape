import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ToolLinkComponent } from './tool-link.component';

describe('ToolLinkComponent', () => {
  let fixture: ComponentFixture<ToolLinkComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ToolLinkComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ToolLinkComponent);
    fixture.componentInstance.label = 'Climate Foresight';
    fixture.detectChanges();
  });

  it('shows the label', () => {
    expect(fixture.nativeElement.textContent).toContain('Climate Foresight');
  });

  it('emits navigate when clicked', () => {
    const spy = spyOn(fixture.componentInstance.navigate, 'emit');
    fixture.nativeElement.querySelector('button').click();
    expect(spy).toHaveBeenCalled();
  });
});
