'use strict';
const {parentPort,workerData}=require('node:worker_threads');
require('./documents.cjs').extract(workerData.filePath).then(result=>parentPort.postMessage({result})).catch(error=>parentPort.postMessage({error:{code:error.code||'DOCUMENT',message:error.message}}));
