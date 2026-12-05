/**
 * BugBuddy History & Saved Screens Controller (records.js)
 * Renders newest-first lists from IndexedDB, supports tap-to-reopen offline,
 * swipe/button delete, Clear All confirmation, and Saved bookmark management.
 */
(function (global) {
  'use strict';

  function formatTimestamp(ts) {
    if (!ts) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    try {
      return new Date(ts).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short'
      });
    } catch (_err) {
      return '';
    }
  }

  function attachSwipeToDelete(rowEl, onDelete) {
    let startX = 0;
    let startY = 0;
    let tracking = false;
    let currentDx = 0;

    rowEl.addEventListener('pointerdown', (event) => {
      if (event.target && event.target.closest && event.target.closest('button')) return;
      startX = event.clientX;
      startY = event.clientY;
      currentDx = 0;
      tracking = true;
    });

    rowEl.addEventListener('pointermove', (event) => {
      if (!tracking) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 12) {
        tracking = false;
        rowEl.style.transform = '';
        return;
      }
      if (dx < 0) {
        currentDx = dx;
        rowEl.style.transform = `translateX(${Math.max(dx, -110)}px)`;
      }
    });

    function finishSwipe() {
      if (!tracking) return;
      tracking = false;
      if (currentDx <= -72) {
        onDelete();
      } else {
        rowEl.style.transform = '';
      }
      currentDx = 0;
    }

    rowEl.addEventListener('pointerup', finishSwipe);
    rowEl.addEventListener('pointercancel', () => {
      tracking = false;
      currentDx = 0;
      rowEl.style.transform = '';
    });
  }

  function renderRecordList(options) {
    const {
      items,
      listEl,
      emptyTitle,
      emptyBody,
      actionLabel,
      enableSwipe,
      onOpen,
      onRemove
    } = options;

    listEl.textContent = '';

    if (!items.length) {
      const emptyCard = document.createElement('div');
      emptyCard.className = 'card';

      const heading = document.createElement('h2');
      heading.textContent = emptyTitle;

      const msg = document.createElement('p');
      msg.className = 'text-muted no-margin';
      msg.textContent = emptyBody;

      emptyCard.appendChild(heading);
      emptyCard.appendChild(msg);
      listEl.appendChild(emptyCard);
      return;
    }

    items.forEach((entry) => {
      const cardRow = document.createElement('article');
      cardRow.className = 'record-card';

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'record-card__open';

      const metaRow = document.createElement('div');
      metaRow.className = 'record-card__meta';

      const langPill = document.createElement('span');
      langPill.className = 'status-pill status-pill--info';
      langPill.textContent = entry.language || (entry.result && entry.result.detected_language) || 'Code';

      const timeEl = document.createElement('span');
      timeEl.className = 'record-card__time';
      timeEl.textContent = formatTimestamp(entry.timestamp);

      const titleEl = document.createElement('span');
      titleEl.className = 'record-card__title';
      titleEl.textContent =
        (entry.result && entry.result.what_happened) ||
        entry.title ||
        'Saved explanation';

      const codeLineEl = document.createElement('span');
      codeLineEl.className = 'record-card__code';
      const firstCodeLine = String(entry.code || (entry.requestPayload && entry.requestPayload.code) || '')
        .split('\n')[0]
        .trim();
      codeLineEl.textContent = firstCodeLine || '(empty)';

      metaRow.appendChild(langPill);
      metaRow.appendChild(timeEl);
      mainBtn.appendChild(metaRow);
      mainBtn.appendChild(titleEl);
      mainBtn.appendChild(codeLineEl);
      mainBtn.addEventListener('click', () => onOpen(entry));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'mini-btn record-card__delete';
      delBtn.textContent = actionLabel;
      delBtn.setAttribute('aria-label', `${actionLabel} ${titleEl.textContent}`);
      delBtn.addEventListener('click', () => onRemove(entry));

      cardRow.appendChild(mainBtn);
      cardRow.appendChild(delBtn);

      if (enableSwipe) {
        attachSwipeToDelete(cardRow, () => onRemove(entry));
      }

      listEl.appendChild(cardRow);
    });
  }

  function init() {
    const { db, state } = global.BugBuddy;

    const historyListEl = document.getElementById('history-cards-list');
    const historyClearBtn = document.getElementById('history-clear-btn');
    const historyConfirmBox = document.getElementById('history-clear-confirm');
    const historyConfirmYes = document.getElementById('history-clear-yes');
    const historyConfirmCancel = document.getElementById('history-clear-cancel');

    const savedListEl = document.getElementById('saved-cards-list');
    const savedCountEl = document.getElementById('saved-count-pill');

    if (!db) return null;

    function getTone() {
      return state && state.get('tone') === 'english' ? 'english' : 'hinglish';
    }

    function openStoredEntry(entry) {
      if (!global.BugBuddy.result) return;
      global.BugBuddy.result.reopen({
        id: entry.id,
        savedId: entry.savedId || entry.id,
        result: entry.result || entry.data || {},
        requestPayload: entry.requestPayload || {
          code: entry.code || '',
          language: entry.language || 'auto',
          lang_mode: getTone(),
          level: 'beginner'
        },
        timestamp: entry.timestamp
      });
    }

    async function renderHistory() {
      if (!historyListEl) return;
      const items = await db.list('history');
      const tone = getTone();

      if (historyClearBtn) {
        historyClearBtn.hidden = items.length === 0;
      }
      if (items.length === 0 && historyConfirmBox) {
        historyConfirmBox.hidden = true;
      }

      renderRecordList({
        items,
        listEl: historyListEl,
        emptyTitle: tone === 'english' ? 'No history yet' : 'Abhi koi history nahi hai',
        emptyBody:
          tone === 'english'
            ? 'Explain any error on Home and it will be saved here offline automatically.'
            : 'Home par koi bhi error Explain karo — wo apne aap offline yahan save ho jayega.',
        actionLabel: 'Delete',
        enableSwipe: true,
        onOpen: openStoredEntry,
        onRemove: async (entry) => {
          await db.delete('history', entry.id);
          await renderHistory();
        }
      });
    }

    async function renderSaved() {
      if (!savedListEl) return;
      const items = await db.list('saved');
      const tone = getTone();

      if (savedCountEl) {
        savedCountEl.textContent = `${items.length} saved`;
      }

      renderRecordList({
        items,
        listEl: savedListEl,
        emptyTitle: tone === 'english' ? 'No saved bookmarks' : 'Abhi kuch save nahi kiya',
        emptyBody:
          tone === 'english'
            ? 'Tap Save on any explanation or Error Library card to bookmark it for revision.'
            : 'Kisi bhi explanation ya Error Library card par Save dabao — exam revision ke liye yahan milega.',
        actionLabel: 'Remove',
        enableSwipe: false,
        onOpen: openStoredEntry,
        onRemove: async (entry) => {
          await db.delete('saved', entry.id);
          await renderSaved();
          if (global.BugBuddy.result && global.BugBuddy.result.refreshSaveState) {
            await global.BugBuddy.result.refreshSaveState();
          }
          if (global.BugBuddy.library) {
            global.BugBuddy.library.refresh();
          }
        }
      });
    }

    async function refreshAll() {
      await renderHistory();
      await renderSaved();
    }

    if (historyClearBtn && historyConfirmBox) {
      historyClearBtn.addEventListener('click', () => {
        historyConfirmBox.hidden = false;
      });
    }

    if (historyConfirmCancel && historyConfirmBox) {
      historyConfirmCancel.addEventListener('click', () => {
        historyConfirmBox.hidden = true;
      });
    }

    if (historyConfirmYes && historyConfirmBox) {
      historyConfirmYes.addEventListener('click', async () => {
        await db.clear('history');
        historyConfirmBox.hidden = true;
        await renderHistory();
      });
    }

    global.addEventListener('hashchange', () => {
      if (global.location.hash === '#history') renderHistory();
      if (global.location.hash === '#saved') renderSaved();
    });

    refreshAll();

    return {
      renderHistory,
      renderSaved,
      refreshAll
    };
  }

  let controller = null;

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.records = {
    init() {
      controller = init();
      return controller;
    },
    refreshAll() {
      return controller ? controller.refreshAll() : Promise.resolve();
    },
    renderHistory() {
      return controller ? controller.renderHistory() : Promise.resolve();
    },
    renderSaved() {
      return controller ? controller.renderSaved() : Promise.resolve();
    }
  };
})(window);
