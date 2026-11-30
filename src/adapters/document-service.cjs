'use strict';
const {Worker}=require('node:worker_threads');
const {AppError}=require('../core/domain.cjs');
function extractDocument(filePath,{signal}={}){return new Promise((resolve,reject)=>{const worker=new Worker(require.resolve('./document-worker.cjs'),{workerData:{filePath},resourceLimits:{maxOldGenerationSizeMb:160}});let settled=false;const end=(error,result)=>{if(settled)return;settled=true;signal?.removeEventListener('abort',cancel);worker.terminate();error?reject(error):resolve(result);};const cancel=()=>end(new AppError('CANCELLED','已取消读取'));if(signal?.aborted){cancel();return;}signal?.addEventListener('abort',cancel,{once:true});worker.once('message',message=>message.error?end(new AppError(message.error.code,message.error.message)):end(null,message.result));worker.once('error',error=>end(new AppError('DOCUMENT',error.message)));worker.once('exit',code=>{if(!settled)end(new AppError('DOCUMENT','文档读取进程提前退出'));});});}
module.exports={extractDocument};
