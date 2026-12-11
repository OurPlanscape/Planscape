import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { WorkspaceCardComponent } from './workspace-card.component';

describe('WorkspaceCardComponent', () => {
  let component: WorkspaceCardComponent;
  let fixture: ComponentFixture<WorkspaceCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [WorkspaceCardComponent, NoopAnimationsModule, RouterLink],
      providers: [{ provide: ActivatedRoute, useValue: { firstChild: {} } }],
    }).compileComponents();

    fixture = TestBed.createComponent(WorkspaceCardComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('renders name, planning area count and details', () => {
    fixture.componentRef.setInput('name', 'My Workspace');
    fixture.componentRef.setInput('planningAreasCount', 3);
    fixture.componentRef.setInput('creator', 'Larry Larrington');
    fixture.componentRef.setInput('createdAt', '2025-07-11 12:34:00');
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('My Workspace');
    expect(text).toContain('3 Planning Areas');
    expect(text).toContain('Creator: Larry Larrington');
    expect(text).toContain('Created Date: Jul 11, 2025');
  });

  it('singularizes the planning areas label', () => {
    fixture.componentRef.setInput('planningAreasCount', 1);
    expect(component.planningAreasLabel).toBe('Planning Area');

    fixture.componentRef.setInput('planningAreasCount', 0);
    expect(component.planningAreasLabel).toBe('Planning Areas');
  });

  it('falls back when creator and date are missing', () => {
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Creator: N/A');
    expect(text).toContain('Created Date: -');
  });

  it('makes the whole card a link named after the workspace', () => {
    fixture.componentRef.setInput('name', 'My Workspace');
    fixture.componentRef.setInput('link', ['/workspace', 7]);
    fixture.detectChanges();

    const link = fixture.nativeElement.querySelector('a.card-link');
    expect(link.getAttribute('href')).toBe('/workspace/7');
    expect(link.getAttribute('aria-label')).toBe('My Workspace');
  });

  function clickWithSelectionOn(selector: string) {
    const el = fixture.nativeElement.querySelector(selector);
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    el.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true })
    );
    selection.removeAllRanges();
  }

  it('does not navigate when a click ends a text selection', () => {
    const navigate = spyOn(
      TestBed.inject(Router),
      'navigateByUrl'
    ).and.returnValue(Promise.resolve(true));
    fixture.componentRef.setInput('name', 'My Workspace');
    fixture.componentRef.setInput('link', ['/workspace', 7]);
    fixture.detectChanges();

    clickWithSelectionOn('.workspace-name');

    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not navigate when the selection ends on the link itself', () => {
    const navigate = spyOn(
      TestBed.inject(Router),
      'navigateByUrl'
    ).and.returnValue(Promise.resolve(true));
    fixture.componentRef.setInput('name', 'My Workspace');
    fixture.componentRef.setInput('link', ['/workspace', 7]);
    fixture.detectChanges();

    clickWithSelectionOn('.card-link');

    expect(navigate).not.toHaveBeenCalled();
  });

  it('navigates on a plain click', () => {
    const navigate = spyOn(
      TestBed.inject(Router),
      'navigateByUrl'
    ).and.returnValue(Promise.resolve(true));
    fixture.componentRef.setInput('link', ['/workspace', 7]);
    fixture.detectChanges();

    fixture.nativeElement
      .querySelector('.workspace-name')
      .dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true })
      );

    expect(navigate).toHaveBeenCalled();
  });

  it('leaves modified clicks to the browser', () => {
    const navigate = spyOn(
      TestBed.inject(Router),
      'navigateByUrl'
    ).and.returnValue(Promise.resolve(true));
    fixture.componentRef.setInput('link', ['/workspace', 7]);
    fixture.detectChanges();

    // RouterLink leaves a modified click alone, which means the browser would
    // really follow the href and reload the test page. Record its decision,
    // then stop the navigation.
    let leftToTheBrowser = false;
    const stopRealNavigation = (event: Event) => {
      leftToTheBrowser = !event.defaultPrevented;
      event.preventDefault();
    };
    document.addEventListener('click', stopRealNavigation);
    fixture.nativeElement.querySelector('.workspace-name').dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        metaKey: true,
      })
    );
    document.removeEventListener('click', stopRealNavigation);

    expect(navigate).not.toHaveBeenCalled();
    expect(leftToTheBrowser).toBe(true);
  });

  it('does not navigate when the menu button is clicked', () => {
    fixture.componentRef.setInput('userCanRename', true);
    fixture.detectChanges();

    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    fixture.nativeElement
      .querySelector('.more-menu-button')
      .dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });

  it('hides the menu button when the user has no actions', () => {
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.more-menu-button')).toBeNull();
  });

  it('only shows menu actions the user is allowed to perform', () => {
    fixture.componentRef.setInput('userCanShare', true);
    fixture.detectChanges();

    fixture.nativeElement.querySelector('.more-menu-button').click();
    fixture.detectChanges();

    const labels = Array.from(
      document.querySelectorAll('.action-button .mat-mdc-menu-item-text')
    ).map((el) => el.textContent?.trim());
    expect(labels).toEqual(['Share']);
  });

  it('shows rename, share and delete when permitted', () => {
    fixture.componentRef.setInput('userCanRename', true);
    fixture.componentRef.setInput('userCanShare', true);
    fixture.componentRef.setInput('userCanDelete', true);
    fixture.detectChanges();

    fixture.nativeElement.querySelector('.more-menu-button').click();
    fixture.detectChanges();

    const labels = Array.from(
      document.querySelectorAll('.action-button .mat-mdc-menu-item-text')
    ).map((el) => el.textContent?.trim());
    expect(labels).toEqual(['Rename', 'Share', 'Delete']);
  });

  describe('leaving a workspace', () => {
    function openMenu() {
      fixture.detectChanges();
      fixture.nativeElement.querySelector('.more-menu-button').click();
      fixture.detectChanges();
      return Array.from(
        document.querySelectorAll('.action-button .mat-mdc-menu-item-text')
      ).map((el) => el.textContent?.trim());
    }

    // the only thing a viewer can do, so it has to bring the menu with it
    it('is the whole menu for someone who can do nothing else', () => {
      fixture.componentRef.setInput('userCanLeave', true);

      expect(openMenu()).toEqual(['Leave Workspace']);
    });

    it('sits between sharing and deleting', () => {
      fixture.componentRef.setInput('userCanRename', true);
      fixture.componentRef.setInput('userCanShare', true);
      fixture.componentRef.setInput('userCanLeave', true);
      fixture.componentRef.setInput('userCanDelete', true);

      expect(openMenu()).toEqual([
        'Rename',
        'Share',
        'Leave Workspace',
        'Delete',
      ]);
    });

    it('asks the page to handle it', () => {
      fixture.componentRef.setInput('userCanLeave', true);
      let asked = 0;
      component.leave.subscribe(() => asked++);
      openMenu();

      document.querySelector<HTMLElement>('.action-button')!.click();

      expect(asked).toBe(1);
    });

    it('is not offered to the creator', () => {
      fixture.componentRef.setInput('userCanRename', true);
      fixture.componentRef.setInput('userCanShare', true);
      fixture.componentRef.setInput('userCanDelete', true);

      expect(openMenu()).not.toContain('Leave Workspace');
    });
  });
});
