/**
 * BugBuddy Application Bootstrap
 * Initializes theme toggle, hash routing, and active screens.
 */
(function (global) {
  'use strict';

  function applyTheme(theme) {
    const isLight = theme === 'light';
    const root = document.documentElement;
    const themeColorMeta = document.querySelector('meta[name="theme-color"]');
    const themeBtn = document.getElementById('theme-toggle-btn');
    const themeLabel = document.getElementById('theme-toggle-label');
    const moonIcon = document.getElementById('theme-icon-moon');
    const sunIcon = document.getElementById('theme-icon-sun');

    if (isLight) {
      root.setAttribute('data-theme', 'light');
    } else {
      root.removeAttribute('data-theme');
    }

    if (themeColorMeta) {
      themeColorMeta.setAttribute('content', isLight ? '#F4F7FA' : '#10151C');
    }

    if (themeBtn) {
      themeBtn.setAttribute('aria-pressed', String(isLight));
      themeBtn.setAttribute(
        'aria-label',
        isLight ? 'Switch to dark theme' : 'Switch to light theme'
      );
    }

    if (moonIcon) moonIcon.hidden = isLight;
    if (sunIcon) sunIcon.hidden = !isLight;

    if (themeLabel) {
      themeLabel.textContent = isLight ? 'Light' : 'Dark';
    }
  }

  function initThemeToggle() {
    const { state } = global.BugBuddy;
    const themeBtn = document.getElementById('theme-toggle-btn');

    applyTheme(state.get('theme'));

    if (!themeBtn) return;
    themeBtn.addEventListener('click', () => {
      const nextTheme = state.get('theme') === 'light' ? 'dark' : 'light';
      state.set('theme', nextTheme);
      applyTheme(nextTheme);
    });
  }

  function initPwa() {
    const installBtn = document.getElementById('install-pwa-btn');
    let deferredPrompt = null;

    const isStandalone =
      (global.matchMedia && global.matchMedia('(display-mode: standalone)').matches) ||
      Boolean(global.navigator && global.navigator.standalone);

    if (
      global.navigator &&
      'serviceWorker' in global.navigator &&
      global.location &&
      global.location.protocol !== 'file:'
    ) {
      global.addEventListener('load', () => {
        const hadController = Boolean(global.navigator.serviceWorker.controller);
        let refreshing = false;
        global.navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (!hadController || refreshing) return;
          refreshing = true;
          global.location.reload();
        });
        global.navigator.serviceWorker
          .register('./sw.js', { updateViaCache: 'none' })
          .then((reg) => {
            if (reg && typeof reg.update === 'function') {
              reg.update().catch(() => {});
            }
          })
          .catch(() => {
            // Ignore registration issues on unsupported local previews.
          });
      });
    }

    global.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      if (isStandalone) return;
      deferredPrompt = event;
      if (installBtn) {
        installBtn.hidden = false;
      }
    });

    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        try {
          await deferredPrompt.userChoice;
        } catch (_err) {
          // Ignore cancelled prompt errors.
        }
        deferredPrompt = null;
        installBtn.hidden = true;
      });
    }

    global.addEventListener('appinstalled', () => {
      deferredPrompt = null;
      if (installBtn) {
        installBtn.hidden = true;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initThemeToggle();
    initPwa();
    global.BugBuddy.router.init();
    if (global.BugBuddy.result) {
      global.BugBuddy.result.init();
    }
    if (global.BugBuddy.runner) {
      global.BugBuddy.runner.init();
    }
    if (global.BugBuddy.library) {
      global.BugBuddy.library.init();
    }
    if (global.BugBuddy.records) {
      global.BugBuddy.records.init();
    }
    if (global.BugBuddy.challenge) {
      global.BugBuddy.challenge.init();
    }
    if (global.BugBuddy.duck) {
      global.BugBuddy.duck.init();
    }
    global.BugBuddy.home.init();
  });
})(window);
