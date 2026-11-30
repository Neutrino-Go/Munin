// Selection, summary, search and fullscreen size update an existing scene.
// Actual graph or visual-content changes rebuild it.
export function galaxySceneKey(config){
 const topics=[...new Set(config.nodes.map(node=>node.topic))].map(id=>[id,config.topicNames?.[id]]);
 const hierarchy=(config.bodies||[]).map(body=>[body.id,body.parentId,body.type,body.kind,body.name,body.title,body.color,body.canOpen]);
 return JSON.stringify([config.key,config.level,config.scopeName,config.scopeType,config.rootId,hierarchy,topics,
  config.nodes.map(node=>[node.id,node.title,node.displayTitle,node.manualTitle,node.topic,node.group,node.moduleDisplayTitle,node.manualGroupTitle,node.contentHash]),
  (config.relations||[]).map(edge=>[edge.id,edge.source,edge.target,edge.status,edge.type,edge.directed,edge.reason]),config.relationTypes]);
}
