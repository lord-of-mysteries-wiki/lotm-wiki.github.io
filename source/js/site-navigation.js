/* Shared primary navigation for the wiki and the relationship graph. */
(() => {
  const items = [
    { icon: 'world', path: 'worldview/', zh: '世界观', en: 'World', also: ['creatures/'] },
    { icon: 'power', path: 'power/', zh: '力量体系', en: 'Power System', enShort: 'Powers', also: ['worldview/pathways/'] },
    { icon: 'person', path: 'characters/', zh: '角色介绍', en: 'Characters' },
    { icon: 'relations', path: 'relationships/', zh: '人物关系', en: 'Character Relationships', enShort: 'Connections' },
    { icon: 'artifacts', path: 'artifacts/', zh: '非凡物品', en: 'Extraordinary Items', enShort: 'Items' },
    { icon: 'time', path: 'timeline/', zh: '时间线', en: 'Timeline' },
    { icon: 'feedback', path: 'feedback/', zh: '反馈', en: 'Feedback', right: true },
    { icon: 'about', path: 'about/', zh: '关于', en: 'About' }
  ];
  // The shared theme renders these same links before browser scripts load.
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = items;
    return;
  }
  const storageKey = 'lotm-wiki-theme';
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
  let preference;
  try { preference = localStorage.getItem(storageKey); } catch {}
  function applyTheme() {
    document.documentElement.dataset.theme = ['day', 'night'].includes(preference)
      ? preference : systemTheme.matches ? 'night' : 'day';
    window.dispatchEvent(new Event('wiki-theme-change'));
  }
  applyTheme();
  systemTheme.addEventListener('change', applyTheme);
  document.addEventListener('DOMContentLoaded', () => {
    for (const nav of document.querySelectorAll('[data-site-navigation]')) {
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'theme-toggle';
      const updateToggle = () => {
        const night = document.documentElement.dataset.theme === 'night';
        toggle.innerHTML = `<svg class="wiki-icon" aria-hidden="true" focusable="false"><use href="#wiki-icon-${night ? 'sun' : 'moon'}"></use></svg>`;
        toggle.title = night ? nav.dataset.day : nav.dataset.night;
        toggle.setAttribute('aria-label', toggle.title);
      };
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
      let transition;
      toggle.addEventListener('click', () => {
        const current = preference === 'day' || preference === 'night'
          ? preference : document.documentElement.dataset.theme;
        preference = current === 'night' ? 'day' : 'night';
        try { localStorage.setItem(storageKey, preference); } catch {}
        if (transition || reducedMotion.matches || !document.startViewTransition) {
          applyTheme();
          return;
        }
        document.documentElement.classList.add('theme-changing');
        const next = document.startViewTransition(applyTheme);
        transition = next;
        next.finished.then(() => {
          if (transition === next) {
            transition = null;
            document.documentElement.classList.remove('theme-changing');
          }
        });
      });
      window.addEventListener('wiki-theme-change', updateToggle);
      updateToggle();
      nav.appendChild(toggle);
    }
  });
})();
