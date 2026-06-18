#!/usr/bin/env node

import { existsSync } from 'fs';
import { resolve } from 'path';
import { analyze } from './src/resolver.js';

function help() {
  console.log(`
route-mapper — Angular route-to-component mapper

USAGE:
  route-mapper <project-directory> [options]

OPTIONS:
  --table, -t      Output as table (default: JSON)
  --pretty, -p     Pretty-print JSON
  --search, -s <q> Filter by component file name, class name, or route
  --help, -h       Show this help

EXAMPLE:
  route-mapper ./my-angular-app
  route-mapper /path/to/project --pretty
  route-mapper . --table
  route-mapper . --search funnel
`);
}

function main() {
  const args = process.argv.slice(2);

  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    help();
    process.exit(0);
  }

  // Extract --search value first (may consume next arg)
  let searchQuery = null;
  const searchIdx = args.findIndex(a => a === '--search' || a === '-s');
  if (searchIdx !== -1 && searchIdx + 1 < args.length) {
    searchQuery = args[searchIdx + 1].toLowerCase();
    // Remove --search and its value from args so flags like --table still work
    args.splice(searchIdx, 2);
  }

  const projectDir = resolve(args[0]);
  const formatTable = args.includes('--table') || args.includes('-t');
  const pretty = args.includes('--pretty') || args.includes('-p');

  if (!existsSync(projectDir)) {
    console.error(`Error: directory not found: ${projectDir}`);
    process.exit(1);
  }

  if (!existsSync(resolve(projectDir, 'src'))) {
    console.error(`Error: no src/ directory — not an Angular project`);
    process.exit(1);
  }

  try {
    const routeMap = analyze(projectDir);

    // --search filter
    if (searchQuery) {
      const filtered = {};
      for (const [file, info] of Object.entries(routeMap)) {
        if (file.toLowerCase().includes(searchQuery) ||
            info.componentName.toLowerCase().includes(searchQuery) ||
            info.route.toLowerCase().includes(searchQuery)) {
          filtered[file] = info;
        }
      }
      if (Object.keys(filtered).length === 0) {
        console.log(`No matches for "${searchQuery}"`);
        process.exit(0);
      }
      Object.assign(routeMap, filtered);
      // Replace the full map with only filtered results
      for (const key of Object.keys(routeMap)) {
        if (!filtered[key]) delete routeMap[key];
      }
    }

    if (formatTable) {
      console.log('\nCOMPONENT FILE'.padEnd(70) + 'ROUTE'.padEnd(50) + 'COMPONENT');
      console.log('─'.repeat(140));
      const sorted = Object.entries(routeMap).sort((a, b) => a[1].route.localeCompare(b[1].route));
      for (const [file, info] of sorted) {
        const f = file.length > 65 ? '...' + file.slice(-62) : file;
        console.log(f.padEnd(70) + info.route.padEnd(50) + info.componentName);
      }
      console.log(`\nTotal: ${sorted.length} routed components`);
    } else {
      const output = pretty ? JSON.stringify(routeMap, null, 2) : JSON.stringify(routeMap);
      console.log(output);
    }
  } catch (err) {
    console.error(`Error: ${err.message}`);
    if (process.argv.includes('--verbose') || process.argv.includes('-v')) {
      console.error(err.stack);
    }
    process.exit(1);
  }
}

main();
