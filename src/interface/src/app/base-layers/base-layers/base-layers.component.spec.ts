import { Component } from '@angular/core';
import { AsyncPipe, NgIf } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { MapModuleService } from '@services/map-module.service';
import { MockProvider } from 'ng-mocks';
import { BehaviorSubject } from 'rxjs';
import { ButtonComponent } from '@styleguide';
import { MessageCardComponent } from '@styleguide/message-card/message-card.component';
import { BaseLayersComponent } from './base-layers.component';

@Component({
  selector: 'app-base-layers-panel',
  standalone: true,
  template: '',
})
class BaseLayersPanelStubComponent {}

describe('BaseLayersComponent', () => {
  let loadError$: BehaviorSubject<boolean>;

  function setup() {
    loadError$ = new BehaviorSubject(false);
    TestBed.configureTestingModule({
      imports: [BaseLayersComponent],
      providers: [MockProvider(MapModuleService, { loadError$ })],
    }).overrideComponent(BaseLayersComponent, {
      set: {
        imports: [
          AsyncPipe,
          ButtonComponent,
          MessageCardComponent,
          NgIf,
          BaseLayersPanelStubComponent,
        ],
      },
    });
    const fixture = TestBed.createComponent(BaseLayersComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('shows the panel', () => {
    const fixture = setup();

    expect(
      fixture.debugElement.query(By.css('app-base-layers-panel'))
    ).toBeTruthy();
  });

  describe('when the map module fails to load', () => {
    it('replaces the panel with an error', () => {
      const fixture = setup();
      loadError$.next(true);
      fixture.detectChanges();

      expect(
        fixture.debugElement.query(By.css('app-base-layers-panel'))
      ).toBeNull();
      expect(
        fixture.debugElement.query(By.css('sg-message-card')).nativeElement
          .textContent
      ).toContain("We couldn't load base layers");
    });

    it('retries the load', () => {
      const fixture = setup();
      loadError$.next(true);
      fixture.detectChanges();

      const mapModuleService = TestBed.inject(MapModuleService);
      spyOn(mapModuleService, 'retryLoadMapModule');

      fixture.nativeElement.querySelector('sg-message-card button').click();

      expect(mapModuleService.retryLoadMapModule).toHaveBeenCalled();
    });
  });
});
