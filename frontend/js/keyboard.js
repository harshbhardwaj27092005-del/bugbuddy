/**
 * BugBuddy Mobile Keyboard Controller (Screen 4)
 * Handles visualViewport tracking, symbol insertion without closing keyboard,
 * and expanding the code textarea while docking the quick-action bar.
 */
(function (global) {
  'use strict';

  function insertAtCursor(textarea, insertText, cursorOffset, maxLen) {
    const start = typeof textarea.selectionStart === 'number'
      ? textarea.selectionStart
      : textarea.value.length;
    const end = typeof textarea.selectionEnd === 'number'
      ? textarea.selectionEnd
      : textarea.value.length;

    const before = textarea.value.slice(0, start);
    const selected = textarea.value.slice(start, end);
    const after = textarea.value.slice(end);

    const isPairWrapper =
      selected.length > 0 && insertText.length === 2 && cursorOffset === 1;

    let replacement = insertText;
    let nextCursor = start + cursorOffset;

    if (isPairWrapper) {
      replacement = insertText[0] + selected + insertText[1];
      nextCursor = start + replacement.length;
    }

    let nextValue = before + replacement + after;
    if (nextValue.length > maxLen) {
      nextValue = nextValue.slice(0, maxLen);
      nextCursor = Math.min(nextCursor, maxLen);
    }

    textarea.value = nextValue;
    if (typeof textarea.setSelectionRange === 'function') {
      textarea.setSelectionRange(nextCursor, nextCursor);
    }

    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function init(options) {
    const opts = options || {};
    const { constants } = global.BugBuddy;
    const maxLen = constants.MAX_INPUT_LENGTH;

    const appShell = document.querySelector('.app-shell');
    const bottomNav = document.querySelector('.bottom-nav');
    const textarea = document.getElementById('error-input');
    const keyboardDock = document.getElementById('keyboard-dock');
    const doneBtn = document.getElementById('kb-done-btn');
    const clearBtn = document.getElementById('clear-input-btn');
    const kbRunBtn = document.getElementById('kb-run-btn');
    const kbExplainBtn = document.getElementById('kb-explain-btn');
    const symbolButtons = document.querySelectorAll('.sym-btn');

    if (!appShell || !textarea || !keyboardDock) return;

    let isKeyboardOpen = false;
    let blurTimer = null;

    function syncVisualViewport() {
      if (!isKeyboardOpen) return;
      const rootStyle = document.documentElement.style;
      const vv = global.visualViewport;

      if (vv) {
        const keyboardOffset = Math.max(
          0,
          Math.round(global.innerHeight - vv.height - vv.offsetTop)
        );
        rootStyle.setProperty('--vv-height', `${Math.round(vv.height)}px`);
        rootStyle.setProperty('--keyboard-offset', `${keyboardOffset}px`);
      } else {
        rootStyle.setProperty('--vv-height', `${global.innerHeight}px`);
        rootStyle.setProperty('--keyboard-offset', '0px');
      }
    }

    function openKeyboardMode() {
      if (blurTimer) {
        global.clearTimeout(blurTimer);
        blurTimer = null;
      }
      if (isKeyboardOpen) {
        syncVisualViewport();
        return;
      }

      isKeyboardOpen = true;
      appShell.classList.add('is-keyboard-open');
      keyboardDock.hidden = false;
      if (doneBtn) doneBtn.hidden = false;
      if (bottomNav) {
        bottomNav.setAttribute('aria-hidden', 'true');
      }
      syncVisualViewport();
    }

    function closeKeyboardMode() {
      if (blurTimer) {
        global.clearTimeout(blurTimer);
        blurTimer = null;
      }
      if (!isKeyboardOpen) return;

      isKeyboardOpen = false;
      appShell.classList.remove('is-keyboard-open');
      keyboardDock.hidden = true;
      if (doneBtn) doneBtn.hidden = true;
      if (bottomNav) {
        bottomNav.removeAttribute('aria-hidden');
      }

      const rootStyle = document.documentElement.style;
      rootStyle.removeProperty('--vv-height');
      rootStyle.removeProperty('--keyboard-offset');
    }

    textarea.addEventListener('focus', () => {
      openKeyboardMode();
    });

    textarea.addEventListener('blur', () => {
      if (blurTimer) global.clearTimeout(blurTimer);
      blurTimer = global.setTimeout(() => {
        const active = document.activeElement;
        if (active === textarea || (active && keyboardDock.contains(active))) {
          return;
        }
        closeKeyboardMode();
      }, 40);
    });

    textarea.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && isKeyboardOpen) {
        textarea.blur();
        closeKeyboardMode();
      }
    });

    if (doneBtn) {
      doneBtn.addEventListener('click', () => {
        textarea.blur();
        closeKeyboardMode();
      });
    }

    // Keep textarea focused when tapping Clear inside keyboard mode
    if (clearBtn) {
      clearBtn.addEventListener('pointerdown', (event) => {
        if (isKeyboardOpen) event.preventDefault();
      });
    }

    // Symbol buttons: insert via pointerdown + preventDefault so mobile keyboard never closes
    symbolButtons.forEach((btn) => {
      let handledByPointer = false;

      btn.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        handledByPointer = true;
        const insertText = btn.getAttribute('data-insert') || '';
        const offset = Number(btn.getAttribute('data-cursor-offset') || insertText.length);
        if (document.activeElement !== textarea) {
          textarea.focus();
        }
        insertAtCursor(textarea, insertText, offset, maxLen);
      });

      btn.addEventListener('click', (event) => {
        if (handledByPointer) {
          handledByPointer = false;
          return;
        }
        // Fallback for keyboard-only accessibility (Enter/Space)
        if (event.detail === 0) {
          const insertText = btn.getAttribute('data-insert') || '';
          const offset = Number(btn.getAttribute('data-cursor-offset') || insertText.length);
          insertAtCursor(textarea, insertText, offset, maxLen);
          textarea.focus();
        }
      });
    });

    function wireDockAction(button, callback) {
      if (!button || typeof callback !== 'function') return;
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
      });
      button.addEventListener('click', () => {
        if (textarea.value.trim().length > 0) {
          textarea.blur();
          closeKeyboardMode();
        } else {
          textarea.focus();
        }
        callback();
      });
    }

    wireDockAction(kbRunBtn, opts.onRun);
    wireDockAction(kbExplainBtn, opts.onExplain);

    if (global.visualViewport) {
      global.visualViewport.addEventListener('resize', syncVisualViewport);
      global.visualViewport.addEventListener('scroll', syncVisualViewport);
    } else {
      global.addEventListener('resize', syncVisualViewport);
    }

    global.addEventListener('hashchange', () => {
      if (global.location.hash && global.location.hash !== '#home') {
        closeKeyboardMode();
      }
    });

    return {
      open: openKeyboardMode,
      close: closeKeyboardMode,
      syncViewport: syncVisualViewport
    };
  }

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.keyboard = {
    init,
    insertAtCursor
  };
})(window);
