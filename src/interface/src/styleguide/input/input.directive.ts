import { Directive, ElementRef, inject } from '@angular/core';

@Directive({
  selector: 'input[sgInput]',
  standalone: true,
})
export class InputDirective {
  private elementRef = inject<ElementRef<HTMLInputElement>>(ElementRef);

  private el: ElementRef<HTMLInputElement>;

  constructor() {
    this.el = this.elementRef;
  }

  focus() {
    this.el.nativeElement.focus();
  }

  get isRequired() {
    return this.el.nativeElement.required;
  }
}
