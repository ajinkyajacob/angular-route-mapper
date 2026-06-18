import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative, resolve } from 'path';

function walkDir(dir, ignore = []) {
  const files = [];
  try {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fp = join(dir, entry.name);
      const rel = relative(dir, fp);
      if (ignore.some(p => rel.startsWith(p))) continue;
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        files.push(...walkDir(fp, ignore));
      } else {
        files.push(fp);
      }
    }
  } catch {}
  return files;
}

export function findRoutingFiles(projectDir) {
  const all = walkDir(join(projectDir, 'src'), ['e2e', 'dist', 'third_party']);
  return all
    .filter(f => !f.endsWith('.spec.ts'))
    .filter(f => f.endsWith('-routing.module.ts') || f.endsWith('.routing.ts'))
    .map(fp => ({
      filePath: fp,
      content: readFileSync(fp, 'utf-8'),
    }));
}

export function findModuleFiles(projectDir) {
  const all = walkDir(join(projectDir, 'src'), ['e2e', 'dist', 'third_party']);
  return all.filter(f => f.endsWith('.module.ts'));
}

export function findComponentDeclarations(projectDir) {
  const modules = findModuleFiles(projectDir);
  const declMap = new Map();

  for (const mf of modules) {
    const content = readFileSync(mf, 'utf-8');
    const m = content.match(/\bdeclarations\s*:\s*\[([^\]]*)\]/);
    if (m) {
      const names = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean);
      for (const name of names) {
        if (!declMap.has(name)) {
          declMap.set(name, mf);
        }
      }
    }
  }

  return declMap;
}

export function readFileSafe(fp) {
  try {
    return readFileSync(fp, 'utf-8');
  } catch {
    return null;
  }
}
