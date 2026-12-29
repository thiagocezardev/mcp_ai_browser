'use strict';
const fs = require('fs');
const path = require('path');
const { assertAllowed } = require('./config');

const IGNORE = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.turbo', '.cache', 'coverage', '.vite']);

function listFiles({ path: dir, pattern, max = 300 }, cfg) {
  assertAllowed(dir, cfg);
  const re = pattern ? new RegExp(pattern, 'i') : null;
  const out = [];
  let truncated = false;
  const walk = (d, depth) => {
    if (depth > 8 || truncated) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (IGNORE.has(e.name)) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.isFile()) {
        const rel = path.relative(dir, full).split(path.sep).join('/');
        if (re && !re.test(rel)) continue;
        if (out.length >= max) { truncated = true; return; }
        out.push({ path: rel, bytes: fs.statSync(full).size });
      }
    }
  };
  walk(dir, 0);
  return { root: dir, count: out.length, truncated, files: out };
}

function readFile({ path: file, start_line = 1, max_lines = 200 }, cfg) {
  assertAllowed(file, cfg);
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const from = Math.max(1, Number(start_line) || 1);
  const n = Math.min(Number(max_lines) || 200, 800);
  return { path: file, total_lines: lines.length, start_line: from, end_line: Math.min(lines.length, from + n - 1), text: lines.slice(from - 1, from - 1 + n).join('\n') };
}

module.exports = { listFiles, readFile };
