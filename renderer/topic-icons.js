import {bitmapIcon,icon,sceneIcon} from './ui.js';
import {TOPIC_ICONS} from './config.js';
import {activeIconImage} from './asset-ref.js';
export const ICON_LIBRARY=[['TopicGeneric','通用'],['BandDiagram','能带'],['MOSGate','器件'],['Deposition','层叠'],['Atom','原子'],['Lithography','光刻'],['Waves','量测'],['Capacitor','栅介质'],['SeriesCapacitors','串联介质'],['BookOpen','阅读'],['EtchProcess','刻蚀'],['EpitaxyProcess','外延'],['WetProcess','湿法'],['TubeFurnace','炉管']].map(([asset,label])=>({asset,label}));
export const MOTIF_OPTIONS=[{value:'book',label:'术语与知识 · 书页'},{value:'layers',label:'薄膜与材料 · 层叠'},{value:'band',label:'能带与界面 · 曲线'},{value:'transistor',label:'器件与沟道 · 栅极'},{value:'plasma',label:'等离子体 · 粒子'},{value:'lithography',label:'光刻与图形 · 光束'},{value:'measurement',label:'量测与判断 · 标尺'},{value:'circuit',label:'电路与连接 · 节点'}];
const drawings={
 book:'<path d="M14 17q9-4 18 1v27q-9-5-18-1zm18 1q9-5 18-1v27q-9-1-18 1M19 25q4-2 8 0m-8 8q4-2 8 0m10-8q4-2 8 0m-8 8q4-2 8 0"/>',
 layers:'<path d="m12 25 20-10 20 10-20 10zm0 9 20 10 20-10m-40 9 20 10 20-10M32 6v6m-9-3v5m18-5v5"/>',
 band:'<path d="M12 20h12q7 0 12 7t16 7M12 34h12q7 0 12 7t16 7M29 11h20m-5-5 5 5-5 5M12 8v46"/><circle cx="37" cy="28" r="2" fill="currentColor"/>',
 transistor:'<path d="M13 20h38v8H13zm0 16h38v8H13zM20 9v11m24-11v11M20 44v11m24-11v11M27 16V8h10v8m-10 32v8h10v-8"/><path d="M26 20h12v24H26z"/>',
 plasma:'<ellipse cx="32" cy="32" rx="23" ry="10" transform="rotate(-30 32 32)"/><ellipse cx="32" cy="32" rx="23" ry="10" transform="rotate(55 32 32)"/><circle cx="32" cy="32" r="5" fill="currentColor"/><path d="m29 7 3-5 3 5M49 46l5 4"/>',
 lithography:'<path d="M24 8h16l-3 12H27zm3 12L13 45m24-25 14 25M11 48h42v7H11zm8 0v7m9-7v7m9-7v7m9-7v7M32 24v17"/>',
 measurement:'<path d="M11 44 44 11l9 9-33 33zm10-10 5 5m2-12 5 5m2-12 5 5M10 12v15m0-7h15M44 43v12m-6-6h16"/>',
 circuit:'<rect x="23" y="23" width="18" height="18" rx="4"/><path d="M32 23V12H15m26 20h11v15M23 32H12v14m20-5v12"/><circle cx="12" cy="10" r="4"/><circle cx="52" cy="51" r="4"/><circle cx="12" cy="50" r="4"/><path d="M29 53h6"/>'
};
// All paths are trusted local constants. Model text is never interpolated into SVG.
export function candidateIcon(candidate){
 if(candidate?.scene)return sceneIcon(candidate.scene);
 if(candidate?.asset)return ICON_LIBRARY.some(x=>x.asset===candidate.asset)?icon(candidate.asset):icon('TopicGeneric');
 if(!candidate||!Object.hasOwn(drawings,candidate.motif)||![1,2,3,4].includes(candidate.variant))return icon('TopicGeneric');
 const v=candidate.variant,shape=drawings[candidate.motif];
 const frame=v===2?'<circle cx="32" cy="32" r="29" opacity=".13" fill="currentColor" stroke="none"/><path d="M8 11h10M6 11v10m40 32h12V43" opacity=".5"/>':v===3?'<path d="m32 2 28 15v30L32 62 4 47V17Z" opacity=".22"/><path d="m6 48 26 13 26-13" opacity=".35"/>':v===4?'<rect x="3" y="3" width="58" height="58" rx="16" fill="currentColor" stroke="none"/>':'';
 const transform=v===1?'':v===2?'translate(7 7) scale(.78)':v===3?'translate(10 9) scale(.7)':'translate(8 8) scale(.75)';
 return `<span class="icon topic-custom" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="5.333333" stroke-linecap="round" stroke-linejoin="round">${frame}<g stroke-width="${5.333333/(v===1?1:v===2?.78:v===3?.7:.75)}" transform="${transform}"${v===4?' style="color:var(--surface)"':''}>${shape}</g></svg></span>`;
}
const defaultTopicAsset=(state,topic)=>state.topicIconDefaults?.[topic]||TOPIC_ICONS[topic]||'TopicGeneric';
export function topicIcon(state,topic){
 const image=activeIconImage(state,'topic:'+topic),active=state.topicIcons?.[topic]?.active;
 return bitmapIcon(image)||(active?candidateIcon(active):icon(defaultTopicAsset(state,topic)));
}

export const topicAsset=(s,topic)=>s.topicIcons?.[topic]?.active?s.topicIcons[topic].active.asset||null:defaultTopicAsset(s,topic);

export const iconLibrary=state=>ICON_LIBRARY.map(item=>({...item,label:state.iconLabels?.[item.asset]||item.label}));
