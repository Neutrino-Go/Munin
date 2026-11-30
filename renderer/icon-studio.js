import {iconImageStudio} from './icon-image-studio.js';

export function topicStudioRoute(state,topic){
 return {name:'iconstudio',custom:true,topic,iconTarget:{scope:'topic',key:topic,name:state.knowledge?.[topic]}};
}

export function iconStudio(context){
 return iconImageStudio(context);
}
