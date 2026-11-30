import { ComponentFixture, TestBed } from '@angular/core/testing';
import { StepsActionsComponent } from './steps-actions.component';
import { By } from '@angular/platform-browser';
import { ButtonComponent } from '@styleguide/button/button.component';

describe('StepsActionsComponent', () => {
  let component: StepsActionsComponent;
  let fixture: ComponentFixture<StepsActionsComponent>;
  let compiled: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StepsActionsComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(StepsActionsComponent);
    component = fixture.componentInstance;
    compiled = fixture.nativeElement;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('rendering', () => {
    it('should display step count', () => {
      fixture.componentRef.setInput('currentStep', 0);
      fixture.componentRef.setInput('totalSteps', 4);
      fixture.componentRef.setInput('showStepCount', true);
      fixture.detectChanges();

      const stepCount = compiled.querySelector('.step-count');
      expect(stepCount?.textContent?.trim()).toBe('Step 1 of 4');
    });

    it('should hide step count when showStepCount is false', () => {
      fixture.componentRef.setInput('showStepCount', false);
      fixture.detectChanges();

      const stepCount = compiled.querySelector('.step-count');
      expect(stepCount).toBeFalsy();
    });

    it('should display back button when showBack is true', () => {
      fixture.componentRef.setInput('showBack', true);
      fixture.detectChanges();

      const backButton = compiled.querySelector('button:nth-of-type(1)');
      expect(backButton?.textContent?.trim()).toBe('Back');
    });

    it('should hide back button when showBack is false', () => {
      fixture.componentRef.setInput('showBack', false);
      fixture.detectChanges();

      const buttons = compiled.querySelectorAll('button');
      expect(buttons.length).toBe(1); // Only continue button
    });

    it('should display continue button when showContinue is true', () => {
      fixture.componentRef.setInput('showContinue', true);
      fixture.componentRef.setInput('isLastStep', false);
      fixture.detectChanges();

      const continueButton = compiled.querySelector(
        'button[variant="primary"]'
      );
      expect(continueButton?.textContent?.trim()).toBe('Save & Continue');
    });

    it('should hide continue button when showContinue is false', () => {
      fixture.componentRef.setInput('showBack', false);
      fixture.componentRef.setInput('showContinue', false);
      fixture.detectChanges();

      const buttons = compiled.querySelectorAll('button');
      expect(buttons.length).toBe(0);
    });

    it('should display finish label on last step', () => {
      fixture.componentRef.setInput('isLastStep', true);
      fixture.componentRef.setInput('showContinue', true);
      fixture.detectChanges();

      const continueButton = compiled.querySelector(
        'button[variant="primary"]'
      );
      expect(continueButton?.textContent?.trim()).toBe('Finish');
    });

    it('should use custom labels when provided', () => {
      fixture.componentRef.setInput('showBack', true);
      fixture.componentRef.setInput('showContinue', true);
      fixture.componentRef.setInput('backLabel', 'Previous');
      fixture.componentRef.setInput('continueLabel', 'Next Step');
      fixture.componentRef.setInput('finishLabel', 'Complete');
      fixture.componentRef.setInput('isLastStep', false);
      fixture.detectChanges();

      const backButton = compiled.querySelector('button:nth-of-type(1)');
      const continueButton = compiled.querySelector(
        'button[variant="primary"]'
      );

      expect(backButton?.textContent?.trim()).toBe('Previous');
      expect(continueButton?.textContent?.trim()).toBe('Next Step');
    });

    it('should use custom finish label on last step', () => {
      fixture.componentRef.setInput('showContinue', true);
      fixture.componentRef.setInput('finishLabel', 'Submit');
      fixture.componentRef.setInput('isLastStep', true);
      fixture.detectChanges();

      const continueButton = compiled.querySelector(
        'button[variant="primary"]'
      );
      expect(continueButton?.textContent?.trim()).toBe('Submit');
    });
  });

  describe('button states', () => {
    beforeEach(() => {
      fixture.componentRef.setInput('showBack', true);
      fixture.componentRef.setInput('showContinue', true);
      fixture.detectChanges();
    });

    it('should disable back button when canGoBack is false', () => {
      fixture.componentRef.setInput('canGoBack', false);
      fixture.detectChanges();

      const backButton = compiled.querySelector(
        'button:nth-of-type(1)'
      ) as HTMLButtonElement;
      expect(backButton.disabled).toBeTrue();
    });

    it('should enable back button when canGoBack is true', () => {
      fixture.componentRef.setInput('canGoBack', true);
      fixture.detectChanges();

      const backButton = compiled.querySelector(
        'button:nth-of-type(1)'
      ) as HTMLButtonElement;
      expect(backButton.disabled).toBeFalse();
    });

    it('should disable continue button when canGoNext is false', () => {
      fixture.componentRef.setInput('canGoNext', false);
      fixture.detectChanges();

      const continueButton = compiled.querySelector(
        'button[variant="primary"]'
      ) as HTMLButtonElement;
      expect(continueButton.disabled).toBeTrue();
    });

    it('should enable continue button when canGoNext is true', () => {
      fixture.componentRef.setInput('canGoNext', true);
      fixture.detectChanges();

      const continueButton = compiled.querySelector(
        'button[variant="primary"]'
      ) as HTMLButtonElement;
      expect(continueButton.disabled).toBeFalse();
    });

    it('should disable both buttons when loading', () => {
      fixture.componentRef.setInput('canGoBack', true);
      fixture.componentRef.setInput('canGoNext', true);
      fixture.componentRef.setInput('loading', true);
      fixture.detectChanges();

      const backButton = compiled.querySelector(
        'button:nth-of-type(1)'
      ) as HTMLButtonElement;
      const continueButton = compiled.querySelector(
        'button[variant="primary"]'
      ) as HTMLButtonElement;

      expect(backButton.disabled).toBeTrue();
      expect(continueButton.disabled).toBeTrue();
    });

    it('should show loading state on continue button', () => {
      fixture.componentRef.setInput('loading', true);
      fixture.detectChanges();

      const continueButton = fixture.debugElement
        .queryAll(By.directive(ButtonComponent))
        .find((b) => b.componentInstance.variant === 'primary');
      expect(continueButton?.componentInstance.loading).toBe(true);
    });
  });

  describe('interactions', () => {
    beforeEach(() => {
      fixture.componentRef.setInput('showBack', true);
      fixture.componentRef.setInput('showContinue', true);
      fixture.componentRef.setInput('canGoBack', true);
      fixture.componentRef.setInput('canGoNext', true);
      fixture.detectChanges();
    });

    it('should emit back event when back button is clicked', () => {
      spyOn(component.back, 'emit');

      const backButton = compiled.querySelector(
        'button:nth-of-type(1)'
      ) as HTMLElement;
      backButton.click();

      expect(component.back.emit).toHaveBeenCalledWith();
    });

    it('should emit next event when continue button is clicked', () => {
      spyOn(component.next, 'emit');

      const continueButton = compiled.querySelector(
        'button[variant="primary"]'
      ) as HTMLElement;
      continueButton.click();

      expect(component.next.emit).toHaveBeenCalledWith();
    });

    it('should not emit back event when canGoBack is false', () => {
      fixture.componentRef.setInput('canGoBack', false);
      spyOn(component.back, 'emit');

      component.onBack();

      expect(component.back.emit).not.toHaveBeenCalled();
    });

    it('should not emit next event when canGoNext is false', () => {
      fixture.componentRef.setInput('canGoNext', false);
      spyOn(component.next, 'emit');

      component.onNext();

      expect(component.next.emit).not.toHaveBeenCalled();
    });

    it('should not emit back event when loading', () => {
      fixture.componentRef.setInput('loading', true);
      spyOn(component.back, 'emit');

      component.onBack();

      expect(component.back.emit).not.toHaveBeenCalled();
    });

    it('should not emit next event when loading', () => {
      fixture.componentRef.setInput('loading', true);
      spyOn(component.next, 'emit');

      component.onNext();

      expect(component.next.emit).not.toHaveBeenCalled();
    });
  });

  describe('step count display', () => {
    beforeEach(() => {
      fixture.componentRef.setInput('showStepCount', true);
    });

    it('should show "Step 1 of 3" for first step', () => {
      fixture.componentRef.setInput('currentStep', 0);
      fixture.componentRef.setInput('totalSteps', 3);
      fixture.detectChanges();

      const stepCount = compiled.querySelector('.step-count');
      expect(stepCount?.textContent?.trim()).toBe('Step 1 of 3');
    });

    it('should show "Step 3 of 5" for middle step', () => {
      fixture.componentRef.setInput('currentStep', 2);
      fixture.componentRef.setInput('totalSteps', 5);
      fixture.detectChanges();

      const stepCount = compiled.querySelector('.step-count');
      expect(stepCount?.textContent?.trim()).toBe('Step 3 of 5');
    });

    it('should show "Step 4 of 4" for last step', () => {
      fixture.componentRef.setInput('currentStep', 3);
      fixture.componentRef.setInput('totalSteps', 4);
      fixture.detectChanges();

      const stepCount = compiled.querySelector('.step-count');
      expect(stepCount?.textContent?.trim()).toBe('Step 4 of 4');
    });
  });

  describe('layout', () => {
    it('should have actions container', () => {
      fixture.detectChanges();

      const actions = compiled.querySelector('.actions');
      expect(actions).toBeTruthy();
    });
  });

  describe('edge cases', () => {
    it('should handle zero total steps', () => {
      fixture.componentRef.setInput('currentStep', 0);
      fixture.componentRef.setInput('totalSteps', 0);
      fixture.componentRef.setInput('showStepCount', true);
      fixture.detectChanges();

      const stepCount = compiled.querySelector('.step-count');
      expect(stepCount?.textContent?.trim()).toBe('Step 1 of 0');
    });

    it('should handle negative step values gracefully', () => {
      fixture.componentRef.setInput('currentStep', -1);
      fixture.componentRef.setInput('totalSteps', 3);
      fixture.componentRef.setInput('showStepCount', true);
      fixture.detectChanges();

      const stepCount = compiled.querySelector('.step-count');
      expect(stepCount?.textContent?.trim()).toBe('Step 0 of 3');
    });
  });
});
