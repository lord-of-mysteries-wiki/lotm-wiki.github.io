'use strict';

(() => {
  const link = document.querySelector('[data-language-switch]');
  if (!link) return;
  const destination = link.href;
  const sections = JSON.parse(link.dataset.sections);
  const isDirectory = Boolean(document.querySelector('[data-catalog-directory]'));
  const {directoryRoot, targetRoot} = link.dataset;
  const sharedSections = new Set(['progression', 'relationships', 'character-sources']);
  function updateDestination() {
    const current = new URL(location.href);
    const target = new URL(destination);
    if (isDirectory && current.pathname.startsWith(directoryRoot)) {
      target.pathname = targetRoot + current.pathname.slice(directoryRoot.length);
    }
    for (const key of ['q', 'sort', 'work']) {
      if (current.searchParams.has(key)) target.searchParams.set(key, current.searchParams.get(key));
    }
    const from = current.searchParams.get('from');
    if (from) {
      const directory = new URL(from, current);
      if (directory.origin === current.origin) {
        const root = [directoryRoot, targetRoot].find(value => directory.pathname.startsWith(value));
        if (root) target.searchParams.set('from', targetRoot + directory.pathname.slice(root.length) + directory.search);
      }
    }
    try {
      const section = decodeURIComponent(current.hash.slice(1));
      target.hash = Object.hasOwn(sections, section) ? sections[section] : sharedSections.has(section) ? section : '';
    } catch {
      target.hash = '';
    }
    link.href = target.href;
  }
  updateDestination();
  addEventListener('hashchange', updateDestination);
  addEventListener('popstate', updateDestination);
  document.addEventListener('wiki-catalog-state-changed', updateDestination);
})();
