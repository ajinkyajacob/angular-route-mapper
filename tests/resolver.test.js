import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';
import { analyze } from '../src/resolver.js';

function createFixture(name) {
  const dir = mkdtempSync(join(tmpdir(), `route-mapper-${name}-`));
  mkdirSync(join(dir, 'src', 'app'), { recursive: true });
  return dir;
}

function write(dir, path, content) {
  const full = join(dir, 'src', 'app', path);
  mkdirSync(full.substring(0, full.lastIndexOf('/')), { recursive: true });
  writeFileSync(full, content);
}

describe('analyze', () => {
  it('maps a simple top-level route with component', () => {
    const dir = createFixture('simple');

    // App module + routing
    write(dir, 'app.module.ts', `
      import { NgModule } from '@angular/core';
      @NgModule({ declarations: [AppComponent, HomeComponent] })
      export class AppModule {}
    `);
    write(dir, 'app.component.ts', `export class AppComponent {}`);
    write(dir, 'app-routing.module.ts', `
      import { Routes } from '@angular/router';
      const routes: Routes = [
        { path: 'home', component: HomeComponent }
      ];
    `);
    write(dir, 'home/home.component.ts', `export class HomeComponent {}`);

    const result = analyze(dir);
    const entry = Object.values(result).find(r => r.componentName === 'HomeComponent');
    assert.ok(entry, 'HomeComponent should be found');
    assert.strictEqual(entry.route, '/home');

    rmSync(dir, { recursive: true });
  });

  it('handles root path correctly', () => {
    const dir = createFixture('root');

    write(dir, 'app.module.ts', `
      import { NgModule } from '@angular/core';
      @NgModule({ declarations: [AppComponent] })
      export class AppModule {}
    `);
    write(dir, 'app.component.ts', `export class AppComponent {}`);
    write(dir, 'app-routing.module.ts', `
      import { Routes } from '@angular/router';
      const routes: Routes = [
        { path: '', component: AppComponent }
      ];
    `);

    const result = analyze(dir);
    assert.ok(Object.keys(result).length > 0);

    rmSync(dir, { recursive: true });
  });

  it('resolves lazy-loaded child module routes', () => {
    const dir = createFixture('lazy');

    // App module
    write(dir, 'app.module.ts', `
      import { NgModule } from '@angular/core';
      @NgModule({ declarations: [AppComponent] })
      export class AppModule {}
    `);
    write(dir, 'app.component.ts', `export class AppComponent {}`);
    write(dir, 'app-routing.module.ts', `
      import { Routes } from '@angular/router';
      import { AppComponent } from './app.component';
      const routes: Routes = [
        { path: 'admin', loadChildren: () => import('./admin/admin.module').then(m => m.AdminModule) }
      ];
    `);

    // Admin module with routing
    write(dir, 'admin/admin.module.ts', `
      import { NgModule } from '@angular/core';
      @NgModule({
        declarations: [AdminDashboardComponent, AdminUsersComponent],
      })
      export class AdminModule {}
    `);
    write(dir, 'admin/admin.component.ts', `export class AdminDashboardComponent {}`);
    write(dir, 'admin/admin-users.component.ts', `export class AdminUsersComponent {}`);
    write(dir, 'admin/admin-routing.module.ts', `
      import { Routes } from '@angular/router';
      const routes: Routes = [
        { path: '', component: AdminDashboardComponent },
        { path: 'users', component: AdminUsersComponent },
      ];
    `);

    const result = analyze(dir);
    const dash = Object.values(result).find(r => r.componentName === 'AdminDashboardComponent');
    const users = Object.values(result).find(r => r.componentName === 'AdminUsersComponent');

    assert.ok(dash, 'AdminDashboardComponent should be found');
    assert.strictEqual(dash.route, '/admin');

    assert.ok(users, 'AdminUsersComponent should be found');
    assert.strictEqual(users.route, '/admin/users');

    rmSync(dir, { recursive: true });
  });

  it('returns empty object for project with no routes', () => {
    const dir = createFixture('noroutes');
    write(dir, 'app.module.ts', `export class AppModule {}`);
    write(dir, 'app.component.ts', `export class AppComponent {}`);

    const result = analyze(dir);
    assert.deepStrictEqual(result, {});

    rmSync(dir, { recursive: true });
  });
});
