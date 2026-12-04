const path = require('node:path');

function pageReviewSection(relative) {
  const parts = relative.split('/');
  return parts.length === 1 ? 'site' : parts.slice(0, parts[0] === 'worldview' ? 2 : 1).join('/');
}

function pageReviewId(data, section) {
  if (data.entry_id) return 'entry:' + data.entry_id;
  if (data.pathway && data['sequence-level'] !== undefined) {
    return 'sequence:' + data.pathway + ':' + data['sequence-level'];
  }
  if (data.pathway_page) return 'pathway:' + data.title;
  if (data.permalink) return 'permalink:' + data.permalink.replace(/^\/|\/$/g, '');
  return section + ':' + String(data.title).trim();
}

function reviewKey({source, term, targets, excerpt}) {
  return JSON.stringify([source, term, [...targets].sort(), excerpt.trim()]);
}

// Other section links cover the article. Sequence sections are separate entries.
function destinationKey(value) {
  const [resource, fragment = ''] = value.split('#');
  const route = path.posix.normalize('/' + resource.split('?')[0]).replace(/\/index\.html$/, '/').replace(/\/$/, '');
  const sequence = /^sequence-[0-9]+(?=$|-)/.exec(fragment);
  return route + (sequence ? '#' + sequence[0] : '');
}

module.exports = {pageReviewSection, pageReviewId, reviewKey, destinationKey};
