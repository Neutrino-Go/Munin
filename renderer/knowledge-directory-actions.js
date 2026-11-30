const creation=[
 {id:'subject',label:'新增学科',icon:'GraduationCap'},
 {id:'topic',label:'新增主题',icon:'Network'},
 {id:'group',label:'新增分组',icon:'Layers'},
 {id:'point',label:'新增知识点',icon:'Lightbulb'},
];
const firstCreation={root:0,field:0,subject:1,topic:2,group:3,point:3};
const question={id:'question',label:'新建题目',icon:'NotebookPen'};
const edit=(kind,icon='Pencil')=>({id:'edit',label:'编辑'+kind,icon});
const rename=kind=>({id:'rename',label:'重命名'+kind,icon:'Pencil'});
const remove=kind=>({id:'delete',label:'删除'+kind,icon:'Trash2'});
const byRow={
 subject:[creation[1],edit('学科'),remove('学科')],
 topic:[creation[2],edit('主题'),remove('主题')],
 group:[creation[3],rename('分组'),remove('分组')],
 point:[edit('知识点','FileText'),rename('知识点'),remove('知识点')],
};

export function directoryScopeKind(scope){
 if(scope.nodeId)return 'point';
 if(scope.groupId||scope.group)return 'group';
 if(scope.topic)return 'topic';
 if(scope.subjectId||scope.domain)return 'subject';
 return scope.fieldId?'field':'root';
}

export function directoryCreateActions(kind,questionBank=false){
 const actions=creation.slice(firstCreation[kind]??firstCreation.root);
 if(questionBank)actions.push(question);
 return actions;
}

export function directoryRowActions(kind){return byRow[kind]||[];}
