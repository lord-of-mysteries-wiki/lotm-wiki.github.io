const clean = html => html.replace(/<a\b[^>]*class="headerlink"[^>]*>[\s\S]*?<\/a>/g, '');
const text = html => html.replace(/<[^>]*>/g, '').trim();
const chunks = html => clean(html).split(/(?=<h2\b)/).map(html => {
  const m = /^<h2[^>]*>([\s\S]*?)<\/h2>/.exec(html);
  return { title: m ? text(m[1]) : '', body: m ? html.slice(m[0].length) : html };
});
function buildPathwayView(page, sequences, sourceLabel = '来源') {
  const refs = [];
  const add = (html, scope) => {
    html = html.trim().replace(/^来源：/, '');
    const urls = [...html.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
    // A single author's article has one bibliography entry, with all applications retained.
    const key = urls.length === 1 && urls[0].includes('mp.weixin.qq.com') ? urls[0] : text(html);
    let ref = refs.find(r => r.key === key);
    if (!ref) { ref = { key, html, scopes: new Set() }; refs.push(ref); }
    ref.scopes.add(scope);
    return refs.indexOf(ref) + 1;
  };
  const inline = (html, scope) => html.replace(/（来源：([\s\S]*?)）/g, (_, source) => {
    const n = add(source, scope);
    return `<a class="pathway-citation" href="#pathway-source-${n}" aria-label="${sourceLabel} ${n}">[${n}]</a>`;
  });
  const body = [];
  for (const sequence of sequences) {
    const level = sequence['sequence-level'];
    const scope = `序列${level} ${sequence['sequence-name']}`;
    const missingRitual = /作者(?:此篇未列出该序列的晋升仪式。|该篇配方未列出本序列的晋升仪式。)/.test(text(sequence.content));
    const sections = [];
    for (let { title, body: html } of chunks(sequence.content)) {
      if (!title) continue; // Original return navigation is replaced by shared breadcrumbs.
      if (title === '来源' || title === '来源与待补资料') {
        html.replace(/<li>([\s\S]*?)<\/li>/g, (_, source) => {
          source = source.trim().replace(/^<p>([\s\S]*)<\/p>$/, '$1');
          const m = /^\s*<strong>(.*?)<\/strong>：([\s\S]*)$/.exec(source);
          add(m ? m[2] : source, scope + '：' + (m ? (missingRitual ? text(m[1]).replace('、晋升仪式条件', '（未列晋升仪式）').replace('晋升仪式条件', '晋升仪式（该文未列出）') : text(m[1]).replace('晋升仪式条件', '晋升仪式')) : '序列名称对照'));
          return '';
        });
        continue;
      }
      if (title === '概览') {
        html = html.replace(/^\s*<p><strong>[\s\S]*?<\/p>/, paragraph => {
          const followingText = /<\/strong>是[^<。]+。([\s\S]*?)<\/p>$/.exec(paragraph)?.[1].trim();
          return followingText ? '<p>' + followingText + '</p>' : '';
        });
        title = '';
      }
      if (/^(具体能力待核实。|仪式要求待核实。)$/.test(text(html))) continue;
      html = html.replace(/<p>来源：([\s\S]*?)<\/p>/g, (_, source) => { add(source, scope + '：' + title); return ''; });
      // Absence of an author ritual is a source limitation, not a statement that none is required.
      if (/^作者(?:此篇未列出该序列的晋升仪式。|该篇配方未列出本序列的晋升仪式。)$/.test(text(html))) {
        continue;
      }
      html = inline(html, scope + '：' + (title || '名称与别名'));
      if (!text(html)) continue;
      html = html.replace(/id="([^"]+)"/g, `id="sequence-${level}-$1"`)
        .replace(/href="#([^"]+)"/g, (m, id) => id.startsWith('pathway-source-') ? m : `href="#sequence-${level}-${id}"`);
      const rendered = (title ? `<h3>${title}</h3>` : '') + html;
      sections.push(rendered);
    }
    body.push({ level, name: sequence['sequence-name'], html: sections.join('\n') });
  }
  let intro = '', tail = '';
  for (const { title, body: html } of chunks(page.content)) {
    if (title === '序列阶梯') continue;
    if (title === '来源' || title === '来源与待补资料' || title === '资料来源与待核对内容') {
      html.replace(/<li>([\s\S]*?)<\/li>/g, (_, source) => { add(source, source.includes('序列名称与能力') ? '序列名称与能力' : '途径资料'); return ''; });
    } else if (!title || title === '概览') {
      intro += inline(html.replace(/<p>\s*<a[^>]*>返回[\s\S]*?<\/p>/, ''), '途径概览');
    } else if (!html.includes('人物及其所处时期待核实。')) tail += `<h2>${title}</h2>${inline(html, title)}`;
  }
  return { intro, sequences: body, tail, references: refs.map(r => ({html: r.html, scopes: summarizeScopes([...r.scopes])})) };
}
function summarizeScopes(scopes) {
  const groups = new Map(), others = [];
  for (const scope of scopes) {
    const m = /^序列(\d) [^：]+：(.*)$/.exec(scope);
    if (!m) { others.push(scope); continue; }
    if (!groups.has(m[2])) groups.set(m[2], []);
    groups.get(m[2]).push(Number(m[1]));
  }
  for (const [kind, levels] of groups) {
    const sorted = [...new Set(levels)].sort((a,b) => b-a);
    const ranges = [];
    for (let i=0; i<sorted.length; i++) {
      const start = sorted[i]; let end = start;
      while (i+1<sorted.length && sorted[i+1]===end-1) end=sorted[++i];
      ranges.push(start===end ? String(start) : `${start}至${end}`);
    }
    others.push(`序列${ranges.join('、')}：${kind}`);
  }
  return others;
}

function translatePathwayView(view, pathway, sequences, labels) {
  const translatedSequences = view.sequences.map(canonical => {
    const translated = sequences.get(Number(canonical.level));
    if (!translated) throw new Error('Missing translation for Sequence ' + canonical.level);
    const sections = chunks(translated.html);
    const translatedHeadings = sections.filter(section => section.title).map(section => section.title);
    const expected = [...canonical.html.matchAll(/<h3>(.*?)<\/h3>/g)].map(match => labels.get(match[1]));
    if (expected.length !== translatedHeadings.length || expected.some((label, index) => label !== translatedHeadings[index])) {
      throw new Error('Sequence ' + canonical.level + ' translated sections do not match the canonical scopes');
    }
    const inlineCitations = [...canonical.html.matchAll(/<a class="pathway-citation" href="#(pathway-source-\d+)".*?<\/a>/g)];
    if (inlineCitations.length) {
      const sourceAlias = /^\s*<p>(又[称名]|别名|古称)[^<]*<a class="pathway-citation"/.exec(canonical.html);
      const translatedAlias = sourceAlias?.[1] === '古称'
        ? /^\s*<p>Known in antiquity as [^<]+<\/p>/
        : /^\s*<p>Also known as [^<]+<\/p>/;
      if (inlineCitations.length !== 1 || !sourceAlias || !translatedAlias.test(sections[0].body)) {
        throw new Error('Inline pathway citations need reviewed anchors for Sequence ' + canonical.level);
      }
      const anchor = inlineCitations[0][1];
      const sourceNumber = anchor.slice('pathway-source-'.length);
      sections[0].body = sections[0].body.replace('</p>',
        ` <a class="pathway-citation" href="#${anchor}" aria-label="Source ${sourceNumber}">[${sourceNumber}]</a></p>`);
    }
    return {
      level: canonical.level,
      name: translated.name,
      html: sections.map(({ title, body }) => title ? '<h3>' + title + '</h3>' + body : body).join('\n')
    };
  });
  if ([view.intro, view.tail].some(html => html.includes('pathway-citation'))) {
    throw new Error('The pathway overview needs reviewed citation anchors');
  }
  const [intro, ...tail] = chunks(pathway.html);
  const overviewHeadings = chunks(view.tail).filter(section => section.title);
  if (overviewHeadings.length !== tail.length
      || overviewHeadings.some(({ title }, index) => labels.get(title) !== tail[index].title)) {
    throw new Error('Translated pathway overview sections do not match the canonical scopes');
  }
  const references = view.references.map(ref => ({
    html: ref.html,
    scopes: ref.scopes.map(scope => {
      const match = /^序列([\d至、]+)：(.+)$/.exec(scope);
      if (!match) return labels.get(scope) || scope;
      const sequence = match[1].replace(/至/g, '–').replace(/、/g, ', ');
      return 'Sequence ' + sequence + ' · ' + (labels.get(match[2]) || match[2]);
    })
  }));
  return {
    title: pathway.name,
    intro: intro.body,
    sequences: translatedSequences,
    tail: tail.map(({ title, body }) => '<h2>' + title + '</h2>' + body).join('\n'),
    references
  };
}
module.exports = { buildPathwayView, summarizeScopes, translatePathwayView };
