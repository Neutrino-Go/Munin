import {h,icon,button as b,nav,field,combo,pill,note,empty,row} from './ui.js';
import {STATUS,SCOPES} from './config.js';
import {activeTextConnection,imageIdentity,modelChannelBadge} from './model-channel.js';
import {hasAiTaskSwitch} from './ai-task-switches.js';

export function taskWorkspace(C){
 const {state:s,route:r}=C,task=s.tasks.find(t=>t.id===(r.id||r.taskId));
 if(!task||['assistant','cover','icons'].includes(task.id))return '';
 const hasSwitch=hasAiTaskSwitch(task.id);
 const tab=r.name==='jobs'?'records':r.tab||(hasSwitch?'start':'rules'),f=C.form||task,source=C.taskSource||{};
 const back=(r.returnLocation?.name==='task'?r.returnLocation.returnLocation:r.returnLocation)||{name:'connections'};
 const target=t=>t==='rules'&&hasSwitch?{name:'connections',returnLocation:{...r}}:
  {name:'task',id:task.id,tab:t,materialId:r.materialId||(source.explicit?source.materialId:undefined),returnLocation:back};
 const connection=s.connections.find(c=>c.id===f.connectionId);
 const jobs=s.jobs.filter(j=>j.taskId===task.id&&(!r.materialId||j.materialId===r.materialId));
 const returnLabel=back.name==='iconstudio'?'返回图标定制':back.name==='map'?'返回知识地图':'返回上一页';
 const heading=`<section class="task-workspace">${nav(icon('ArrowLeft')+returnLabel,back,{cls:'task-back'})}<h1>${h(task.name)} ${pill('AI任务')}</h1>`;
 const activeConnection=activeTextConnection(s,C.textModelKey);
 const modelStrip=task.id==='search'||(task.id==='analysis'&&tab==='start')?'':`<div class="task-model-strip">${modelChannelBadge('text',activeConnection&&{...activeConnection,name:activeConnection.modelDisplayName||activeConnection.model})}${hasSwitch?'':`<span>输出上限 ${Number(task.maxTokens)} Token</span>`}${activeConnection?b('连接设置','text.connection.open',{id:activeConnection.id}):nav('配置连接',{name:'connections',returnLocation:{...r}})}</div>`;
 const tabs=[...(hasSwitch?[]:[['rules','规则']]),['start','发起'],['records','记录']];
 let html=heading+`<p class="muted">发起前确认发送范围，核对结果后再采用。</p><nav class="task-workspace-tabs" aria-label="当前任务">${tabs.map(([key,label])=>nav(label,target(key),{cls:tab===key?'selected':''})).join('')}</nav>`+modelStrip;
 if(tab==='rules'){const scope=SCOPES[task.id]||['用户确认内容','需核对的生成结果','文本'];html+=`<div class="grid task-rules"><section class="card"><h2>任务规则</h2>${combo('使用连接','connectionId',f.connectionId,[{value:'',label:'尚未分配'},...s.connections.map(c=>({value:c.id,label:c.name+' · '+(c.modelDisplayName||c.model||'未填型号')}))])}${task.id==='grading'?combo('运行方式','runMode',f.runMode==='on-submit'?'on-finish':f.runMode,[{value:'manual',label:'仅手动发起'},{value:'on-finish',label:'交卷后批阅'}]):'<p class="muted">确认发送范围后发起；导入自动分析另有明确勾选。</p>'}${field('单次输出上限（Token）','maxTokens',f.maxTokens,{type:'number',attrs:'min="1"'})}</section><section class="card"><h2>发送与输出</h2><h3>输入</h3><p>${h(scope[0])}</p><h3>输出</h3><p>${h(scope[1])}</p>${task.id==='search'?note('联网补充待接入独立接口。','warn'):''}<div class="actions">${(connection?b('管理所选连接','text.connection.open',{id:connection.id}):nav('管理连接',{name:'connections',returnLocation:target('rules')}))}${nav('查看任务记录',target('records'))}</div></section></div><div class="form-footer">${nav('返回',back)}${b('保存任务规则','form.save','',{primary:true})}</div>`;}
 else if(tab==='records'){if(r.materialId)html+=nav('查看本任务全部记录',{name:'task',id:task.id,tab:'records',returnLocation:back});html+=`<section class="card task-records">${jobs.length?jobs.slice().reverse().map(j=>row((j.kind==='apiVerification'?'真实API验收回执':j.kind==='knowledge'?'知识分析 · '+(j.part+1)+'/'+j.parts:j.kind==='knowledgeQuestions'?'分块出题 · '+(j.part+1)+'/'+j.parts:task.name)+(s.materials.find(m=>m.id===j.materialId)?' · '+s.materials.find(m=>m.id===j.materialId).name:''),new Date(j.createdAt).toLocaleString('zh-CN'),nav('详情',{name:'job',id:j.id,returnLocation:target('records')}),pill(STATUS[j.status]||j.status))).join(''):`<div class="task-records-empty">${icon('FileText')}<h2>当前任务尚未发起</h2><p class="muted">选择来源并确认发送范围后，在这里查看实际进度与结果。</p>${nav('选择资料并发起',target('start'),{primary:true})}${nav('查看任务规则',target('rules'))}</div>`}</section>`;}
 else {const scopeTopic=r.returnLocation?.topic,materials=s.materials.filter(m=>m.chapters?.length&&!m.needsRebind&&m.status==='indexed'&&(!scopeTopic||m.topic===scopeTopic)),m=materials.find(m=>m.id===source.materialId)||materials[0];html+='<section class="card task-start"><h2>选择发送内容</h2>';
  if(['summary','questions'].includes(task.id)){html+=combo('来源资料','taskSource.materialId',m?.id||'',materials.map(m=>({value:m.id,label:m.name})))+(task.id==='questions'?combo('发送章节','taskSource.chapterId',source.chapterId||m?.chapters[0]?.id||'',(m?.chapters||[]).map(ch=>({value:ch.id,label:ch.title}))):combo('同时生成待审题目','taskSource.questions',source.questions!==false,[{value:true,label:'知识分析完成后，使用出题任务连接生成待审题'},{value:false,label:'本次仅提炼知识卡片'}]))+note(task.id==='summary'?'仅发送所选资料的提取正文。长文按分块实际请求计费；结果完整并核对后采用。出题使用独立任务规则，所有题目仍需审核。':'只发送所选章节；结果进入待审批次，不自动参与复习。')+b('确认范围并发起','task.start',{taskId:task.id,materialId:m?.id},{primary:true,disabled:!m||C.dirty});}
  else if(task.id==='analysis'){html+=note('以往的资料分析回执可在「记录」中查看。生成新图标请使用图像 API。')+modelChannelBadge('image',imageIdentity(s))+nav('进入图标定制',{name:'iconstudio',topic:r.returnLocation?.topic||m?.topic||Object.keys(s.knowledge)[0],custom:true,generateIcon:true,returnLocation:target('start')},{primary:true,disabled:!Object.keys(s.knowledge).length});}
  else if(task.id==='round'){const sessions=s.sessions.filter(x=>x.status==='submitted');html+=combo('已交卷练习','taskSource.sessionId',source.sessionId||sessions.at(-1)?.id||'',sessions.map(x=>({value:x.id,label:new Date(x.submittedAt||x.createdAt).toLocaleString('zh-CN')})))+b('发起本轮讲评','task.start',{taskId:task.id},{primary:true,disabled:!sessions.length});}
  else if(task.id==='grading'){const pending=s.jobs.filter(j=>j.kind==='grading'&&['awaitingConsent','blocked','needsReview','failed'].includes(j.status));html+=pending.map(j=>row(j.question?.title||'待批阅回答','核对回答修订后发起',nav('查看回答与批阅',{name:'job',id:j.id,returnLocation:target('start')}))).join('')||empty('没有待发起的批阅任务。先完成简答或名词解释作答。');}
  else html+=note('此能力尚未接入独立适配器，不会发送伪造请求。','warn')+nav('返回任务规则',target('rules'));
  html+='</section>';
 }
 return html+'</section>';
}
