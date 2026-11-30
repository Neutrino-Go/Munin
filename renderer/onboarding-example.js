import {button, card, heading, icon, nav} from './ui.js';

const choices = ['8', '9', '10', '12'];
const correct = '10';
export const isExampleChoice = value => choices.includes(value);
const returnButton = route => nav(icon('ArrowLeft')+'今日复习',route.returnLocation||{name:'home'},{cls:'quiet'});

export function onboardingExample(route) {
 const hasChoice=isExampleChoice(route.exampleChoice);
 const checked=hasChoice&&route.exampleSubmitted;
 const title=heading('示例练习','这道示例题可离线完成，答题结果不计入个人学习记录。')+returnButton(route);
 if(checked&&route.exampleSource){
  return title+card('示例原文 · 二进制位权',
   '<p>二进制使用 0 和 1 两个数字。从右往左，每一位依次代表 1、2、4、8。读数时，把标有 1 的位对应的数值相加。</p>'+
   '<p>例如，1010 最左边的 1 代表 8，另一个 1 代表 2，所以 1010 对应十进制的 10。</p>'+
   nav(icon('ArrowLeft')+'返回练习',{...route,exampleSource:false}));
 }
 const options='<div class="actions" role="group" aria-label="答案选项">'+choices.map(value=>
  button(value,'onboarding.example.choose',value,{primary:route.exampleChoice===value,disabled:checked})
   .replace('<button ','<button aria-pressed="'+(route.exampleChoice===value)+'" ')
 ).join('')+'</div>';
 const feedback=checked?'<div data-example-feedback tabindex="-1" role="status"><h3>'+
  (route.exampleChoice===correct?'回答正确':'正确答案是 '+correct)+'</h3><p>从右数第 4 位和第 2 位是 1，所以 1010 = 8 + 2 = 10。</p></div>':'';
 const controls=checked?nav(icon('BookOpen')+'查看示例原文',{...route,exampleSource:true},{primary:true})+
  nav('再练一次',{name:'onboardingExample',returnLocation:route.returnLocation}):
  button('核对答案','onboarding.example.check','',{primary:true,disabled:!hasChoice});
 return title+card('二进制 1010 对应哪个十进制数？',options+feedback+'<div class="actions">'+controls+'</div>');
}
