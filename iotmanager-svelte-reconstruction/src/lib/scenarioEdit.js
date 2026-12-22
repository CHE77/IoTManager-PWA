import {maxScenarioBytes} from './localScenario.js';

// Trim unchanged edges, then align interior lines by longest common subsequence.
// For a large rewrite present one complete block instead of allocating a huge table.
function changedBlocks(a,b){
 let i=0,n=a.length,m=b.length;
 while(i<n&&i<m&&a[i]===b[i])i++;
 let j=i;
 while(n>i&&m>j&&a[n-1]===b[m-1]){n--;m--}
 const blocks=[];
 let start=i,next=j;
 function flush(){
  if(start<i||next<j)blocks.push({start,end:i,next,stop:j});
 }
 const width=m-j+1;
 if(n>i&&m>j&&(n-i+1)*width<=500000){
  const dp=new Uint32Array((n-i+1)*width);
  const startRow=i,startColumn=j;
  const at=(x,y)=>(x-startRow)*width+y-startColumn;
  for(let x=n-1;x>=i;x--){
   for(let y=m-1;y>=j;y--){
    dp[at(x,y)]=a[x]===b[y]?1+dp[at(x+1,y+1)]:Math.max(dp[at(x+1,y)],dp[at(x,y+1)]);
   }
  }
  while(i<n&&j<m){
   if(a[i]===b[j]){
    flush();
    start=++i;
    next=++j;
   }else if(dp[at(i+1,j)]>=dp[at(i,j+1)])i++;
   else j++;
  }
 }
 i=n;j=m;
 flush();
 return blocks;
}

function range(start,end){
 return end===start+1?String(end):(start+1)+'–'+end;
}

export function planScenarioEdit(source,report){
 if(!report.complete||report.issues.length)throw Error('Сначала исправьте ошибки разбора сценария.');
 if(!report.text.trim())throw Error('Введите текст сценария.');
 if(report.text===source.text)throw Error('Нет изменений.');
 const plan=renderDraft(source,report.text);
 if(new TextEncoder().encode(plan.text).length>maxScenarioBytes)
  throw Error('С учётом переносов строк размер файла превысит 512 КБ.');
 return plan;
}

function lineDiff(before,after){
 const a=before?before.split('\n'):[];
 const b=after?after.split('\n'):[];
 const blocks=changedBlocks(a,b);
 const changes=blocks.map(({start,end,next,stop})=>({
  before:start<end?a.slice(start,end).join('\n'):null,
  after:next<stop?b.slice(next,stop).join('\n'):null,
  beforeLine:start<end?range(start,end):null,
  afterLine:next<stop?range(next,stop):null
 }));

 return {lines:b,blocks,changes};
}

export function renderDraft(source,draft){
 const {lines:b,blocks,changes}=lineDiff(source.text,draft);
 // Textareas normalize all separators to LF. Preserve existing endings at
 // aligned lines, reusing the first separator for newly inserted lines.
 const endings=source.original.match(/\r\n?|\n/g)??[];
 const fallback=endings[0]??'\n';
 const bom=source.original.startsWith('\uFEFF')?'\uFEFF':'';
 let offset=0,index=0,previous='';
 for(let i=0;i<b.length-1;i++){
  while(index<blocks.length&&i>=blocks[index].stop){
   const block=blocks[index++];
   offset=block.end-block.stop;
  }
  const block=blocks[index];
  const inserted=block&&i>=block.next&&i-block.next>=block.end-block.start;
  let separator=inserted?fallback:endings[i+offset]??fallback;
  // A CR followed by a blank LF line must not collapse into a single CRLF.
  if(!b[i]&&previous==='\r'&&separator==='\n')separator='\r\n';
  b[i]+=separator;
  previous=separator;
 }
 return {text:bom+b.join(''),changes};
}

// The firmware has no document revision. Compare the exact UTF-8 sources,
// keeping the textarea's normalized lines only for the human-readable diff.
export function reviewScenario(source,report,remote){
 const sameDraft=remote.text===report.text&&
  remote.original===(report.text===source.text?source.original:renderDraft(source,report.text).text);
 let state;
 if(remote.original===source.original)state='unchanged';
 else if(sameDraft)state='identical';
 else if(remote.text===source.text)state='format';
 else if(remote.text===report.text)state='draft-format';
 else if(report.text===source.text)state='remote';
 else state='conflict';

 function view(before,after,from,to,sameBytes){
  return {before,after,sameBytes,changes:from===to?[]:lineDiff(from,to).changes};
 }
 return {
  state,
  current:remote.original,
  issues:!remote.complete||remote.issues.length>0,
  views:[
   view('Исходник','ESP',source.text,remote.text,remote.original===source.original),
   view('ESP','Черновик',remote.text,report.text,sameDraft)
  ]
 };
}
