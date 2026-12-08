/**
 * BugBuddy State Store
 * Holds user preferences and lightweight UI state with safe localStorage persistence.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'bugbuddy_prefs_v1';
  const MAX_INPUT_LENGTH = 10000;

  const DEFAULT_STATE = {
    theme: 'dark',
    tone: 'hinglish',
    level: 'beginner',
    language: 'auto',
    inputMethod: 'type'
  };

  function loadPrefs() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_STATE };
      const parsed = JSON.parse(raw);
      const allowedTones = ['hinglish', 'english', 'hindi'];
      return {
        theme: parsed.theme === 'light' ? 'light' : 'dark',
        tone: allowedTones.includes(parsed.tone) ? parsed.tone : 'hinglish',
        level: parsed.level === 'pro' ? 'pro' : 'beginner',
        language: typeof parsed.language === 'string' ? parsed.language : 'auto',
        inputMethod: 'type'
      };
    } catch (_err) {
      return { ...DEFAULT_STATE };
    }
  }

  function savePrefs(state) {
    try {
      global.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          theme: state.theme,
          tone: state.tone,
          level: state.level,
          language: state.language
        })
      );
    } catch (_err) {
      // Ignore storage quota or private-browsing errors cleanly.
    }
  }

  const state = loadPrefs();

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.constants = {
    MAX_INPUT_LENGTH
  };
  global.BugBuddy.state = {
    getAll() {
      return { ...state };
    },
    get(key) {
      return state[key];
    },
    set(key, value) {
      state[key] = value;
      savePrefs(state);
      return state[key];
    }
  };
})(window);
