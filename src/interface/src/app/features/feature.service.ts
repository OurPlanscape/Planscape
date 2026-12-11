import { Injectable, inject } from '@angular/core';
import { FEATURES_JSON, FeaturesConfig } from './features-config';

@Injectable({
  providedIn: 'root',
})
export class FeatureService {
  private readonly config = inject<FeaturesConfig>(FEATURES_JSON);

  constructor() {
    const config = this.config;

    this.config = config;
  }

  isFeatureEnabled(featureName: string): boolean {
    return !!this.config[featureName];
  }
}
