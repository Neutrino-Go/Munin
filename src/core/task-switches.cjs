'use strict';

const {fail}=require('./domain.cjs');

const switchableTasks={
 summary:'知识提取',
 questions:'出题',
 grading:'主观题批阅',
 round:'本轮讲评'
};

function enabled(state,id){
 return state.tasks.find(task=>task.id===id)?.enabled!==false;
}

function assertEnabled(state,id){
 if(Object.hasOwn(switchableTasks,id)&&!enabled(state,id)){
  fail('TASK_DISABLED',`「${switchableTasks[id]}」已关闭。请在模型连接 → AI 任务中启用。`);
 }
}

function toggle(service,input){
 if(!Object.hasOwn(switchableTasks,input.id)||typeof input.enabled!=='boolean'){
  fail('VALIDATION','请选择有效的 AI 任务与开关状态');
 }
 return service.store.saveTaskToggle(input);
}

module.exports={enabled,assertEnabled,toggle};
