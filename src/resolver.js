import { readFileSync, existsSync, readdirSync } from 'fs';
import { dirname, basename, join, relative, resolve } from 'path';
import { findRoutingFiles, findModuleFiles, readFileSafe } from './scanner.js';
import { parseRoutingFile } from './parser.js';

// ── Component File Resolution ──────────────────────────────────────

function normalizePath(p) {
  if (!p) return '';
  if (p === '/') return '/';
  return p.replace(/\/+$/, '') || '/';
}

const declCache = new Map();

function buildDeclarations(projectDir) {
  if (declCache.has(projectDir)) return declCache.get(projectDir);
  const modules = findModuleFiles(projectDir);
  const map = new Map();
  for (const mf of modules) {
    const content = readFileSync(mf, 'utf-8');
    const m = content.match(/\bdeclarations\s*:\s*\[([^\]]*)\]/);
    if (m) {
      const names = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
      for (const name of names) if (!map.has(name)) map.set(name, mf);
    }
  }
  declCache.set(projectDir, map);
  return map;
}

function findComponentFile(componentName, projectDir) {
  const declarations = buildDeclarations(projectDir);
  const modFile = declarations.get(componentName);
  if (!modFile) return null;

  const modDir = dirname(modFile);
  const dashName = componentName
    .replace(/Component$/, '')
    .replace(/([a-z])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase();

  const candidates = [
    join(modDir, `${dashName}.component.ts`),
    join(modDir, `${dashName}.ts`),
    join(modDir, 'components', `${dashName}.component.ts`),
  ];
  for (const c of candidates) if (existsSync(c)) return c;

  try {
    const dirs = [modDir];
    const scanned = new Set();
    while (dirs.length > 0) {
      const d = dirs.pop();
      if (scanned.has(d)) continue;
      scanned.add(d);
      const entries = readdirSync(d, { withFileTypes: true });
      for (const e of entries) {
        const fp = join(d, e.name);
        if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') dirs.push(fp);
        else if (e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts')) {
          if (readFileSync(fp, 'utf-8').includes(`class ${componentName}`)) return fp;
        }
      }
    }
  } catch {}
  return null;
}

// ── Module & Routing Helpers ───────────────────────────────────────

function findRoutingForModule(modFilePath) {
  const dir = dirname(modFilePath);
  const base = basename(modFilePath).replace('.module.ts', '');
  const candidates = [
    join(dir, `${base}-routing.module.ts`),
    join(dir, `${base}.routing.ts`),
    join(dir, 'routing.ts'),
    join(dir, 'routing.module.ts'),
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  try {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const e of entries) {
      if (e.name.endsWith('-routing.module.ts') || e.name.endsWith('.routing.ts')) return join(dir, e.name);
    }
  } catch {}
  return null;
}

function findModuleForRoutingFile(routingFile, allModules) {
  // Pattern 1: same dir, module name derived from routing name
  const base = basename(routingFile)
    .replace('-routing.module.ts', '.module.ts')
    .replace('.routing.ts', '.module.ts');
  const dir = dirname(routingFile);
  const candidate = join(dir, base);
  if (existsSync(candidate)) return candidate;

  // Pattern 2: module file in same dir with different name
  for (const mf of allModules) {
    if (dirname(mf) === dir) return mf;
  }

  // Pattern 3: module in parent dir
  for (const mf of allModules) {
    if (dirname(dirname(mf)) === dir) return mf;
  }

  return null;
}

// ── Build loadChildren index ───────────────────────────────────────

function buildLoadChildrenIndex(routingFiles) {
  const index = []; // { moduleName, importPath, routePath, routingFile }

  for (const rf of routingFiles) {
    const routes = parseRoutingFile(rf.content);
    if (!routes) continue;

    function scan(r, parentPrefix) {
      const routePath = parentPrefix ? parentPrefix + '/' + r.path : r.path;
      if (r.loadChildren) {
        const parts = r.loadChildren.split('/');
        const last = parts[parts.length - 1].replace(/['"]/g, '');
        index.push({
          moduleName: last.replace('.module', ''),
          importPath: r.loadChildren,
          routePath,
          routingFile: rf.filePath,
        });
      }
      if (r.children) r.children.forEach(c => scan(c, routePath));
    }
    routes.forEach(r => scan(r, ''));
  }

  return index;
}

// ── Main Analysis ──────────────────────────────────────────────────

export function analyze(projectDir) {
  const declarations = buildDeclarations(projectDir);
  const routeFiles = findRoutingFiles(projectDir);
  const allModules = findModuleFiles(projectDir);

  // Map each routing file to its owning module
  const routingToModule = new Map();
  for (const rf of routeFiles) {
    const mod = findModuleForRoutingFile(rf.filePath, allModules);
    if (mod) routingToModule.set(rf.filePath, mod);
  }

  // Map module file to its owning routing file
  const moduleToRouting = new Map();
  for (const [rf, mod] of routingToModule) {
    moduleToRouting.set(mod, rf);
  }

  // Root modules
  const rootModules = allModules.filter(m =>
    basename(m).startsWith('app.module') || basename(m).startsWith('deferred.module')
  );

  // Build the loadChildren index
  const loadChildrenIndex = buildLoadChildrenIndex(routeFiles);

  // Module mount path cache
  const mountCache = new Map();
  for (const rm of rootModules) mountCache.set(rm, '');

  function findMountPath(modFile, visited = new Set()) {
    if (mountCache.has(modFile)) return mountCache.get(modFile);
    if (visited.has(modFile)) return null;
    visited.add(modFile);

    const modName = basename(modFile).replace('.module.ts', '');

    // Search loadChildren index for this module
    for (const entry of loadChildrenIndex) {
      if (entry.moduleName === modName || entry.importPath.includes(modName) || entry.importPath.includes(modFile)) {
        // Found the entry that lazy-loads this module
        const parentRoutingFile = entry.routingFile;
        const parentModFile = routingToModule.get(parentRoutingFile);

        if (parentModFile) {
          const parentPath = findMountPath(parentModFile, visited);
          if (parentPath !== null) {
            const fullPath = normalizePath(parentPath ? parentPath + '/' + entry.routePath : entry.routePath);
            mountCache.set(modFile, fullPath);
            return fullPath;
          }
        }
      }
    }

    // Fallback: check if any routing file directly references this module
    for (const rf of routeFiles) {
      if (visited.has(rf.filePath)) continue;
      const content = readFileSafe(rf.filePath);
      if (!content) continue;
      const searchNames = [modName, basename(modFile)];
      for (const name of searchNames) {
        const re = new RegExp(`import\\(\\s*["'][^"']*${escapeRegex(name)}[^"']*["']\\s*\\)`);
        if (re.test(content)) {
          const routes = parseRoutingFile(content);
          if (routes) {
            for (const r of routes) {
              if (r.loadChildren && (r.loadChildren.includes(name) || r.loadChildren.includes(modFile))) {
                const ownerModFile = routingToModule.get(rf.filePath);
                if (ownerModFile) {
                  const parentPath = findMountPath(ownerModFile, visited);
                  if (parentPath !== null) {
                    const fullPath = normalizePath(parentPath ? parentPath + '/' + r.path : r.path);
                    mountCache.set(modFile, fullPath);
                    return fullPath;
                  }
                }
              }
              if (r.children) {
                for (const child of r.children) {
                  if (child.loadChildren && (child.loadChildren.includes(name) || child.loadChildren.includes(modFile))) {
                    const ownerModFile = routingToModule.get(rf.filePath);
                    if (ownerModFile) {
                      const parentPath = findMountPath(ownerModFile, visited);
                      if (parentPath !== null) {
                        const fullPath = normalizePath(parentPath ? parentPath + '/' + r.path + '/' + child.path : r.path + '/' + child.path);
                        mountCache.set(modFile, fullPath);
                        return fullPath;
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    mountCache.set(modFile, '');
    return '';
  }

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // Compute mount paths for all modules
  for (const [, modFile] of routingToModule) {
    if (!mountCache.has(modFile)) findMountPath(modFile);
  }

  // Extract all route entries with full paths
  const result = {};

  function extractRouteEntries(routes, parentPath, routingFile, modFile) {
    if (!routes) return;
    for (const route of routes) {
      const outlet = route.outlet || 'primary';
      let fullPath;
      if (outlet !== 'primary') {
        fullPath = parentPath ? parentPath + '/(' + outlet + ':' + route.path + ')' : '/(' + outlet + ':' + route.path + ')';
      } else {
        fullPath = normalizePath(parentPath ? parentPath + '/' + route.path : route.path);
      }
      if (route.component || route.loadComponent) {
        const componentName = route.component;
        let compFile = null;
        if (componentName) {
          compFile = findComponentFile(componentName, projectDir);
        }
        if (!compFile && route.loadComponent) {
          const tryPath = relative(projectDir, route.loadComponent);
          if (existsSync(resolve(projectDir, tryPath))) compFile = tryPath;
          if (!compFile && existsSync(resolve(projectDir, tryPath + '.ts'))) compFile = tryPath + '.ts';
        }
        if (compFile) {
          const relPath = relative(projectDir, compFile);
          const baseRoute = fullPath.startsWith('/') ? fullPath : '/' + fullPath;
          if (!result[relPath]) {
            result[relPath] = {
              route: baseRoute,
              componentName: componentName || basename(route.loadComponent).replace(/\.\w+$/, '') + 'Component',
              routingFile: relative(projectDir, routingFile),
              ...(outlet !== 'primary' ? { outlet } : {}),
            };
          }
        }
      }
      extractRouteEntries(route.children, fullPath, routingFile, modFile);
    }
  }

  for (const rf of routeFiles) {
    const routes = parseRoutingFile(rf.content);
    if (!routes) continue;
    const modFile = routingToModule.get(rf.filePath);
    const mountPath = modFile ? (mountCache.get(modFile) || '') : '';
    extractRouteEntries(routes, mountPath, rf.filePath, modFile);
  }

  return result;
}
