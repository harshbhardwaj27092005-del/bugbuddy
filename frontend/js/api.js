/**
 * BugBuddy API Client
 * Calls FastAPI POST /api/explain and /api/duck with staged loading feedback & clean timeouts.
 */
(function (global) {
  'use strict';

  const DEFAULT_TIMEOUT_MS = 35000;

  function resolveApiBase() {
    if (typeof global.BUGBUDDY_API_BASE === 'string' && global.BUGBUDDY_API_BASE.trim()) {
      return global.BUGBUDDY_API_BASE.replace(/\/+$/, '');
    }

    const host = global.location && global.location.hostname;
    if (host === 'localhost') {
      return 'http://localhost:8000';
    }
    if (host === '127.0.0.1' || !host) {
      return 'http://127.0.0.1:8000';
    }

    const meta = document.querySelector && document.querySelector('meta[name="bugbuddy-api-base"]');
    const metaBase = meta && meta.getAttribute('content');
    if (metaBase && metaBase.trim()) {
      return metaBase.trim().replace(/\/+$/, '');
    }

    return '';
  }

  function friendlyNetworkError(tone) {
    if (tone === 'english') {
      return 'Could not reach BugBuddy backend. Check your connection and tap Retry.';
    }
    return 'BugBuddy backend se connect nahi ho paaya. Internet check karke Retry dabao.';
  }

  async function postJson(endpointPath, bodyPayload, langMode, options) {
    const opts = options || {};
    const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : DEFAULT_TIMEOUT_MS;
    const onStageChange = typeof opts.onStageChange === 'function' ? opts.onStageChange : null;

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
      ? global.setTimeout(() => controller.abort(), timeoutMs)
      : null;

    const stageTimers = [];
    if (onStageChange) {
      onStageChange('start');
      stageTimers.push(global.setTimeout(() => onStageChange('waking'), 4500));
      stageTimers.push(global.setTimeout(() => onStageChange('slow'), 13000));
    }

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
            ? `Server returned an error (${response.status}). Please tap Retry.`
            : `Server ne error diya (${response.status}). Retry dabake dobara try karo.`);
        throw new Error(msg);
      }

      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        const timeoutErr = new Error(
          langMode === 'english'
            ? 'Explanation timed out after 35s. Your input is preserved — tap Retry.'
            : '35 second mein jawab nahi aaya. Tumhara code/error safe hai — Retry dabao.'
        );
        timeoutErr.isTimeout = true;
        throw timeoutErr;
      }
      if (err instanceof TypeError) {
        throw new Error(friendlyNetworkError(langMode));
      }
      throw err;
    } finally {
      if (timeoutId !== null) {
        global.clearTimeout(timeoutId);
      }
      stageTimers.forEach((id) => global.clearTimeout(id));
    }
  }

  async function explainError(payload, options) {
    return postJson(
      '/api/explain',
      {
        code: payload.code,
        language: payload.language,
        lang_mode: payload.lang_mode,
        level: payload.level
      },
      payload.lang_mode,
      options
    );
  }

  async function duckChat(payload, options) {
    return postJson(
      '/api/duck',
      {
        code: payload.code || '',
        message: payload.message,
        history: payload.history || [],
        lang_mode: payload.lang_mode || 'hinglish',
        level: payload.level || 'beginner'
      },
      payload.lang_mode,
      options
    );
  }

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.api = {
    resolveApiBase,
    explainError,
    duckChat
  };
})(window);
