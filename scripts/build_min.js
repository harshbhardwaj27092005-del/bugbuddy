/**
 * BugBuddy Zero-Dependency Production Build Script
 * Minifies CSS and JS safely and emits an optimized PWA bundle to frontend/dist/.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'frontend');
const DIST = path.join(SRC, 'dist');

function minifyCss(cssText) {
  return cssText
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*([{}:;,>~])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}

/**
 * Safe line-preserving comment & whitespace stripper that respects quotes,
 * template literals, and regex literals so strings/URLs/HTML never break.
 */
function minifyJs(jsText) {
  let out = '';
  let i = 0;
  const n = jsText.length;
  let state = 'code'; // code | single | double | template | lineComment | blockComment | regex
  let prevNonSpace = '';
  let atLineStart = true;

  const REGEX_PRECEDERS = new Set(['(', '[', '{', ',', ';', ':', '=', '!', '?', '&', '|', '+', '-', '*', '%', '~', '^', '\n', '']);

  while (i < n) {
    const ch = jsText[i];
    const next = jsText[i + 1] || '';

    if (state === 'code') {
      if (ch === '\r') {
        i++;
      } else if ((ch === ' ' || ch === '\t') && atLineStart) {
        i++;
      } else if (ch === '\n') {
        if (!atLineStart) {
          out += '\n';
          if (prevNonSpace !== ';' && prevNonSpace !== '{' && prevNonSpace !== '}') {
            prevNonSpace = '\n';
          }
          atLineStart = true;
        }
        i++;
      } else if (ch === "'" || ch === '"' || ch === '`') {
        state = ch === "'" ? 'single' : ch === '"' ? 'double' : 'template';
        out += ch;
        prevNonSpace = ch;
        atLineStart = false;
        i++;
      } else if (ch === '/' && next === '/') {
        state = 'lineComment';
        i += 2;
      } else if (ch === '/' && next === '*') {
        state = 'blockComment';
        i += 2;
      } else if (ch === '/' && REGEX_PRECEDERS.has(prevNonSpace)) {
        state = 'regex';
        out += ch;
        prevNonSpace = ch;
        atLineStart = false;
        i++;
      } else {
        out += ch;
        if (!/\s/.test(ch)) {
          prevNonSpace = ch;
          atLineStart = false;
        }
        i++;
      }
    } else if (state === 'single' || state === 'double' || state === 'template') {
      const quote = state === 'single' ? "'" : state === 'double' ? '"' : '`';
      if (ch === '\\') {
        out += ch + next;
        i += 2;
      } else if (ch === quote) {
        state = 'code';
        out += ch;
        prevNonSpace = quote;
        atLineStart = false;
        i++;
      } else {
        out += ch;
        i++;
      }
    } else if (state === 'regex') {
      if (ch === '\\') {
        out += ch + next;
        i += 2;
      } else if (ch === '/') {
        state = 'code';
        out += ch;
        prevNonSpace = '/';
        atLineStart = false;
        i++;
      } else {
        out += ch;
        i++;
      }
    } else if (state === 'lineComment') {
      if (ch === '\n') {
        state = 'code';
        if (!atLineStart) {
          out += '\n';
          if (prevNonSpace !== ';' && prevNonSpace !== '{' && prevNonSpace !== '}') {
            prevNonSpace = '\n';
          }
          atLineStart = true;
        }
        i++;
      } else {
        i++;
      }
    } else if (state === 'blockComment') {
      if (ch === '*' && next === '/') {
        state = 'code';
        if (!atLineStart) out += ' ';
        i += 2;
      } else {
        i++;
      }
    }
  }

  return out.trim();
}

function copyDirSync(fromDir, toDir, filterFn) {
  fs.mkdirSync(toDir, { recursive: true });
  for (const entry of fs.readdirSync(fromDir, { withFileTypes: true })) {
    const srcPath = path.join(fromDir, entry.name);
    const dstPath = path.join(toDir, entry.name);
    if (filterFn && !filterFn(entry.name, srcPath)) continue;
    if (entry.isDirectory()) {
      copyDirSync(srcPath, dstPath, filterFn);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function build() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST, 'css'), { recursive: true });
  fs.mkdirSync(path.join(DIST, 'js'), { recursive: true });

  let rawBytes = 0;
  let minBytes = 0;

  // Minify CSS
  for (const cssFile of fs.readdirSync(path.join(SRC, 'css')).filter((f) => f.endsWith('.css'))) {
    const raw = fs.readFileSync(path.join(SRC, 'css', cssFile), 'utf8');
    const min = minifyCss(raw);
    fs.writeFileSync(path.join(DIST, 'css', cssFile), min, 'utf8');
    rawBytes += Buffer.byteLength(raw, 'utf8');
    minBytes += Buffer.byteLength(min, 'utf8');
  }

  // Minify JS files in js/ and root sw.js
  for (const jsFile of fs.readdirSync(path.join(SRC, 'js')).filter((f) => f.endsWith('.js'))) {
    const raw = fs.readFileSync(path.join(SRC, 'js', jsFile), 'utf8');
    const min = minifyJs(raw);
    fs.writeFileSync(path.join(DIST, 'js', jsFile), min, 'utf8');
    rawBytes += Buffer.byteLength(raw, 'utf8');
    minBytes += Buffer.byteLength(min, 'utf8');
  }

  const swRaw = fs.readFileSync(path.join(SRC, 'sw.js'), 'utf8');
  const swMin = minifyJs(swRaw);
  fs.writeFileSync(path.join(DIST, 'sw.js'), swMin, 'utf8');
  rawBytes += Buffer.byteLength(swRaw, 'utf8');
  minBytes += Buffer.byteLength(swMin, 'utf8');

  // Minify errors.json (compact JSON)
  fs.mkdirSync(path.join(DIST, 'data'), { recursive: true });
  const errRaw = fs.readFileSync(path.join(SRC, 'data', 'errors.json'), 'utf8');
  const errMin = JSON.stringify(JSON.parse(errRaw));
  fs.writeFileSync(path.join(DIST, 'data', 'errors.json'), errMin, 'utf8');
  rawBytes += Buffer.byteLength(errRaw, 'utf8');
  minBytes += Buffer.byteLength(errMin, 'utf8');

  // Copy HTML, manifest, assets
  for (const staticFile of ['index.html', 'offline.html', 'manifest.json']) {
    fs.copyFileSync(path.join(SRC, staticFile), path.join(DIST, staticFile));
  }
  copyDirSync(path.join(SRC, 'assets'), path.join(DIST, 'assets'));

  const savedPct = Math.round(((rawBytes - minBytes) / rawBytes) * 100);
  console.log(`BUILD_MIN_OK: frontend/dist built (${rawBytes} -> ${minBytes} bytes, -${savedPct}% minified)`);
}

if (require.main === module) {
  build();
}

module.exports = { minifyCss, minifyJs, build };
