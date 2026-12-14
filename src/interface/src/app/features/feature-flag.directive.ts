import {
  Directive,
  Input,
  OnInit,
  TemplateRef,
  ViewContainerRef,
  inject,
} from '@angular/core';

import { FeatureService } from './feature.service';

/** Directive to show or hide a DOM element based on whether a feature flag is enabled. */
@Directive({ selector: '[appFeatureFlag]' })
export class FeatureFlagDirective implements OnInit {
  private featureService = inject(FeatureService);
  private templateRef = inject<TemplateRef<any>>(TemplateRef);
  private viewContainerRef = inject(ViewContainerRef);

  @Input() appFeatureFlag!: string;
  // if provided as true, will hide the content when the flag is true
  @Input() appFeatureFlagHide = false;

  ngOnInit() {
    const isEnabled = this.featureService.isFeatureEnabled(this.appFeatureFlag);
    const shouldShow = this.appFeatureFlagHide ? !isEnabled : isEnabled;
    if (shouldShow) {
      this.viewContainerRef.createEmbeddedView(this.templateRef);
    }
  }
}
