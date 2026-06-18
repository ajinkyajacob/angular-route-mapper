function stripComments(src) {
  return src
    .replace(/\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
}

function findMatchingBracket(content, openPos) {
  // Given position of '[' or '{', find matching ']' or '}'
  const open = content[openPos];
  const close = open === '[' ? ']' : '}';
  let depth = 0;
  let inStr = false;
  let quote = null;
  for (let i = openPos; i < content.length; i++) {
    const ch = content[i];
    if (inStr) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) inStr = false;
      continue;
    }
    if (ch === "'" || ch === '"') { inStr = true; quote = ch; continue; }
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function extractObject(src, startPos) {
  // Extract a complete {...} object starting from the first '{' at or after startPos
  let openIdx = -1;
  for (let i = startPos; i < src.length; i++) {
    if (src[i] === '{') { openIdx = i; break; }
    if (src[i] === '}' || src[i] === ']') break; // shouldn't happen
  }
  if (openIdx === -1) return null;
  const closeIdx = findMatchingBracket(src, openIdx);
  if (closeIdx === -1) return null;
  return {
    inner: src.slice(openIdx + 1, closeIdx),
    start: openIdx,
    end: closeIdx,
  };
}

// Export for use in resolver
export { findMatchingBracket, extractObject };

function parseSingleRoute(objInner) {
  const get = (key) => {
    const re = new RegExp(`\\b${key}\\s*:\\s*`);
    const m = objInner.match(re);
    if (!m) return null;
    const rest = objInner.slice(m.index + m[0].length);
    if (rest[0] === "'" || rest[0] === '"') {
      const quote = rest[0];
      let i = 1, val = '';
      while (i < rest.length && rest[i] !== quote) {
        if (rest[i] === '\\') { val += rest[i + 1]; i += 2; }
        else { val += rest[i]; i++; }
      }
      return val;
    }
    const idMatch = rest.match(/^(\w+)/);
    return idMatch ? idMatch[1] : null;
  };

  const path = get('path');
  const component = get('component');
  const redirectTo = get('redirectTo');
  const pathMatch = get('pathMatch');
  const outlet = get('outlet');

  let children = null;
  let searchBoundary = objInner.length;
  const childKwdIdx = objInner.search(/\bchildren\s*:\s*\[/);
  if (childKwdIdx !== -1) {
    searchBoundary = childKwdIdx;
    const arrStart = childKwdIdx + objInner.slice(childKwdIdx).indexOf('[');
    const arrEnd = findMatchingBracket(objInner, arrStart);
    if (arrEnd !== -1) {
      const arrInner = objInner.slice(arrStart + 1, arrEnd);
      children = parseRouteArray(arrInner);
    }
  }

  let loadChildren = null;
  let loadComponent = null;
  const lcRegion = objInner.slice(0, searchBoundary);
  const lcMatch = lcRegion.match(/loadChildren\s*:\s*\(?\s*\)?\s*=>\s*import\(\s*["']([^"']+)["']\s*\)/);
  if (lcMatch) loadChildren = lcMatch[1];
  const lc2Match = lcRegion.match(/loadComponent\s*:\s*\(?\s*\)?\s*=>\s*import\(\s*["']([^"']+)["']\s*\)/);
  if (lc2Match) loadComponent = lc2Match[1];

  if (path === undefined && !redirectTo) return null;

  return {
    path: path ?? '',
    component: component || undefined,
    loadChildren,
    loadComponent,
    redirectTo: redirectTo || undefined,
    pathMatch: pathMatch || undefined,
    outlet: outlet || undefined,
    children,
  };
}

function parseRouteArray(arrInner) {
  const routes = [];
  let pos = 0;
  while (pos < arrInner.length) {
    const obj = extractObject(arrInner, pos);
    if (!obj) break;
    const route = parseSingleRoute(obj.inner);
    if (route) routes.push(route);
    pos = obj.end + 1;
  }
  return routes;
}

export function parseRoutingFile(content) {
  const clean = stripComments(content);
  const routeMatch = clean.match(/(?:export\s+)?const\s+\w+\s*:\s*Routes\s*=\s*/);
  if (!routeMatch) return null;

  const arrStart = routeMatch.index + routeMatch[0].length;
  if (clean[arrStart] !== '[') return null;

  const arrEnd = findMatchingBracket(clean, arrStart);
  if (arrEnd === -1) return null;

  const arrInner = clean.slice(arrStart + 1, arrEnd);
  const routes = parseRouteArray(arrInner);
  return routes.length > 0 ? routes : null;
}
