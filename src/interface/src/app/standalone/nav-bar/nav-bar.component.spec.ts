import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { MockProvider } from 'ng-mocks';
import { BehaviorSubject } from 'rxjs';
import { ButtonComponent } from '@styleguide';
import { HomeParametersStorageService } from '@services/local-storage.service';
import { BreadcrumbService } from '@app/breadcrumbs/breadcrumb.service';
import { BreadCrumb } from '@app/breadcrumbs/breadcrumb.types';
import { NavBarComponent } from './nav-bar.component';

describe('NavBarComponent', () => {
  let component: NavBarComponent;
  let fixture: ComponentFixture<NavBarComponent>;
  let breadcrumb$: BehaviorSubject<BreadCrumb | null>;

  async function setUpComponent(
    breadcrumb: BreadCrumb | null = null,
    savedParams: Record<string, string> | null = null
  ) {
    breadcrumb$ = new BehaviorSubject<BreadCrumb | null>(breadcrumb);

    await TestBed.configureTestingModule({
      imports: [NavBarComponent, RouterTestingModule, ButtonComponent],
      providers: [
        MockProvider(BreadcrumbService, { breadcrumb$ }),
        MockProvider(HomeParametersStorageService, {
          getItem: () => savedParams,
        }),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(NavBarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  const heading = () => fixture.debugElement.query(By.css('.nav-heading'));
  const label = () => fixture.debugElement.query(By.css('.current-page'));
  const backButton = () =>
    fixture.debugElement.query(By.directive(ButtonComponent));
  const backUrl = () =>
    fixture.debugElement
      .query(By.directive(RouterLink))
      .injector.get(RouterLink)
      .urlTree?.toString();

  it('should create', async () => {
    await setUpComponent();
    expect(component).toBeTruthy();
  });

  it('shows no heading when there is no breadcrumb', async () => {
    await setUpComponent(null);
    expect(heading()).toBeNull();
  });

  it('shows the label and a back button for the current breadcrumb', async () => {
    await setUpComponent({ label: 'Home', backUrl: '/home' });

    expect(label().nativeElement.textContent.trim()).toBe('Home');
    expect(backUrl()).toBe('/home');
  });

  it('defaults to the back arrow and takes the icon the breadcrumb asks for', async () => {
    await setUpComponent({ label: 'Home', backUrl: '/home' });
    expect(backButton().componentInstance.icon).toBe('arrow_back');

    breadcrumb$.next({ label: 'Scenario', backUrl: '/plan/1', icon: 'close' });
    fixture.detectChanges();
    expect(backButton().componentInstance.icon).toBe('close');
  });

  it('darkens the label only when the breadcrumb asks for it', async () => {
    await setUpComponent({ label: 'Home', backUrl: '/home' });
    expect(label().nativeElement.classList).not.toContain('black-text');

    breadcrumb$.next({ label: 'Home', backUrl: '/home', blackText: true });
    fixture.detectChanges();
    expect(label().nativeElement.classList).toContain('black-text');
  });

  it('follows the breadcrumb as it changes', async () => {
    await setUpComponent({ label: 'Home', backUrl: '/home' });

    breadcrumb$.next({ label: 'Workspace', backUrl: '/workspace/7' });
    fixture.detectChanges();

    expect(label().nativeElement.textContent.trim()).toBe('Workspace');
    expect(backUrl()).toBe('/workspace/7');
  });

  it('carries the saved list filters onto the back link', async () => {
    await setUpComponent({ label: 'Home', backUrl: '/home' }, { page: '3' });
    expect(backUrl()).toBe('/home?page=3');
  });

  it('hides the forsys logo unless asked for', async () => {
    await setUpComponent();
    expect(fixture.debugElement.query(By.css('.forsys-logo'))).toBeNull();

    fixture.componentRef.setInput('showForsysLogo', true);
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.css('.forsys-logo'))).not.toBeNull();
  });
});
