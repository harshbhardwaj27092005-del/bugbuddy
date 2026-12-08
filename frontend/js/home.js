/**
 * BugBuddy Home Screen Controller
 * Manages chip groups, language selector, clipboard paste, character limits, and input validation.
 */
(function (global) {
  'use strict';

  function getMessages(tone) {
    if (tone === 'english') {
      return {
        emptyError: 'Please type or paste an error message or code snippet first.',
        maxLimit: 'Max limit of 10,000 characters reached. Extra text was trimmed.',
        pasteSuccess: 'Pasted from clipboard! Ready to inspect.',
        pasteEmpty: 'Your clipboard looks empty. Copy an error or code first.',
        pasteBlocked: 'Clipboard permission was blocked. Tap the box and press Ctrl+V (or Paste).',
        cleared: 'Input cleared.',
        runPreview: 'Code validated! Live Run output screen will connect in the upcoming step.',
        explainPreview: 'Input validated! Explanation Result screen & FastAPI backend will connect next.'
      };
    }

    return {
      emptyError: 'Pehle koi error message ya code snippet type ya paste karo!',
      maxLimit: '10,000 characters ki limit poori ho gayi hai. Extra text trim kar diya.',
      pasteSuccess: 'Clipboard se paste ho gaya! Ab Explain ya Run dabao.',
      pasteEmpty: 'Clipboard khali lag raha hai. Pehle koi error ya code copy karo.',
      pasteBlocked: 'Clipboard access nahi mila. Box mein tap karke Ctrl+V (ya Paste) karo.',
      cleared: 'Box clear ho gaya.',
      runPreview: 'Code validate ho gaya! Run output screen aage ke step mein connect hogi.',
      explainPreview: 'Input ready hai! Result screen aur FastAPI backend agle steps mein judega.'
    };
  }

  function init() {
    const { state, constants } = global.BugBuddy;
    const maxLen = constants.MAX_INPUT_LENGTH;

    const textarea = document.getElementById('error-input');
    const langSelect = document.getElementById('language-select');
    const charCountEl = document.getElementById('char-counter');
    const clearBtn = document.getElementById('clear-input-btn');
    const feedbackEl = document.getElementById('home-feedback');
    const feedbackTextEl = document.getElementById('home-feedback-text');
    const retryBtn = document.getElementById('home-retry-btn');
    const offlineMatchBtn = document.getElementById('home-offline-match-btn');
    const sampleButtons = document.querySelectorAll('[data-sample-bug]');
    const actionGuideEl = document.getElementById('action-guide');
    const langSupportNoteEl = document.getElementById('lang-run-support-note');
    const duckSubEl = document.getElementById('home-duck-sub');
    const runBtn = document.getElementById('run-btn');
    const explainBtn = document.getElementById('explain-btn');
    const kbRunBtn = document.getElementById('kb-run-btn');
    const kbExplainBtn = document.getElementById('kb-explain-btn');
    const explainBtnText = document.getElementById('explain-btn-text');
    const explainSpinner = document.getElementById('explain-spinner');
    const kbExplainBtnText = document.getElementById('kb-explain-btn-text');
    const kbExplainSpinner = document.getElementById('kb-explain-spinner');

    const toneButtons = document.querySelectorAll('[data-chip-group="tone"]');
    const levelButtons = document.querySelectorAll('[data-chip-group="level"]');
    const methodButtons = document.querySelectorAll('[data-input-method]');

    if (!textarea || !langSelect || !charCountEl || !feedbackEl) return;

    let activeFeedbackKey = null;
    let activeFeedbackKind = 'info';
    let isExplaining = false;
    let retryCallback = null;
    let matchedOfflineEntry = null;

    const UNSUPPORTED_RUN_LANG_LABELS = {
      cpp: 'C/C++',
      java: 'Java',
      sql: 'SQL'
    };

    function syncActionGuide() {
      const isEn = state.get('tone') === 'english';
      const selectedLang = langSelect ? langSelect.value : 'auto';
      const unsupportedLabel = UNSUPPORTED_RUN_LANG_LABELS[selectedLang] || '';

      if (duckSubEl) {
        duckSubEl.textContent = isEn
          ? 'Stuck on a bug? Talk it out step-by-step'
          : 'Atak gaye? Step-by-step baat karke bug pakdo';
      }

      if (langSupportNoteEl) {
        if (unsupportedLabel) {
          langSupportNoteEl.hidden = false;
          langSupportNoteEl.textContent = isEn
            ? `${unsupportedLabel} cannot execute inside the browser yet (only JavaScript, HTML/CSS, and Python run live). Tap Explain Error to debug ${unsupportedLabel}.`
            : `${unsupportedLabel} abhi browser mein run nahi hota (sirf JavaScript, HTML/CSS, aur Python chalte hain). ${unsupportedLabel} samajhne ke liye Explain Error dabao.`;
        } else {
          langSupportNoteEl.hidden = true;
          langSupportNoteEl.textContent = '';
        }
      }

      if (runBtn) {
        runBtn.textContent = unsupportedLabel ? 'Run (N/A)' : 'Run Code';
        runBtn.classList.toggle('btn--run-na', Boolean(unsupportedLabel));
        runBtn.title = unsupportedLabel
          ? `Run not available for ${unsupportedLabel}; use Explain Error`
          : 'Run runnable JS, HTML/CSS, or Python code';
      }

      if (kbRunBtn) {
        kbRunBtn.textContent = unsupportedLabel ? 'N/A' : 'Run';
      }

      if (!actionGuideEl) return;
      actionGuideEl.textContent = unsupportedLabel
        ? isEn
          ? `Live Run is only for JS, HTML/CSS & Python — use Explain Error for ${unsupportedLabel}.`
          : `Live Run sirf JS, HTML/CSS aur Python ke liye hai — ${unsupportedLabel} ke liye Explain Error use karo.`
        : isEn
          ? 'Run Code: execute JS, HTML/CSS, or Python  •  Explain Error: explain & fix errors or tracebacks'
          : 'Run Code: apna code chalao (JS/HTML/Python)  •  Explain Error: error, traceback ya buggy code samjho';
    }

    function setBannerContent(message, kind, onRetry, offlineEntry) {
      activeFeedbackKind = kind;
      if (feedbackTextEl) {
        feedbackTextEl.textContent = String(message || '');
      } else {
        feedbackEl.textContent = String(message || '');
      }
      retryCallback = typeof onRetry === 'function' ? onRetry : null;
      matchedOfflineEntry = offlineEntry || null;
      if (retryBtn) {
        retryBtn.hidden = !retryCallback;
        retryBtn.textContent = 'Retry';
      }
      if (offlineMatchBtn) {
        if (matchedOfflineEntry) {
          const isEn = state.get('tone') === 'english';
          offlineMatchBtn.textContent = isEn
            ? `Offline Fix: ${matchedOfflineEntry.title}`
            : `Offline Match: ${matchedOfflineEntry.title}`;
          offlineMatchBtn.hidden = false;
        } else {
          offlineMatchBtn.hidden = true;
        }
      }
      feedbackEl.className = `feedback-banner feedback-banner--${kind}`;
      feedbackEl.hidden = false;
      textarea.classList.toggle('code-textarea--error', kind === 'error');
    }

    function showFeedback(messageKey, kind) {
      const msgs = getMessages(state.get('tone'));
      activeFeedbackKey = messageKey;
      setBannerContent(msgs[messageKey] || '', kind, null, null);
    }

    function showRawFeedback(rawMessage, kind, onRetry, offlineEntry) {
      activeFeedbackKey = null;
      setBannerContent(rawMessage, kind, onRetry, offlineEntry);
    }

    function setLoading(loading) {
      isExplaining = loading;
      const loadingLabel = state.get('tone') === 'english' ? 'Explaining...' : 'Samjha rahe hain...';
      const defaultLabel = 'Explain Error';

      if (explainBtn) explainBtn.disabled = loading;
      if (runBtn) runBtn.disabled = loading;
      if (kbExplainBtn) kbExplainBtn.disabled = loading;
      if (kbRunBtn) kbRunBtn.disabled = loading;

      if (explainSpinner) explainSpinner.hidden = !loading;
      if (kbExplainSpinner) kbExplainSpinner.hidden = !loading;
      if (explainBtnText) explainBtnText.textContent = loading ? loadingLabel : defaultLabel;
      if (kbExplainBtnText) kbExplainBtnText.textContent = loading ? loadingLabel : defaultLabel;
    }

    function clearFeedback() {
      activeFeedbackKey = null;
      retryCallback = null;
      matchedOfflineEntry = null;
      feedbackEl.hidden = true;
      if (feedbackTextEl) feedbackTextEl.textContent = '';
      if (retryBtn) retryBtn.hidden = true;
      if (offlineMatchBtn) offlineMatchBtn.hidden = true;
      textarea.classList.remove('code-textarea--error');
    }

    if (offlineMatchBtn) {
      offlineMatchBtn.addEventListener('click', () => {
        if (matchedOfflineEntry && global.BugBuddy.library && typeof global.BugBuddy.library.openEntry === 'function') {
          global.BugBuddy.library.openEntry(matchedOfflineEntry);
        }
      });
    }

    sampleButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const sampleCode = btn.getAttribute('data-sample-code') || '';
        const sampleLang = btn.getAttribute('data-sample-lang') || 'auto';
        textarea.value = sampleCode;
        if (langSelect) {
          langSelect.value = sampleLang;
          state.set('language', sampleLang);
          syncActionGuide();
        }
        clearFeedback();
        updateCounterAndClamp();
        textarea.focus();
      });
    });

    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        if (typeof retryCallback === 'function' && !isExplaining) {
          retryCallback();
        }
      });
    }

    function syncChipGroup(buttons, activeValue) {
      buttons.forEach((btn) => {
        const isMatch = btn.getAttribute('data-chip-value') === activeValue;
        btn.classList.toggle('chip--active', isMatch);
        btn.setAttribute('aria-pressed', String(isMatch));
      });
    }

    function setActiveMethod(methodName) {
      state.set('inputMethod', methodName);
      methodButtons.forEach((btn) => {
        if (btn.disabled) return;
        const isMatch = btn.getAttribute('data-input-method') === methodName;
        btn.classList.toggle('method-btn--active', isMatch);
        btn.setAttribute('aria-pressed', String(isMatch));
      });
    }

    function updateCounterAndClamp() {
      let val = textarea.value;
      if (val.length > maxLen) {
        val = val.slice(0, maxLen);
        textarea.value = val;
        showFeedback('maxLimit', 'error');
      }

      const len = val.length;
      charCountEl.textContent = `${len.toLocaleString('en-US')} / 10,000`;
      charCountEl.classList.toggle('char-counter--limit', len >= maxLen);
      if (clearBtn) {
        clearBtn.hidden = len === 0;
      }
    }

    function validateBeforeSubmit() {
      const trimmed = textarea.value.trim();
      if (!trimmed) {
        showFeedback('emptyError', 'error');
        textarea.focus();
        return false;
      }
      if (textarea.value.length > maxLen) {
        textarea.value = textarea.value.slice(0, maxLen);
        updateCounterAndClamp();
        showFeedback('maxLimit', 'error');
        return false;
      }
      return true;
    }

    // Restore initial saved chip/language state
    syncChipGroup(toneButtons, state.get('tone'));
    syncChipGroup(levelButtons, state.get('level'));
    langSelect.value = state.get('language');
    setActiveMethod('type');
    updateCounterAndClamp();
    syncActionGuide();

    // Tone chip group (Hinglish / English)
    toneButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-chip-value');
        if (!val) return;
        state.set('tone', val);
        syncChipGroup(toneButtons, val);
        syncActionGuide();
        if (activeFeedbackKey && !feedbackEl.hidden) {
          showFeedback(activeFeedbackKey, activeFeedbackKind);
        }
        if (global.BugBuddy.library) {
          global.BugBuddy.library.refresh();
        }
        if (global.BugBuddy.records) {
          global.BugBuddy.records.refreshAll();
        }
        if (global.BugBuddy.challenge) {
          global.BugBuddy.challenge.refresh();
        }
      });
    });

    // Level chip group (Beginner / Pro)
    levelButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-chip-value');
        if (!val) return;
        state.set('level', val);
        syncChipGroup(levelButtons, val);
      });
    });

    // Language select
    langSelect.addEventListener('change', () => {
      state.set('language', langSelect.value);
      syncActionGuide();
    });

    // Input method buttons (Type, Paste, Photo, Voice)
    methodButtons.forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const method = btn.getAttribute('data-input-method');

        if (method === 'type') {
          setActiveMethod('type');
          textarea.focus();
          return;
        }

        if (method === 'paste') {
          setActiveMethod('paste');
          if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
            showFeedback('pasteBlocked', 'info');
            textarea.focus();
            return;
          }
          try {
            const clipText = await navigator.clipboard.readText();
            if (!clipText || !clipText.trim()) {
              showFeedback('pasteEmpty', 'info');
              return;
            }
            if (clipText.length > maxLen) {
              textarea.value = clipText.slice(0, maxLen);
              updateCounterAndClamp();
              showFeedback('maxLimit', 'error');
            } else {
              textarea.value = clipText;
              updateCounterAndClamp();
              showFeedback('pasteSuccess', 'success');
            }
            textarea.focus();
          } catch (_err) {
            showFeedback('pasteBlocked', 'info');
            textarea.focus();
          }
        }
      });
    });

    // Live textarea input handling
    textarea.addEventListener('input', () => {
      if (feedbackEl && !feedbackEl.hidden && textarea.value.trim().length > 0) {
        clearFeedback();
      }
      updateCounterAndClamp();
    });

    // Clear button
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        textarea.value = '';
        updateCounterAndClamp();
        setActiveMethod('type');
        showFeedback('cleared', 'info');
        textarea.focus();
      });
    }

    function handleRun() {
      if (isExplaining) return false;
      if (!validateBeforeSubmit()) return false;
      clearFeedback();
      if (global.BugBuddy.runner) {
        global.BugBuddy.runner.run({
          code: textarea.value,
          language: state.get('language') || 'auto',
          lang_mode: state.get('tone') || 'hinglish',
          level: state.get('level') || 'beginner'
        });
      }
      return true;
    }

    function stageMessage(stage, tone) {
      const isEn = tone === 'english';
      if (stage === 'waking') {
        return isEn
          ? 'Waking up BugBuddy AI server (may take a few seconds)...'
          : 'AI server wake up ho raha hai, kuch seconds rukho...';
      }
      if (stage === 'slow') {
        return isEn
          ? 'Still generating explanation (timeout at 35s)...'
          : 'Jawab taiyar ho raha hai (35s timeout)...';
      }
      return isEn
        ? 'Analyzing your code and generating explanation...'
        : 'AI explanation taiyar ho raha hai...';
    }

    async function handleExplain() {
      if (isExplaining) return false;
      if (!validateBeforeSubmit()) return false;

      clearFeedback();
      const tone = state.get('tone') || 'hinglish';
      const requestPayload = {
        code: textarea.value,
        language: state.get('language') || 'auto',
        lang_mode: tone,
        level: state.get('level') || 'beginner'
      };

      setLoading(true);
      try {
        const resultData = await global.BugBuddy.api.explainError(requestPayload, {
          timeoutMs: 35000,
          onStageChange: (stage) => {
            if (isExplaining) {
              showRawFeedback(stageMessage(stage, tone), 'info');
            }
          }
        });
        setLoading(false);
        clearFeedback();
        if (global.BugBuddy.result) {
          global.BugBuddy.result.show(resultData, requestPayload);
        }
        return true;
      } catch (err) {
        setLoading(false);
        const matches = (global.BugBuddy.library && typeof global.BugBuddy.library.findBestMatches === 'function')
          ? global.BugBuddy.library.findBestMatches(textarea.value, requestPayload.language, 1)
          : [];
        showRawFeedback(
          (err && err.message) || getMessages(tone).emptyError,
          'error',
          handleExplain,
          matches[0] || null
        );
        return false;
      }
    }

    // Run & Explain buttons (validate now; Result & Run views wired in next steps)
    if (runBtn) {
      runBtn.addEventListener('click', handleRun);
    }

    if (explainBtn) {
      explainBtn.addEventListener('click', handleExplain);
    }

    if (global.BugBuddy.inputTools) {
      global.BugBuddy.inputTools.init({
        textarea,
        maxLen,
        getTone: () => state.get('tone'),
        onFeedback: showRawFeedback,
        onTextUpdated: updateCounterAndClamp,
        onMethodActive: setActiveMethod
      });
    }

    if (global.BugBuddy.keyboard) {
      global.BugBuddy.keyboard.init({
        onRun: handleRun,
        onExplain: handleExplain
      });
    }
  }

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.home = { init };
})(window);
