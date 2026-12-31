// SPDX-License-Identifier: GPL-3.0-or-later
// Harmonielehre: Oberfläche und Ablauf. Eigene Seite neben dem Rhythmus-Puzzle, eigener
// Speicherplatz im Browser. Aufgaben und Wiederholungsplan stehen in theorie.js.
import {forInstr, INSTR_NAMES, setInstr, instr, OPEN, migrate, ITEMS, THEMES, MODES, ROUND, MAXF, midiAt, earSeq, optLabel, fresh, today, grade, counts, buildRound, isOpen, HARD_MAX } from './theorie.js?v=0.66.0';

const STORE = 'rhythmus-puzzle.harmonie.v1';
let S = fresh();
const $app=document.getElementById('app');
// Eigene Klassen bekommen den Vorsatz h-; card, btn und primary kommen aus ../css/app.css.
const SHARED=new Set(['card','btn','primary']);
const cls=v=>v.split(/\s+/).filter(Boolean).map(c=>SHARED.has(c)?c:'h-'+c).join(' ');
// Akkordsymbole setzen: Grundton (oder Stufe) und „m" in der Zeile, die Zusätze hochgestellt
// (Cm⁷ᐟ♭⁵, G⁷, B°⁷); der Moll-Major-7-Akkord steht dort ohne Klammern. Gilt für jeden Text, den h() einsetzt.
const CHORD=/(?<![A-Za-zÄÖÜäöüß♯♭])([A-G][♯♭]?|VII|VI|IV|V|III|II|I)(m(?=\(maj7\)|maj7)|m(?![a-zäöüß(])|)((?:\(maj7\)|maj7|7|°7|°|\+|6|sus4|add9|5)(?:\/(?:[♭♯]?\d+|sus4|alt))*)(?![A-Za-zÄÖÜäöüß0-9])/gu;
function rich(t){
  const out=[]; let at=0;
  for(const m of t.matchAll(CHORD)){
    if(m.index>at) out.push(document.createTextNode(t.slice(at,m.index)));
    const sup=document.createElement('sup'); sup.className='h-ix'; sup.textContent=m[3].replace(/[()]/g,'');
    out.push(document.createTextNode(m[1]+m[2]),sup); at=m.index+m[0].length;
  }
  if(at<t.length||!out.length) out.push(document.createTextNode(t.slice(at)));
  return out;
}
function h(tag,attrs,...kids){
  const e=document.createElement(tag);
  for(const k in (attrs||{})){const v=attrs[k];
    if(k==='class') e.className=cls(v); else if(k.startsWith('on')) e.addEventListener(k.slice(2),v);
    else if(k==='style') e.style.cssText=v; else if(v===true) e.setAttribute(k,''); else if(v!==false&&v!=null) e.setAttribute(k,v);}
  for(const c of kids.flat()) if(c!=null&&c!==false) e.append(...(c.nodeType?[c]:rich(String(c))));
  return e;
}
function load(){try{const r=JSON.parse(localStorage.getItem(STORE)); if(r&&r.items){S.items=migrate(r.items);S.conf=r.conf||{};Object.assign(S.opt.themes,r.opt&&r.opt.themes);Object.assign(S.opt.modes,r.opt&&r.opt.modes);
    // Stände von vor dem Notenlesen: Wer nur einzelne Themen gewählt hatte, bekommt das neue Thema nicht ungefragt dazu.
    const th=r.opt&&r.opt.themes; if(th&&typeof th==='object'&&!('no' in th)&&!['iv','ch','sc','ky'].every(k=>th[k])) S.opt.themes.no=0;
    if(r.opt&&r.opt.instr!=null) S.opt.instr=r.opt.instr;}}catch(e){} S.opt.instr=setInstr(S.opt.instr);}
function save(){try{localStorage.setItem(STORE,JSON.stringify(S));}catch(e){}}
// Leere Einträge (null, false) auslassen: replaceChildren schriebe sonst das Wort „null" in die Seite.
const put=(el,...nodes)=>el.replaceChildren(...nodes.filter(n=>n!=null&&n!==false));
function show(...nodes){put($app,...nodes);window.scrollTo(0,0);}
function reveal(el){ const b=el.lastElementChild; if(b&&b.scrollIntoView) b.scrollIntoView({block:'center',behavior:'smooth'}); }
function setNav(w){for(const k of ['home','prog']){const b=document.getElementById('nav-'+k); if(k===w) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');}
  document.getElementById('view-title').textContent=w==='prog'?'Fortschritt':'Harmonie';}

/* ---- Klang ---- */
let AC=null, curOut=null;
function ac(){ if(!AC){const C=window.AudioContext||window.webkitAudioContext; if(!C) return null; AC=new C();} if(AC.state==='suspended') AC.resume(); return AC; }
function playSeq(ev,bass){
  const c=ac(); if(!c) return;
  if(curOut) curOut.gain.setTargetAtTime(0,c.currentTime,.02);
  const out=c.createGain(); out.gain.value=1; out.connect(c.destination); curOut=out;
  for(const e of ev) for(const m of e.m){
    const f=440*Math.pow(2,(m-69)/12), t0=c.currentTime+.04+e.t, g=c.createGain(), lp=c.createBiquadFilter();
    lp.type='lowpass'; lp.frequency.value=bass?1200:2600;
    const o1=c.createOscillator(), o2=c.createOscillator(), g2=c.createGain();
    o1.type='triangle'; o1.frequency.value=f; o2.type=bass?'sawtooth':'sine'; o2.frequency.value=bass?f:f*2; g2.gain.value=bass?.3:.18;
    o1.connect(g); o2.connect(g2); g2.connect(g); g.connect(lp); lp.connect(out);
    const peak=(bass?.5:.26)/Math.sqrt(e.m.length);
    g.gain.setValueAtTime(0,t0); g.gain.linearRampToValueAtTime(peak,t0+.012); g.gain.exponentialRampToValueAtTime(.001,t0+e.d);
    o1.start(t0); o2.start(t0); o1.stop(t0+e.d+.05); o2.stop(t0+e.d+.05);
  }
}

/* ---- Start ---- */
function chipRow(obj,names,after){
  return h('div',{class:'chips'},Object.keys(names).map(k=>h('button',{class:'chip',type:'button','aria-pressed':obj[k]?'true':'false',
    onclick:()=>{obj[k]=obj[k]?0:1; if(!Object.values(obj).some(Boolean)) obj[k]=1; save(); after();}},names[k])));
}
function home(){
  setNav('home'); R=null;
  const c=counts(S), t=today(), prev=buildRound(S,false), n=prev.length;
  // Woraus die nächste Runde besteht. „Fällig" heißt hier dasselbe wie in der Kachel: heute dran.
  const nNew=prev.filter(it=>!S.items[it.id]).length, nOpen=prev.filter(it=>isOpen(S.items[it.id])).length;
  const nDue=prev.filter(it=>S.items[it.id]&&!isOpen(S.items[it.id])&&S.items[it.id].due<=t).length, nFresh=n-nNew-nOpen-nDue;
  const parts=[nDue?nDue+' fällig zum Wiederholen':null, nOpen?nOpen+(nOpen===1?' Aufgabe, die noch nicht sitzt':' Aufgaben, die noch nicht sitzen'):null,
               nNew?nNew+' neu':null, nFresh?nFresh+' zum Auffrischen (noch nicht fällig)':null].filter(Boolean);
  const status=n>0?h('p',{class:'mute small'},'Die nächste Runde: '+parts.join(', ')+'.')
    :!c.size?h('p',{},'Für diese Auswahl gibt es keine Aufgaben. Notenlesen hat keine Gehör-Aufgaben; wähle dazu Karteikarten oder Griffbrett.')
    :h('p',{},'Heute ist nichts fällig. '+(c.nextDue!=null?'Die nächste Wiederholung kommt in '+c.nextDue+(c.nextDue===1?' Tag.':' Tagen.'):''));
  const openLine=c.open?h('p',{class:'mute small'},c.open+(c.open===1?' Aufgabe sitzt':' Aufgaben sitzen')+' noch nicht. Davon kommen höchstens '+HARD_MAX+' pro Runde, die ältesten zuerst.'):null;
  show(
    h('h2',{},'Was sitzt wirklich?'),
    h('p',{class:'mute'},'Erst selbst antworten, dann aufdecken. Was du kannst, kommt in wachsenden Abständen wieder. Was noch nicht sitzt, kommt in kleinen Portionen, bis es sitzt.'),
    h('div',{class:'stats'},
      h('div',{class:'stat due'},h('b',{},String(c.due+c.openDue)),h('span',{},'fällig')),
      h('div',{class:'stat'},h('b',{},String(c.neu)),h('span',{},'neu')),
      h('div',{class:'stat'},h('b',{},String(c.known)),h('span',{},'gekonnt'),h('span',{class:'sub'},'sicher: '+c.safe))),
    n>0?h('button',{class:'btn primary wide',type:'button',onclick:()=>start(false)},'Runde starten')
       :c.size?h('button',{class:'btn wide',type:'button',onclick:()=>start(true)},'Frei üben (zählt nicht)'):null,
    status, openLine,
    h('h3',{},'Themen'), chipRow(S.opt.themes,THEMES,home),
    h('h3',{},'Abfrage'), chipRow(S.opt.modes,MODES,home),
    h('h3',{},'Instrument'),
    h('div',{class:'chips',role:'group','aria-label':'Instrument'},Object.keys(INSTR_NAMES).map(k=>h('button',{class:'chip',type:'button','data-instr':k,'aria-pressed':S.opt.instr===k?'true':'false',
      // Die Seite wird neu aufgebaut; Blickstelle und Tastaturfokus bleiben bei der Auswahl.
      onclick:()=>{const y=window.scrollY; S.opt.instr=setInstr(k); save(); home(); window.scrollTo(0,y); const b=document.querySelector('[data-instr="'+k+'"]'); if(b) b.focus({preventScroll:true});}},INSTR_NAMES[k]))),
    h('p',{class:'small mute'},'Bestimmt das Griffbrett, den Schlüssel beim Notenlesen (Bass: Bassschlüssel, Gitarre: Violinschlüssel) und die Tonlage der Gehör-Aufgaben. Sonst ist der Lernstand für beide derselbe.')
  );
}

/* ---- Runde ---- */
let R=null;
function start(free){
  ac();
  const sel=buildRound(S,free); if(!sel.length) return home();
  R={q:sel.map(it=>({it,retry:false,tries:0})),i:0,total:sel.length,done:0,firstOk:0,missed:[],streak:0,best:0,free};
  next();
}
function frame(e,...body){
  return [
    h('div',{class:'bar'},h('i',{style:'width:'+Math.round(100*R.done/R.total)+'%'})),
    h('div',{class:'meta'},h('span',{},(e.retry?'Noch einmal':'Aufgabe '+Math.min(R.done+1,R.total)+' von '+R.total)+(R.free?' · frei':'')),h('span',{},R.streak>1?'Serie '+R.streak:'')),
    h('div',{class:'card'},h('span',{class:'tag'+(e.retry?' retry':'')},(e.retry?'Noch einmal · ':'')+THEMES[e.it.theme]+' · '+MODES[e.it.mode]),...body)
  ];
}
function next(){
  if(R.i>=R.q.length) return end();
  const e=R.q[R.i], q=(R.cur&&R.cur.i===R.i)?R.cur.q:e.it.gen(); R.cur={i:R.i,q};
  ({card:renderCard,fret:renderFret,ear:renderEar})[e.it.mode](e,q);
}
function finish(e,ok,answerText,askedText){
  if(!R.free){S.items[e.it.id]=grade(S.items[e.it.id],ok,e.retry,today());save();}
  if(!e.retry){R.done++; if(ok){R.firstOk++;R.streak++;R.best=Math.max(R.best,R.streak);} else {R.streak=0;R.missed.push({label:e.it.label(),mode:MODES[e.it.mode],q:askedText,a:answerText});}}
  if(!ok&&e.tries<1) R.q.splice(Math.min(R.q.length,R.i+3),0,{it:e.it,retry:true,tries:e.tries+1});
  R.i++; next();
}
function end(){
  const c=counts(S), more=buildRound(S,false).length>0;
  show(
    h('h2',{},R.firstOk+' von '+R.total+' im ersten Versuch'),
    h('p',{class:'mute'},R.free?'Freies Üben, der Plan bleibt unverändert.':(R.best>1?'Längste Serie: '+R.best+'. ':'')+(c.nextDue!=null&&!c.due?'Nächste Wiederholung in '+c.nextDue+(c.nextDue===1?' Tag.':' Tagen.'):'')),
    R.missed.length?h('div',{class:'card'},h('span',{class:'tag'},R.free?'Nicht gewusst':'Sitzt noch nicht'),
      h('ul',{class:'list'},R.missed.map(m=>h('li',{},m.mode+': '+(m.q||m.label)+(m.a?' → '+m.a:''))))):null,
    h('div',{class:'row',style:'margin-top:18px'},
      more?h('button',{class:'btn primary',type:'button',onclick:()=>start(false)},'Noch eine Runde'):null,
      h('button',{class:'btn',type:'button',onclick:home},'Zur Übersicht'))
  );
}

// Notenzeile: fünf Linien; entweder Schlüssel, wahlweise Vorzeichen am Zeilenanfang und die Note(n) als ganze Noten,
// oder (st.sym) ein einzelner Notenwert bzw. eine Pause ohne Schlüssel.
// Schlüssel, Notenkopf und Vorzeichen kommen aus der Notenschrift; dort ist ein Linienabstand ein Viertel der Schriftgröße.
// Die Zeichen liegen im privaten Unicode-Bereich: Ohne die Notenschrift zeigte der Browser irgendein Ersatzzeichen.
// Deshalb wird sie gleich beim Start geladen, und wenn das misslingt, steht es unter der Notenzeile.
let fontOk=null;
if(document.fonts&&document.fonts.load) document.fonts.load('40px "Harmonie Noten"','\\uE050').then(l=>{fontOk=l.length>0;},()=>{fontOk=false;});
const fontNote=()=>fontOk===false?h('p',{class:'small bad',role:'status'},'Die Notenschrift konnte nicht geladen werden; die Zeichen stimmen so nicht. Bitte mit Netz neu laden.'):null;
const SIG_SHARP=[8,5,9,6,3,7,4], SIG_FLAT=[4,7,3,6,2,5,1];   // Stufen im Violinschlüssel; im Bassschlüssel je zwei tiefer
function staffSvg(st){
  const SP=10, YT=36, YB=YT+4*SP, y=step=>YB-step*SP/2, W=210, H=YB+48;
  const names={F:'Bassschlüssel',G:'Violinschlüssel'};
  const svg=s('svg',{class:'staff',viewBox:'0 0 '+W+' '+H,role:'img','aria-label':st.sym?'Notenzeile mit einem Zeichen':'Notenzeile im '+names[st.clef]});
  for(let i=0;i<5;i++) svg.append(s('line',{class:'sl',x1:6,x2:W-6,y1:YT+i*SP,y2:YT+i*SP}));
  const glyph=(ch,x,yy)=>svg.append(s('text',{class:'mus',x,y:yy},ch));
  if(st.sym){   // ein einzelner Notenwert oder eine Pause, ohne Schlüssel
    const adv={0xE1D2:18,0xE1D3:14,0xE1D5:13,0xE1D7:23,0xE1D9:23}[st.sym.ch]||12, x0=W/2-adv/2;
    glyph(String.fromCodePoint(st.sym.ch),x0,y(st.sym.step));
    if(st.sym.dot) glyph('\uE1E7',x0+adv+4,y(st.sym.step));
    return h('div',{class:'staffwrap'},svg,fontNote());
  }
  glyph(st.clef==='G'?'\uE050':'\uE062',12,y(st.clef==='G'?2:6));
  let x=48;
  if(st.sig){const n=Math.abs(st.sig), pos=(st.sig>0?SIG_SHARP:SIG_FLAT).slice(0,n);
    for(const p of pos){ glyph(st.sig>0?'\uE262':'\uE260',x,y(p-(st.clef==='F'?2:0))); x+=st.sig>0?11:10; } }
  x=Math.max(x+22,118);
  for(const nt of st.notes){
    for(let l=-2;l>=nt.step;l-=2) svg.append(s('line',{class:'sl',x1:x-6,x2:x+23,y1:y(l),y2:y(l)}));
    for(let l=10;l<=nt.step;l+=2) svg.append(s('line',{class:'sl',x1:x-6,x2:x+23,y1:y(l),y2:y(l)}));
    if(nt.acc) glyph(nt.acc>0?'\uE262':'\uE260',x-(nt.acc>0?15:14),y(nt.step));
    glyph('\uE0A2',x,y(nt.step)); x+=40;
  }
  return h('div',{class:'staffwrap'},svg,fontNote());
}
function renderCard(e,q){
  const ans=h('div',{class:'ans',hidden:true},h('p',{class:'a'},q.a),h('p',{class:'mute small'},q.x||''),
    h('div',{class:'row',style:'margin-top:14px'},
      h('button',{class:'btn bad',type:'button',onclick:()=>finish(e,false,q.a,q.staff?e.it.label():q.q)},'Nicht gewusst'),
      h('button',{class:'btn ok',type:'button',onclick:()=>finish(e,true)},'Gewusst')));
  const rev=h('button',{class:'btn primary wide',type:'button',onclick:()=>{ans.hidden=false;rev.hidden=true;}},'Aufdecken');
  show(...frame(e,h('p',{class:'q'},q.q),q.staff?staffSvg(q.staff):null,rev,ans));
}

function renderEar(e,q){
  const up=instr().id==='git'?12:0;   // Gitarre klingt eine Oktave über dem Bass
  const seq=k=>earSeq(q.kind,k,q.root).map(ev=>({...ev,m:ev.m.map(m=>m+up)}));
  const fb=h('div',{class:'fbbox'});
  let done=false;
  const btns=q.opts.map(o=>h('button',{class:'opt',type:'button','data-key':o.key,onclick:()=>choose(o)},o.label));
  function choose(o){
    if(done) return; done=true;
    const ok=o.key===q.correct, right=q.opts.find(x=>x.key===q.correct);
    for(const b of btns){b.disabled=true; if(b.dataset.key===q.correct) b.classList.add('h-right'); else if(b.dataset.key===o.key) b.classList.add('h-wrong');}
    if(!ok){const ck=q.kind+':'+q.correct; S.conf[ck]=S.conf[ck]||{}; S.conf[ck][o.key]=(S.conf[ck][o.key]||0)+1; save();}
    put(fb,
      h('p',{class:'fb '+(ok?'ok':'bad')},ok?'Richtig: '+right.label:'Das war '+right.label+'.'),
      ok?null:h('p',{class:'mute small'},'Hör beide direkt nacheinander, bis du den Unterschied benennen kannst.'),
      ok?null:h('div',{class:'row'},
        h('button',{class:'btn',type:'button',onclick:()=>playSeq(seq(o.key))},'▶ Deine Antwort: '+o.label),
        h('button',{class:'btn',type:'button',onclick:()=>playSeq(seq(q.correct))},'▶ Richtig: '+right.label)),
      h('button',{class:'btn primary wide',type:'button',style:'margin-top:12px',onclick:()=>finish(e,ok,right.label,((q.prompt.match(/[^.!?]*\?/)||[''])[0]).trim())},'Weiter'));
    reveal(fb);
  }
  show(...frame(e,h('p',{class:'q'},q.prompt),
    h('button',{class:'btn wide',type:'button',onclick:()=>playSeq(seq(q.correct))},'▶ Noch einmal hören'),
    h('div',{class:'opts'},btns),fb));
  playSeq(seq(q.correct));
}

const SVG='http://www.w3.org/2000/svg';
function s(tag,attrs,text){const e=document.createElementNS(SVG,tag); for(const k in attrs) e.setAttribute(k,k==='class'?cls(attrs[k]):attrs[k]); if(text!=null) e.textContent=text; return e;}
function fretboard(onTap){
  // Zeichnet das Griffbrett des gewählten Instruments: tiefste Saite unten. Bei sechs Saiten rücken sie enger zusammen.
  const I=instr(), NS=I.open.length, W=50, X0=64, Y0=34, DY=NS>4?44:46, H=Y0+(NS-1)*DY+42;
  const svg=s('svg',{class:'fret',viewBox:'0 0 '+(X0+12*W+8)+' '+H,role:'group','aria-label':(I.id==='git'?'Gitarren':'Bass')+'-Griffbrett, '+NS+' Saiten, 12 Bünde'});
  const cx=f=>f===0?X0-26:X0+W*(f-.5), cy=st=>Y0+(NS-1-st)*DY, mid=Y0+(NS-1)*DY/2;
  svg.append(s('rect',{class:'board',x:X0,y:Y0-20,width:12*W,height:(NS-1)*DY+40,rx:4}));
  for(const f of [3,5,7,9]) svg.append(s('circle',{class:'inlay',cx:cx(f),cy:mid,r:7}));
  svg.append(s('circle',{class:'inlay',cx:cx(12),cy:mid-DY,r:7}),s('circle',{class:'inlay',cx:cx(12),cy:mid+DY,r:7}));
  for(let f=0;f<=12;f++) svg.append(s('line',{class:f?'fl':'nut',x1:X0+W*f,x2:X0+W*f,y1:Y0-20,y2:Y0+(NS-1)*DY+20}));
  for(let st=0;st<NS;st++){
    svg.append(s('line',{class:'st',x1:X0-48,x2:X0+12*W,y1:cy(st),y2:cy(st),'stroke-width':(1.6+(NS-1-st)*2.7/(NS-1)).toFixed(2)}));
    svg.append(s('text',{class:'sn',x:8,y:cy(st)+4},I.strings[st]));
  }
  for(const f of [3,5,7,9,12]) svg.append(s('text',{class:'num',x:cx(f),y:H-6},f));
  const layer=s('g',{}); svg.append(layer);
  for(let st=0;st<NS;st++) for(let f=0;f<=12;f++){
    const r=s('rect',{class:'hit',x:f===0?X0-48:X0+W*(f-1),y:cy(st)-DY/2,width:f===0?48:W,height:DY,'data-s':st,'data-f':f});
    r.addEventListener('click',()=>onTap(st,f)); svg.append(r);
  }
  const marks=new Map();
  function draw(){layer.replaceChildren(); for(const [k,m] of marks){const [st,f]=k.split(':').map(Number), g=s('g',{class:'dot '+m.cls});
    g.append(s('circle',{cx:cx(f),cy:cy(st),r:NS>4?15:16}),s('text',{x:cx(f),y:cy(st)},m.label)); layer.append(g);}}
  return {svg,mark(st,f,cls,label){marks.set(st+':'+f,{cls,label});draw();},unmark(st,f){marks.delete(st+':'+f);draw();},has:(st,f)=>marks.has(st+':'+f),
    cls:(st,f)=>(marks.get(st+':'+f)||{}).cls||null,
    unmarkBad(st,f){if(this.cls(st,f)==='bad') this.unmark(st,f);}};
}
function renderFret(e,q){
  let wrong=0, done=false, step=0; const found=new Set();
  const rootPc=q.root?midiAt(q.root.s,q.root.f)%12:-1;
  const fb=h('div',{class:'fbbox'});
  const fbd=fretboard((st,f)=>{
    const m=midiAt(st,f), p=m%12; playSeq([{m:[m],t:0,d:1.1}],instr().id==='bass');
    if(done) return;
    if(q.root&&st===q.root.s&&f===q.root.f) return;   // der markierte Ton selbst: weder Treffer noch Fehlgriff
    let hit=false;
    if(q.exact!=null) hit=m===q.exact;
    else if(q.ordered) hit=p===q.ordered[step];
    else { if(p===rootPc){ fbd.mark(st,f,'root',q.rootName); return; } hit=q.pcs.includes(p); }   // Grundton in jeder Lage: zeigen, zählt nicht
    if(!hit){ wrong++; if(!fbd.has(st,f)){fbd.mark(st,f,'bad','×'); setTimeout(()=>fbd.unmarkBad(st,f),600);} return; }
    fbd.mark(st,f,'ok',q.names[p]);
    if(q.exact!=null) return complete(false);
    if(q.ordered){ step++; if(step===q.ordered.length) complete(false); return; }
    found.add(p); if(found.size===q.pcs.length) complete(false);
  });
  if(q.root) fbd.mark(q.root.s,q.root.f,'root',q.rootName);
  function complete(gaveUp){
    done=true; const ok=!gaveUp&&wrong===0;
    // Nach jeder Aufgabe bleibt jede richtige Stelle im Bild, in allen Lagen: beim Intervall jede Stelle mit genau
    // diesem Ton, bei Akkord, Tonleiter und II–V–I jede Stelle mit einem der Töne. Ein Fehlgriff-Kreuz weicht dafür.
    const want=q.exact!=null?null:(q.ordered||q.pcs);
    for(let st=0;st<OPEN.length;st++) for(let f=0;f<=MAXF;f++){
      const m=midiAt(st,f), cur=fbd.cls(st,f); if(cur&&cur!=='bad') continue;
      if(q.pcs&&m%12===rootPc) fbd.mark(st,f,'root',q.rootName);
      else if(q.exact!=null?m===q.exact:want.includes(m%12)) fbd.mark(st,f,'sol',q.names[m%12]);
    }
    give.hidden=true;
    put(fb,
      h('p',{class:'fb '+(ok?'ok':'bad')},ok?'Richtig, ohne Fehlgriff.':gaveUp?'Lösung:':wrong+(wrong===1?' Fehlgriff.':' Fehlgriffe.')),
      h('p',{class:'mute small'},q.exact!=null?'Die Kreise zeigen jede Stelle, an der genau dieser Ton liegt.':'Die Kreise zeigen diese Töne in allen Lagen. Jede davon zählt.'),
      h('p',{class:'small'},q.sol),
      h('button',{class:'btn primary wide',type:'button',onclick:()=>finish(e,ok,q.sol,q.staff?e.it.label():q.prompt.split('. ')[0].replace(/\.$/,''))},'Weiter'));
    reveal(fb);
  }
  const give=h('button',{class:'btn',type:'button',onclick:()=>complete(true)},'Lösung zeigen');
  const wrap=h('div',{class:'fretwrap'},fbd.svg);
  show(...frame(e,h('p',{class:'q'},q.prompt),q.staff?staffSvg(q.staff):null,wrap,give,fb));
  if(wrap.scrollWidth>wrap.clientWidth+4) wrap.after(h('p',{class:'mute small'},'Das Griffbrett lässt sich seitlich verschieben.'));
  if(q.root) wrap.scrollLeft=Math.max(0,(q.root.f-2)*wrap.scrollWidth/13);
}

/* ---- Fortschritt ---- */
function meter(items){
  if(!items.length) return h('span',{class:'mute'},'–');
  const t=today(), seen=items.filter(it=>S.items[it.id]);
  if(!seen.length) return h('span',{class:'meter new',title:'neu'},[1,2,3,4,5].map(()=>h('i',{})));
  const f=Math.min(...seen.map(it=>S.items[it.id].f)), due=seen.some(it=>S.items[it.id].due<=t);
  return h('span',{class:'meter'+(due?' due':''),title:'Fach '+f+(due?', fällig':'')+(seen.length<items.length?', teils neu':'')},[1,2,3,4,5].map(i=>h('i',{class:i<=f?'on':''})));
}
function progress(){
  setNav('prog');
  const out=[h('p',{class:'mute'},'Fünf Felder je Abfrageart: je voller, desto länger der Abstand bis zur nächsten Wiederholung (1, 2, 4, 8, 16 Tage). Orange heißt heute fällig, leer heißt neu.')];
  for(const th in THEMES){
    const groups=new Map();
    for(const it of ITEMS) if(it.theme===th&&forInstr(it)){ if(!groups.has(it.cid)) groups.set(it.cid,[]); groups.get(it.cid).push(it); }
    const rows=[...groups.entries()].map(([cid,its])=>{
      const [kind,key]=cid.split(':'), cf=S.conf[(kind==='st'?'st':kind)+':'+key]; let conf=null;
      if(cf){const top=Object.entries(cf).sort((a,b)=>b[1]-a[1])[0]; if(top&&top[1]>=2) conf=h('span',{class:'conf'},'im Gehör oft verwechselt mit '+optLabel(kind,top[0]));}
      return h('tr',{},h('td',{},its[0].label(),conf),...Object.keys(MODES).map(m=>h('td',{class:'m'},meter(its.filter(it=>it.mode===m)))));
    });
    out.push(h('h3',{},THEMES[th]),h('div',{class:'card tight'},
      h('table',{class:'prog'},h('thead',{},h('tr',{},h('th',{},''),...Object.values(MODES).map(n=>h('th',{class:'m'},n)))),h('tbody',{},rows))));
  }
  const file=h('input',{type:'file',accept:'application/json,.json',onchange:ev=>{
    const f=ev.target.files[0]; if(!f) return;
    f.text().then(t=>{const r=JSON.parse(t); if(!r||!r.items||typeof r.items!=='object'||Array.isArray(r.items)) throw 0; localStorage.setItem(STORE,JSON.stringify(r)); S.items={};S.conf={}; R=null; load(); progress();})
     .catch(()=>{note.textContent='Die Datei konnte nicht gelesen werden.';});}});
  const note=h('p',{class:'mute small',role:'status'},'Der Stand liegt nur in diesem Browser. Mit der Sicherung nimmst du ihn auf ein anderes Gerät mit.');
  let armed=false;
  const reset=h('button',{class:'btn bad',type:'button',onclick:()=>{
    if(!armed){armed=true;reset.textContent='Wirklich alles löschen?';return;}
    S.items={};S.conf={};R=null;save();progress();}},'Stand zurücksetzen');
  out.push(h('h3',{},'Sicherung'),note,h('div',{class:'row'},
    h('button',{class:'btn',type:'button',onclick:()=>{
      const a=h('a',{href:URL.createObjectURL(new Blob([JSON.stringify(S)],{type:'application/json'})),download:'harmonielehre-stand.json'}); document.body.append(a); a.click(); a.remove();}},'Stand sichern'),
    h('button',{class:'btn',type:'button',onclick:()=>file.click()},'Stand laden'),reset),file);
  show(...out);
}

document.getElementById('nav-home').addEventListener('click',()=>{ if(R&&R.i<R.q.length){setNav('home');next();} else home(); });
document.getElementById('nav-prog').addEventListener('click',progress);
load(); home();
