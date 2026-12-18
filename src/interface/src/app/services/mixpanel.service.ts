import { Injectable, NgZone, inject } from '@angular/core';

import { environment } from '@env/environment';
import { User } from '@types';
import { AuthService } from '@services/auth.service';

@Injectable({
  providedIn: 'root',
})
export class MixpanelService {
  private authService = inject(AuthService);
  private zone = inject(NgZone);

  private enabled = false;
  private mixpanel?: typeof import('mixpanel-browser').default;

  /**
   * Initializes Mixpanel and keeps the profile in sync with the logged in user.
   * Safe to call more than once - only the first call runs.
   */
  async init(): Promise<void> {
    if (
      this.enabled ||
      !environment.mixpanel_enabled ||
      !environment.mixpanel_token
    ) {
      return;
    }
    this.enabled = true;

    const mixpanel = (await import('mixpanel-browser')).default;
    this.mixpanel = mixpanel;

    // Must run outside the zone: zone.js patches the listeners and
    // MutationObserver autocapture installs, so in-zone they'd fire change
    // detection on every DOM change - and autocapture mutates the DOM as it
    // walks it, looping until the tab freezes. Tracking still works.
    this.zone.runOutsideAngular(() => {
      // zone.js shares one native listener per target/event/capture and keeps
      // the first registration's options. Session recording adds a passive
      // capture mousemove on document, which would make MapLibre's drag
      // listener passive too (it calls preventDefault). Registering a
      // non-passive one first keeps the shared listener non-passive.
      document.addEventListener('mousemove', () => {}, { capture: true });
      mixpanel.init(environment.mixpanel_token, {
        autocapture: true,
        // Pageviews fire on any URL change, query-string-only ones included, so
        // the planning areas list emits several per search. To count only real
        // route changes: autocapture: { pageview: 'url-with-path' }
        record_sessions_percent: 100,
      });
    });

    this.authService.loggedInUser$.subscribe((user) => {
      // `undefined` means we haven't resolved the session yet, so we don't
      // know if this is an anonymous visitor or a logged out user.
      if (user === undefined) {
        return;
      }
      if (user) {
        this.identify(user);
      } else {
        this.reset();
      }
    });
  }

  /**
   * Ties the current browser session to a user profile. The distinct id must
   * match the backend's (`str(user.pk)` on `planscape/openpanel.py`) so events
   * tracked on both sides land on the same profile.
   */
  identify(user: User): void {
    const mixpanel = this.mixpanel;
    if (!mixpanel || !user.id) {
      return;
    }
    this.zone.runOutsideAngular(() => {
      mixpanel.identify(String(user.id));
      mixpanel.people.set({
        $first_name: user.firstName,
        $last_name: user.lastName,
        $email: user.email,
      });
    });
  }

  reset(): void {
    const mixpanel = this.mixpanel;
    if (!mixpanel) {
      return;
    }
    this.zone.runOutsideAngular(() => mixpanel.reset());
  }

  track(name: string, properties?: Record<string, any>): void {
    const mixpanel = this.mixpanel;
    if (!mixpanel) {
      return;
    }
    this.zone.runOutsideAngular(() => mixpanel.track(name, properties));
  }
}
