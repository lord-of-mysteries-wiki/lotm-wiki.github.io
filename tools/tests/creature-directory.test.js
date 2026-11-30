const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ejs = require('ejs');
const {buildCatalog} = require('../lib/catalog');
const {catalogResults, renderCatalogResults} = require('../../source/js/catalog');

test('shared creature directory renders classified pages in name order with escaped titles and deployment links', () => {
  const creature = (title, slug) => ({
    title, path: 'creatures/entries/' + slug + '/', creature_profile: true,
    catalog_groups: ['worldview/creatures/spirit']
  });
  const pages = [
    {title: '普通页', path: 'worldview/other.html'},
    creature('生物10', '十'), creature('生物2', '二'), creature('<别名>', '别名')
  ];
  const {worldview: section} = buildCatalog(pages);
  const branch = section.branches.find(item => item.id === 'creatures');
  const view = {...catalogResults(section, branch), section, branch, base: branch.path};
  const html = ejs.render(fs.readFileSync(path.join(__dirname,
    '../../themes/lotm/layout/_partials/catalog-page.ejs'), 'utf8'), {
    page: {}, catalog_context: () => ({branch: branch.id}), catalog_selection: () => view,
    render_catalog_results: renderCatalogResults, catalog_label: item => item.key, __: key => key, url_for: route => '/lotm-wiki.github.io' + route
  });
  assert.equal(view.count, 3);
  assert.equal((html.match(/href="[^"]*\/creatures\/entries\//g) || []).length, 3);
  assert.doesNotMatch(html, /普通页/);
  assert.ok(html.indexOf('生物2') < html.indexOf('生物10'));
  assert.ok(html.includes('&lt;别名&gt;'));
  assert.ok(html.includes('/lotm-wiki.github.io/creatures/entries/二/?from='));
  assert.equal(pages[0].title, '普通页');
});
