// Public state already projects the same catalog used by the map and search.
// Empty user-created topics belong to that catalog too.
export function activeTopicOptions(state){return state.activeTopics||Object.entries(state.knowledge||{}).map(([id,name])=>({id,name}));}
