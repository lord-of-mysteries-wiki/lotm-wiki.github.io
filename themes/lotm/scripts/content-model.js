const {loadModel} = require('../../../tools/lib/content-model');
const {isBriefEvent} = require('../../../tools/lib/event-presentation');
const {buildNetworkPositions} = require('../../../source/relationships/relationship-layout');
const {createHash} = require('node:crypto');
const path = require('node:path');
const {characterExcerpt}=require('../lib/character-excerpt');
let model;
hexo.extend.filter.register('before_generate', function () { model = loadModel(); });
hexo.extend.helper.register('wiki_model', () => model);
hexo.extend.helper.register('character_pathways', function (page) {
  const profile = model.profiles.find(profile => profile.entry_id === page.entry_id);
  return profile ? model.directory[path.basename(profile.source, '.md')]?.pathways || [] : [];
});
hexo.extend.helper.register('wiki_events', function () {
  const pages = new Map(this.site.pages.toArray().map(p => [p.entry_id, p]));
  return model.events.map(event => pages.get(event.entry_id)).filter(Boolean);
});
hexo.extend.helper.register('wiki_event_url', function (event) {
  return isBriefEvent(event) ? this.url_for('/timeline/') + '#event-' + encodeURIComponent(event.event_anchor || event.title) : this.url_for('/' + event.path);
});
hexo.extend.generator.register('wiki-content-data', function () {
  const pages=new Map(this.locals.get('pages').toArray().filter(p=>p.character_profile).map(p=>[p.entry_id,p]));
  const characters=model.characters.map(person=>({...person,documentExcerpt:characterExcerpt(pages.get(person.id)||{content:''})}));
  const relations=model.relations.map(({id,a,b,categories,direction})=>({id,a,b,categories,direction}));
  const {people,byRelation}=model.relationChronology;
  const compactTime=({label,after,event,evidence})=>({
    label,
    after:after.map(({label,path})=>({label,path})),
    eventPath:event?.path,
    evidence:evidence.map(({title,source,basis})=>({title,source,basis}))
  });
  const details=new Map(model.relations.map(({id,summary,detail,sourceHint})=>{
    const view=byRelation[id], representative=view.representative;
    return [id,{
      summary, detail, sourceHint, displaySummary:view.summary,
      representative:representative ? {note:representative.note,time:compactTime(representative.time)} : null,
      groups:view.groups.map(({label,items})=>({
        label,
        items:items.map(({tag,note,source,time})=>({tag,note,source,time:compactTime(time)}))
      }))
    }];
  }));
  const detailRoutes=new Map(), graphDetailKeys={};
  for (const [id,groups] of Object.entries(people)) {
    const ids=groups.flatMap(group=>group.relation_ids);
    const data=JSON.stringify({
      groups:groups.map(({label,relation_ids})=>({label,relation_ids})),
      relations:Object.fromEntries(ids.map(rid=>[rid,details.get(rid)]))
    });
    const key=createHash('sha256').update(data).digest('hex').slice(0,24);
    graphDetailKeys[id]=key;
    detailRoutes.set(key,{path:`relationships/graph-details/${key}.json`,data});
  }
  const networkPositions=buildNetworkPositions(characters,relations);
  const declarations=Object.entries({characters,relations,networkPositions,graphDetailKeys})
    .map(([name,value])=>`const ${name}=${JSON.stringify(value).replace(/</g,'\\u003c')};\n`).join('');
  return [{path:'relationships/graph-data.js',data:declarations},...detailRoutes.values()];
});

const {characterRelationRows} = require('../lib/character-records');
hexo.extend.helper.register('character_relation_rows', function(id, preferredIds = []) {
  return characterRelationRows(model, id, preferredIds);
});
