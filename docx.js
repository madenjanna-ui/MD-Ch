// Read DOCX (Office Open XML) locally into the same section model as EPUB.
function loadDocx(buffer,filename='Документ.docx'){
 const zip=new Zip(buffer);if(!zip.files.has('word/document.xml'))throw Error('Файл не является DOCX');
 const x=xml(zip.str('word/document.xml')),body=first(x,'body');if(!body||x.querySelector('parsererror'))throw Error('Повреждён документ Word');
 const direct=(n,t)=>n&&[...n.children].find(c=>c.localName===t),val=(n,k='val')=>n&&(n.getAttribute('w:'+k)||n.getAttribute(k)||[...n.attributes].find(a=>a.localName===k)?.value)||'';
 const bool=n=>!!n&&!['0','false','off'].includes(val(n));
 const readOptional=p=>zip.files.has(p)?xml(zip.str(p)):null;
 const stylesDoc=readOptional('word/styles.xml'),styles=new Map(),rels=new Map();
 if(stylesDoc)for(const s of all(stylesDoc,'style'))styles.set(val(s,'styleId'),s);
 const relationDoc=readOptional('word/_rels/document.xml.rels');if(relationDoc)for(const r of all(relationDoc,'Relationship'))if(r.getAttribute('TargetMode')!=='External'){const ref=target('word/document.xml',r.getAttribute('Target'));if(ref)rels.set(r.getAttribute('Id'),ref.path)}
 const props=(id,type,seen=new Set())=>{if(!id||seen.has(id))return [];seen.add(id);const s=styles.get(id);return s?[...props(val(direct(s,'basedOn')),type,seen),direct(s,type)].filter(Boolean):[]};
 const hdoc=document.implementation.createHTMLDocument(''),root=hdoc.body,heads=[];let serial=0;
 const make=t=>hdoc.createElement(t);
 const colors={yellow:'#ffff00',green:'#00ff00',cyan:'#00ffff',magenta:'#ff00ff',blue:'#0000ff',red:'#ff0000',darkBlue:'#000080',darkCyan:'#008080',darkGreen:'#008000',darkMagenta:'#800080',darkRed:'#800000',darkYellow:'#808000',darkGray:'#808080',lightGray:'#c0c0c0',black:'#000000',white:'#ffffff'};
 const hex=v=>/^[\da-f]{6}$/i.test(v)?'#'+v:null;
 function runStyles(el,rs){for(const r of rs.filter(Boolean)){const b=direct(r,'b'),i=direct(r,'i'),u=direct(r,'u'),strike=direct(r,'strike'),c=hex(val(direct(r,'color'))),hl=val(direct(r,'highlight')),sh=hex(val(direct(r,'shd'),'fill'));if(b)el.style.fontWeight=bool(b)?'bold':'normal';if(i)el.style.fontStyle=bool(i)?'italic':'normal';if(u)el.style.textDecorationLine=val(u)==='none'?'none':'underline';if(strike&&bool(strike))el.style.textDecorationLine=(el.style.textDecorationLine==='underline'?'underline ':'')+'line-through';if(c)el.style.color=c;if(sh)el.style.backgroundColor=sh;if(colors[hl])el.style.backgroundColor=colors[hl];if(hl==='none')el.style.removeProperty('background-color')}}
 function pictures(node,parent){for(const im of [...all(node,'blip'),...all(node,'imagedata')]){const id=[...im.attributes].find(a=>['embed','id'].includes(a.localName))?.value,path=rels.get(id);if(!path||!zip.files.has(path)||!/\.(png|jpe?g|gif|webp|svg)$/i.test(path))continue;const img=make('img');img.setAttribute('src','/'+path);const desc=first(node,'docPr');img.alt=desc?.getAttribute('descr')||desc?.getAttribute('title')||'';parent.append(img)}}
 function paragraph(p,inTable=false){
  const pp=direct(p,'pPr'),sid=val(direct(pp,'pStyle')),st=styles.get(sid),name=val(direct(st,'name')),nameMatch=(sid+' '+name).match(/(?:heading|заголовок)\s*([1-9])/i),outline=val(direct(pp,'outlineLvl'))||val(direct(direct(st,'pPr'),'outlineLvl'));let level=nameMatch?Number(nameMatch[1]):outline!==''&&Number(outline)<6?Number(outline)+1:0;
  const txt=all(p,'t').map(n=>n.textContent).join('').trim();if(!inTable&&week(txt))level=1;
  const el=make(!inTable&&level?'h'+Math.min(6,level):'p');
  if(!inTable&&level&&txt){el.id='md-docx-'+(++serial);heads.push({title:txt,level,key:el.id,target:{path:'word/md-reader.xhtml',fragment:el.id},index:0,children:[]})}
  if(direct(pp,'numPr'))el.append(hdoc.createTextNode('• '));const ppStyles=[...props(sid,'rPr'),direct(pp,'rPr')];
  function runs(n,parent){
   for(const v of n.children){const tag=v.localName;if(tag==='r'){const rp=direct(v,'rPr'),style=val(direct(rp,'rStyle')),span=make('span');runStyles(span,[...ppStyles,...props(style,'rPr'),rp]);for(const k of v.children){if(k.localName==='t')span.append(hdoc.createTextNode(k.textContent));else if(k.localName==='tab')span.append(hdoc.createTextNode(' '));else if(['br','cr'].includes(k.localName))span.append(make('br'));else if(['drawing','pict','object'].includes(k.localName))pictures(k,span)}parent.append(span)}else if(['hyperlink','smartTag','sdt','sdtContent','ins','fldSimple','customXml'].includes(tag))runs(v,parent)}
  }
  runs(p,el);if(!el.textContent&&!el.querySelector('img'))el.append(make('br'));return el;
 }
 function table(t){const e=make('table');for(const row of [...t.children].filter(n=>n.localName==='tr')){const tr=make('tr');for(const cell of [...row.children].filter(n=>n.localName==='tc')){const td=make('td'),span=val(direct(direct(cell,'tcPr'),'gridSpan'));if(/^\d+$/.test(span)&&Number(span)>1)td.colSpan=Number(span);for(const n of cell.children){if(n.localName==='p')td.append(paragraph(n,true));else if(n.localName==='tbl')td.append(table(n))}tr.append(td)}e.append(tr)}return e}
 function blocks(n){for(const c of n.children){if(c.localName==='p')root.append(paragraph(c));else if(c.localName==='tbl')root.append(table(c));else if(['sdt','sdtContent','customXml','ins'].includes(c.localName))blocks(c)}}blocks(body);
 if(!root.children.length)throw Error('Документ пуст');
 const titleDoc=readOptional('docProps/core.xml'),title=(titleDoc&&text(titleDoc,'title'))||filename.replace(/\.docx$/i,''),author=(titleDoc&&text(titleDoc,'creator'))||'';
 const choices=heads.filter(h=>week(h.title));if(!choices.length&&heads.length){const min=Math.min(...heads.map(h=>h.level));choices.push(...heads.filter(h=>h.level===min))}
 const sections=choices.length?choices:[{title:'Документ',index:0,key:'all',target:{path:'word/md-reader.xhtml',fragment:''},children:[]}];
 if(choices.length&&root.firstElementChild?.id!==choices[0].key)sections.unshift({title:'Вступление',index:0,key:'intro',target:{path:'word/md-reader.xhtml',fragment:''},children:[]});
 for(let i=0;i<sections.length;i++){const here=heads.indexOf(sections[i]),next=heads.indexOf(sections[i+1]);sections[i].children=heads.slice(here+1,next<0?heads.length:next).filter(h=>!sections.includes(h))}
 const generated=root.innerHTML,virtual={files:zip.files,get:p=>zip.get(p),str:p=>p==='word/md-reader.xhtml'?'<html><body>'+generated+'</body></html>':zip.str(p)};
 return {zip:virtual,docs:[{path:'word/md-reader.xhtml'}],items:[],sections,toc:sections,title,author,cover:null};
}
