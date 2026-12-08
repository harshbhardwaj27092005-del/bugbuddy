/**
 * BugBuddy Offline Error Library (Screen 3)
 * Loads frontend/data/errors.json, runs Hinglish/English smart keyword+synonym search,
 * filters by coding language, and opens an accessible detail view with Bad vs Good examples.
 */
(function (global) {
  'use strict';

  const STOPWORDS = new Set([
    'mera', 'meri', 'mere', 'ye', 'yeh', 'kya', 'kyu', 'kyun', 'kaise', 'nahi',
    'na', 'ho', 'raha', 'rahi', 'rahe', 'hai', 'hain', 'tha', 'thi', 'ka', 'ki',
    'ke', 'ko', 'se', 'me', 'mein', 'par', 'pe', 'aur', 'aa', 'gaya', 'gayi',
    'kar', 'raha', 'is', 'are', 'the', 'my', 'not', 'working', 'a', 'an', 'in',
    'on', 'of', 'for', 'to', 'how', 'why', 'what', 'fix', 'error', 'problem'
  ]);

  const PHRASE_SYNONYMS = {
    'band nahi': ['infinite', 'loop', 'while', 'forever', 'recursion'],
    'ruk nahi': ['infinite', 'loop', 'while', 'forever', 'recursion'],
    'rukta nahi': ['infinite', 'loop', 'while', 'forever', 'recursion'],
    'chalta ja raha': ['infinite', 'loop', 'while', 'forever'],
    'bhul gaya': ['missing', 'semicolon', 'colon', 'expected'],
    'bhul gayi': ['missing', 'semicolon', 'colon', 'expected'],
    'dikh nahi': ['broken', 'img', 'image', 'src', 'path'],
    'tut gaya': ['unclosed', 'tag', 'layout', 'overflow'],
    'band nahi kiya': ['unclosed', 'tag', 'closing']
  };

  const TOKEN_SYNONYMS = {
    loop: ['loop', 'while', 'for', 'infinite'],
    infinite: ['infinite', 'forever', 'recursion', 'while'],
    band: ['infinite', 'unclosed', 'closing'],
    ruk: ['infinite', 'loop', 'while'],
    atak: ['infinite', 'loop', 'hang'],
    hang: ['infinite', 'loop', 'recursion'],
    freeze: ['infinite', 'loop', 'recursion'],
    semicolon: ['semicolon', ';', 'expected'],
    colon: ['colon', ':', 'syntaxerror'],
    khali: ['null', 'undefined', 'nullpointerexception', 'is null', 'empty'],
    null: ['null', 'nullpointerexception', 'is null', 'undefined'],
    undefined: ['undefined', 'referenceerror', 'not defined', 'not a function'],
    empty: ['null', 'undefined', 'is null'],
    indent: ['indentationerror', 'indent', 'space', 'tab'],
    space: ['indentationerror', 'indent', 'spacing', 'scanf'],
    spacing: ['indentationerror', 'indent', 'space'],
    array: ['array', 'list', 'index', 'bounds', 'out of bounds', 'out of range'],
    list: ['list', 'indexerror', 'array', 'out of range'],
    index: ['index', 'indexerror', 'out of range', 'out of bounds'],
    bahar: ['out of range', 'out of bounds', 'overflow'],
    zero: ['zero', 'zerodivisionerror', 'division'],
    divide: ['division', 'zerodivisionerror', 'integer division'],
    bhag: ['division', 'zerodivisionerror'],
    crash: ['segmentation fault', 'segfault', 'nullpointerexception'],
    pointer: ['segmentation fault', 'segfault', 'pointer', 'null'],
    segfault: ['segmentation fault', 'segfault'],
    string: ['str', 'string', 'equals', 'quotes'],
    jodna: ['concatenate', 'str', 'f-string'],
    tag: ['tag', 'unclosed tag', 'html'],
    photo: ['img', 'image', 'src', 'path'],
    image: ['img', 'image', 'src', 'path'],
    center: ['flexbox', 'align', 'justify', 'display flex'],
    beech: ['flexbox', 'center', 'align'],
    sql: ['sql', 'select', 'where', 'join', 'null'],
    table: ['sql', 'where', 'update', 'delete', 'primary key']
  };

  function expandQueryTokens(rawQuery) {
    const lower = String(rawQuery || '').toLowerCase().trim();
    if (!lower) return { rawLower: '', terms: [] };

    const expanded = new Set();

    Object.keys(PHRASE_SYNONYMS).forEach((phrase) => {
      if (lower.includes(phrase)) {
        PHRASE_SYNONYMS[phrase].forEach((syn) => expanded.add(syn));
      }
    });

    const words = lower
      .replace(/[^a-z0-9+;=_<>.#\-\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);

    words.forEach((word) => {
      if (STOPWORDS.has(word)) return;
      expanded.add(word);
      const syns = TOKEN_SYNONYMS[word];
      if (syns) {
        syns.forEach((s) => expanded.add(s));
      }
    });

    // If user typed only stopwords (rare), fall back to raw words
    if (expanded.size === 0) {
      words.forEach((w) => expanded.add(w));
    }

    return {
      rawLower: lower,
      terms: Array.from(expanded)
    };
  }

  function scoreEntry(entry, queryInfo) {
    if (!queryInfo.rawLower) return 1;

    const title = String(entry.title || '').toLowerCase();
    const lang = String(entry.language || '').toLowerCase();
    const tagsText = Array.isArray(entry.tags) ? entry.tags.join(' ').toLowerCase() : '';
    const causeHi = String((entry.cause && entry.cause.hinglish) || '').toLowerCase();
    const causeEn = String((entry.cause && entry.cause.english) || '').toLowerCase();
    const fixHi = String((entry.fix && entry.fix.hinglish) || '').toLowerCase();
    const fixEn = String((entry.fix && entry.fix.english) || '').toLowerCase();
    const bodyText = `${causeHi} ${causeEn} ${fixHi} ${fixEn}`;

    let score = 0;

    if (title.includes(queryInfo.rawLower)) score += 25;
    if (tagsText.includes(queryInfo.rawLower)) score += 18;
    if (bodyText.includes(queryInfo.rawLower)) score += 10;

    queryInfo.terms.forEach((term) => {
      if (title.includes(term)) score += 10;
      if (tagsText.includes(term)) score += 8;
      if (lang === term || lang.includes(term)) score += 5;
      if (bodyText.includes(term)) score += 3;
    });

    return score;
  }

  function searchErrors(entries, rawQuery, selectedLang) {
    const langFilter = String(selectedLang || 'All');
    const pool = langFilter === 'All'
      ? entries
      : entries.filter((e) => e.language === langFilter);

    const queryInfo = expandQueryTokens(rawQuery);
    if (!queryInfo.rawLower) {
      return pool;
    }

    return pool
      .map((entry) => ({ entry, score: scoreEntry(entry, queryInfo) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.entry);
  }

  const savedIdsCache = new Set();

  async function syncSavedCache() {
    if (!global.BugBuddy.db) return;
    const saved = await global.BugBuddy.db.list('saved');
    savedIdsCache.clear();
    saved.forEach((item) => savedIdsCache.add(item.id));
  }

  function isEntrySaved(id) {
    return savedIdsCache.has(`lib_${id}`);
  }

  async function toggleSavedEntry(entry, tone) {
    const savedId = `lib_${entry.id}`;
    if (!global.BugBuddy.db) return false;

    const exists = savedIdsCache.has(savedId);
    if (exists) {
      await global.BugBuddy.db.delete('saved', savedId);
      savedIdsCache.delete(savedId);
    } else {
      const record = {
        id: savedId,
        savedId,
        code: entry.example_bad || entry.title,
        language: entry.language,
        timestamp: Date.now(),
        requestPayload: {
          code: entry.example_bad || entry.title,
          language: entry.language,
          lang_mode: tone,
          level: 'beginner'
        },
        result: {
          detected_language: entry.language,
          what_happened: entry.title,
          why_happened: (entry.cause && entry.cause[tone]) || '',
          fix_explanation: (entry.fix && entry.fix[tone]) || '',
          fixed_code: entry.example_good || '',
          diff_summary: entry.title,
          how_to_avoid: (entry.fix && entry.fix[tone]) || ''
        }
      };
      await global.BugBuddy.db.add('saved', record);
      savedIdsCache.add(savedId);
    }

    if (global.BugBuddy.records) {
      await global.BugBuddy.records.renderSaved();
    }
    return !exists;
  }

  function init() {
    const { state } = global.BugBuddy;

    const listWrapEl = document.getElementById('library-list-wrap');
    const detailWrapEl = document.getElementById('library-detail-wrap');
    const searchInput = document.getElementById('library-search-input');
    const clearSearchBtn = document.getElementById('library-clear-search');
    const filterRow = document.getElementById('library-filter-row');
    const countEl = document.getElementById('library-count');
    const cardsListEl = document.getElementById('library-cards-list');
    const loadErrorEl = document.getElementById('library-load-error');

    const detailBackBtn = document.getElementById('library-detail-back');
    const detailSaveBtn = document.getElementById('library-detail-save');
    const detailLangEl = document.getElementById('library-detail-lang');
    const detailTitleEl = document.getElementById('library-detail-title');
    const detailCauseTitleEl = document.getElementById('library-detail-cause-title');
    const detailCauseEl = document.getElementById('library-detail-cause');
    const detailFixTitleEl = document.getElementById('library-detail-fix-title');
    const detailFixEl = document.getElementById('library-detail-fix');
    const detailBadEl = document.getElementById('library-detail-bad');
    const detailGoodEl = document.getElementById('library-detail-good');
    const copyBadBtn = document.getElementById('library-copy-bad');
    const copyGoodBtn = document.getElementById('library-copy-good');

    if (!cardsListEl || !searchInput || !filterRow) return null;

    let allErrors = [];
    let isLoaded = false;
    let loadPromise = null;
    let activeLang = 'All';
    let currentDetailEntry = null;

    function getTone() {
      return state.get('tone') === 'english' ? 'english' : 'hinglish';
    }

    function renderDetail() {
      if (!currentDetailEntry || !detailWrapEl || !listWrapEl) return;
      const entry = currentDetailEntry;
      const tone = getTone();

      listWrapEl.hidden = true;
      detailWrapEl.hidden = false;

      if (detailLangEl) detailLangEl.textContent = entry.language;
      if (detailTitleEl) detailTitleEl.textContent = entry.title;

      if (detailCauseTitleEl) {
        detailCauseTitleEl.textContent = tone === 'english' ? 'Why it happens' : 'Kyun hota hai?';
      }
      if (detailCauseEl) {
        detailCauseEl.textContent = (entry.cause && entry.cause[tone]) || '';
      }

      if (detailFixTitleEl) {
        detailFixTitleEl.textContent = tone === 'english' ? 'How to fix it' : 'Kaise fix karein?';
      }
      if (detailFixEl) {
        detailFixEl.textContent = (entry.fix && entry.fix[tone]) || '';
      }

      if (detailBadEl) detailBadEl.textContent = entry.example_bad || '';
      if (detailGoodEl) detailGoodEl.textContent = entry.example_good || '';

      if (detailSaveBtn) {
        const saved = isEntrySaved(entry.id);
        detailSaveBtn.textContent = saved ? 'Saved' : 'Save';
        detailSaveBtn.setAttribute('aria-pressed', String(saved));
        detailSaveBtn.classList.toggle('chip--active', saved);
      }
    }

    function renderList() {
      if (!listWrapEl || !detailWrapEl) return;
      const tone = getTone();
      const query = searchInput.value;
      const matches = searchErrors(allErrors, query, activeLang);

      if (clearSearchBtn) {
        clearSearchBtn.hidden = !query.trim();
      }

      if (countEl) {
        countEl.textContent = matches.length === 1
          ? '1 error found'
          : `${matches.length} errors${query.trim() ? ' found' : ' available offline'}`;
      }

      cardsListEl.textContent = '';

      if (matches.length === 0) {
        const emptyCard = document.createElement('div');
        emptyCard.className = 'card';

        const title = document.createElement('h2');
        title.textContent = tone === 'english' ? 'No matching error found' : 'Koi matching error nahi mila';

        const desc = document.createElement('p');
        desc.className = 'text-muted no-margin';
        desc.textContent = tone === 'english'
          ? 'Try another keyword like "semicolon", "null", "loop", or switch filter to All.'
          : 'Koi aur word try karo jaise "loop band nahi", "semicolon", "null", ya All chip select karo.';

        emptyCard.appendChild(title);
        emptyCard.appendChild(desc);
        cardsListEl.appendChild(emptyCard);
        return;
      }

      matches.forEach((entry) => {
        const cardBtn = document.createElement('button');
        cardBtn.type = 'button';
        cardBtn.className = 'library-card';
        cardBtn.setAttribute('aria-label', `${entry.language}: ${entry.title}`);

        const topRow = document.createElement('div');
        topRow.className = 'library-card__top';

        const titleEl = document.createElement('span');
        titleEl.className = 'library-card__title';
        titleEl.textContent = entry.title;

        const langTag = document.createElement('span');
        langTag.className = 'status-pill status-pill--info library-card__lang';
        langTag.textContent = entry.language;

        const descEl = document.createElement('p');
        descEl.className = 'library-card__desc';
        descEl.textContent = (entry.cause && entry.cause[tone]) || '';

        topRow.appendChild(titleEl);
        topRow.appendChild(langTag);
        cardBtn.appendChild(topRow);
        cardBtn.appendChild(descEl);

        cardBtn.addEventListener('click', () => {
          currentDetailEntry = entry;
          renderDetail();
          global.scrollTo(0, 0);
        });

        cardsListEl.appendChild(cardBtn);
      });
    }

    async function ensureLoaded() {
      if (isLoaded) return;
      if (loadPromise) return loadPromise;

      loadPromise = (async () => {
        try {
          const resp = await global.fetch('./data/errors.json');
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const data = await resp.json();
          allErrors = Array.isArray(data) ? data : [];
          isLoaded = true;
          if (loadErrorEl) loadErrorEl.hidden = true;
          renderList();
        } catch (_err) {
          if (loadErrorEl) {
            loadErrorEl.hidden = false;
            loadErrorEl.textContent =
              'Could not load offline library JSON. Open via http://localhost:5500 (not file://) or check frontend/data/errors.json.';
          }
        }
      })();
      return loadPromise;
    }

    // Filter chips
    const filterButtons = filterRow.querySelectorAll('[data-lib-lang]');
    filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const langVal = btn.getAttribute('data-lib-lang') || 'All';
        activeLang = langVal;
        filterButtons.forEach((other) => {
          const match = other === btn;
          other.classList.toggle('chip--active', match);
          other.setAttribute('aria-pressed', String(match));
        });
        renderList();
      });
    });

    searchInput.addEventListener('input', renderList);

    if (clearSearchBtn) {
      clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        renderList();
        searchInput.focus();
      });
    }

    if (detailBackBtn) {
      detailBackBtn.addEventListener('click', () => {
        currentDetailEntry = null;
        if (detailWrapEl) detailWrapEl.hidden = true;
        if (listWrapEl) listWrapEl.hidden = false;
      });
    }

    if (detailSaveBtn) {
      detailSaveBtn.addEventListener('click', async () => {
        if (!currentDetailEntry) return;
        await toggleSavedEntry(currentDetailEntry, getTone());
        renderDetail();
      });
    }

    if (copyBadBtn) {
      copyBadBtn.addEventListener('click', () => {
        if (!currentDetailEntry || !global.BugBuddy.copyText) return;
        global.BugBuddy.copyText(currentDetailEntry.example_bad || '', copyBadBtn, 'Copy', 'Copied!');
      });
    }

    if (copyGoodBtn) {
      copyGoodBtn.addEventListener('click', () => {
        if (!currentDetailEntry || !global.BugBuddy.copyText) return;
        global.BugBuddy.copyText(currentDetailEntry.example_good || '', copyGoodBtn, 'Copy', 'Copied!');
      });
    }

    // Load immediately when on #library or when switching to #library
    global.addEventListener('hashchange', () => {
      if (global.location.hash === '#library') {
        ensureLoaded();
      }
    });
    if (global.location.hash === '#library') {
      ensureLoaded();
    } else {
      // Pre-fetch quietly after startup so it's cached in memory for offline tab switches
      global.setTimeout(() => {
        ensureLoaded();
      }, 100);
    }

    syncSavedCache().then(() => {
      if (currentDetailEntry) renderDetail();
    });

    return {
      ensureLoaded,
      findMatches(rawQuery, langHint, limit) {
        if (!isLoaded || !allErrors.length) return [];
        const langMap = { python: 'Python', javascript: 'JavaScript', cpp: 'C', htmlcss: 'HTML', java: 'Java', sql: 'SQL' };
        const poolFilter = langHint && langMap[langHint] ? langMap[langHint] : 'All';
        let matches = searchErrors(allErrors, rawQuery, poolFilter);
        if (matches.length === 0 && poolFilter !== 'All') {
          matches = searchErrors(allErrors, rawQuery, 'All');
        }
        return matches.slice(0, limit || 2);
      },
      async openEntry(entry) {
        await ensureLoaded();
        const found = entry && entry.id ? (allErrors.find((e) => e.id === entry.id) || entry) : null;
        if (!found) return;
        currentDetailEntry = found;
        if (global.BugBuddy.router) {
          global.BugBuddy.router.navigate('library');
        } else {
          global.location.hash = '#library';
        }
        renderDetail();
        global.scrollTo(0, 0);
      },
      async refresh() {
        await syncSavedCache();
        if (currentDetailEntry) {
          renderDetail();
        } else if (isLoaded) {
          renderList();
        }
      }
    };
  }

  let controller = null;

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.library = {
    init() {
      controller = init();
      return controller;
    },
    refresh() {
      if (controller) controller.refresh();
    },
    findBestMatches(rawQuery, langHint, limit) {
      return controller ? controller.findMatches(rawQuery, langHint, limit) : [];
    },
    openEntry(entry) {
      return controller ? controller.openEntry(entry) : Promise.resolve();
    },
    searchErrors,
    expandQueryTokens
  };
})(window);
