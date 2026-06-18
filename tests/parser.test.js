import { describe, it } from 'node:test';
import assert from 'node:assert';
import { parseRoutingFile } from '../src/parser.js';

describe('parseRoutingFile', () => {
  it('parses a simple route with component', () => {
    const result = parseRoutingFile(`
      const routes: Routes = [
        { path: 'home', component: HomeComponent }
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result.length, 1);
    assert.strictEqual(result[0].path, 'home');
    assert.strictEqual(result[0].component, 'HomeComponent');
  });

  it('parses root empty path', () => {
    const result = parseRoutingFile(`
      const appRoutes: Routes = [
        { path: '', component: AppComponent }
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result[0].path, '');
    assert.strictEqual(result[0].component, 'AppComponent');
  });

  it('parses nested children', () => {
    const result = parseRoutingFile(`
      const routes: Routes = [
        {
          path: 'admin',
          component: AdminComponent,
          children: [
            { path: 'users', component: UsersComponent },
            { path: 'roles', component: RolesComponent },
          ]
        }
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result[0].path, 'admin');
    assert.ok(result[0].children);
    assert.strictEqual(result[0].children.length, 2);
    assert.strictEqual(result[0].children[0].path, 'users');
    assert.strictEqual(result[0].children[1].path, 'roles');
  });

  it('parses loadChildren lazy routes', () => {
    const result = parseRoutingFile(`
      const routes: Routes = [
        {
          path: 'analytics',
          loadChildren: () => import('./analytics/analytics.module').then(m => m.AnalyticsModule)
        }
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result[0].path, 'analytics');
    assert.ok(result[0].loadChildren);
    assert.ok(result[0].loadChildren.includes('analytics.module'));
  });

  it('parses redirectTo routes', () => {
    const result = parseRoutingFile(`
      const routes: Routes = [
        { path: '', redirectTo: '/dashboard', pathMatch: 'full' }
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result[0].path, '');
    assert.strictEqual(result[0].redirectTo, '/dashboard');
  });

  it('strips single-line and multi-line comments', () => {
    const result = parseRoutingFile(`
      // This is a comment
      const routes: Routes = [
        /* another comment */
        { path: 'home', component: HomeComponent }
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result[0].path, 'home');
  });

  it('handles string values with quotes inside path', () => {
    const result = parseRoutingFile(`
      const routes: Routes = [
        { path: 'user/:id', component: UserComponent }
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result[0].path, 'user/:id');
  });

  it('returns null for non-routing files', () => {
    const result = parseRoutingFile(`
      export class MyService { }
    `);
    assert.strictEqual(result, null);
  });

  it('parses complex nested structure with data and resolve', () => {
    const result = parseRoutingFile(`
      const routes: Routes = [
        {
          path: 'dashboard',
          component: DashboardComponent,
          data: { breadcrumbs: ['Home', 'Dashboard'] },
          resolve: { data: DashboardResolver },
          children: [
            { path: '', component: OverviewComponent },
            { path: 'details/:id', component: DetailsComponent },
          ]
        }
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result[0].path, 'dashboard');
    assert.ok(result[0].children);
    assert.strictEqual(result[0].children.length, 2);
    assert.strictEqual(result[0].children[0].path, '');
    assert.strictEqual(result[0].children[1].path, 'details/:id');
  });

  it('handles multiple top-level routes', () => {
    const result = parseRoutingFile(`
      const routes: Routes = [
        { path: '', redirectTo: 'login', pathMatch: 'full' },
        { path: 'login', component: LoginComponent },
        { path: 'admin', loadChildren: () => import('./admin/admin.module').then(m => m.AdminModule) },
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result.length, 3);
  });

  it('parses pathMatch and outlet', () => {
    const result = parseRoutingFile(`
      const routes: Routes = [
        { path: '', component: HomeComponent, pathMatch: 'full' },
        { path: 'popup', component: PopupComponent, outlet: 'side' },
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result[0].path, '');
    assert.strictEqual(result[0].pathMatch, 'full');
    assert.strictEqual(result[1].path, 'popup');
    assert.strictEqual(result[1].outlet, 'side');
  });

  it('parses loadComponent standalone routes', () => {
    const result = parseRoutingFile(`
      const routes: Routes = [
        { path: 'report', loadComponent: () => import('./report/report.component').then(m => m.ReportComponent) },
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result[0].path, 'report');
    assert.strictEqual(result[0].loadComponent, './report/report.component');
  });

  it('does not leak loadChildren from children into parent', () => {
    const result = parseRoutingFile(`
      const routes: Routes = [
        {
          path: '',
          component: ShellComponent,
          children: [
            { path: 'home', loadChildren: () => import('./home/home.module').then(m => m.HomeModule) },
          ]
        }
      ];
    `);
    assert.ok(result);
    assert.strictEqual(result[0].path, '');
    assert.strictEqual(result[0].loadChildren, null);
    assert.strictEqual(result[0].component, 'ShellComponent');
    assert.ok(result[0].children);
    assert.strictEqual(result[0].children[0].loadChildren, './home/home.module');
  });
});
