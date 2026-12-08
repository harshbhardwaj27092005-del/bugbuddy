/**
 * BugBuddy Result Screen Controller (Screen 2)
 * Renders strict-sanitized model output (textContent only, zero raw innerHTML),
 * red/green line diffs, Diff view toggle, and Copy buttons on every code block.
 */
(function (global) {
  'use strict';

  const TITLES = {
    hinglish: {
      what: 'Kya hua?',
      why: 'Kyun hua?',
      fix: 'Kaise fix karein?',
      avoid: 'Aage se kaise bachein?',
      back: 'Back',
      save: 'Save',
      saved: 'Saved',
      copyFix: 'Copy fix',
      copyCode: 'Copy',
      copied: 'Copied!',
      diffView: 'Diff view',
      fixedView: 'Fixed code',
      exampleFix: 'Example fix',
      compareDiff: 'Compare diff',
      originalLabel: 'Your input',
      originalErrorLabel: 'Original error / input',
      exampleNote: 'Tumne error message diya tha, isliye ye direct line patch nahi balki ek complete example fix hai:'
    },
    english: {
      what: 'What happened?',
      why: 'Why did it happen?',
      fix: 'How to fix it?',
      avoid: 'How to avoid it?',
      back: 'Back',
      save: 'Save',
      saved: 'Saved',
      copyFix: 'Copy fix',
      copyCode: 'Copy',
      copied: 'Copied!',
      diffView: 'Diff view',
      fixedView: 'Fixed code',
      exampleFix: 'Example fix',
      compareDiff: 'Compare diff',
      testFix: 'Test Fix',
      listen: 'Listen',
      stopAudio: 'Stop Audio',
      originalLabel: 'Your input',
      originalErrorLabel: 'Original error / input',
      exampleNote: 'You pasted an error message, so this is a complete example fix rather than a direct line patch:'
    },
    hindi: {
      what: 'क्या हुआ?',
      why: 'क्यों हुआ?',
      fix: 'कैसे ठीक करें?',
      avoid: 'आगे से कैसे बचें?',
      back: 'वापस',
      save: 'सेव',
      saved: 'सेव्ड',
      copyFix: 'Copy fix',
      copyCode: 'Copy',
      copied: 'Copied!',
      diffView: 'Diff view',
      fixedView: 'Fixed code',
      exampleFix: 'उदाहरण सुधार',
      compareDiff: 'Compare diff',
      testFix: 'Test Fix',
      listen: 'सुनें (Listen)',
      stopAudio: 'रोकें (Stop)',
      originalLabel: 'आपका कोड',
      originalErrorLabel: 'मूल एरर / इनपुट',
      exampleNote: 'आपने एरर मैसेज दिया था, इसलिए यह सीधा पैच नहीं बल्कि एक पूरा उदाहरण सुधार है:'
    }
  };

  function resolveTitles(tone) {
    return TITLES[tone] || TITLES.hinglish;
  }

  function mapDetectedLangToRunner(detectedLang, hintLang) {
    const raw = `${detectedLang || ''} ${hintLang || ''}`.toLowerCase();
    if (raw.includes('python') || raw === 'py') return 'python';
    if (raw.includes('javascript') || raw.includes('node') || /\bjs\b/.test(raw)) return 'javascript';
    if (raw.includes('html') || raw.includes('css')) return 'htmlcss';
    return '';
  }

  function createSpeechHelper() {
    function isSupported() {
      return Boolean(global.speechSynthesis && typeof global.SpeechSynthesisUtterance === 'function');
    }
    function stop() {
      if (!isSupported()) return;
      try {
        global.speechSynthesis.cancel();
      } catch (_err) {}
    }
    function speak(text, tone, onDone) {
      if (!isSupported() || !text) return false;
      stop();
      try {
        const utt = new global.SpeechSynthesisUtterance(String(text));
        utt.lang = tone === 'hindi' ? 'hi-IN' : 'en-IN';
        utt.rate = 0.98;
        utt.onend = () => { if (onDone) onDone(); };
        utt.onerror = () => { if (onDone) onDone(); };
        global.speechSynthesis.speak(utt);
        return true;
      } catch (_err) {
        return false;
      }
    }
    return { isSupported, speak, stop };
  }

  /**
   * Compute a clean line-by-line LCS diff between original input and fixed code.
   */
  function computeLineDiff(originalText, fixedText) {
    const oldLines = String(originalText || '').replace(/\r\n/g, '\n').split('\n');
    const newLines = String(fixedText || '').replace(/\r\n/g, '\n').split('\n');

    // Guard against huge inputs so O(N*M) DP stays instantaneous on mobile.
    if (oldLines.length * newLines.length > 10000) {
      return [
        ...oldLines.map((line) => ({ type: 'remove', prefix: '-', text: line })),
        ...newLines.map((line) => ({ type: 'add', prefix: '+', text: line }))
      ];
    }

    const n = oldLines.length;
    const m = newLines.length;
    const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));

    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (oldLines[i] === newLines[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
        }
      }
    }

    const result = [];
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (oldLines[i] === newLines[j]) {
        result.push({ type: 'same', prefix: ' ', text: newLines[j] });
        i++;
        j++;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        result.push({ type: 'remove', prefix: '-', text: oldLines[i] });
        i++;
      } else {
        result.push({ type: 'add', prefix: '+', text: newLines[j] });
        j++;
      }
    }
    while (i < n) {
      result.push({ type: 'remove', prefix: '-', text: oldLines[i++] });
    }
    while (j < m) {
      result.push({ type: 'add', prefix: '+', text: newLines[j++] });
    }
    return result;
  }

  async function copyTextSafe(text, button, defaultLabel, copiedLabel) {
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch (_err) {
        copied = false;
      }
    }

    if (!copied) {
      const helper = document.createElement('textarea');
      helper.value = text;
      helper.setAttribute('readonly', '');
      helper.style.position = 'fixed';
      helper.style.opacity = '0';
      document.body.appendChild(helper);
      helper.select();
      try {
        copied = document.execCommand('copy');
      } catch (_err2) {
        copied = false;
      }
      document.body.removeChild(helper);
    }

    if (copied && button) {
      button.textContent = copiedLabel;
      button.classList.add('copy-btn--copied');
      global.setTimeout(() => {
        button.textContent = defaultLabel;
        button.classList.remove('copy-btn--copied');
      }, 1500);
    }
  }

  function renderDiffCodeBlock(container, originalCode, fixedCode) {
    container.textContent = '';
    const diffLines = computeLineDiff(originalCode, fixedCode);
    diffLines.forEach((entry) => {
      const lineEl = document.createElement('div');
      lineEl.className = `diff-line diff-line--${entry.type}`;

      const prefixSpan = document.createElement('span');
      prefixSpan.className = 'diff-prefix';
      prefixSpan.textContent = `${entry.prefix} `;

      const codeSpan = document.createElement('span');
      codeSpan.className = 'diff-text';
      codeSpan.textContent = entry.text;

      lineEl.appendChild(prefixSpan);
      lineEl.appendChild(codeSpan);
      container.appendChild(lineEl);
    });
  }

  function renderPlainCodeBlock(container, codeText) {
    container.textContent = '';
    const preSpan = document.createElement('span');
    preSpan.textContent = String(codeText || '');
    container.appendChild(preSpan);
  }

  function isExampleFixInsteadOfPatch(originalCode, fixedCode) {
    const orig = String(originalCode || '').trim();
    const fixed = String(fixedCode || '').trim();
    if (!orig || !fixed) return false;

    const looksLikeError = /(^\s*(Traceback\s*\(most recent call last\):|(NameError|SyntaxError|IndentationError|TypeError|ValueError|ZeroDivisionError|IndexError|KeyError|AttributeError|ModuleNotFoundError|ImportError|RuntimeError|ReferenceError|RangeError|Error|Exception)\s*:)|^\s*File\s+"[^"]+",\s+line\s+\d+)/im.test(orig);
    if (looksLikeError) return true;

    const origLines = orig.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const fixedLines = fixed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (origLines.length <= 2 && fixedLines.length >= 4) {
      const fixedSet = new Set(fixedLines);
      const overlap = origLines.some((l) => fixedSet.has(l));
      if (!overlap) return true;
    }
    return false;
  }

  let currentEntry = null;
  let isDiffMode = true;
  let largeDiffMode = 'unified';

  function encodeBase64UrlUtf8(str) {
    let bytes;
    if (typeof TextEncoder === 'function') {
      bytes = new TextEncoder().encode(str);
    } else {
      const bin = unescape(encodeURIComponent(str));
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    }
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function decodeBase64UrlUtf8(token) {
    const padded = token.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((token.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (typeof TextDecoder === 'function') {
      return new TextDecoder().decode(bytes);
    }
    let esc = '';
    for (let i = 0; i < bytes.length; i++) esc += String.fromCharCode(bytes[i]);
    return decodeURIComponent(escape(esc));
  }

  function buildShareUrl(entry) {
    const req = entry.requestPayload || {};
    const res = entry.data || {};
    const compactPayload = {
      v: 1,
      req: {
        code: String(req.code || '').slice(0, 2500),
        language: String(req.language || 'auto'),
        lang_mode: req.lang_mode === 'english' ? 'english' : 'hinglish',
        level: req.level === 'pro' ? 'pro' : 'beginner'
      },
      res: {
        detected_language: String(res.detected_language || ''),
        what_happened: String(res.what_happened || ''),
        why_happened: String(res.why_happened || ''),
        fix_explanation: String(res.fix_explanation || ''),
        fixed_code: String(res.fixed_code || '').slice(0, 2500),
        diff_summary: String(res.diff_summary || ''),
        how_to_avoid: String(res.how_to_avoid || '')
      }
    };
    const encoded = encodeBase64UrlUtf8(JSON.stringify(compactPayload));
    const origin = (global.location && global.location.origin && global.location.origin !== 'null')
      ? global.location.origin
      : '';
    const pathname = (global.location && global.location.pathname) || '/';
    return `${origin}${pathname}#result?fix=${encoded}`;
  }

  function decodeShareHash(rawHash) {
    const hash = String(rawHash || '');
    if (!hash.startsWith('#result?')) return null;
    const queryStr = hash.slice('#result?'.length);
    const params = new URLSearchParams(queryStr);
    const token = params.get('fix');
    if (!token) return null;

    const parsed = JSON.parse(decodeBase64UrlUtf8(token));
    if (!parsed || typeof parsed !== 'object' || !parsed.res || typeof parsed.res.what_happened !== 'string') {
      return null;
    }
    return parsed;
  }

  function sanitizeFence(code) {
    return String(code || '').replace(/```/g, '\\`\\`\\`');
  }

  function buildMarkdownReport(entry) {
    const data = entry.data || {};
    const req = entry.requestPayload || {};
    const tone = req.lang_mode === 'english' ? 'english' : 'hinglish';
    const labels = TITLES[tone];
    const langName = data.detected_language || req.language || 'Code';
    const diffText = computeLineDiff(req.code || '', data.fixed_code || '')
      .map((line) => `${line.prefix} ${line.text}`)
      .join('\n');

    return [
      `# BugBuddy Fix Report (${langName})`,
      '',
      `- **Mode:** ${tone === 'english' ? 'English' : 'Hinglish'} / ${req.level === 'pro' ? 'Pro' : 'Beginner'}`,
      `- **Generated:** ${new Date(entry.timestamp || Date.now()).toLocaleString()}`,
      '',
      `## ${labels.what}`,
      data.what_happened || '',
      '',
      `## ${labels.why}`,
      data.why_happened || '',
      '',
      `## ${labels.fix}`,
      data.fix_explanation || '',
      data.diff_summary ? `\n**Summary:** ${data.diff_summary}` : '',
      '',
      '### Diff',
      '```diff',
      sanitizeFence(diffText),
      '```',
      '',
      '### Fixed Code',
      '```',
      sanitizeFence(data.fixed_code || ''),
      '```',
      '',
      '### Original Input',
      '```',
      sanitizeFence(req.code || ''),
      '```',
      '',
      `## ${labels.avoid}`,
      data.how_to_avoid || '',
      ''
    ].join('\n');
  }

  function downloadMarkdown(entry) {
    const mdText = buildMarkdownReport(entry);
    const langSlug = String((entry.data && entry.data.detected_language) || 'code')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'code';
    const fileName = `bugbuddy-${langSlug}-fix.md`;

    if (typeof Blob !== 'function' || !global.URL || typeof global.URL.createObjectURL !== 'function') {
      return mdText;
    }

    const blob = new Blob([mdText], { type: 'text/markdown;charset=utf-8' });
    const url = global.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    global.setTimeout(() => global.URL.revokeObjectURL(url), 500);
    return mdText;
  }

  function buildSplitPane(title, kind, lines) {
    const pane = document.createElement('div');
    pane.className = 'split-pane';

    const head = document.createElement('div');
    head.className = `split-pane__head split-pane__head--${kind}`;
    head.textContent = title;

    const body = document.createElement('div');
    body.className = 'split-pane__body';

    lines.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = `large-diff-row diff-line--${item.type}`;

      const num = document.createElement('span');
      num.className = 'large-diff-num';
      num.textContent = String(idx + 1);

      const prefix = document.createElement('span');
      prefix.className = 'diff-prefix';
      prefix.textContent = item.prefix;

      const txt = document.createElement('span');
      txt.className = 'diff-text';
      txt.textContent = item.text;

      row.appendChild(num);
      row.appendChild(prefix);
      row.appendChild(txt);
      body.appendChild(row);
    });

    pane.appendChild(head);
    pane.appendChild(body);
    return pane;
  }

  function renderLargeDiffModal() {
    if (!currentEntry) return;
    const modalBody = document.getElementById('diff-modal-body');
    const modalSummary = document.getElementById('diff-modal-summary');
    const unifiedBtn = document.getElementById('diff-modal-mode-unified');
    const splitBtn = document.getElementById('diff-modal-mode-split');

    if (!modalBody) return;

    if (modalSummary) {
      modalSummary.textContent =
        (currentEntry.data && currentEntry.data.diff_summary) ||
        `${(currentEntry.data && currentEntry.data.detected_language) || 'Code'} fix comparison`;
    }

    const isSplit = largeDiffMode === 'split';
    if (unifiedBtn) {
      unifiedBtn.setAttribute('aria-pressed', String(!isSplit));
      unifiedBtn.classList.toggle('btn--diff-active', !isSplit);
    }
    if (splitBtn) {
      splitBtn.setAttribute('aria-pressed', String(isSplit));
      splitBtn.classList.toggle('btn--diff-active', isSplit);
    }

    const origText = (currentEntry.requestPayload && currentEntry.requestPayload.code) || '';
    const fixedText = (currentEntry.data && currentEntry.data.fixed_code) || '';
    const diffLines = computeLineDiff(origText, fixedText);

    modalBody.textContent = '';

    if (!isSplit) {
      diffLines.forEach((entry, idx) => {
        const row = document.createElement('div');
        row.className = `large-diff-row diff-line--${entry.type}`;

        const numEl = document.createElement('span');
        numEl.className = 'large-diff-num';
        numEl.textContent = String(idx + 1);

        const prefixEl = document.createElement('span');
        prefixEl.className = 'diff-prefix';
        prefixEl.textContent = entry.prefix;

        const textEl = document.createElement('span');
        textEl.className = 'diff-text';
        textEl.textContent = entry.text;

        row.appendChild(numEl);
        row.appendChild(prefixEl);
        row.appendChild(textEl);
        modalBody.appendChild(row);
      });
      return;
    }

    const splitWrap = document.createElement('div');
    splitWrap.className = 'large-diff-split';

    const leftLines = diffLines.filter((d) => d.type !== 'add');
    const rightLines = diffLines.filter((d) => d.type !== 'remove');

    splitWrap.appendChild(buildSplitPane('Before (Galat Code)', 'bad', leftLines));
    splitWrap.appendChild(buildSplitPane('After (Fixed Code)', 'good', rightLines));
    modalBody.appendChild(splitWrap);
  }

  function buildSavedRecord(entry) {
    return {
      id: entry.savedId || entry.id,
      code: entry.requestPayload.code || '',
      language: (entry.data && entry.data.detected_language) || entry.requestPayload.language || 'Code',
      requestPayload: entry.requestPayload,
      result: entry.data,
      timestamp: entry.timestamp || Date.now()
    };
  }

  function renderCurrent() {
    if (!currentEntry) return;

    const { data, requestPayload, id, isSaved } = currentEntry;
    const tone = requestPayload.lang_mode || 'hinglish';
    const copyLabels = resolveTitles(tone);

    const backBtn = document.getElementById('result-back-btn');
    const saveBtn = document.getElementById('result-save-btn');
    const testFixBtn = document.getElementById('result-test-fix-btn');
    const listenBtn = document.getElementById('result-listen-btn');
    const metaEl = document.getElementById('result-meta');
    const whatTitleEl = document.getElementById('result-what-title');
    const whatBodyEl = document.getElementById('result-what-body');
    const whyTitleEl = document.getElementById('result-why-title');
    const whyBodyEl = document.getElementById('result-why-body');
    const fixTitleEl = document.getElementById('result-fix-title');
    const fixBodyEl = document.getElementById('result-fix-body');
    const diffSummaryEl = document.getElementById('result-diff-summary');
    const fixCodeEl = document.getElementById('result-fix-code');
    const copyFixBtn = document.getElementById('result-copy-fix-btn');
    const diffToggleBtn = document.getElementById('result-diff-toggle-btn');
    const origCodeEl = document.getElementById('result-orig-code');
    const origLabelEl = document.getElementById('result-orig-label');
    const copyOrigBtn = document.getElementById('result-copy-orig-btn');
    const exampleBannerEl = document.getElementById('example-fix-banner');
    const exampleBadgeEl = document.getElementById('example-fix-badge');
    const exampleNoteEl = document.getElementById('example-fix-note');
    const avoidTitleEl = document.getElementById('result-avoid-title');
    const avoidBodyEl = document.getElementById('result-avoid-body');
    const emptyNoticeEl = document.getElementById('result-empty-notice');
    const contentWrapEl = document.getElementById('result-cards-wrap');

    const isExampleFix = isExampleFixInsteadOfPatch(requestPayload.code, data.fixed_code);

    if (emptyNoticeEl) emptyNoticeEl.hidden = true;
    if (contentWrapEl) contentWrapEl.hidden = false;

    if (backBtn) backBtn.textContent = copyLabels.back;
    if (saveBtn) {
      saveBtn.textContent = isSaved ? copyLabels.saved : copyLabels.save;
      saveBtn.setAttribute('aria-pressed', String(Boolean(isSaved)));
      saveBtn.classList.toggle('chip--active', Boolean(isSaved));
    }

    const toneLabel = tone === 'english' ? 'English' : (tone === 'hindi' ? 'Hindi' : 'Hinglish');
    const levelLabel = requestPayload.level === 'pro' ? 'Pro' : 'Beginner';
    if (metaEl) {
      metaEl.textContent = `${data.detected_language || 'Code'} detected / ${toneLabel} / ${levelLabel}`;
    }

    if (testFixBtn) {
      const runnableLang = mapDetectedLangToRunner(data.detected_language, requestPayload.language);
      testFixBtn.hidden = !(runnableLang && String(data.fixed_code || '').trim());
      testFixBtn.textContent = copyLabels.testFix || 'Test Fix';
    }
    if (listenBtn) {
      const speech = global.BugBuddy.speech;
      listenBtn.hidden = !(speech && speech.isSupported());
      listenBtn.textContent = copyLabels.listen || 'Listen';
      listenBtn.setAttribute('aria-pressed', 'false');
    }

    // Strict textContent assignment everywhere (no raw innerHTML!)
    if (whatTitleEl) whatTitleEl.textContent = copyLabels.what;
    if (whatBodyEl) whatBodyEl.textContent = data.what_happened || '';

    if (whyTitleEl) whyTitleEl.textContent = copyLabels.why;
    if (whyBodyEl) whyBodyEl.textContent = data.why_happened || '';

    if (fixTitleEl) fixTitleEl.textContent = copyLabels.fix;
    if (fixBodyEl) fixBodyEl.textContent = data.fix_explanation || '';

    if (diffSummaryEl) {
      diffSummaryEl.textContent = data.diff_summary || '';
      diffSummaryEl.hidden = !data.diff_summary;
    }

    if (exampleBannerEl) {
      exampleBannerEl.hidden = !isExampleFix;
      if (exampleBadgeEl) exampleBadgeEl.textContent = copyLabels.exampleFix;
      if (exampleNoteEl) exampleNoteEl.textContent = copyLabels.exampleNote;
    }

    if (fixCodeEl) {
      if (isDiffMode) {
        renderDiffCodeBlock(fixCodeEl, requestPayload.code, data.fixed_code);
      } else {
        renderPlainCodeBlock(fixCodeEl, data.fixed_code);
      }
    }

    if (copyFixBtn) {
      copyFixBtn.textContent = copyLabels.copyFix;
      copyFixBtn.dataset.copyTarget = 'fix';
    }

    if (diffToggleBtn) {
      diffToggleBtn.textContent = isExampleFix
        ? (isDiffMode ? copyLabels.diffView : copyLabels.exampleFix)
        : copyLabels.diffView;
      diffToggleBtn.setAttribute('aria-pressed', String(isDiffMode));
      diffToggleBtn.classList.toggle('btn--diff-active', isDiffMode);
    }

    if (origLabelEl) {
      origLabelEl.textContent = isExampleFix ? copyLabels.originalErrorLabel : copyLabels.originalLabel;
    }
    if (origCodeEl) {
      renderPlainCodeBlock(origCodeEl, requestPayload.code);
    }
    if (copyOrigBtn) {
      copyOrigBtn.textContent = copyLabels.copyCode;
    }

    if (avoidTitleEl) avoidTitleEl.textContent = copyLabels.avoid;
    if (avoidBodyEl) avoidBodyEl.textContent = data.how_to_avoid || '';
  }

  function init() {
    const backBtn = document.getElementById('result-back-btn');
    const saveBtn = document.getElementById('result-save-btn');
    const testFixBtn = document.getElementById('result-test-fix-btn');
    const listenBtn = document.getElementById('result-listen-btn');
    const shareBtn = document.getElementById('result-share-btn');
    const duckBtn = document.getElementById('result-duck-btn');

    const speech = createSpeechHelper();
    global.BugBuddy.speech = speech;
    let isReadingResult = false;

    function resetListenBtn() {
      isReadingResult = false;
      if (listenBtn) {
        const tone = (currentEntry && currentEntry.requestPayload && currentEntry.requestPayload.lang_mode) || 'hinglish';
        listenBtn.textContent = (resolveTitles(tone).listen) || 'Listen';
        listenBtn.setAttribute('aria-pressed', 'false');
      }
    }

    if (testFixBtn) {
      testFixBtn.addEventListener('click', () => {
        if (!currentEntry || !global.BugBuddy.runner) return;
        speech.stop();
        resetListenBtn();
        const fixedCode = (currentEntry.data && currentEntry.data.fixed_code) || '';
        const runLang = mapDetectedLangToRunner(
          currentEntry.data && currentEntry.data.detected_language,
          currentEntry.requestPayload && currentEntry.requestPayload.language
        );
        if (!fixedCode || !runLang) return;
        global.BugBuddy.runner.run({
          code: fixedCode,
          language: runLang,
          lang_mode: (currentEntry.requestPayload && currentEntry.requestPayload.lang_mode) || 'hinglish',
          level: (currentEntry.requestPayload && currentEntry.requestPayload.level) || 'beginner'
        });
      });
    }

    if (listenBtn) {
      listenBtn.addEventListener('click', () => {
        if (!currentEntry) return;
        if (isReadingResult) {
          speech.stop();
          resetListenBtn();
          return;
        }
        const tone = (currentEntry.requestPayload && currentEntry.requestPayload.lang_mode) || 'hinglish';
        const d = currentEntry.data || {};
        const script = [d.what_happened, d.why_happened, d.fix_explanation, d.how_to_avoid].filter(Boolean).join('. ');
        if (speech.speak(script, tone, resetListenBtn)) {
          isReadingResult = true;
          listenBtn.textContent = (resolveTitles(tone).stopAudio) || 'Stop Audio';
          listenBtn.setAttribute('aria-pressed', 'true');
        }
      });
    }
    const exportMdBtn = document.getElementById('result-export-md-btn');
    const exportPdfBtn = document.getElementById('result-export-pdf-btn');
    const copyFixBtn = document.getElementById('result-copy-fix-btn');
    const copyOrigBtn = document.getElementById('result-copy-orig-btn');
    const diffToggleBtn = document.getElementById('result-diff-toggle-btn');
    const fullDiffBtn = document.getElementById('result-full-diff-btn');

    const diffModal = document.getElementById('diff-modal');
    const diffBackdrop = document.getElementById('diff-modal-backdrop');
    const diffCloseBtn = document.getElementById('diff-modal-close');
    const diffUnifiedBtn = document.getElementById('diff-modal-mode-unified');
    const diffSplitBtn = document.getElementById('diff-modal-mode-split');
    const diffCopyBtn = document.getElementById('diff-modal-copy-btn');

    function openLargeDiff() {
      if (!currentEntry || !diffModal) return;
      renderLargeDiffModal();
      diffModal.hidden = false;
      if (diffCloseBtn) diffCloseBtn.focus();
    }

    function closeLargeDiff() {
      if (!diffModal || diffModal.hidden) return;
      diffModal.hidden = true;
      if (fullDiffBtn) fullDiffBtn.focus();
    }

    if (backBtn) {
      backBtn.addEventListener('click', () => {
        speech.stop();
        resetListenBtn();
        global.BugBuddy.router.navigate('home');
      });
    }

    if (saveBtn) {
      saveBtn.addEventListener('click', async () => {
        if (!currentEntry || !global.BugBuddy.db) return;
        const targetId = currentEntry.savedId || currentEntry.id;
        currentEntry.isSaved = !currentEntry.isSaved;
        if (currentEntry.isSaved) {
          await global.BugBuddy.db.add('saved', buildSavedRecord(currentEntry));
        } else {
          await global.BugBuddy.db.delete('saved', targetId);
        }
        renderCurrent();
        if (global.BugBuddy.records) {
          global.BugBuddy.records.renderSaved();
        }
      });
    }

    if (diffToggleBtn) {
      diffToggleBtn.addEventListener('click', () => {
        if (!currentEntry) return;
        isDiffMode = !isDiffMode;
        renderCurrent();
      });
    }

    if (copyFixBtn) {
      copyFixBtn.addEventListener('click', () => {
        if (!currentEntry) return;
        const tone = currentEntry.requestPayload.lang_mode || 'hinglish';
        const labels = resolveTitles(tone);
        copyTextSafe(currentEntry.data.fixed_code || '', copyFixBtn, labels.copyFix, labels.copied);
      });
    }

    if (copyOrigBtn) {
      copyOrigBtn.addEventListener('click', () => {
        if (!currentEntry) return;
        const tone = currentEntry.requestPayload.lang_mode || 'hinglish';
        const labels = resolveTitles(tone);
        copyTextSafe(currentEntry.requestPayload.code || '', copyOrigBtn, labels.copyCode, labels.copied);
      });
    }

    if (exportMdBtn) {
      exportMdBtn.addEventListener('click', () => {
        if (!currentEntry) return;
        downloadMarkdown(currentEntry);
        exportMdBtn.textContent = 'Exported!';
        global.setTimeout(() => {
          exportMdBtn.textContent = 'Export .md';
        }, 1400);
      });
    }

    if (exportPdfBtn) {
      exportPdfBtn.addEventListener('click', () => {
        if (!currentEntry) return;
        if (typeof global.print === 'function') {
          global.print();
        }
      });
    }

    if (shareBtn) {
      shareBtn.addEventListener('click', async () => {
        if (!currentEntry) return;
        const shareUrl = buildShareUrl(currentEntry);
        if (global.navigator && typeof global.navigator.share === 'function') {
          try {
            await global.navigator.share({
              title: 'BugBuddy Fix',
              text: (currentEntry.data && currentEntry.data.what_happened) || 'Check out this fix on BugBuddy',
              url: shareUrl
            });
            return;
          } catch (err) {
            if (err && err.name === 'AbortError') return;
          }
        }
        await copyTextSafe(shareUrl, shareBtn, 'Share link', 'Link copied!');
      });
    }

    if (duckBtn) {
      duckBtn.addEventListener('click', () => {
        if (global.BugBuddy.duck && currentEntry) {
          global.BugBuddy.duck.open({
            code: (currentEntry.requestPayload && currentEntry.requestPayload.code) || '',
            contextError: (currentEntry.data && currentEntry.data.what_happened) || ''
          });
        }
      });
    }

    if (fullDiffBtn) {
      fullDiffBtn.addEventListener('click', openLargeDiff);
    }
    if (diffCloseBtn) {
      diffCloseBtn.addEventListener('click', closeLargeDiff);
    }
    if (diffBackdrop) {
      diffBackdrop.addEventListener('click', closeLargeDiff);
    }
    if (diffUnifiedBtn) {
      diffUnifiedBtn.addEventListener('click', () => {
        largeDiffMode = 'unified';
        renderLargeDiffModal();
      });
    }
    if (diffSplitBtn) {
      diffSplitBtn.addEventListener('click', () => {
        largeDiffMode = 'split';
        renderLargeDiffModal();
      });
    }
    if (diffCopyBtn) {
      diffCopyBtn.addEventListener('click', () => {
        if (!currentEntry) return;
        const tone = currentEntry.requestPayload.lang_mode === 'english' ? 'english' : 'hinglish';
        const labels = TITLES[tone];
        copyTextSafe(currentEntry.data.fixed_code || '', diffCopyBtn, labels.copyFix, labels.copied);
      });
    }
    global.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        closeLargeDiff();
      }
    });

    if (global.addEventListener) {
      global.addEventListener('hashchange', loadFromShareHash);
    }
    loadFromShareHash();
  }

  function loadFromShareHash() {
    const rawHash = (global.location && global.location.hash) || '';
    if (!rawHash.startsWith('#result?')) return false;
    try {
      const decoded = decodeShareHash(rawHash);
      if (!decoded) return false;
      reopen({
        id: `shared_${Date.now()}`,
        savedId: `shared_${Date.now()}`,
        result: decoded.res,
        requestPayload: decoded.req || {},
        timestamp: Date.now()
      });
      return true;
    } catch (_err) {
      return false;
    }
  }

  async function refreshSaveState() {
    if (!currentEntry || !global.BugBuddy.db) return;
    const found = await global.BugBuddy.db.get('saved', currentEntry.savedId || currentEntry.id);
    currentEntry.isSaved = Boolean(found);
    renderCurrent();
  }

  async function show(data, requestPayload) {
    const req = requestPayload || {};
    const res = data || {};
    isDiffMode = !isExampleFixInsteadOfPatch(req.code, res.fixed_code);
    const now = Date.now();
    const recordId = `hist_${now}_${Math.random().toString(36).slice(2, 6)}`;
    currentEntry = {
      id: recordId,
      savedId: recordId,
      timestamp: now,
      data: res,
      requestPayload: req,
      isSaved: false
    };

    renderCurrent();
    global.BugBuddy.router.navigate('result');
    global.scrollTo(0, 0);

    if (global.BugBuddy.db) {
      await global.BugBuddy.db.add('history', {
        id: recordId,
        savedId: recordId,
        code: (requestPayload && requestPayload.code) || '',
        language: (data && data.detected_language) || (requestPayload && requestPayload.language) || 'Code',
        requestPayload: requestPayload || {},
        result: data || {},
        timestamp: now
      });
      if (global.BugBuddy.records) {
        global.BugBuddy.records.renderHistory();
      }
    }
  }

  async function reopen(storedEntry) {
    if (!storedEntry) return;
    const res = storedEntry.result || storedEntry.data || {};
    const req = storedEntry.requestPayload || {};
    isDiffMode = !isExampleFixInsteadOfPatch(req.code, res.fixed_code);
    const savedId = storedEntry.savedId || storedEntry.id;
    let isSaved = false;
    if (global.BugBuddy.db && savedId) {
      isSaved = Boolean(await global.BugBuddy.db.get('saved', savedId));
    }

    currentEntry = {
      id: storedEntry.id,
      savedId,
      timestamp: storedEntry.timestamp || Date.now(),
      data: storedEntry.result || storedEntry.data || {},
      requestPayload: storedEntry.requestPayload || {},
      isSaved
    };

    renderCurrent();
    global.BugBuddy.router.navigate('result');
    global.scrollTo(0, 0);
  }

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.copyText = copyTextSafe;
  global.BugBuddy.result = {
    init,
    show,
    reopen,
    refreshSaveState,
    computeLineDiff,
    buildMarkdownReport,
    buildShareUrl,
    decodeShareHash,
    loadFromShareHash,
    isExampleFixInsteadOfPatch,
    resolveTitles,
    mapDetectedLangToRunner,
    getCurrent: () => currentEntry
  };
})(window);
