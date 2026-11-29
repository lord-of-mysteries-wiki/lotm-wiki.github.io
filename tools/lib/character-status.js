'use strict';

// A historical ordinary period does not describe a later Beyonder or altered state.
function ordinaryStatus(profile) {
  const flag = profile.ordinary_in_cited_period;
  if (flag !== undefined && flag !== false && flag !== true && flag !== 'inferred') {
    throw Error('普通人时期标记无效: ' + (profile.source || profile.title || '人物'));
  }
  if (!flag) return undefined;
  const graph = profile.graph_profile || {};
  const hasPathway = (graph.classificationEvidence || []).some(fact =>
    ['pathway', 'sequence'].includes(fact.kind) && (!fact.relation || fact.relation === 'member'));
  const hasChangedState = (graph.progression || []).some(stage =>
    !['ability', 'authority', 'sefirah'].includes(stage.relation) &&
    (stage.pathway || stage.scopeLabel !== '计划中的途径'));
  if (hasPathway || hasChangedState) return undefined;
  return flag === true ? 'confirmed' : 'inferred';
}

module.exports = { ordinaryStatus };
