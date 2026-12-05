/**
 * BugBuddy API Client
 * Calls FastAPI POST /api/explain cleanly and maps failures to friendly messages.
 */
(function (global) {
  'use strict';

  function resolveApiBase() {
    if (typeof global.BUGBUDDY_API_BASE === 'string' && global.BUGBUDDY_API_BASE.trim()) {
      return global.BUGBUDDY_API_BASE.replace(/\/+$/, '');
    }

    const meta = document.querySelector && document.querySelector('meta[name="bugbuddy-api-base"]');
    const metaBase = meta && meta.getAttribute('content');
    if (metaBase && metaBase.trim()) {
      return metaBase.trim().replace(/\/+$/, '');
    }

    const host = global.location && global.location.hostname;
    if (host === 'localhost') {
      return 'http://localhost:8000';
    }
    if (host === '127.0.0.1' || !host) {
      return 'http://127.0.0.1:8000';
    }
    return '';
  }

  function friendlyNetworkError(tone) {
    if (tone === 'english') {
      return 'Could not connect to BugBuddy backend (http://127.0.0.1:8000). Make sure the FastAPI server is running.';
    }
    return 'BugBuddy backend se connect nahi ho paaya (port 8000). Check karo ki FastAPI server chal raha hai.';
  }

  async function postJson(endpointPath, bodyPayload, langMode) {
    const base = resolveApiBase();
    if (!base) {
      throw new Error(
        langMode === 'english'
          ? 'Backend API URL is not configured for this host yet.'
          : 'Is website host ke liye backend API URL abhi set nahi hai.'
      );
    }

    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeoutId = controller
      ? global.setTimeout(() => controller.abort(), 30000)
      : null;

    try {
      const response = await global.fetch(`${base}${endpointPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(bodyPayload),
        signal: controller ? controller.signal : undefined
      });

      let data = null;
      try {
        data = await response.json();
      } catch (_parseErr) {
        data = null;
      }

      if (!response.ok) {
        const msg =
          (data && (data.error || data.detail)) ||
          (langMode === 'english'
            ? `Server returned an error (${response.status}). Please try again.`
            : `Server ne error diya (${response.status}). Thodi der baad try karo.`);
        throw new Error(msg);
      }

      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error(
          langMode === 'english'
            ? 'Request timed out. Please try again.'
            : 'Request mein zyada time lag gaya. Dobara try karo.'
        );
      }
      if (err instanceof TypeError) {
        throw new Error(friendlyNetworkError(langMode));
      }
      throw err;
    } finally {
      if (timeoutId !== null) {
        global.clearTimeout(timeoutId);
      }
    }
  }

  async function explainError(payload) {
    return postJson(
      '/api/explain',
      {
        code: payload.code,
        language: payload.language,
        lang_mode: payload.lang_mode,
        level: payload.level
      },
      payload.lang_mode
    );
  }

  async function duckChat(payload) {
    return postJson(
      '/api/duck',
      {
        code: payload.code || '',
        message: payload.message,
        history: payload.history || [],
        lang_mode: payload.lang_mode || 'hinglish',
        level: payload.level || 'beginner'
      },
      payload.lang_mode
    );
  }

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.api = {
    resolveApiBase,
    explainError,
    duckChat
  };
})(window);
