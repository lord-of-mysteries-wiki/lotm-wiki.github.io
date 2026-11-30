'use strict';
const items = require('../../../source/js/site-navigation');
hexo.extend.helper.register('site_navigation_items', () => items);

hexo.extend.helper.register('site_navigation_current', route => {
  const path = String(route || '').replace(/^\/+/, '');
  let longest = '';
  let current;
  for (const item of items) {
    for (const prefix of [item.path, ...(item.also || [])]) {
      if (prefix.length > longest.length && (path === prefix.slice(0, -1) || path.startsWith(prefix))) {
        longest = prefix;
        current = item;
      }
    }
  }
  return current;
});
