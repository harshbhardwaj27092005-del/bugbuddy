/**
 * BugBuddy Run Engine & Run Output Screen (Screen 5)
 * - JS: Sandboxed iframe (sandbox="allow-scripts"), postMessage capture, 5s timeout + loop guard.
 * - HTML/CSS: Sandboxed iframe Preview tab + JS error capture.
 * - Python: Lazy Pyodide Web Worker (killed via terminate() on 5s timeout).
 * - C/C++/Java/SQL: Safe "Run not available yet for this language" notice.
 */
(function (global) {
  'use strict';

  const RUN_TIMEOUT_MS = 5000;
  const UNSUPPORTED_RUN_LANGS = {
    cpp: 'C/C++',
    java: 'Java',
    sql: 'SQL'
  };

  const ERROR_HEAD_RE = /^\s*(Traceback \(most recent call last\):|(NameError|SyntaxError|IndentationError|TypeError|ValueError|ZeroDivisionError|IndexError|KeyError|AttributeError|ModuleNotFoundError|ImportError|RuntimeError|RecursionError|ReferenceError|RangeError|URIError|EvalError|Uncaught \w*Error|Exception in thread|fatal error)\s*:)/im;

  function isLikelyErrorOrTraceback(rawCode) {
    const sample = String(rawCode || '').trim();
    if (!sample) return false;
    if (/Traceback\s*\(most recent call last\):/i.test(sample)) return true;
    if (/^\s*File\s+"[^"]+",\s+line\s+\d+/m.test(sample)) return true;
    if (!ERROR_HEAD_RE.test(sample)) return false;

    const nonEmptyLines = sample.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const hasRunnableCode = /\b(def|function|const|let|var|for|while|print|console\.log|int\s+main|printf|public\s+static)\b|<[a-z]+[\s>]/i.test(sample);
    return !hasRunnableCode || nonEmptyLines.length <= 3;
  }

  function detectLanguageHeuristic(code, selectedLang) {
    if (selectedLang && selectedLang !== 'auto') {
      return selectedLang;
    }
    const sample = String(code || '').trim();
    if (!sample) return 'javascript';

    if (/^\s*(<!doctype|<html|<head|<body|<div|<p|<span|<style|<script|<h[1-6])/i.test(sample)) {
      return 'htmlcss';
    }
    if (/#include\s*<|int\s+main\s*\(|std::|printf\s*\(/.test(sample)) {
      return 'cpp';
    }
    if (/public\s+class\s+|public\s+static\s+void\s+main|System\.out\.print/.test(sample)) {
      return 'java';
    }
    if (/^\s*(select|insert|update|delete|create\s+table|drop\s+table|alter\s+table)\b/im.test(sample)) {
      return 'sql';
    }
    if (
      /^\s*(def\s+\w+\s*\(|import\s+\w+|from\s+\w+\s+import|print\s*\(|for\s+\w+\s+in\s+|elif\b)/m.test(sample) ||
      /IndentationError|ZeroDivisionError|NameError:|ModuleNotFoundError/.test(sample)
    ) {
      return 'python';
    }
    return 'javascript';
  }

  /**
   * Injects lightweight synchronous infinite-loop guards into while/for/do loops
   * so tight synchronous loops cannot lock single-process browser tabs before 5s timeout fires.
   */
  function guardSyncLoops(userCode) {
    const guardDecl =
      'var __bbStart=Date.now(),__bbTicks=0;function __bbTick(){if((++__bbTicks&1023)===0&&Date.now()-__bbStart>4800){throw new Error("Execution timed out after 5 seconds (possible infinite loop).");}}\n';
    const guarded = String(userCode || '').replace(
      /\b(for\s*\([^)]*\)\s*\{|while\s*\([^)]*\)\s*\{|do\s*\{)/g,
      '$1__bbTick();'
    );
    return guardDecl + guarded;
  }

  function buildJsRunnerSrcdoc(userCode, runId) {
    const safeUserScript = JSON.stringify(guardSyncLoops(userCode))
      .replace(/<\//g, '<\\/');

    return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"></head>
<body>
<script>
(function(){
  var RUN_ID = ${JSON.stringify(runId)};
  function post(kind, text) {
    try {
      window.parent.postMessage({ source: "bugbuddy-runner", runId: RUN_ID, kind: kind, text: String(text) }, "*");
    } catch (e) {}
  }
  function formatArgs(args) {
    return Array.prototype.slice.call(args).map(function(a) {
      if (typeof a === "string") return a;
      try { return JSON.stringify(a); } catch (e) { return String(a); }
    }).join(" ");
  }
  console.log = function() { post("log", formatArgs(arguments)); };
  console.info = function() { post("info", formatArgs(arguments)); };
  console.warn = function() { post("info", "[warn] " + formatArgs(arguments)); };
  console.error = function() { post("error", formatArgs(arguments)); };

  window.addEventListener("error", function(ev) {
    var msg = ev.message || "Runtime error";
    if (ev.lineno) msg += " (line " + ev.lineno + ")";
    post("error", msg);
  });
  window.addEventListener("unhandledrejection", function(ev) {
    var reason = ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason);
    post("error", "Unhandled Promise Rejection: " + reason);
  });

  try {
    var code = ${safeUserScript};
    (0, eval)(code);
    post("done", "Finished");
  } catch (err) {
    post("error", (err && err.stack) ? err.message : String(err));
    post("done", "Finished with error");
  }
})();
</script>
</body>
</html>`;
  }

  function buildHtmlPreviewSrcdoc(userHtml, runId) {
    const bridgeScript = `<script>
(function(){
  var RUN_ID = ${JSON.stringify(runId)};
  function post(kind, text) {
    try {
      window.parent.postMessage({ source: "bugbuddy-runner", runId: RUN_ID, kind: kind, text: String(text) }, "*");
    } catch (e) {}
  }
  function fmt(args) {
    return Array.prototype.slice.call(args).map(function(a) {
      if (typeof a === "string") return a;
      try { return JSON.stringify(a); } catch (e) { return String(a); }
    }).join(" ");
  }
  var origLog = console.log, origErr = console.error, origWarn = console.warn;
  console.log = function() { post("log", fmt(arguments)); if (origLog) origLog.apply(console, arguments); };
  console.warn = function() { post("info", "[warn] " + fmt(arguments)); if (origWarn) origWarn.apply(console, arguments); };
  console.error = function() { post("error", fmt(arguments)); if (origErr) origErr.apply(console, arguments); };
  window.addEventListener("error", function(ev) {
    post("error", ev.message || "Script error in HTML preview");
  });
  window.addEventListener("unhandledrejection", function(ev) {
    post("error", "Unhandled rejection: " + (ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason)));
  });
})();
</script>`;

    const raw = String(userHtml || '');
    if (/<head[^>]*>/i.test(raw)) {
      return raw.replace(/<head[^>]*>/i, (match) => `${match}\n${bridgeScript}`);
    }
    return `<!DOCTYPE html><html><head><meta charset="UTF-8">${bridgeScript}</head><body>${raw}</body></html>`;
  }

  function init() {
    const backBtn = document.getElementById('run-back-btn');
    const runAgainBtn = document.getElementById('run-again-btn');
    const tabConsoleBtn = document.getElementById('run-tab-console');
    const tabPreviewBtn = document.getElementById('run-tab-preview');
    const runTabsEl = document.getElementById('run-tabs');
    const consolePanel = document.getElementById('run-console-panel');
    const previewPanel = document.getElementById('run-preview-panel');
    const unsupportedCardEl = document.getElementById('run-unsupported-card');
    const unsupportedTitleEl = document.getElementById('run-unsupported-title');
    const unsupportedTextEl = document.getElementById('run-unsupported-text');
    const unsupportedFeedbackEl = document.getElementById('run-unsupported-feedback');
    const unsupportedFeedbackTextEl = document.getElementById('run-unsupported-feedback-text');
    const unsupportedRetryBtn = document.getElementById('run-unsupported-retry-btn');
    const unsupportedExplainBtn = document.getElementById('run-unsupported-explain-btn');
    const unsupportedSpinner = document.getElementById('run-unsupported-spinner');
    const unsupportedBtnText = document.getElementById('run-unsupported-btn-text');
    const previewNote = document.getElementById('run-preview-note');
    const previewSlot = document.getElementById('run-preview-slot');
    const hiddenRunnerSlot = document.getElementById('run-hidden-slot');
    const codePreviewEl = document.getElementById('run-code-preview');
    const langBadgeEl = document.getElementById('run-lang-badge');
    const consoleBodyEl = document.getElementById('run-console-body');
    const copyOutputBtn = document.getElementById('run-copy-output-btn');
    const clearConsoleBtn = document.getElementById('run-clear-console-btn');
    const errorCardEl = document.getElementById('run-error-card');
    const errorTitleEl = document.getElementById('run-error-title');
    const errorHintEl = document.getElementById('run-error-hint');
    const errorTextEl = document.getElementById('run-error-text');
    const warningsCardEl = document.getElementById('run-warnings-card');
    const warningsSubEl = document.getElementById('run-warnings-sub');
    const warningsSummaryEl = document.getElementById('run-warnings-summary');
    const warningsListEl = document.getElementById('run-warnings-list');
    const warningsFeedbackEl = document.getElementById('run-warnings-feedback');
    const warningsFeedbackTextEl = document.getElementById('run-warnings-feedback-text');
    const warningsRetryBtn = document.getElementById('run-warnings-retry-btn');
    const warningsExplainBtn = document.getElementById('run-warnings-explain-btn');
    const warningsSpinner = document.getElementById('run-warnings-spinner');
    const warningsBtnText = document.getElementById('run-warnings-btn-text');
    const explainFeedbackEl = document.getElementById('run-explain-feedback');
    const explainFeedbackTextEl = document.getElementById('run-explain-feedback-text');
    const explainRetryBtn = document.getElementById('run-explain-retry-btn');
    const inlineExplainEl = document.getElementById('run-inline-explain');
    const inlineTitleEl = document.getElementById('run-inline-explain-title');
    const inlineWhatEl = document.getElementById('run-inline-what');
    const inlineFixDescEl = document.getElementById('run-inline-fix-desc');
    const inlineFixCodeEl = document.getElementById('run-inline-fix-code');
    const openFullResultBtn = document.getElementById('run-open-full-result-btn');
    const explainErrBtn = document.getElementById('run-explain-error-btn');
    const explainErrSpinner = document.getElementById('run-explain-spinner');
    const explainErrText = document.getElementById('run-explain-btn-text');

    if (!consoleBodyEl || !codePreviewEl) return;

    let currentJob = null;
    let activeRunId = 0;
    let activeTimeout = null;
    let activeIframe = null;
    let pyWorker = null;
    let consoleLines = [];
    let capturedErrors = [];
    let capturedLintFindings = [];
    let isExplainingFromRun = false;
    let lastInlineResult = null;
    let lastInlinePayload = null;

    function stopActiveExecution() {
      if (activeTimeout !== null) {
        global.clearTimeout(activeTimeout);
        activeTimeout = null;
      }
      if (activeIframe && activeIframe.parentNode) {
        activeIframe.parentNode.removeChild(activeIframe);
      }
      activeIframe = null;
      if (pyWorker) {
        pyWorker.terminate();
        pyWorker = null;
      }
    }

    function selectTab(tabName) {
      const showPreview = tabName === 'preview';
      if (tabConsoleBtn) {
        tabConsoleBtn.setAttribute('aria-selected', String(!showPreview));
        tabConsoleBtn.classList.toggle('run-tab--active', !showPreview);
      }
      if (tabPreviewBtn) {
        tabPreviewBtn.setAttribute('aria-selected', String(showPreview));
        tabPreviewBtn.classList.toggle('run-tab--active', showPreview);
      }
      if (consolePanel) consolePanel.hidden = showPreview;
      if (previewPanel) previewPanel.hidden = !showPreview;
    }

    function renderReadOnlyCode(code) {
      codePreviewEl.textContent = '';
      const lines = String(code || '').replace(/\r\n/g, '\n').split('\n');
      lines.forEach((line, idx) => {
        const row = document.createElement('div');
        row.className = 'code-line-row';

        const numEl = document.createElement('span');
        numEl.className = 'code-line-num';
        numEl.textContent = String(idx + 1);

        const textEl = document.createElement('span');
        textEl.className = 'code-line-text';
        textEl.textContent = line;

        row.appendChild(numEl);
        row.appendChild(textEl);
        codePreviewEl.appendChild(row);
      });
    }

    function updateErrorCard() {
      if (!errorCardEl) return;
      if (capturedErrors.length === 0) {
        errorCardEl.hidden = true;
        return;
      }
      const tone = currentJob && currentJob.lang_mode === 'english' ? 'english' : 'hinglish';
      if (errorTitleEl) {
        errorTitleEl.textContent = tone === 'english' ? 'Error detected!' : 'Error mila!';
      }
      if (errorTextEl) {
        errorTextEl.textContent = capturedErrors[0];
      }
      errorCardEl.hidden = false;
    }

    function appendConsole(kind, text) {
      const cleanText = String(text || '');
      if (!cleanText) return;
      consoleLines.push({ kind, text: cleanText });

      const lineEl = document.createElement('div');
      lineEl.className = `console-line console-line--${kind}`;
      lineEl.textContent = cleanText;
      consoleBodyEl.appendChild(lineEl);

      if (kind === 'error') {
        capturedErrors.push(cleanText);
        updateErrorCard();
      }
    }

    function setUnsupportedMode(showUnsupported, langLabel, tone) {
      if (unsupportedCardEl) unsupportedCardEl.hidden = !showUnsupported;
      if (runAgainBtn) runAgainBtn.hidden = showUnsupported;
      if (runTabsEl) runTabsEl.hidden = showUnsupported;

      if (showUnsupported) {
        if (consolePanel) consolePanel.hidden = true;
        if (previewPanel) previewPanel.hidden = true;
        if (errorCardEl) errorCardEl.hidden = true;
        if (unsupportedTitleEl) {
          unsupportedTitleEl.textContent =
            tone === 'english'
              ? `${langLabel} cannot run in browser`
              : `${langLabel} browser mein run nahi hota`;
        }
        if (unsupportedTextEl) {
          unsupportedTextEl.textContent =
            tone === 'english'
              ? `Live execution is only available for JavaScript, HTML/CSS, and Python right now. BugBuddy AI can still explain and fix your ${langLabel} code or error.`
              : `Abhi live code execution sirf JavaScript, HTML/CSS, aur Python ke liye available hai. ${langLabel} ko samajhne ya fix dekhne ke liye neeche Explain button dabao.`;
        }
      } else {
        if (unsupportedFeedbackEl) unsupportedFeedbackEl.hidden = true;
        if (unsupportedRetryBtn) unsupportedRetryBtn.hidden = true;
      }
    }

    function renderWarningsCard(findings, tone) {
      if (!warningsCardEl || !warningsListEl) return;
      capturedLintFindings = Array.isArray(findings) ? findings : [];
      warningsListEl.textContent = '';

      if (capturedLintFindings.length === 0) {
        warningsCardEl.hidden = true;
        return;
      }

      const isEn = tone === 'english';
      const warnCount = capturedLintFindings.filter((f) => f.severity === 'warning').length;
      const sugCount = capturedLintFindings.filter((f) => f.severity === 'suggestion').length;

      if (warningsSubEl) {
        warningsSubEl.textContent = isEn
          ? 'Preview rendered, but static checks found HTML/CSS issues (not fatal runtime crashes):'
          : 'Preview chal raha hai, par static check mein ye HTML/CSS issues mile (fatal error nahi):';
      }
      if (warningsSummaryEl) {
        const parts = [];
        if (warnCount > 0) parts.push(`${warnCount} Warning${warnCount === 1 ? '' : 's'}`);
        if (sugCount > 0) parts.push(`${sugCount} Suggestion${sugCount === 1 ? '' : 's'}`);
        warningsSummaryEl.textContent = parts.join(' • ');
      }

      capturedLintFindings.forEach((item) => {
        const isSug = item.severity === 'suggestion';
        const card = document.createElement('div');
        card.className = `lint-item lint-item--${isSug ? 'suggestion' : 'warning'}`;

        const top = document.createElement('div');
        top.className = 'lint-item__top';

        const badge = document.createElement('span');
        badge.className = `lint-badge lint-badge--${isSug ? 'suggestion' : 'warning'}`;
        badge.textContent = isSug ? 'Style Suggestion' : 'Warning';
        top.appendChild(badge);

        if (item.line) {
          const linePill = document.createElement('span');
          linePill.className = 'lint-line-pill';
          linePill.textContent = `Line ${item.line}`;
          top.appendChild(linePill);
        }

        if (item.category) {
          const catPill = document.createElement('span');
          catPill.className = 'lint-cat-pill';
          catPill.textContent = `• ${item.category}`;
          top.appendChild(catPill);
        }

        const titleEl = document.createElement('h3');
        titleEl.className = 'lint-item__title';
        titleEl.textContent = item.title || '';

        const msgEl = document.createElement('p');
        msgEl.className = 'lint-item__msg';
        msgEl.textContent = item.message || '';

        card.appendChild(top);
        card.appendChild(titleEl);
        card.appendChild(msgEl);

        if (item.fix) {
          const fixEl = document.createElement('p');
          fixEl.className = 'lint-item__fix';
          fixEl.textContent = `${isEn ? 'Fix:' : 'Fix kaise karein:'} ${item.fix}`;
          card.appendChild(fixEl);
        }

        warningsListEl.appendChild(card);
      });

      warningsCardEl.hidden = false;
    }

    function setRunExplainFeedback(message, kind, canRetry) {
      const targets = [
        { box: explainFeedbackEl, text: explainFeedbackTextEl, retry: explainRetryBtn },
        { box: unsupportedFeedbackEl, text: unsupportedFeedbackTextEl, retry: unsupportedRetryBtn },
        { box: warningsFeedbackEl, text: warningsFeedbackTextEl, retry: warningsRetryBtn }
      ];
      targets.forEach((t) => {
        if (!t.box) return;
        if (!message) {
          t.box.hidden = true;
          if (t.text) t.textContent = '';
          if (t.retry) t.retry.hidden = true;
          return;
        }
        if (t.text) t.textContent = message;
        if (t.retry) t.retry.hidden = !canRetry;
        t.box.className = `feedback-banner feedback-banner--${kind || 'info'}`;
        t.box.hidden = false;
      });
    }

    function clearInlineExplain() {
      lastInlineResult = null;
      lastInlinePayload = null;
      setRunExplainFeedback('', 'info', false);
      if (inlineExplainEl) inlineExplainEl.hidden = true;
      if (errorHintEl) errorHintEl.hidden = true;
    }

    function clearConsole() {
      consoleLines = [];
      capturedErrors = [];
      capturedLintFindings = [];
      consoleBodyEl.textContent = '';
      clearInlineExplain();
      updateErrorCard();
      renderWarningsCard([], 'hinglish');
    }

    function runJavaScript(code, runId) {
      selectTab('console');
      if (previewNote) {
        previewNote.hidden = false;
        previewNote.textContent = 'Live preview is used for HTML/CSS code. Check the Console tab for JavaScript output.';
      }
      if (previewSlot) previewSlot.textContent = '';

      appendConsole('info', '[info] Running JavaScript in sandbox (5s timeout)...');
      const iframe = document.createElement('iframe');
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.setAttribute('title', 'JavaScript execution sandbox');
      iframe.className = 'hidden-runner-frame';
      activeIframe = iframe;

      activeTimeout = global.setTimeout(() => {
        if (runId !== activeRunId) return;
        stopActiveExecution();
        appendConsole('error', 'Execution timed out after 5 seconds (possible infinite loop).');
      }, RUN_TIMEOUT_MS);

      iframe.srcdoc = buildJsRunnerSrcdoc(code, runId);
      if (hiddenRunnerSlot) {
        hiddenRunnerSlot.textContent = '';
        hiddenRunnerSlot.appendChild(iframe);
      }
    }

    function runHtmlCss(code, runId) {
      selectTab('preview');
      if (previewNote) previewNote.hidden = true;
      appendConsole('info', '[info] Rendering HTML/CSS in sandboxed preview...');

      const iframe = document.createElement('iframe');
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.setAttribute('title', 'HTML and CSS live preview');
      iframe.className = 'preview-iframe';
      activeIframe = iframe;

      iframe.srcdoc = buildHtmlPreviewSrcdoc(code, runId);
      if (previewSlot) {
        previewSlot.textContent = '';
        previewSlot.appendChild(iframe);
      }

      const tone = currentJob && currentJob.lang_mode === 'english' ? 'english' : 'hinglish';
      if (global.BugBuddy && global.BugBuddy.htmlCssLinter) {
        const findings = global.BugBuddy.htmlCssLinter.lint(code, tone);
        renderWarningsCard(findings, tone);
        findings.forEach((item) => {
          const tag = item.severity === 'suggestion' ? '[suggestion]' : '[warning]';
          appendConsole('info', `${tag} Line ${item.line || 1}: ${item.title} — ${item.fix || item.message}`);
        });
      }
    }

    function runPython(code, runId) {
      selectTab('console');
      if (previewNote) {
        previewNote.hidden = false;
        previewNote.textContent = 'Python runs in Console via Pyodide.';
      }
      if (previewSlot) previewSlot.textContent = '';

      if (typeof global.Worker !== 'function') {
        appendConsole('error', 'Web Workers are not supported in this browser to run Python.');
        return;
      }

      if (global.location && global.location.protocol === 'file:') {
        appendConsole(
          'error',
          'Python runner (Pyodide) needs http://localhost or HTTPS (browsers block Web Workers on file://).'
        );
        return;
      }

      appendConsole('info', '[info] Preparing Python runner (Pyodide)...');

      let worker;
      try {
        worker = new global.Worker('./js/pyodide-worker.js');
      } catch (err) {
        appendConsole('error', `Could not start Python worker: ${(err && err.message) || err}`);
        return;
      }

      pyWorker = worker;

      function armExecutionTimeout() {
        if (activeTimeout !== null) global.clearTimeout(activeTimeout);
        activeTimeout = global.setTimeout(() => {
          if (runId !== activeRunId) return;
          stopActiveExecution();
          appendConsole('error', 'Python execution timed out after 5 seconds (infinite loop stopped).');
        }, RUN_TIMEOUT_MS);
      }

      worker.addEventListener('message', (event) => {
        if (runId !== activeRunId) return;
        const msg = event.data || {};
        if (msg.type === 'status') {
          appendConsole('info', `[info] ${msg.text}`);
        } else if (msg.type === 'ready') {
          appendConsole('info', '[info] Running Python (5s timeout)...');
          armExecutionTimeout();
        } else if (msg.type === 'result') {
          if (activeTimeout !== null) {
            global.clearTimeout(activeTimeout);
            activeTimeout = null;
          }
          if (msg.stdout) {
            msg.stdout.replace(/\n$/, '').split('\n').forEach((line) => appendConsole('log', line));
          }
          if (msg.stderr) {
            appendConsole('error', msg.stderr.trim());
          }
          if (!msg.stdout && !msg.stderr && msg.ok) {
            appendConsole('info', '[info] Program finished with no output.');
          } else if (msg.ok) {
            appendConsole('info', '[info] Python finished.');
          }
        } else if (msg.type === 'error') {
          if (activeTimeout !== null) {
            global.clearTimeout(activeTimeout);
            activeTimeout = null;
          }
          appendConsole('error', `Pyodide error: ${msg.message || 'Failed to load Python runtime (check internet).'}`);
        }
      });

      worker.addEventListener('error', (err) => {
        if (runId !== activeRunId) return;
        stopActiveExecution();
        appendConsole('error', `Python worker error: ${(err && err.message) || 'Failed to run Python.'}`);
      });

      worker.postMessage({ type: 'run', runId, code });
    }

    function executeJob(job) {
      stopActiveExecution();
      clearConsole();

      currentJob = job;
      activeRunId += 1;
      const runId = activeRunId;
      const effectiveLang = detectLanguageHeuristic(job.code, job.language);

      if (langBadgeEl) {
        const names = {
          javascript: 'JavaScript',
          htmlcss: 'HTML / CSS',
          python: 'Python (Pyodide)',
          cpp: 'C/C++',
          java: 'Java',
          sql: 'SQL'
        };
        langBadgeEl.textContent = names[effectiveLang] || effectiveLang;
      }

      renderReadOnlyCode(job.code);
      const tone = job.lang_mode === 'english' ? 'english' : 'hinglish';

      if (effectiveLang === 'cpp' || effectiveLang === 'java' || effectiveLang === 'sql') {
        const langLabel = UNSUPPORTED_RUN_LANGS[effectiveLang] || effectiveLang;
        setUnsupportedMode(true, langLabel, tone);
        return;
      }

      setUnsupportedMode(false, '', tone);

      if (isLikelyErrorOrTraceback(job.code)) {
        selectTab('console');
        if (previewNote) {
          previewNote.hidden = false;
          previewNote.textContent = 'Preview is available for HTML/CSS runs.';
        }
        if (previewSlot) previewSlot.textContent = '';
        appendConsole(
          'info',
          tone === 'english'
            ? '[info] Input looks like an error/traceback, not runnable source code.'
            : '[info] Yeh runnable code nahi, ek error message / traceback lag raha hai.'
        );
        appendConsole('error', job.code.trim());
        if (errorHintEl) {
          errorHintEl.textContent =
            tone === 'english'
              ? 'Run executes source code. Since you pasted an error message, here is the raw error and explanation:'
              : 'Run code chalane ke liye hai. Tumne error paste kiya tha — neeche asli error aur uska explanation dekho:';
          errorHintEl.hidden = false;
        }
        runExplainFromCard({ inline: true });
        return;
      }

      if (effectiveLang === 'javascript') {
        runJavaScript(job.code, runId);
      } else if (effectiveLang === 'htmlcss') {
        runHtmlCss(job.code, runId);
      } else if (effectiveLang === 'python') {
        runPython(job.code, runId);
      } else {
        setUnsupportedMode(true, UNSUPPORTED_RUN_LANGS[effectiveLang] || effectiveLang, tone);
      }
    }

    global.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg || msg.source !== 'bugbuddy-runner' || msg.runId !== activeRunId) return;
      if (activeIframe && event.source !== activeIframe.contentWindow) return;

      if (msg.kind === 'done') {
        if (activeTimeout !== null) {
          global.clearTimeout(activeTimeout);
          activeTimeout = null;
        }
        appendConsole('info', `[info] ${msg.text}`);
        return;
      }
      appendConsole(msg.kind === 'error' ? 'error' : msg.kind === 'info' ? 'info' : 'log', msg.text);
    });

    if (backBtn) {
      backBtn.addEventListener('click', () => {
        stopActiveExecution();
        global.BugBuddy.router.navigate('home');
      });
    }

    if (runAgainBtn) {
      runAgainBtn.addEventListener('click', () => {
        if (currentJob) executeJob(currentJob);
      });
    }

    if (tabConsoleBtn) {
      tabConsoleBtn.addEventListener('click', () => selectTab('console'));
      tabConsoleBtn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' && tabPreviewBtn) {
          selectTab('preview');
          tabPreviewBtn.focus();
        }
      });
    }

    if (tabPreviewBtn) {
      tabPreviewBtn.addEventListener('click', () => selectTab('preview'));
      tabPreviewBtn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft' && tabConsoleBtn) {
          selectTab('console');
          tabConsoleBtn.focus();
        }
      });
    }

    if (clearConsoleBtn) {
      clearConsoleBtn.addEventListener('click', clearConsole);
    }

    if (copyOutputBtn) {
      copyOutputBtn.addEventListener('click', () => {
        const allText = consoleLines.map((item) => item.text).join('\n');
        if (!allText) return;
        if (global.BugBuddy.copyText) {
          global.BugBuddy.copyText(allText, copyOutputBtn, 'Copy output', 'Copied!');
        }
      });
    }

    function explainStageMsg(stage, tone) {
      const isEn = tone === 'english';
      if (stage === 'waking') {
        return isEn
          ? 'Waking up AI backend server (may take a few seconds)...'
          : 'AI server wake up ho raha hai, kuch seconds rukho...';
      }
      if (stage === 'slow') {
        return isEn
          ? 'Still working on explanation (35s timeout)...'
          : 'Explanation aa raha hai (35s timeout)...';
      }
      return isEn ? 'Generating explanation...' : 'Explanation taiyar ho raha hai...';
    }

    async function runExplainFromCard(opts) {
      if (!currentJob || isExplainingFromRun) return;
      const inlineMode = Boolean(opts && opts.inline);
      const tone = currentJob.lang_mode === 'english' ? 'english' : 'hinglish';

      isExplainingFromRun = true;
      if (explainErrBtn) explainErrBtn.disabled = true;
      if (explainErrSpinner) explainErrSpinner.hidden = false;
      if (explainErrText) {
        explainErrText.textContent = tone === 'english' ? 'Explaining...' : 'Samjha rahe hain...';
      }
      if (unsupportedExplainBtn) unsupportedExplainBtn.disabled = true;
      if (unsupportedSpinner) unsupportedSpinner.hidden = false;
      if (unsupportedBtnText) {
        unsupportedBtnText.textContent = tone === 'english' ? 'Explaining...' : 'Samjha rahe hain...';
      }
      if (warningsExplainBtn) warningsExplainBtn.disabled = true;
      if (warningsSpinner) warningsSpinner.hidden = false;
      if (warningsBtnText) {
        warningsBtnText.textContent = tone === 'english' ? 'Explaining...' : 'Samjha rahe hain...';
      }

      const maxLen = (global.BugBuddy.constants && global.BugBuddy.constants.MAX_INPUT_LENGTH) || 10000;
      const errBlock = capturedErrors.join('\n');
      const warnBlock = capturedLintFindings
        .map((f) => `[${f.severity.toUpperCase()} Line ${f.line || 1}] ${f.title}: ${f.message}`)
        .join('\n');
      const issueSummary = errBlock || warnBlock;
      const alreadySame = issueSummary.trim() === String(currentJob.code || '').trim();
      const combinedCode = !issueSummary
        ? String(currentJob.code || '').slice(0, maxLen)
        : alreadySame
          ? String(currentJob.code || '').slice(0, maxLen)
          : `${String(currentJob.code || '').slice(0, Math.max(0, maxLen - issueSummary.length - 30))}\n\n--- Detected Issues ---\n${issueSummary}`.slice(0, maxLen);

      const combinedPayload = {
        code: combinedCode,
        language: currentJob.language || 'auto',
        lang_mode: tone,
        level: currentJob.level || 'beginner'
      };

      try {
        const resultData = await global.BugBuddy.api.explainError(combinedPayload, {
          timeoutMs: 35000,
          onStageChange: (stage) => {
            if (isExplainingFromRun) {
              setRunExplainFeedback(explainStageMsg(stage, tone), 'info', false);
            }
          }
        });
        setRunExplainFeedback('', 'info', false);
        lastInlineResult = resultData;
        lastInlinePayload = combinedPayload;

        if (inlineMode && inlineExplainEl) {
          if (inlineTitleEl) {
            inlineTitleEl.textContent =
              tone === 'english' ? 'Explanation & Example Fix' : 'Explanation aur Example Fix';
          }
          if (inlineWhatEl) inlineWhatEl.textContent = resultData.what_happened || '';
          if (inlineFixDescEl) inlineFixDescEl.textContent = resultData.fix_explanation || '';
          if (inlineFixCodeEl) inlineFixCodeEl.textContent = resultData.fixed_code || '';
          inlineExplainEl.hidden = false;
        } else if (global.BugBuddy.result) {
          global.BugBuddy.result.show(resultData, combinedPayload);
        }
      } catch (err) {
        const msg =
          (err && err.message) ||
          (tone === 'english'
            ? 'Could not get explanation. Raw error is still visible above — tap Retry.'
            : 'Explanation nahi aa paaya. Asli error upar dikh raha hai — Retry dabao.');
        setRunExplainFeedback(msg, 'error', true);
      } finally {
        isExplainingFromRun = false;
        if (explainErrBtn) explainErrBtn.disabled = false;
        if (explainErrSpinner) explainErrSpinner.hidden = true;
        if (explainErrText) explainErrText.textContent = 'Explain this error';
        if (unsupportedExplainBtn) unsupportedExplainBtn.disabled = false;
        if (unsupportedSpinner) unsupportedSpinner.hidden = true;
        if (unsupportedBtnText) unsupportedBtnText.textContent = 'Explain Code / Error';
        if (warningsExplainBtn) warningsExplainBtn.disabled = false;
        if (warningsSpinner) warningsSpinner.hidden = true;
        if (warningsBtnText) warningsBtnText.textContent = 'Explain & Fix with AI';
      }
    }

    if (explainErrBtn) {
      explainErrBtn.addEventListener('click', () => runExplainFromCard({ inline: false }));
    }

    if (unsupportedExplainBtn) {
      unsupportedExplainBtn.addEventListener('click', () => runExplainFromCard({ inline: false }));
    }

    if (unsupportedRetryBtn) {
      unsupportedRetryBtn.addEventListener('click', () => runExplainFromCard({ inline: false }));
    }

    if (warningsExplainBtn) {
      warningsExplainBtn.addEventListener('click', () => runExplainFromCard({ inline: false }));
    }

    if (warningsRetryBtn) {
      warningsRetryBtn.addEventListener('click', () => runExplainFromCard({ inline: false }));
    }

    if (explainRetryBtn) {
      explainRetryBtn.addEventListener('click', () => {
        const shouldInline = Boolean(currentJob && isLikelyErrorOrTraceback(currentJob.code));
        runExplainFromCard({ inline: shouldInline });
      });
    }

    if (openFullResultBtn) {
      openFullResultBtn.addEventListener('click', () => {
        if (lastInlineResult && lastInlinePayload && global.BugBuddy.result) {
          global.BugBuddy.result.show(lastInlineResult, lastInlinePayload);
        }
      });
    }

    global.addEventListener('hashchange', () => {
      if (global.location.hash !== '#run') {
        stopActiveExecution();
      }
    });

    function run(job) {
      global.BugBuddy.router.navigate('run');
      global.scrollTo(0, 0);
      executeJob(job);
    }

    return {
      run,
      stop: stopActiveExecution,
      clearConsole
    };
  }

  let controller = null;

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.runner = {
    init() {
      controller = init();
      return controller;
    },
    run(job) {
      if (!controller) controller = init();
      if (controller) controller.run(job);
    },
    detectLanguageHeuristic,
    isLikelyErrorOrTraceback,
    guardSyncLoops
  };
})(window);
