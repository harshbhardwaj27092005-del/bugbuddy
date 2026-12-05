/**
 * BugBuddy Hash Router
 * Handles client-side routing between #home, #library, #history, and #saved.
 */
(function (global) {
  'use strict';

  const VALID_ROUTES = ['home', 'result', 'run', 'library', 'history', 'saved'];

  function normalizeHash(rawHash) {
    const cleaned = (rawHash || '').replace(/^#/, '').split('?')[0].trim().toLowerCase();
    return VALID_ROUTES.includes(cleaned) ? cleaned : 'home';
  }

  function applyRoute(routeName) {
    const route = VALID_ROUTES.includes(routeName) ? routeName : 'home';
    const views = document.querySelectorAll('[data-view]');
    const navTabs = document.querySelectorAll('[data-route]');

    views.forEach((panel) => {
      const isMatch = panel.getAttribute('data-view') === route;
      panel.hidden = !isMatch;
    });

    navTabs.forEach((tab) => {
      const tabRoute = tab.getAttribute('data-route');
      const isMatch = tabRoute === route || ((route === 'result' || route === 'run') && tabRoute === 'home');
      if (isMatch) {
        tab.setAttribute('aria-current', 'page');
      } else {
        tab.removeAttribute('aria-current');
      }
    });
  }

  function handleHashChange() {
    const raw = global.location.hash || '';
    const targetRoute = normalizeHash(raw);
    const currentPath = raw.replace(/^#/, '').split('?')[0].trim().toLowerCase();
    if (currentPath !== targetRoute) {
      global.history.replaceState(null, '', `#${targetRoute}`);
    }
    applyRoute(targetRoute);
  }

  function init() {
    const navTabs = document.querySelectorAll('[data-route]');
    navTabs.forEach((tab) => {
      tab.addEventListener('click', (event) => {
        const route = tab.getAttribute('data-route');
        if (!route) return;
        if (tab.tagName === 'A') {
          event.preventDefault();
        }
        if (global.location.hash !== `#${route}`) {
          global.location.hash = `#${route}`;
        } else {
          applyRoute(route);
        }
      });
    });

    global.addEventListener('hashchange', handleHashChange);
    handleHashChange();
  }

  global.BugBuddy = global.BugBuddy || {};
  global.BugBuddy.router = {
    init,
    navigate(route) {
      const target = normalizeHash(route);
      global.location.hash = `#${target}`;
    }
  };
})(window);
