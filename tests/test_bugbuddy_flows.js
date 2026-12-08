const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');

function createStorage() {
  const store = new Map();
  return {
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
    clear() {
      store.clear();
    }
  };
}

function loadFrontendModules(options = {}) {
  const storage = options.localStorage || createStorage();
  const metaContent = options.metaApiBase || '';
  const windowObj = {
    location: {
      hostname: options.hostname || 'bugbuddy.harsh08.xyz',
      hash: '',
      origin: 'https://bugbuddy.harsh08.xyz',
      pathname: '/'
    },
    localStorage: storage,
    navigator: {},
    addEventListener: () => {},
    scrollTo: () => {},
    setTimeout,
    clearTimeout,
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    BugBuddy: {}
  };
  if (options.bugbuddyApiBase !== undefined) {
    windowObj.BUGBUDDY_API_BASE = options.bugbuddyApiBase;
  }

  const documentObj = {
    querySelector(sel) {
      if (sel === 'meta[name="bugbuddy-api-base"]' && metaContent) {
        return { getAttribute: () => metaContent };
      }
      return null;
    },
    getElementById: () => null,
    createElement: () => ({ style: {}, classList: { add() {}, remove() {} }, appendChild() {}, setAttribute() {} }),
    body: { appendChild() {}, removeChild() {} }
  };

  const context = {
    window: windowObj,
    document: documentObj,
    navigator: windowObj.navigator,
    localStorage: storage,
    console,
    setTimeout,
    clearTimeout,
    AbortController,
    URL,
    TextEncoder,
    TextDecoder,
    Uint8Array
  };
  vm.createContext(context);

  const files = ['state.js', 'api.js', 'result.js', 'runner.js', 'library.js', 'records.js', 'challenge.js'];
  for (const file of files) {
    const code = fs.readFileSync(path.join(FRONTEND, 'js', file), 'utf8');
    vm.runInContext(code, context, { filename: file });
  }

  return { window: windowObj, storage };
}

function plain(val) {
  return JSON.parse(JSON.stringify(val));
}

function runTest(name, fn) {
  fn();
  console.log(`PASS: ${name}`);
}

runTest('errors.json contains 76 valid unique entries across 8 languages', () => {
  const entries = JSON.parse(fs.readFileSync(path.join(FRONTEND, 'data', 'errors.json'), 'utf8'));
  assert.strictEqual(entries.length, 76);
  const ids = new Set();
  const langs = new Set();
  for (const e of entries) {
    assert.ok(e.id && !ids.has(e.id), `Duplicate or missing id: ${e.id}`);
    ids.add(e.id);
    langs.add(e.language);
    assert.ok(e.title && e.cause && e.cause.hinglish && e.cause.english);
    assert.ok(e.fix && e.fix.hinglish && e.fix.english);
    assert.ok(Array.isArray(e.tags) && e.tags.length > 0);
  }
  ['Python', 'JavaScript', 'C', 'C++', 'Java', 'HTML', 'CSS', 'SQL'].forEach((lang) => {
    assert.ok(langs.has(lang), `Missing language ${lang}`);
  });
});

runTest('state.js persists hindi, hinglish, english and rejects unknown tone', () => {
  const storage = createStorage();
  const env1 = loadFrontendModules({ localStorage: storage });
  env1.window.BugBuddy.state.set('tone', 'hindi');
  assert.strictEqual(env1.window.BugBuddy.state.get('tone'), 'hindi');

  const env2 = loadFrontendModules({ localStorage: storage });
  assert.strictEqual(env2.window.BugBuddy.state.get('tone'), 'hindi');

  storage.setItem('bugbuddy_prefs_v1', JSON.stringify({ tone: 'klingon' }));
  const env3 = loadFrontendModules({ localStorage: storage });
  assert.strictEqual(env3.window.BugBuddy.state.get('tone'), 'hinglish');
});

runTest('api.js resolveApiBase handles localhost, 127.0.0.1, meta tag, and override', () => {
  const localEnv = loadFrontendModules({ hostname: 'localhost' });
  assert.strictEqual(localEnv.window.BugBuddy.api.resolveApiBase(), 'http://localhost:8000');

  const loopEnv = loadFrontendModules({ hostname: '127.0.0.1' });
  assert.strictEqual(loopEnv.window.BugBuddy.api.resolveApiBase(), 'http://127.0.0.1:8000');

  const prodEnv = loadFrontendModules({
    hostname: 'bugbuddy.harsh08.xyz',
    metaApiBase: 'https://bugbuddy-pbnf.onrender.com/'
  });
  assert.strictEqual(prodEnv.window.BugBuddy.api.resolveApiBase(), 'https://bugbuddy-pbnf.onrender.com');

  const overrideEnv = loadFrontendModules({
    hostname: 'bugbuddy.harsh08.xyz',
    bugbuddyApiBase: 'https://custom.example.com///'
  });
  assert.strictEqual(overrideEnv.window.BugBuddy.api.resolveApiBase(), 'https://custom.example.com');
});

runTest('library.js searches 76 entries accurately with Hinglish & technical queries', () => {
  const entries = JSON.parse(fs.readFileSync(path.join(FRONTEND, 'data', 'errors.json'), 'utf8'));
  const { window } = loadFrontendModules();
  const lib = window.BugBuddy.library;

  const loopHits = lib.searchErrors(entries, 'mera loop band nahi ho raha', 'All');
  assert.ok(loopHits.length > 0, 'Expected hits for Hinglish infinite loop query');

  const sqlNullHits = lib.searchErrors(entries, 'NULL = NULL zero rows', 'SQL');
  assert.ok(sqlNullHits.some((e) => e.id === 'sql-where-null-equals'), 'Expected new SQL NULL entry');

  const pyMutHits = lib.searchErrors(entries, 'mutable default list', 'Python');
  assert.ok(pyMutHits.some((e) => e.id === 'py-mutable-default-arg'), 'Expected Python mutable default entry');
});

runTest('result.js resolves Hindi titles, runner language mapping, diffing, and traceback detection', () => {
  const { window } = loadFrontendModules();
  const res = window.BugBuddy.result;

  const hi = res.resolveTitles('hindi');
  assert.strictEqual(hi.what, 'क्या हुआ?');
  assert.strictEqual(hi.testFix, 'Test Fix');

  assert.strictEqual(res.mapDetectedLangToRunner('Python 3.12', 'auto'), 'python');
  assert.strictEqual(res.mapDetectedLangToRunner('JavaScript (ES6)', 'auto'), 'javascript');
  assert.strictEqual(res.mapDetectedLangToRunner('HTML / CSS', 'auto'), 'htmlcss');
  assert.strictEqual(res.mapDetectedLangToRunner('C++', 'cpp'), '');

  const diff = res.computeLineDiff('x = 1 / 0\nprint(x)', 'x = 1 / 2\nprint(x)');
  assert.ok(diff.some((d) => d.type === 'remove'));
  assert.ok(diff.some((d) => d.type === 'add'));
  assert.ok(diff.some((d) => d.type === 'same' && d.text === 'print(x)'));

  assert.strictEqual(
    res.isExampleFixInsteadOfPatch('ZeroDivisionError: division by zero', 'den = 2\nprint(10 / den)'),
    true
  );
  assert.strictEqual(
    res.isExampleFixInsteadOfPatch('x = 10 / 0', 'x = 10 / 2'),
    false
  );
});

runTest('records.js computeBugPatterns summarizes top language and recurring error categories', () => {
  const { window } = loadFrontendModules();
  const { computeBugPatterns } = window.BugBuddy.records;

  assert.deepStrictEqual(plain(computeBugPatterns([])), {
    total: 0,
    topLanguage: null,
    topPattern: null,
    languages: []
  });

  const stats = plain(computeBugPatterns([
    { language: 'Python', code: 'for i in range(5):\n  print(i)', result: { detected_language: 'Python', what_happened: 'IndexError out of range in loop' } },
    { language: 'Python', code: 'arr = [1,2]\nprint(arr[5])', result: { detected_language: 'Python', what_happened: 'IndexError off-by-one in array loop' } },
    { language: 'JavaScript', code: 'const x = 1; x = 2;', result: { detected_language: 'JavaScript', what_happened: 'TypeError assignment to constant variable' } }
  ]));

  assert.strictEqual(stats.total, 3);
  assert.deepStrictEqual(stats.topLanguage, ['Python', 2]);
  assert.deepStrictEqual(stats.topPattern, ['Index / Bounds', 2]);
  assert.strictEqual(stats.languages.length, 2);
});

runTest('challenge.js & runner.js verify live JS code-fix challenges, loop guard, and badges', () => {
  const { window } = loadFrontendModules();
  const ch = window.BugBuddy.challenge;

  assert.strictEqual(ch.CHALLENGES.length, 13);
  const liveChallenges = ch.CHALLENGES.filter((c) => c.mode === 'live_js');
  assert.strictEqual(liveChallenges.length, 3);

  const okRun = ch.runLiveJsChallenge(
    'const nums = [10, 20, 30];\nlet sum = 0;\nfor (let i = 0; i < nums.length; i++) { sum += nums[i]; }\nconsole.log(sum);'
  );
  assert.strictEqual(okRun.ok, true);
  assert.strictEqual(okRun.output, '60');

  const shadowed = ch.runLiveJsChallenge('console.log(typeof window, typeof fetch, typeof document);');
  assert.strictEqual(shadowed.ok, true);
  assert.strictEqual(shadowed.output, 'undefined undefined undefined');

  const guarded = window.BugBuddy.runner.guardSyncLoops('while (true) { }');
  assert.throws(() => {
    // eslint-disable-next-line no-new-func
    new Function(guarded)();
  }, /Infinite loop/i);

  let prog = { streak: 0, lastSolvedDate: '', solvedIds: [], languagesSolved: [] };
  prog = ch.applySolveToProgress(prog, { id: 'ch-py-idx', language: 'Python' }, new Date(2026, 11, 8));
  assert.strictEqual(prog.streak, 1);
  assert.strictEqual(prog.lastSolvedDate, '2026-12-08');
  prog = ch.applySolveToProgress(prog, { id: 'ch-live-js-loop', language: 'JavaScript' }, new Date(2026, 11, 9));
  assert.strictEqual(prog.streak, 2);
  const badges = ch.getEarnedBadges(prog);
  assert.strictEqual(badges.find((b) => b.id === 'first-fix').unlocked, true);
});

runTest('index.html, sw.js, and dist pyodide-worker preserve required markup and Python indentation', () => {
  const html = fs.readFileSync(path.join(FRONTEND, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(FRONTEND, 'sw.js'), 'utf8');
  const workerDist = fs.readFileSync(path.join(FRONTEND, 'dist', 'js', 'pyodide-worker.js'), 'utf8');

  [
    'data-chip-value="hindi"',
    'id="result-test-fix-btn"',
    'id="result-listen-btn"',
    'id="duck-listen-btn"',
    'id="history-insights"',
    'id="challenge-live-wrap"',
    'id="challenge-editor"',
    'id="challenge-verify-btn"'
  ].forEach((token) => {
    assert.ok(html.includes(token), `Missing token in index.html: ${token}`);
  });

  assert.ok(sw.includes("const CACHE_VERSION = 'bugbuddy-v8';"), 'sw.js must use bugbuddy-v8');
  assert.ok(workerDist.includes('\n    _compiled = compile('), 'dist pyodide-worker.js must preserve Python try/except indentation');
});

console.log('ALL_FRONTEND_FLOW_TESTS_PASSED');
