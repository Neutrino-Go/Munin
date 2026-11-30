'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const test=require('node:test');
const Quotes=require('../src/core/assistant-quotes.cjs');
const renderer=import(pathToFileURL(path.resolve(__dirname,'../renderer/chat-rich-text.js')));

test('chat answers render Markdown tables, code and scientific text without active model HTML',async()=>{
 const {chatRichHtml}=await renderer;
 const html=chatRichHtml('## Notes\n\n**Key** CO2\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```text\n┌──┐\n│ x │\n└──┘\n```\n\n<script>alert(1)</script>\n\n[unsafe](javascript:alert(1))\n\n![remote](https://example.invalid/pixel.png)');
 assert.match(html,/<h4>Notes<\/h4>/u);
 assert.match(html,/<strong>Key<\/strong>/u);
 assert.match(html,/<sub>2<\/sub>/u);
 assert.match(html,/<table>/u);
 assert.match(html,/<pre[^>]*>[\s\S]*┌──┐/u);
 assert.doesNotMatch(html,/<script|<img|href="javascript:/u);
});

test('private citation scaffolding is hidden without modifying unrelated Unicode or stored strings',async()=>{
 const {chatDisplayText}=await renderer;
 const source='before\uE200cite\uE202turn16\uE202turn19\uE201after';
 assert.equal(chatDisplayText(source),'beforeafter');
 assert.equal(chatDisplayText('unrelated \uE200 custom'),'unrelated \uE200 custom');
 assert.ok(source.includes('turn16'));
});

test('quotes accept displayed Markdown labels but retain original-message checks',()=>{
 const messageId='m',jobId='j',threadId='t';
 const state={conversations:[{id:threadId,title:'Test',messages:[{id:messageId,jobId}]}],
  jobs:[{id:jobId,kind:'assistant',conversationId:threadId,messageId,status:'succeeded',
   result:{answer:'**Read** [the reference](https://example.invalid/page)\uE200cite\uE202turn16\uE201 carefully.'}}]};
 const quote={id:'q',mode:'study',threadId,messageId,role:'assistant',text:'Read the reference carefully.'};
 assert.equal(Quotes.resolve(state,[quote])[0].text,quote.text);
 assert.throws(()=>Quotes.resolve(state,[{...quote,text:'Unrelated invented statement.'}]),{code:'QUOTE_SOURCE'});
});
