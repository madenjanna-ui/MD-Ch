'use strict';
const $=id=>document.getElementById(id), decode=new TextDecoder(), xml=s=>new DOMParser().parseFromString(s,'application/xml'), html=s=>new DOMParser().parseFromString(s,'text/html'), all=(n,t)=>Array.from(n.getElementsByTagNameNS('*',t)), first=(n,t)=>all(n,t)[0], text=(n,t)=>first(n,t)?.textContent.trim()||'';
const cleanPath=s=>{const a=[];for(const p of s.split('/')){if(p==='..')a.pop();else if(p&&p!=='.')a.push(p)}return a.join('/')};
const target=(base,href)=>{if(!href||/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href))return null;let [p,...f]=href.split('#');try{p=decodeURIComponent(p);f=[decodeURIComponent(f.join('#'))]}catch{}return {path:p?cleanPath((p.startsWith('/')?'':base.replace(/[^/]*$/,''))+p):base,fragment:f.join('#')}};
class Zip{
 constructor(buffer){this.bytes=new Uint8Array(buffer);this.v=new DataView(buffer);this.files=new Map();const v=this.v;let e=buffer.byteLength-22;while(e>=Math.max(0,buffer.byteLength-65557)&&v.getUint32(e,true)!==0x06054b50)e--;if(e<0||v.getUint32(e,true)!==0x06054b50)throw Error('Это не корректный EPUB/ZIP');let p=v.getUint32(e+16,true),n=v.getUint16(e+10,true);for(let i=0;i<n;i++){if(v.getUint32(p,true)!==0x02014b50)throw Error('Повреждён каталог EPUB');const flags=v.getUint16(p+8,true),method=v.getUint16(p+10,true),size=v.getUint32(p+20,true),unpacked=v.getUint32(p+24,true),len=v.getUint16(p+28,true),ex=v.getUint16(p+30,true),comment=v.getUint16(p+32,true),offset=v.getUint32(p+42,true),name=decode.decode(this.bytes.subarray(p+46,p+46+len));this.files.set(cleanPath(name),{flags,method,size,unpacked,offset});p+=46+len+ex+comment}}
 get(path){const f=this.files.get(path);if(!f)throw Error('Файл не найден: '+path);if(f.flags&1)throw Error('Зашифрованные книги не поддерживаются');if(f.unpacked>80*1024*1024)throw Error('Слишком большой раздел');const v=this.v,p=f.offset;if(v.getUint32(p,true)!==0x04034b50)throw Error('Повреждён EPUB');const i=p+30+v.getUint16(p+26,true)+v.getUint16(p+28,true);const bytes=this.bytes.subarray(i,i+f.size);let out=f.method===0?bytes:f.method===8?window.inflateRaw(bytes):null;if(!out||out.length!==f.unpacked)throw Error('Не удалось распаковать EPUB');return out}
 str(p){return decode.decode(this.get(p))}
}
function readToc(zip,items,opf,spine){const nav=items.find(i=>i.properties.split(/\s+/).includes('nav'));if(nav){const d=html(zip.str(nav.path)),n=[...d.querySelectorAll('nav')].find(x=>(x.getAttribute('epub:type')||x.getAttribute('role')||'').includes('toc'))||d.querySelector('nav');const walk=ol=>ol?[...ol.children].filter(li=>li.localName==='li').map(li=>{const a=[...li.children].find(c=>['a','span'].includes(c.localName)),kids=walk([...li.children].find(c=>['ol','ul'].includes(c.localName)));return {title:a?.textContent.trim()||kids[0]?.title||'Раздел',target:target(nav.path,a?.getAttribute('href'))||kids[0]?.target,children:kids}}):[];const list=walk(n?.querySelector('ol,ul'));if(list.length)return list}
 const ncx=items.find(i=>i.id===spine.getAttribute('toc'))||items.find(i=>i.type==='application/x-dtbncx+xml');if(ncx){const d=xml(zip.str(ncx.path)),walk=n=>[...n.children].filter(x=>x.localName==='navPoint').map(x=>({title:text(first(x,'navLabel'),'text')||'Раздел',target:target(ncx.path,first(x,'content')?.getAttribute('src')),children:walk(x)}));return walk(first(d,'navMap')||d.documentElement)}return []}
const flat=list=>list.flatMap(x=>[x,...flat(x.children)]);
const week=s=>/^(?:недел[яи]\s*[0-9ivx]+|[0-9ivx]+(?:\s*[-–]?\s*[яйая]+)?\s*недел[яи]|week\s*\d+)\b/i.test(s.trim())||/^(?:неделя\s*\d+|\d+\s*[-–]?\s*я?\s*неделя)/i.test(s.trim());
function loadEpub(buffer){const zip=new Zip(buffer),container=xml(zip.str('META-INF/container.xml')),opfPath=first(container,'rootfile')?.getAttribute('full-path');if(!opfPath)throw Error('Не обнаружена структура EPUB');const opf=xml(zip.str(opfPath)),meta=first(opf,'metadata'),spine=first(opf,'spine');if(!meta||!spine)throw Error('Некорректное описание книги');const items=all(first(opf,'manifest'),'item').map(i=>({id:i.getAttribute('id'),path:target(opfPath,i.getAttribute('href'))?.path,type:i.getAttribute('media-type'),properties:i.getAttribute('properties')||''}));const map=new Map(items.map(i=>[i.id,i]));let docs=all(spine,'itemref').filter(i=>i.getAttribute('linear')!=='no').map(i=>map.get(i.getAttribute('idref'))).filter(i=>i&&i.path);if(!docs.length)throw Error('В книге нет доступных разделов');const toc=readToc(zip,items,opf,spine),entries=flat(toc);let choices=entries.filter(x=>week(x.title));if(!choices.length)choices=toc;const order=t=>docs.findIndex(d=>d.path===t?.path);choices=choices.filter(x=>order(x.target)>=0);if(!choices.length)choices=docs.map((d,i)=>{const doc=html(zip.str(d.path));return {title:doc.querySelector('h1,h2,h3')?.textContent.trim()||doc.title||'Раздел '+(i+1),target:{path:d.path,fragment:''},children:[]}});
 // Retain document/fragment order, use each top-level entry as a scrolling section.
 const sections=[];for(const entry of choices){const key=entry.target.path+'#'+entry.target.fragment;if(sections.some(x=>x.key===key))continue;sections.push({...entry,key,index:order(entry.target)})}
 sections.sort((a,b)=>a.index-b.index);
 if(sections[0].index>0)sections.unshift({title:'Вступление',target:{path:docs[0].path,fragment:''},key:'intro',index:0,children:[]});
 const coverId=all(meta,'meta').find(m=>m.getAttribute('name')==='cover')?.getAttribute('content'),cover=items.find(i=>i.properties.includes('cover-image'))||map.get(coverId);
 return {zip,docs,items,sections,toc,title:text(meta,'title')||'Без названия',author:text(meta,'creator'),cover};
}
const DB='MD-Ch-library',dbp=new Promise((res,rej)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>r.result.createObjectStore('books',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
async function db(mode,fn){const d=await dbp;return new Promise((res,rej)=>{const tx=d.transaction('books',mode),r=fn(tx.objectStore('books'));tx.oncomplete=()=>res(r.result);tx.onerror=()=>rej(tx.error);tx.onabort=()=>rej(tx.error)})}
const getAll=()=>db('readonly',s=>s.getAll()),put=b=>db('readwrite',s=>s.put(b)),del=id=>db('readwrite',s=>s.delete(id));
let library=[],active=null,epub=null,index=0,urls=[],timer,toastTimer,settings={theme:'light',font:20,spacing:1.65};
try{Object.assign(settings,JSON.parse(localStorage.getItem('mdch-settings')||'{}'))}catch{}
function apply(){document.body.dataset.theme=settings.theme;document.documentElement.style.setProperty('--font',settings.font+'px');document.documentElement.style.setProperty('--spacing',settings.spacing);localStorage.setItem('mdch-settings',JSON.stringify(settings))}
apply();
function toast(s){$('toast').textContent=s;$('toast').style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').style.display='none',3000)}
const elem=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e};
function btn(label,fn,cls='option'){const b=elem('button',cls,label);b.onclick=fn;return b}
function modal(title,build){$('modal-title').textContent=title;$('modal-body').replaceChildren();build($('modal-body'));if(!$('modal').open)$('modal').showModal()}
$('close').onclick=()=>$('modal').close();
function mime(p){return p.match(/\.png$/i)?'image/png':p.match(/\.jpe?g$/i)?'image/jpeg':p.match(/\.gif$/i)?'image/gif':p.match(/\.webp$/i)?'image/webp':p.match(/\.svg$/i)?'image/svg+xml':'application/octet-stream'}
function dataUrl(zip,p){const b=zip.get(p);return new Blob([b],{type:mime(p)})}
const bookFormat=b=>b.format||(/\.pdf$/i.test(b.filename||'')?'pdf':/\.docx$/i.test(b.filename||'')?'docx':'epub');
const bookMime=b=>({pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',epub:'application/epub+zip'})[bookFormat(b)];
async function describeBook(bytes,filename,format){if(format==='pdf')return await describePdf(bytes,filename);const e=format==='docx'?loadDocx(bytes,filename):loadEpub(bytes);let cover=null;try{if(e.cover)cover=dataUrl(e.zip,e.cover.path)}catch{}return {title:e.title,author:e.author,sections:e.sections.length,cover}}
function renderLibrary(){const q=$('search').value.toLowerCase();const visible=library.filter(b=>!b.deletedAt);const list=visible.filter(b=>(b.title+' '+b.author).toLowerCase().includes(q));$('books').replaceChildren();$('empty').hidden=visible.length>0;for(const b of list){const row=elem('div','book'),open=elem('button','book-open'),cover=b.cover?elem('img','cover'):elem('div','cover','▤');if(b.cover){cover.src=URL.createObjectURL(b.cover);cover.onload=()=>URL.revokeObjectURL(cover.src);cover.onerror=()=>URL.revokeObjectURL(cover.src);cover.alt=''}const info=elem('div','book-info');info.append(elem('strong','',b.title),elem('small','',bookFormat(b).toUpperCase()+' · '+(b.author||b.sections+(bookFormat(b)==='pdf'?' стр.':' разделов'))),elem('small','',b.position?(bookFormat(b)==='pdf'?'Страница ':'Раздел ')+(b.position.index+1)+' из '+b.sections:'Ещё не начата'));open.append(cover,info);open.onclick=()=>openBook(b);row.append(open,btn('⋯',()=>bookMenu(b),'book-menu'));$('books').append(row)}if(!list.length&&visible.length)$('books').append(elem('p','hint','Ничего не найдено'))}
async function refresh(){library=await getAll();library.sort((a,b)=>(b.updated||0)-(a.updated||0));renderLibrary()}
function bookMenu(b){modal(b.title,body=>{body.append(btn('Открыть книгу',()=>{$('modal').close();openBook(b)}),btn('Сохранить книгу с пометками',()=>prepareBackup([b])),btn('Сохранить исходный '+bookFormat(b).toUpperCase(),()=>download(new Blob([b.bytes],{type:bookMime(b)}),b.filename)),btn('Переместить в корзину',async()=>{if(confirm('Переместить книгу в корзину? Все её пометки сохранятся.')){b.deletedAt=Date.now();await put(b);$('modal').close();await refresh();toast('Книга в корзине')} }));})}
function showTrash(){modal('Корзина',body=>{const removed=library.filter(b=>b.deletedAt);if(!removed.length){body.append(elem('p','hint','Корзина пуста.'));return}body.append(elem('p','hint','Книги в корзине хранятся на телефоне вместе со всеми пометками.'));for(const b of removed){const row=elem('div','annotation-item');const info=elem('div','option',b.title);info.append(elem('small','',(((b.annotations||[]).length+(b.pdfAnnotations||[]).length))+' пометок'));row.append(info,btn('Вернуть',async()=>{delete b.deletedAt;await put(b);await refresh();showTrash();toast('Книга восстановлена')},'primary'),btn('×',async()=>{if(confirm('Удалить книгу и все её пометки навсегда? Восстановление будет возможно только из резервной копии.')){await del(b.id);await refresh();showTrash()}},'icon-btn'));body.append(row)}})}

$('add').onclick=$('empty-add').onclick=()=>$('file').click();$('search').oninput=renderLibrary;
$('file').onchange=async()=>{const files=[...$('file').files];$('file').value='';for(const f of files){try{toast('Импорт: '+f.name);const format=bookFormat({filename:f.name});if(!/\.(epub|pdf|docx)$/i.test(f.name))throw Error('Поддерживаются EPUB, PDF и DOCX');const bytes=await f.arrayBuffer(),meta=await describeBook(bytes,f.name,format);const id=crypto.randomUUID?crypto.randomUUID():Date.now()+'-'+Math.random();await put({id,...meta,format,filename:f.name,bytes,bookmarks:[],updated:Date.now()});toast('Книга добавлена')}catch(err){toast(err.message)}}await refresh()};
// Read only local, non-executable formatting from EPUB style sheets.
const sourceStyles=new Map();
function rulesFor(doc,path){
 const key=path;
 if(sourceStyles.has(key)) return sourceStyles.get(key);
 const rules=[];
 const add=css=>{try{
   const sheet=new CSSStyleSheet();sheet.replaceSync(css);
   for(const rule of sheet.cssRules)if(rule.selectorText&&rule.style)rules.push(rule);
 }catch{}};
 for(const n of doc.querySelectorAll('style,link[rel~="stylesheet"]')){
   if(n.localName==='style')add(n.textContent);
   else {const ref=target(path,n.getAttribute('href'));try{if(ref)add(epub.zip.str(ref.path))}catch{}}
 }
 sourceStyles.set(key,rules);return rules;
}
function formatting(node,el,rules){
 const props=['background-color','color','text-decoration-line','text-decoration-style','text-decoration-color','font-weight','font-style'];
 const apply=s=>{for(const prop of props){let v=s.getPropertyValue(prop).trim();if(!v||/url\s*\(|var\s*\(|expression\s*\(|[;{}]/i.test(v))continue;if(prop==='color'||prop==='background-color'||prop==='text-decoration-color'){if(!CSS.supports('color',v))continue;if(prop==='background-color'&&/^(transparent|rgba\(0, 0, 0, 0\))$/i.test(v))continue}el.style.setProperty(prop,v)}};
 for(const r of rules)try{if(node.matches(r.selectorText))apply(r.style)}catch{}
 if(node.hasAttribute('style')){const temp=document.createElement('span');temp.setAttribute('style',node.getAttribute('style'));apply(temp.style)}
 if(node.localName==='font'&&node.getAttribute('color')&&CSS.supports('color',node.getAttribute('color')))el.style.color=node.getAttribute('color');
 // A colored highlight must remain legible in the night theme if no text color is specified.
 if(!el.style.backgroundColor&&/^(black|#000(?:000)?|rgb\(0, 0, 0\))$/i.test(el.style.color))el.style.removeProperty('color');
 if(el.style.backgroundColor&&!el.style.color){const v=el.style.backgroundColor;const c=document.createElement('canvas').getContext('2d');if(c){c.fillStyle=v;const rgb=c.fillStyle.match(/^#([0-9a-f]{6})$/i);if(rgb){const n=parseInt(rgb[1],16);const l=((n>>16)*.299+((n>>8)&255)*.587+(n&255)*.114);el.style.color=l>145?'#252525':'#fff'}}}
}

const allowed=new Set('p div section article aside header footer h1 h2 h3 h4 h5 h6 span b strong i em u s del ins small sub sup mark blockquote pre code ul ol li dl dt dd table thead tbody tfoot tr td th caption br hr img a figure figcaption font'.split(' '));
function sanitized(node,path,rules=[],indexOnly=false){if(node.nodeType===3)return document.createTextNode(node.textContent);if(node.nodeType!==1)return null;const tag=node.localName.toLowerCase();if(tag==='svg'){const img=node.querySelector('image');if(img){const temp=document.createElement('img');temp.setAttribute('src',img.getAttribute('href')||img.getAttribute('xlink:href')||'');return sanitized(temp,path,rules,indexOnly)}return null}if(['script','style','iframe','object','embed','form','input','button','meta','link','svg','math','audio','video','noscript'].includes(tag))return null;if(!allowed.has(tag)){const frag=document.createDocumentFragment();for(const c of node.childNodes){const t=sanitized(c,path,rules,indexOnly);if(t)frag.append(t)}return frag}
 const el=elem(tag==='font'?'span':tag);if(!indexOnly)formatting(node,el,rules);if(node.id)el.dataset.anchor=node.id;if(tag==='img'){const ref=target(path,node.getAttribute('src'));try{if(ref&&epub.zip.files.has(ref.path)){el.dataset.imagePath=ref.path;if(!indexOnly){const url=URL.createObjectURL(dataUrl(epub.zip,ref.path));urls.push(url);el.src=url}}else return null}catch{return null}el.alt=node.getAttribute('alt')||'';el.loading='lazy'}else if(tag==='a'){const ref=target(path,node.getAttribute('href'));if(ref){el.href='#';el.onclick=e=>{e.preventDefault();jump(ref)}}else{el.removeAttribute('href')}}for(const a of ['colspan','rowspan','start']){const v=node.getAttribute(a);if(v&&/^\d+$/.test(v))el.setAttribute(a,v)}for(const c of node.childNodes){const t=sanitized(c,path,rules,indexOnly);if(t)el.append(t)}return el;
}
function part(path,start,end,indexOnly=false){const doc=html(epub.zip.str(path)),rules=indexOnly?[]:rulesFor(doc,path),body=doc.body,range=doc.createRange();range.selectNodeContents(body);const a=start&&doc.getElementById(start),b=end&&doc.getElementById(end);if(a&&body.contains(a))range.setStartBefore(a);if(b&&body.contains(b))range.setEndBefore(b);const f=range.cloneContents(),out=elem('section','doc-part');out.dataset.path=path;for(const n of f.childNodes){const t=sanitized(n,path,rules,indexOnly);if(t)out.append(t)}return out}
function release(){urls.forEach(URL.revokeObjectURL);urls=[]}
async function openBook(b){if(bookFormat(b)==='pdf'){await openPdf(b);return}try{epub=bookFormat(b)==='docx'?loadDocx(b.bytes,b.filename):loadEpub(b.bytes);resetBookIndex();sourceStyles.clear();active=b;$('library').hidden=true;$('reader').hidden=false;$('bookName').textContent=b.title;showSection(Math.min(b.position?.index||0,epub.sections.length-1),b.position?.top||0)}catch(e){toast(e.message)}}
function sectionParts(i,indexOnly=false){const out=document.createDocumentFragment(),s=epub.sections[i],n=epub.sections[i+1],end=n?n.index:epub.docs.length-1;for(let k=s.index;k<=end;k++){if(n&&k===n.index&&!n.target.fragment)break;const p=epub.docs[k].path;try{out.append(part(p,k===s.index?s.target.fragment:'',n&&k===n.index?n.target.fragment:'',indexOnly))}catch(err){if(!indexOnly)out.append(elem('p','hint','Не удалось открыть раздел: '+err.message))}}return out}
function showSection(i,top=0){if(!active||i<0||i>=epub.sections.length)return;clearTimeout(timer);hideAnnotation();clearSearchFlash();release();index=i;const s=epub.sections[i];$('sectionName').textContent=s.title;$('count').textContent=(i+1)+' / '+epub.sections.length;$('prev').disabled=i===0;$('next').disabled=i===epub.sections.length-1;$('content').replaceChildren(sectionParts(i));paintAnnotations();$('scroll').scrollTop=top;requestAnimationFrame(()=>{$('scroll').scrollTop=top;updateProgress()});savePosition()}
function updateProgress(){const s=$('scroll'),max=s.scrollHeight-s.clientHeight;$('progress').firstElementChild.style.width=(max>0?100*s.scrollTop/max:100)+'%'}
function savePosition(){if(!active)return;active.position={index,top:$('scroll').scrollTop};active.updated=Date.now();put(active).catch(e=>toast('Не удалось сохранить место чтения'))}
$('scroll').addEventListener('scroll',()=>{updateProgress();clearTimeout(timer);timer=setTimeout(savePosition,220)},{passive:true});
function step(delta){if(index+delta>=0&&index+delta<epub.sections.length){savePosition();showSection(index+delta)}}
$('next').onclick=()=>step(1);$('prev').onclick=()=>step(-1);
let gesture=null;$('scroll').addEventListener('touchstart',e=>{gesture=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null},{passive:true});$('scroll').addEventListener('touchend',e=>{if(!gesture||!e.changedTouches.length)return;const t=e.changedTouches[0],dx=t.clientX-gesture.x,dy=t.clientY-gesture.y;gesture=null;if(Math.abs(dx)>65&&Math.abs(dx)>Math.abs(dy)*1.6&&!getSelection()?.toString()&&!selectionAnchor)step(dx<0?1:-1)},{passive:true});$('scroll').addEventListener('touchcancel',()=>gesture=null);
document.addEventListener('keydown',e=>{if(!$('reader').hidden&&!$('modal').open&&!$('image-viewer').open&&['ArrowLeft','ArrowRight'].includes(e.key))step(e.key==='ArrowLeft'?-1:1)});
$('back').onclick=async()=>{clearTimeout(timer);savePosition();hideAnnotation();active=null;epub=null;resetBookIndex();sourceStyles.clear();release();$('reader').hidden=true;$('library').hidden=false;await refresh()};
document.addEventListener('visibilitychange',()=>{if(document.hidden)savePosition()});window.addEventListener('pagehide',savePosition);
function jump(ref){let k=epub.docs.findIndex(d=>d.path===ref.path);if(k<0)return;let candidates=epub.sections.map((s,i)=>({s,i})).filter(x=>x.s.index<=k),chosen=candidates.filter(x=>x.s.target.path===ref.path&&x.s.target.fragment===ref.fragment).pop()||candidates.pop();if(!chosen)return;const current=[...$('content').querySelectorAll('.doc-part')].find(x=>x.dataset.path===ref.path);const match=current&&[...current.querySelectorAll('[data-anchor]')].find(x=>x.dataset.anchor===ref.fragment);if(match){match.scrollIntoView();return}showSection(chosen.i);requestAnimationFrame(()=>{const p=[...$('content').querySelectorAll('.doc-part')].find(x=>x.dataset.path===ref.path);const a=ref.fragment&&p?[...p.querySelectorAll('[data-anchor]')].find(x=>x.dataset.anchor===ref.fragment):p;a?.scrollIntoView()})}
$('toc').onclick=()=>modal('Содержание',body=>{epub.sections.forEach((s,i)=>{const b=btn(s.title,()=>{$('modal').close();showSection(i)},'option'+(i===index?' active':''));body.append(b);for(const c of flat(s.children||[]).filter(c=>c.target)){const child=btn('↳ '+c.title,()=>{$('modal').close();showSection(i);requestAnimationFrame(()=>jump(c.target))});child.style.paddingLeft='15px';body.append(child)}});showAnnotations(body);if(active.bookmarks.length){body.append(elem('h2','','Закладки'));active.bookmarks.forEach((m,i)=>{const r=elem('div','settings-row');r.append(btn(m.label,()=>{$('modal').close();showSection(m.index,m.top)}),btn('×',()=>{active.bookmarks.splice(i,1);put(active);$('modal').close();$('toc').click()},'icon-btn'));body.append(r)})}});
$('mark').onclick=()=>{const selected=getSelection()?.toString().trim();const label=selected?.slice(0,100)||epub.sections[index].title;active.bookmarks.push({label,index,top:$('scroll').scrollTop});savePosition();toast('Закладка сохранена')};
function appearance(body){const themes=elem('div','themes');for(const [value,label] of [['light','Светлая'],['sepia','Сепия'],['dark','Тёмная']])themes.append(btn(label,()=>{settings.theme=value;apply();[...themes.children].forEach(x=>x.classList.toggle('active',x.textContent===label))},settings.theme===value?'active':''));body.append(themes);for(const [key,label,min,max,step] of [['font','Размер текста',14,30,1],['spacing','Межстрочный интервал',1.2,2.1,.05]]){const row=elem('label','settings-row'),input=elem('input');input.type='range';input.min=min;input.max=max;input.step=step;input.value=settings[key];row.append(elem('span','',label),input);input.oninput=()=>{settings[key]=Number(input.value);apply()};body.append(row)}}
$('appearance').onclick=()=>modal('Вид чтения',appearance);
function download(blob,name){const a=elem('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.append(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000)}
const to64=bytes=>{let s='';const a=new Uint8Array(bytes);for(let i=0;i<a.length;i+=32768)s+=String.fromCharCode(...a.subarray(i,i+32768));return btoa(s)};
const from64=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0)).buffer;
async function prepareBackup(selected=null){
 try{
  const books=(selected||await getAll()).map(b=>({...b,cover:null,bytes:to64(b.bytes)}));
  if(!books.length){toast('Библиотека пуста');return}
  const date=new Date(),stamp=date.toISOString().slice(0,10);
  const name=selected?'MD-Ch-book-'+stamp+'.json':'MD-Ch-backup-'+stamp+'.json';
  const file=new File([JSON.stringify({format:'mdch-1',settings,books,createdAt:date.toISOString()})],name,{type:'application/json'});
  modal('Резервная копия',body=>{
   body.append(elem('p','hint','В копии: '+books.length+' книг, все выделения, подчёркивания, комментарии, закладки и место чтения. Сохраните файл вне приложения — например, в «Файлы» или iCloud Drive.'));
   const actions=elem('div','backup-actions');actions.append(btn('Скачать файл копии',()=>{download(file,name);toast('Сохраните файл в «Файлы»')},'primary'));
   if(navigator.canShare?.({files:[file]}))actions.append(btn('Поделиться / сохранить в «Файлы»',async()=>{try{await navigator.share({files:[file],title:'Резервная копия MD•Ch'})}catch(e){if(e.name!=='AbortError')toast('Используйте кнопку скачивания')}},'option'));body.append(actions);
  })
 }catch(e){toast(e.message)}
}
$('settings').onclick=()=>modal('Настройки',body=>{appearance(body);body.append(btn('Создать резервную копию',()=>prepareBackup()),btn('Восстановить из копии',()=>$('restore').click()),btn('Корзина'+(library.filter(b=>b.deletedAt).length?' ('+library.filter(b=>b.deletedAt).length+')':''),showTrash),elem('p','hint','Резервная копия сохраняет книги, пометки и комментарии. Храните её в «Файлах» отдельно от приложения. При удалении приложения или очистке данных Safari без внешней копии восстановление не гарантируется.'));});
$('restore').onchange=async()=>{try{const file=$('restore').files[0];if(!file)return;const data=JSON.parse(await file.text());if(data.format!=='mdch-1'||!Array.isArray(data.books))throw Error('Неверный формат копии');const prepared=[];for(const b of data.books){const bytes=from64(b.bytes),format=bookFormat(b),meta=await describeBook(bytes,b.filename,format);prepared.push({...b,...meta,bytes,format,bookmarks:Array.isArray(b.bookmarks)?b.bookmarks:[],annotations:Array.isArray(b.annotations)?b.annotations:[],pdfAnnotations:Array.isArray(b.pdfAnnotations)?b.pdfAnnotations:[]})}if(!confirm('Восстановить '+prepared.length+' книг? Совпадающие записи будут заменены данными из копии. Если у вас есть более новые пометки, сначала сохраните текущую библиотеку.'))return;for(const b of prepared)await put(b);if(data.settings){for(const k of ['theme','font','spacing'])if(data.settings[k]!==undefined)settings[k]=data.settings[k];apply()}await refresh();$('modal').close();toast('Библиотека восстановлена')}catch(e){toast(e.message)}finally{$('restore').value=''}};
// Annotations use UTF-16 text offsets within the reading section, not temporary DOM IDs.
let selectionAnchor=null,selectionTimer;
const annotationColors=new Set(['yellow','green','pink','blue','underline','erase']);
function captureSelection(){
 if(!active||$('reader').hidden||$('modal').open||$('image-viewer').open)return;
 const sel=getSelection(),root=$('content');
 if(!sel||sel.isCollapsed||!sel.rangeCount){return}
 const r=sel.getRangeAt(0);
 if(!root.contains(r.startContainer)||!root.contains(r.endContainer)||!r.toString().trim())return;
 const before=document.createRange();before.selectNodeContents(root);before.setEnd(r.startContainer,r.startOffset);
 const start=before.toString().length,end=start+r.toString().length;
 selectionAnchor={index,start,end,quote:r.toString().trim().slice(0,180)};
 $('annotation-tools').hidden=false;
}
document.addEventListener('selectionchange',()=>{clearTimeout(selectionTimer);selectionTimer=setTimeout(captureSelection,80)});
$('scroll').addEventListener('touchend',()=>setTimeout(captureSelection,180),{passive:true});
function hideAnnotation(clear=true){clearTimeout(selectionTimer);selectionAnchor=null;$('annotation-tools').hidden=true;if(clear)getSelection()?.removeAllRanges()}
$('annotation-close').onclick=()=>hideAnnotation();
function annotations(){return Array.isArray(active?.annotations)?active.annotations:[]}
function changeAnnotation(kind){
 const a=selectionAnchor;if(!active||!a||a.index!==index||!annotationColors.has(kind))return;
 const next=[];
 for(const m of annotations()){
  const overlaps=m.index===index&&m.end>a.start&&m.start<a.end;
  const sameType=m.kind!=='comment'&&(kind==='erase'||(kind==='underline'?m.kind==='underline':m.kind!=='underline'));
  if(!overlaps||!sameType){next.push(m);continue}
  if(m.start<a.start)next.push({...m,end:a.start});
  if(m.end>a.end)next.push({...m,start:a.end});
 }
 if(kind!=='erase')next.push({...a,kind,id:crypto.randomUUID?crypto.randomUUID():String(Date.now()+Math.random())});
 rememberAnnotations();active.annotations=next;hideAnnotation();paintAnnotations();savePosition();toast(kind==='erase'?'Выделение удалено':'Выделение сохранено');
}
for(const b of $('annotation-tools').querySelectorAll('[data-color]')){
 b.addEventListener('pointerdown',e=>{e.preventDefault()});
 b.addEventListener('touchstart',e=>e.preventDefault(),{passive:false});
 b.addEventListener('touchend',e=>{e.preventDefault();changeAnnotation(b.dataset.color)},{passive:false});
 b.onclick=()=>changeAnnotation(b.dataset.color);
}
function paintAnnotations(){
 const root=$('content');
 for(const n of root.querySelectorAll('.md-annotation'))n.replaceWith(...n.childNodes);
 root.normalize();
 const marks=annotations().filter(m=>m.index===index&&m.end>m.start);
 if(!marks.length)return;
 const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);const nodes=[];let offset=0,node;
 while(node=walker.nextNode()){nodes.push({node,start:offset,end:offset+node.length});offset+=node.length}
 for(const n of nodes){
  const ms=marks.filter(m=>m.end>n.start&&m.start<n.end);if(!ms.length)continue;
  const cuts=[...new Set([n.start,n.end,...ms.flatMap(m=>[Math.max(n.start,m.start),Math.min(n.end,m.end)])])].sort((a,b)=>a-b);
  const f=document.createDocumentFragment();
  for(let j=0;j<cuts.length-1;j++){
   const a=cuts[j],b=cuts[j+1],t=document.createTextNode(n.node.data.slice(a-n.start,b-n.start)),cover=ms.filter(m=>m.start<=a&&m.end>=b);
   if(cover.length){const span=elem('span','md-annotation');const color=cover.filter(m=>['yellow','green','pink','blue'].includes(m.kind)).pop();if(color)span.dataset.color=color.kind;if(cover.some(m=>m.kind==='underline'))span.dataset.underline='true';if(cover.some(m=>m.kind==='comment'))span.dataset.comment='true';span.dataset.start=a;span.dataset.end=b;span.append(t);f.append(span)}else f.append(t);
  }
  n.node.replaceWith(f);
 }
}
$('content').addEventListener('click',e=>{
 const img=e.target.closest('img');if(img){e.preventDefault();e.stopPropagation();openImage(img);return}
 const span=e.target.closest('.md-annotation');if(span&&!getSelection()?.toString()){
  const start=Number(span.dataset.start),end=Number(span.dataset.end);
  const note=annotations().find(m=>m.kind==='comment'&&m.index===index&&m.start<=start&&m.end>=end);if(note){editComment(note,note);return}const picked=annotations().find(m=>m.index===index&&m.start<=start&&m.end>=end);
  if(picked){selectionAnchor={index,start:picked.start,end:picked.end,quote:picked.quote};$('annotation-tools').hidden=false}
 }
},true);
function rememberAnnotations(){if(active)active.annotationUndo=annotations().map(m=>({...m}))}
function undoAnnotation(){if(!active||!Array.isArray(active.annotationUndo))return;active.annotations=active.annotationUndo;delete active.annotationUndo;paintAnnotations();savePosition();$('modal').close();toast('Последнее изменение отменено')}
function editComment(anchor,existing=null){
 if(!active||!anchor||anchor.index!==index&&!existing)return;
 const a={index:anchor.index,start:anchor.start,end:anchor.end,quote:anchor.quote||'Выбранный текст'};
 hideAnnotation();
 modal(existing?'Комментарий':'Новый комментарий',body=>{
  body.append(elem('blockquote','comment-quote',a.quote));
  const input=elem('textarea');input.id='comment-text';input.placeholder='Напишите свою мысль…';input.maxLength=5000;input.value=existing?.comment||'';body.append(input);
  const actions=elem('div','comment-actions');
  if(existing)actions.append(btn('Удалить',()=>{if(!confirm('Удалить этот комментарий?'))return;rememberAnnotations();active.annotations=annotations().filter(m=>m.id!==existing.id);paintAnnotations();savePosition();$('modal').close();toast('Комментарий удалён')},'danger'));
  actions.append(btn('Сохранить',()=>{const comment=input.value.trim();if(!comment){toast('Введите комментарий');return}rememberAnnotations();const list=annotations().slice();const edited={...a,kind:'comment',comment,id:existing?.id||(crypto.randomUUID?crypto.randomUUID():String(Date.now()+Math.random()))};const i=list.findIndex(m=>m.id===edited.id);if(i>=0)list[i]=edited;else list.push(edited);active.annotations=list;paintAnnotations();savePosition();$('modal').close();toast('Комментарий сохранён')},'primary'));body.append(actions);
 });
}
$('comment-tool').addEventListener('pointerdown',e=>e.preventDefault());
$('comment-tool').addEventListener('touchstart',e=>e.preventDefault(),{passive:false});
$('comment-tool').addEventListener('touchend',e=>{e.preventDefault();editComment(selectionAnchor)},{passive:false});
$('comment-tool').onclick=()=>editComment(selectionAnchor);
function showAnnotations(body){
 const list=annotations().slice().sort((a,b)=>a.index-b.index||a.start-b.start);
 body.append(elem('h2','','Пометки'));
 if(Array.isArray(active.annotationUndo))body.append(btn('↶ Отменить последнее изменение',undoAnnotation));
 if(!list.length){body.append(elem('p','hint','Выберите текст во время чтения, чтобы выделить, подчеркнуть или оставить комментарий.'));return}
 list.forEach(m=>{const row=elem('div','annotation-item');row.append(elem('span','annotation-dot '+m.kind));const b=btn(m.quote||'Выделенный текст',()=>{$('modal').close();showSection(m.index,0);requestAnimationFrame(()=>{const span=[...$('content').querySelectorAll('.md-annotation')].find(x=>Number(x.dataset.end)>m.start&&Number(x.dataset.start)<m.end);span?.scrollIntoView({block:'center'})})});b.append(elem('small','',epub.sections[m.index]?.title||'Раздел'));if(m.kind==='comment')b.append(elem('div','annotation-comment',m.comment));row.append(b);if(m.kind==='comment')row.append(btn('✎',()=>editComment(m,m),'icon-btn'));row.append(btn('×',()=>{if(m.kind==='comment'&&!confirm('Удалить комментарий?'))return;rememberAnnotations();active.annotations=annotations().filter(x=>x!==m&&!(x.id===m.id&&x.start===m.start&&x.end===m.end));paintAnnotations();savePosition();$('modal').close();$('toc').click()},'icon-btn'));body.append(row)});
}
// Build search and illustration data locally from the same reading sections.
let bookIndex=null,indexPromise=null,indexToken=0,flashTimer=null;
function resetBookIndex(){indexToken++;bookIndex=null;indexPromise=null;clearSearchFlash();clearThumbs()}
function clearSearchFlash(){clearTimeout(flashTimer);if(window.CSS?.highlights)CSS.highlights.delete('md-search');$('content').querySelectorAll('.search-flash').forEach(n=>n.classList.remove('search-flash'))}
const blockTags=new Set('section article div p h1 h2 h3 h4 h5 h6 li dt dd blockquote pre br hr tr td th figure figcaption header footer aside'.split(' '));
function normalizedContent(root){
 let plain='',normalized='',pos=0,positions=[];
 function put(ch,at){if(/\s/u.test(ch)){if(!plain||plain.endsWith(' '))return;ch=' '}plain+=ch;normalized+=ch.toLowerCase().replace(/ё/g,'е').replace(/[–—−]/g,'-');positions.push(at)}
 function visit(node){if(node.nodeType===3){const t=node.data;for(let i=0;i<t.length;i++)put(t[i],pos+i);pos+=t.length;return}
 const block=blockTags.has(node.localName);if(block)put(' ',pos);for(const c of node.childNodes)visit(c);if(block)put(' ',pos)}
 visit(root);return {plain,normalized,positions:Int32Array.from(positions)};
}
async function getBookIndex(){
 if(bookIndex)return bookIndex;if(indexPromise)return indexPromise;
 const token=indexToken,book=epub;if(!book)return {sections:[],images:[]};
 indexPromise=(async()=>{const sections=[],images=[];for(let i=0;i<book.sections.length;i++){
  if(token!==indexToken||book!==epub)throw Error('Книга закрыта');
  const content=sectionParts(i,true);const values=normalizedContent(content);sections.push({index:i,title:book.sections[i].title,...values});
  [...content.querySelectorAll('img[data-image-path]')].forEach((img,ordinal)=>{const cap=img.closest('figure')?.querySelector('figcaption')?.textContent.trim();images.push({index:i,ordinal,path:img.dataset.imagePath,title:book.sections[i].title,caption:cap||img.alt||''})});
  await new Promise(r=>setTimeout(r,0));
 }if(token!==indexToken||book!==epub)throw Error('Книга закрыта');return bookIndex={sections,images}})();
 try{return await indexPromise}finally{if(token===indexToken)indexPromise=null}
}
const normalizeQuery=s=>s.toLowerCase().replace(/ё/g,'е').replace(/[–—−]/g,'-').replace(/\s+/g,' ').trim();
const bibleNames=[
 'бытие|быт|бт','исход|исх|исхождение','левит|лев|лв','числа|чис|чс','второзаконие|втор|втр|вт','иисус навин|исус навин|ис нав|инав|нав','судьи|суд|сд','руфь|руф|рф','1 самуила|1 сам|1сам|1 царств|1цар|1 цр','2 самуила|2 сам|2сам|2 царств|2цар|2 цр','1 царей|1 цар|1цр|3 царств|3цар','2 царей|2 цар|2цр|4 царств|4цар','1 летопись|1 летоп|1 лет|1лп|1 паралипоменон|1пар','2 летопись|2 летоп|2 лет|2лп|2 паралипоменон|2пар','ездра|езд|ез','неемия|неемии|неем|не','эсфирь|есфирь|эсф|есф','иов|иова','псалмы|псалом|псал|пс','притчи|притч|пр|притчей','экклезиаст|экклезиаста|эккл|еккл|ек','песня песней|песнь песней|песн|пп','исайя|исайи|исаия|исаии|ис','иеремия|иеремии|иер|ир','плач иеремии|плач|пл','иезекииль|иезекииля|иез|иезек','даниил|даниила|дан|дн','осия|осии|ос','иоиль|иоиля|иол','амос|амоса|ам','авдий|авдия|авд','иона|ионы|ион','михей|михея|мих','наум|наума|наум|нм','аввакум|аввакума|авв','софония|софонии|соф','аггей|аггея|агг','захария|захарии|зах','малахия|малахии|мал','матфей|матфея|матф|мат|мф','марк|марка|мр|мк|мар','лука|луки|лук|лк','иоанн|иоанна|иоан|ин|ии','деяния|деян|дн|де','римлянам|рим|рм','1 коринфянам|1 кор|1кор|1 ко','2 коринфянам|2 кор|2кор|2 ко','галатам|гал|гл','эфесянам|ефесянам|эф|еф','филиппийцам|филип|флп|фп','колоссянам|кол|кл','1 фессалоникийцам|1 фес|1фес|1 фесс|1 фл','2 фессалоникийцам|2 фес|2фес|2 фесс|2 фл','1 тимофею|1 тим|1тим|1 тм','2 тимофею|2 тим|2тим|2 тм','титу|тит|тт','филимону|филимон|флм','евреям|евр|ев','иаков|иакова|иак|як','1 петра|1 петр|1 пет|1пет|1 пе|1п','2 петра|2 петр|2 пет|2пет|2 пе|2п','1 иоанна|1 иоан|1 ин|1ин','2 иоанна|2 иоан|2 ин|2ин','3 иоанна|3 иоан|3 ин|3ин','иуда|иуды|иуд','откровение|откровения|откр|отк|от'
].map(x=>x.split('|'));
const reEscape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function biblePattern(q){
 const m=q.match(/^(.+?)\.?\s*(\d+)\s*[:.]\s*(\d+)(?:\s*-\s*(\d+))?$/);if(!m)return null;
 const key=m[1].replace(/\./g,'').replace(/\s/g,'');const group=bibleNames.find(g=>g.some(a=>a.replace(/\s/g,'')===key));if(!group)return null;
 const names=group.slice().sort((a,b)=>b.length-a.length).map(a=>a.split(/\s+/).map(reEscape).join('\\s*')).join('|');
 return {regex:new RegExp('(?:^|[^а-яa-z0-9])((?:'+names+')\\.?\\s*'+Number(m[2])+'\\s*[:.]\\s*(\\d+)(?:\\s*-\\s*(\\d+))?(?!\\d))','giu'),first:Number(m[3]),last:Number(m[4]||m[3])};
}
function findInIndex(data,query,limit=200){
 const q=normalizeQuery(query);if(q.length<2)return {hits:[],total:0};
 const pattern=biblePattern(q),hits=[];let total=0;
 for(const row of data.sections){
  const found=[];
  if(pattern){pattern.regex.lastIndex=0;let m;while((m=pattern.regex.exec(row.normalized))){const a=Number(m[2]),b=Number(m[3]||m[2]);if(a<=pattern.last&&b>=pattern.first){const at=m.index+m[0].indexOf(m[1]);found.push([at,at+m[1].length])}}}
  else {let at=0;while((at=row.normalized.indexOf(q,at))!==-1){found.push([at,at+q.length]);at+=Math.max(q.length,1)}}
  for(const [a,b] of found){total++;if(hits.length<limit)hits.push({index:row.index,title:row.title,start:row.positions[a],end:row.positions[b-1]+1,before:row.plain.slice(Math.max(0,a-56),a),match:row.plain.slice(a,b),after:row.plain.slice(b,b+70),left:a>56,right:b+70<row.plain.length})}
 }
 return {hits,total};
}
function goToSearch(hit){
 $('modal').close();showSection(hit.index);requestAnimationFrame(()=>{const root=$('content'),r=document.createRange(),w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n,p=0,started=false,finished=false;
 while(n=w.nextNode()){const end=p+n.length;if(!started&&hit.start<end){r.setStart(n,Math.max(0,hit.start-p));started=true}if(started&&hit.end<=end){r.setEnd(n,Math.max(0,hit.end-p));finished=true;break}p=end}
 if(!started||!finished)return;const scroll=$('scroll'),rect=r.getBoundingClientRect();scroll.scrollTop+=rect.top-scroll.getBoundingClientRect().top-scroll.clientHeight*.3;
 if(window.CSS?.highlights&&typeof Highlight==='function')CSS.highlights.set('md-search',new Highlight(r));else r.startContainer.parentElement.closest('p,li,h1,h2,h3,div,section')?.classList.add('search-flash');
 flashTimer=setTimeout(clearSearchFlash,9000);savePosition()
 })
}
let searchQuery='';
function openSearch(){
 hideAnnotation();modal('Поиск по книге',body=>{const input=elem('input','search-box');input.type='search';input.placeholder='Например: Мф 22:37 или фраза';input.setAttribute('aria-label','Поиск стихов и фраз');input.value=searchQuery;body.append(input);const summary=elem('div','search-summary','Введите слово, фразу или ссылку на стих.'),results=elem('div','search-results');body.append(summary,results);let data=null,version=0;
 const render=()=>{if(!data||!input.isConnected)return;const q=input.value.trim();searchQuery=q;results.replaceChildren();if(q.length<2){summary.textContent='Введите не менее двух символов.';return}const {hits,total}=findInIndex(data,q);summary.textContent=total?'Найдено: '+total+(total>hits.length?' · показано '+hits.length:''):'Ничего не найдено';for(const hit of hits){const b=elem('button','search-result');b.append(elem('small','',hit.title),document.createTextNode((hit.left?'…':'')+hit.before),elem('span','search-match',hit.match),document.createTextNode(hit.after+(hit.right?'…':'')));b.onclick=()=>goToSearch(hit);results.append(b)}};
 input.oninput=()=>{const v=++version;searchQuery=input.value;setTimeout(()=>{if(v===version)render()},120)};
 summary.textContent='Подготовка поиска…';getBookIndex().then(d=>{if(!input.isConnected)return;data=d;render()}).catch(e=>{if(input.isConnected)summary.textContent=e.message});
 });document.querySelector('.search-box')?.focus()
}
$('find-text').onclick=openSearch;
let thumbUrls=[];
function clearThumbs(){thumbUrls.forEach(URL.revokeObjectURL);thumbUrls=[]}
$('modal').addEventListener('close',clearThumbs);
function openGallery(){
 hideAnnotation();clearThumbs();modal('Иллюстрации',body=>{const label=elem('div','search-summary','Поиск иллюстраций…'),grid=elem('div','gallery-grid');body.append(label,grid);getBookIndex().then(data=>{if(!grid.isConnected)return;label.textContent=data.images.length?'Всего иллюстраций: '+data.images.length:'В книге нет доступных иллюстраций.';let shown=0;const more=btn('Показать ещё',add,'primary gallery-more');function add(){const end=Math.min(shown+24,data.images.length);for(let i=shown;i<end;i++){const item=data.images[i],tile=elem('button','gallery-tile'),img=elem('img');img.alt=item.caption||'Иллюстрация '+(i+1);try{const url=URL.createObjectURL(dataUrl(epub.zip,item.path));thumbUrls.push(url);img.src=url}catch{}img.loading='lazy';tile.append(img,elem('small','',(i+1)+'. '+item.title));tile.onclick=()=>{$('modal').close();openGalleryImage(i)};grid.append(tile)}shown=end;more.hidden=shown>=data.images.length}add();body.append(more)}).catch(e=>{if(grid.isConnected)label.textContent=e.message})})
}
$('gallery').onclick=openGallery;
let galleryPosition=-1,viewerUrl=null;
function openGalleryImage(i){
 if(!bookIndex||i<0||i>=bookIndex.images.length)return;
 const item=bookIndex.images[i];galleryPosition=i;hideAnnotation();zoom=1;baseWidth=0;const viewer=$('image-viewer'),full=$('image-full'),stage=$('image-stage');if(viewerUrl)URL.revokeObjectURL(viewerUrl);viewerUrl=null;
 try{viewerUrl=URL.createObjectURL(dataUrl(epub.zip,item.path));full.src=viewerUrl}catch(e){full.removeAttribute('src');toast('Не удалось открыть иллюстрацию')}
 full.alt=item.caption||'Иллюстрация';full.style.width='';full.style.height='';stage.classList.remove('zoomed');stage.scrollTop=stage.scrollLeft=0;
 $('image-count').textContent=(i+1)+' / '+bookIndex.images.length;$('image-section').textContent=item.title;$('image-prev').disabled=i===0;$('image-next').disabled=i===bookIndex.images.length-1;if(!viewer.open)viewer.showModal();
 requestAnimationFrame(()=>{baseWidth=full.getBoundingClientRect().width||stage.clientWidth-16});
}
async function openImage(img){
 const book=epub,i=index,ordinal=[...$('content').querySelectorAll('img[data-image-path]')].indexOf(img);try{const data=await getBookIndex();if(book!==epub)return;let p=data.images.findIndex(item=>item.index===i&&item.ordinal===ordinal&&item.path===img.dataset.imagePath);if(p<0)p=data.images.findIndex(item=>item.index===i&&item.path===img.dataset.imagePath);if(p>=0)openGalleryImage(p);else toast('Иллюстрация не найдена')}catch(e){toast(e.message)}
}
$('image-prev').onclick=()=>openGalleryImage(galleryPosition-1);$('image-next').onclick=()=>openGalleryImage(galleryPosition+1);
$('image-locate').onclick=()=>{const item=bookIndex?.images[galleryPosition];if(!item)return;$('image-viewer').close();showSection(item.index);requestAnimationFrame(()=>{const images=[...$('content').querySelectorAll('img[data-image-path]')];const img=images[item.ordinal]?.dataset.imagePath===item.path?images[item.ordinal]:images.find(x=>x.dataset.imagePath===item.path);if(img){img.loading='eager';const locate=()=>{img.scrollIntoView({block:'center'});savePosition()};locate();if(!img.complete)img.addEventListener('load',locate,{once:true});img.classList.add('search-flash');flashTimer=setTimeout(clearSearchFlash,4000);savePosition()}})};
let galleryTouch=null;$('image-stage').addEventListener('touchstart',e=>{galleryTouch=zoom===1&&e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY}:null},{passive:true});$('image-stage').addEventListener('touchend',e=>{if(!galleryTouch||!e.changedTouches.length)return;const t=e.changedTouches[0],dx=t.clientX-galleryTouch.x,dy=t.clientY-galleryTouch.y;galleryTouch=null;if(Math.abs(dx)>65&&Math.abs(dx)>Math.abs(dy)*1.6)openGalleryImage(galleryPosition+(dx<0?1:-1))},{passive:true});$('image-stage').addEventListener('touchcancel',()=>galleryTouch=null);
document.addEventListener('keydown',e=>{if($('image-viewer').open&&['ArrowLeft','ArrowRight'].includes(e.key))openGalleryImage(galleryPosition+(e.key==='ArrowLeft'?-1:1))});

let zoom=1,baseWidth=0;
function imageZoom(delta){const img=$('image-full'),stage=$('image-stage');if(!baseWidth)baseWidth=img.getBoundingClientRect().width||stage.clientWidth-16;zoom=Math.min(4,Math.max(1,zoom+delta));stage.classList.toggle('zoomed',zoom>1);img.style.width=zoom>1?Math.round(baseWidth*zoom)+'px':'';img.style.height='';if(zoom===1){stage.scrollTop=0;stage.scrollLeft=0}}
$('image-close').onclick=()=>$('image-viewer').close();$('zoom-in').onclick=()=>imageZoom(.5);$('zoom-out').onclick=()=>imageZoom(-.5);
$('image-viewer').addEventListener('close',()=>{$('image-full').removeAttribute('src');if(viewerUrl)URL.revokeObjectURL(viewerUrl);viewerUrl=null;zoom=1;baseWidth=0;galleryPosition=-1});

if(matchMedia('(display-mode: standalone)').matches||navigator.standalone)$('install').hidden=true;
if('serviceWorker'in navigator){navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>{$('offline').textContent='Готово к чтению без интернета';$('offline').classList.add('ready');navigator.storage?.persist?.().catch(()=>{})}).catch(()=>{$('offline').textContent='Офлайн недоступен: откройте приложение по HTTPS'})}else $('offline').textContent='Офлайн требует установки с HTTPS';
refresh().catch(e=>toast('Ошибка локального хранилища: '+e.message));
