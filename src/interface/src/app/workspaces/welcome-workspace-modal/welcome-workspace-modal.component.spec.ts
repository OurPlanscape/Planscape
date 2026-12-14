import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { WelcomeWorkspaceModalComponent } from './welcome-workspace-modal.component';
import { overrideFeatureFlags } from '@features/testing';

describe('WelcomeWorkspaceModalComponent', () => {
  let component: WelcomeWorkspaceModalComponent;
  let fixture: ComponentFixture<WelcomeWorkspaceModalComponent>;
  let fakeDialogRef: jasmine.SpyObj<
    MatDialogRef<WelcomeWorkspaceModalComponent>
  >;

  async function setup(...flags: string[]) {
    fakeDialogRef = jasmine.createSpyObj('MatDialogRef', ['close']);

    TestBed.configureTestingModule({
      imports: [WelcomeWorkspaceModalComponent, MatDialogModule],
      providers: [{ provide: MatDialogRef, useValue: fakeDialogRef }],
    });
    overrideFeatureFlags(...flags);
    await TestBed.compileComponents();

    fixture = TestBed.createComponent(WelcomeWorkspaceModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(() => setup());

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('lists what the user can do next', () => {
    const text = fixture.nativeElement.textContent;

    expect(text).toContain('Welcome to Your Workspace');
    expect(text).toContain(
      'Upload or draw a planning area to run scenarios and analyses'
    );
    expect(text).toContain(
      'View, organize, and upload data in the Map Viewer (upload data coming soon!)'
    );
    expect(text).toContain('Invite colleagues with the Share feature');
  });

  it('drops the coming soon note with DATA_UPLOAD', async () => {
    TestBed.resetTestingModule();
    await setup('DATA_UPLOAD');
    const text = fixture.nativeElement.textContent;

    expect(text).toContain('View, organize, and upload data in the Map Viewer');
    expect(text).not.toContain('coming soon');
  });

  it('closes the dialog', () => {
    component.close();

    expect(fakeDialogRef.close).toHaveBeenCalled();
  });
});
