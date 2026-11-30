'use strict';
const tableReference=/表中|表内|表格(?:中|内|所示|所列|信息|内容)|[上下此该本]表(?!面|述|征|现)|原文\s*表(?!面|述|征|现)|表\s*(?:[A-Z]?\s*[-.]?\s*\d+(?:\s*[-.]\s*\d+)*|[一二三四五六七八九十]+)|(?:根据|依据|参照|结合|符合|对照|读取|查阅|按|见|如)[^。！？?!；;\n]{0,48}表格/;
// “能带图中/上” can name the discipline's representation, without referring
// to a supplied picture. Exempt only that local phrase; deictic/numbered
// diagrams and every other 图中 occurrence remain real material references.
const figureReference=/(?<!能带)图[中上]|图内|[上下此该本]\s*(?:能带)?图(?!形|案|标|论)|原文\s*(?:能带)?图(?!形|案|标|论)|(?:这|那)(?:张|幅|个)\s*能带图|如\s*图(?!形|案|标|论)|图示(?!法)|图\s*(?:[A-Z]?\s*[-.]?\s*\d+(?:\s*[-.]\s*\d+)*|[A-Z](?![A-Za-z0-9])|[一二三四五六七八九十]+)|(?:根据|依据|参照|结合|观察|所给|所示|所提供|给定|对照|见|如)[^。！？?!；;\n]{0,48}(?:示意图|能带图|结构图|曲线图|流程图|图片|图像)/;
const otherReference=/(?:上述|下列|所给|所示|所提供|以上|以下)材料|(?:根据|依据|参照|结合|见|如)\s*(?:上文|下文|如下|如上)/;
const depends=value=>{const s=String(value||'');return tableReference.test(s)||figureReference.test(s)||otherReference.test(s);};
const visible=q=>[q?.title,...(Array.isArray(q?.options)?q.options.map(option=>typeof option==='string'?option:option?.text):[]),q?.parameters].filter(value=>typeof value==='string');
const questionDepends=q=>visible(q).some(depends),figureDepends=q=>visible(q).some(value=>figureReference.test(value));
module.exports={depends,visible,questionDepends,figureDepends};
