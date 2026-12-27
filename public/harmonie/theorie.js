// SPDX-License-Identifier: GPL-3.0-or-later
// Harmonielehre: Aufgaben und Wiederholungsplan, ohne Oberfläche (getestet).
// Themen: Intervalle, Drei- und Vierklänge, Tonleitern und Modi, Tonarten und Stufenakkorde.
// Abfragearten: Karteikarte, Bass-Griffbrett (E A D G, 12 Bünde), Gehör.
// Jede Aufgabe liegt in einem Fach 0 bis 5. Gelingt sie an einem fälligen Tag, kommt sie nach
// 1, 2, 4, 8, 16 Tagen wieder; misslingt sie, geht es zwei Fächer zurück. Was noch nicht sitzt, wird dosiert
// (höchstens sechs solche Aufgaben gleichzeitig in Arbeit, höchstens drei je Runde). Was beim allerersten
// Versuch sitzt, beginnt in Fach 2. Alle Zahlen sind begründete Startwerte, keine Messwerte.
// Der Inhalt ist allgemeine Harmonielehre und stammt aus keinem bestimmten Lehrbuch.

const NAT=[0,2,4,5,7,9,11], LET=['C','D','E','F','G','A','B'];
const N=(l,a)=>({l,a});
const pc=n=>((NAT[n.l]+n.a)%12+12)%12;
// Notennamen international: B und B♭. Ein H wird nie geschrieben.
function nm(n){ return LET[n.l]+(n.a>0?'♯'.repeat(n.a):'♭'.repeat(-n.a)); }
function parseDeg(tok){
  const m=/^([b#]*)(\d)$/.exec(tok); const n=+m[2]; let acc=0;
  for(const c of m[1]) acc+=(c==='#'?1:-1);
  return {steps:n-1, semis:NAT[(n-1)%7]+(n>7?12:0)+acc};
}
function tr(root,tok){
  const d=parseDeg(tok), l=(root.l+d.steps)%7, target=(pc(root)+d.semis)%12;
  const diff=((target-NAT[l])%12+12)%12;
  return N(l, diff>6?diff-12:diff);
}
// Anzeige der Stufen. Septimen wie im Akkordsymbol: 7 = kleine, maj7 = große, °7 = verminderte Septime.
// Intern bleibt es bei 7 / b7 / bb7 (bezogen auf die Durtonleiter); nur die Anzeige ist anders.
const SEPT={'7':'maj7','b7':'7','bb7':'°7'};
const degShow=f=>f.split(' ').map(t=>SEPT[t]||t.replace(/b/g,'♭').replace(/#/g,'♯')).join(' ');
const semisOf=f=>f.split(' ').map(t=>parseDeg(t).semis);
const ROOTS=[N(0,0),N(1,-1),N(1,0),N(2,-1),N(2,0),N(3,0),N(3,1),N(4,0),N(5,-1),N(5,0),N(6,-1),N(6,0),N(0,1)];
const awkward=n=>Math.abs(n.a)>1||(n.a===-1&&(n.l===0||n.l===3))||(n.a===1&&(n.l===2||n.l===6));
const rnd=n=>Math.floor(Math.random()*n);
const pick=a=>a[rnd(a.length)];
function shuffle(a){a=a.slice();for(let i=a.length-1;i>0;i--){const j=rnd(i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
function pickRoot(toks){
  for(let i=0;i<120;i++){const r=pick(ROOTS); if(toks.every(t=>!awkward(tr(r,t)))) return r;}
  for(let i=0;i<120;i++){const r=pick(ROOTS); if(toks.every(t=>Math.abs(tr(r,t).a)<=1)) return r;}
  return N(0,0);
}

const hs=n=>n+(n===1?' Halbtonschritt':' Halbtonschritte');
const TOKNAME={'1':'Grundton','b2':'kleine Sekunde','2':'große Sekunde','b3':'kleine Terz','3':'große Terz','4':'reine Quarte',
  '#4':'übermäßige Quarte','b5':'verminderte Quinte','5':'reine Quinte','#5':'übermäßige Quinte','b6':'kleine Sexte','6':'große Sexte',
  'bb7':'verminderte Septime','b7':'kleine Septime','7':'große Septime'};

const IV=[
 ['k2','kleine Sekunde','eine','b2'],['g2','große Sekunde','eine','2'],['k3','kleine Terz','eine','b3'],
 ['g3','große Terz','eine','3'],['r4','reine Quarte','eine','4'],['tt','Tritonus','einen','#4'],
 ['r5','reine Quinte','eine','5'],['k6','kleine Sexte','eine','b6'],['g6','große Sexte','eine','6'],
 ['k7','kleine Septime','eine','b7'],['g7','große Septime','eine','7'],['r8','Oktave','eine','8']
].map(([id,name,art,tok])=>({id,name,art,tok,semis:parseDeg(tok).semis}));

// Kennung, Name, Symbol, Beschriftung im Gehör-Teil, Stufenformel, Drei- oder Vierklang, andere Schreibweisen
const CH=[
 ['maj','Dur-Dreiklang','','Dur','1 3 5','3',''],['min','Moll-Dreiklang','m','Moll','1 b3 5','3',''],
 ['dim','verminderter Dreiklang','°','vermindert','1 b3 b5','3','auch dim geschrieben'],
 ['aug','übermäßiger Dreiklang','+','übermäßig','1 3 #5','3','auch aug geschrieben'],
 ['sus4','Sus4-Dreiklang','sus4','sus4','1 4 5','3','Quartvorhalt: die Quarte ersetzt die Terz'],
 ['maj7s5','übermäßiger Major-7-Akkord','maj7/♯5','maj7/♯5 (übermäßig, große Septime)','1 3 #5 7','4','auch maj7♯5 geschrieben'],
 ['maj7','Major-7-Akkord','maj7','maj7 (Dur, große Septime)','1 3 5 7','4','auch Δ oder Δ7 geschrieben'],
 ['dom7','Dominantseptakkord','7','7 (Dominantseptakkord)','1 3 5 b7','4',''],
 ['mmaj7','Moll-Major-7-Akkord','m(maj7)','m(maj7) (Moll, große Septime)','1 b3 5 7','4','auch m maj7 geschrieben'],
 ['m7','Moll-Septakkord','m7','m7 (Moll, kleine Septime)','1 b3 5 b7','4',''],
 ['m7b5','halbverminderter Septakkord','m7/♭5','m7/♭5 (halbvermindert)','1 b3 b5 b7','4','auch m7♭5 oder ø geschrieben'],
 ['dim7','verminderter Septakkord','°7','°7 (vermindert)','1 b3 b5 bb7','4','lauter kleine Terzen · auch dim7 geschrieben'],
 ['6','Dur-Akkord mit Sexte','6','6 (Dur mit Sexte)','1 3 5 6','4',''],['m6','Moll-Akkord mit Sexte','m6','m6 (Moll mit Sexte)','1 b3 5 6','4','']
].map(([id,name,sym,short,f,grp,also])=>({id,name,sym,short,f,grp,also,toks:f.split(' ')}));

// Kennung, Name, Stufenformel, Merkhilfe, Name mit Grundton, anderer gebräuchlicher Name
const SC=[
 ['ion','Ionisch (Dur)','1 2 3 4 5 6 7','Halbtonschritte zwischen 3 und 4 sowie zwischen maj7 und 8',r=>r+'-Ionisch (= '+r+'-Dur'+(r==='B'?', Grundton B, nicht B♭':'')+')',''],
 ['dor','Dorisch','1 2 b3 4 5 6 b7','natürlich Moll mit großer Sexte',null,''],
 ['phr','Phrygisch','1 b2 b3 4 5 b6 b7','natürlich Moll mit kleiner Sekunde',null,''],
 ['lyd','Lydisch','1 2 3 #4 5 6 7','Dur mit übermäßiger Quarte',null,''],
 ['mix','Mixolydisch','1 2 3 4 5 6 b7','Dur mit kleiner Septime',null,''],
 ['aeo','Äolisch (natürlich Moll)','1 2 b3 4 5 b6 b7','die natürliche (reine) Molltonleiter',r=>r+'-Äolisch (natürlich Moll)',''],
 ['lok','Lokrisch','1 b2 b3 4 b5 b6 b7','Phrygisch mit verminderter Quinte (♭2 und ♭5)',null,''],
 ['hm','Harmonisch Moll','1 2 b3 4 5 b6 7','natürlich Moll mit großer Septime',r=>r+'-Harmonisch-Moll',''],
 ['mm','Melodisch Moll','1 2 b3 4 5 6 7','Dur mit kleiner Terz; hier auf- und abwärts gleich (Jazz-Moll)',r=>r+'-Melodisch-Moll','Jazz-Moll'],
 ['pdur','Dur-Pentatonik','1 2 3 5 6','Dur ohne Quarte und Septime',null,'pentatonisch Dur'],
 ['pmoll','Moll-Pentatonik','1 b3 4 5 b7','natürlich Moll ohne Sekunde und Sexte',null,'pentatonisch Moll'],
 ['blues','Bluestonleiter','1 b3 4 b5 5 b7','Moll-Pentatonik plus verminderte Quinte (♭5, auch als ♯4 notiert)',null,'']
].map(([id,name,f,hint,full,also])=>({id,name,f,hint,also,full:full||(r=>r+'-'+name),toks:f.split(' ')}));

const KEYS=[[N(0,0),0],[N(4,0),1],[N(1,0),2],[N(5,0),3],[N(2,0),4],[N(6,0),5],[N(3,1),6],
            [N(3,0),-1],[N(6,-1),-2],[N(2,-1),-3],[N(5,-1),-4],[N(1,-1),-5]]
  .map(([root,k])=>({root,k,id:LET[root.l]+(root.a>0?'s':root.a<0?'b':'')}));
const SHARPS=[N(3,1),N(0,1),N(4,1),N(1,1),N(5,1),N(2,1)], FLATS=[N(6,-1),N(2,-1),N(5,-1),N(1,-1),N(4,-1),N(0,-1)];
const sigCount=k=>k===0?'keine Vorzeichen':Math.abs(k)+' '+(k>0?'♯':'♭');
const sigText=k=>k===0?'keine Vorzeichen':sigCount(k)+': '+(k>0?SHARPS:FLATS).slice(0,Math.abs(k)).map(nm).join(' ');
const keyName=(root,minor)=>nm(root)+(minor?'-Moll':'-Dur');
const DEG=[['I','maj7','Ionisch'],['II','m7','Dorisch'],['III','m7','Phrygisch'],['IV','maj7','Lydisch'],
           ['V','7','Mixolydisch'],['VI','m7','Äolisch'],['VII','m7/♭5','Lokrisch']].map(([rn,sym,mode],i)=>({rn,sym,mode,i}));
const degRoot=(key,d)=>tr(key.root,String(d.i+1));
const degChord=(key,d)=>nm(degRoot(key,d))+d.sym;

/* ================= Griffbrett ================= */
const OPEN=[28,33,38,43], MAXF=12;           // E1 A1 D2 G2
const midiAt=(s,f)=>OPEN[s]+f;
function rootPos(pcWanted,reach){
  const c=[];
  for(const s of [0,1]){const f=((pcWanted-OPEN[s])%12+12)%12; if(OPEN[s]+f+reach<=OPEN[3]+MAXF) c.push({s,f});}
  return pick(c);
}
// Schreibweise des markierten Tons so wählen, dass der gesuchte Ton keinen sperrigen Namen bekommt (C statt H♯)
const SPELL=ROOTS.concat([N(4,-1),N(1,1),N(4,1),N(5,1)]);
const rootForPc=(p,tok)=>{const c=SPELL.filter(r=>pc(r)===p); return c.find(r=>!awkward(tr(r,tok)))||c[0];};

/* ================= Aufgaben ================= */
// Jede Aufgabe sagt, was genau verlangt ist: welche Akkordart, wie viele Töne, ob Lage und Reihenfolge zählen.
const THEMES={iv:'Intervalle',ch:'Drei- und Vierklänge',sc:'Tonleitern und Modi',ky:'Tonarten und Stufenakkorde'};
const MODES={card:'Karteikarten',fret:'Griffbrett',ear:'Gehör'};
const ITEMS=[];
function add(id,theme,mode,cid,label,gen){ITEMS.push({id,theme,mode,cid,label,gen});}

function earSeq(kind,key,root){
  if(kind==='iv'){const s=IV.find(x=>x.id===key).semis; return [{m:[root],t:0,d:.8},{m:[root+s],t:.75,d:.8},{m:[root,root+s],t:1.7,d:1.5}];}
  if(kind==='ch'){const ss=semisOf(CH.find(x=>x.id===key).f); const ev=ss.map((s,i)=>({m:[root+s],t:i*.34,d:.5})); ev.push({m:ss.map(s=>root+s),t:ss.length*.34+.25,d:1.7}); return ev;}
  if(kind==='sc'){const ss=semisOf(SC.find(x=>x.id===key).f).concat(12); return ss.map((s,i)=>({m:[root+s],t:i*.55,d:.7}));}
  if(kind==='st'){const sm=j=>root+NAT[j%7]+12*Math.floor(j/7), chord=i=>[i,i+2,i+4,i+6].map(sm); return [{m:chord(0),t:0,d:1.2},{m:chord(+key),t:1.5,d:1.7}];}
  return [];
}

// Enharmonische Verwechslung: gleicher Klang, anderer Name. Die Karten nennen den gleich klingenden Ton und
// sagen, warum er hier nicht die Antwort ist. Gezeigt wird das nur, wenn der andere Name ein gewöhnlicher ist
// (C♯ für D♭, aber nicht F♭ für E).
function twin(n){
  for(const dl of (n.a>0?[1,-1]:[-1,1])){
    const l=(n.l+dl+7)%7, d=((pc(n)-NAT[l])%12+12)%12, t=N(l,d>6?d-12:d);
    if(Math.abs(t.a)<=1&&!awkward(t)) return t;
  }
  return null;
}
const IVNUM=['Prime','Sekunde','Terz','Quarte','Quinte','Sexte','Septime'];
function ivName(r,t){                         // Name des Intervalls r → t (aufwärts, innerhalb der Oktave) oder null
  const steps=(t.l-r.l+7)%7, semis=((pc(t)-pc(r))%12+12)%12;
  if(steps===0&&semis>6) return semis===11?'verminderte Oktave':null;
  const d=semis-NAT[steps], perfect=steps===0||steps===3||steps===4;
  const q=perfect?{'-1':'verminderte','0':'reine','1':'übermäßige'}[d]:{'-2':'verminderte','-1':'kleine','0':'große','1':'übermäßige'}[d];
  return q?q+' '+IVNUM[steps]:null;
}
// „C♯ klingt gleich, wäre aber eine übermäßige Prime." – oder leer, wenn es nichts zu verwechseln gibt
function enhInterval(r,n,pair){
  const t=n.a!==0&&twin(n), name=t&&ivName(r,t);
  return name?'\n'+(pair?nm(r)+' → ':'')+nm(t)+' klingt gleich, wäre aber eine '+name+'.':'';
}
// „…; deshalb E♭ und nicht D♯." für den ersten Ton der Liste, der ein Vorzeichen hat
function enhExample(notes){
  for(const n of notes){ const t=n.a!==0&&twin(n); if(t) return nm(n)+' und nicht '+nm(t); }
  return '';
}

// „B-Dur" liest ein deutschsprachiger Musiker aus Gewohnheit als B♭-Dur. Ein H wird hier nie geschrieben,
// deshalb steht bei der Tonart auf B ein kurzer Zusatz dabei.
const keyQ=(root,minor)=>keyName(root,minor)+(root.l===6&&root.a===0?' (Grundton B, nicht B♭)':'');
const SEPT_HINT=' (7 = kleine, maj7 = große Septime)';
const chordHint=c=>c.toks.includes('bb7')?' (7 = kleine, maj7 = große, °7 = verminderte Septime)':c.toks.some(t=>t==='7'||t==='b7')?SEPT_HINT:'';

for(const v of IV){
  const lab=()=>v.name, tt=v.id==='tt', both=tt?['#4','b5']:[v.tok];
  const info=tt?hs(6)+' · ♯4 (übermäßige Quarte) oder ♭5 (verminderte Quinte)'
    :hs(v.semis)+' · Kurzschreibweise '+degShow(v.tok)+(v.id==='k7'?' (wie im Akkordsymbol; anderswo ♭7)':v.id==='g7'?' (anderswo 7)':'');
  if(v.id!=='r8'){
    add('iv:'+v.id+':ton','iv','card','iv:'+v.id,lab,()=>{
      const r=pickRoot(both), n=tr(r,v.tok);
      return {q:'Welcher Ton liegt '+v.art+' '+v.name+' über '+nm(r)+'?',a:tt?nm(n)+' (als ♯4) oder '+nm(tr(r,'b5'))+' (als ♭5)':nm(n),x:info+(tt?'':enhInterval(r,n,false))};
    });
    add('iv:'+v.id+':name','iv','card','iv:'+v.id,lab,()=>{
      const tok=tt?pick(both):v.tok, r=pickRoot([tok]), n=tr(r,tok);   // Tritonus: mal als ♯4, mal als ♭5 geschrieben
      return {q:'Welches Intervall ist '+nm(r)+' → '+nm(n)+' (aufwärts)?',
              a:tt?'Tritonus (hier als '+(tok==='#4'?'übermäßige Quarte, ♯4':'verminderte Quinte, ♭5')+')':v.name,x:info+(tt?'':enhInterval(r,n,true))};
    });
  }
  add('iv:'+v.id+':fret','iv','fret','iv:'+v.id,lab,()=>{
    const p=rootPos(rnd(12),v.semis), rm=midiAt(p.s,p.f), rn=rootForPc(rm%12,v.tok), flat=tt&&awkward(tr(rn,v.tok)), tn=flat?tr(rn,'b5'):tr(rn,v.tok);
    return {prompt:'Tippe den Ton, der genau '+v.art+' '+v.name+' höher klingt als der markierte. Die Saite ist egal'+(v.id==='r8'?'.':', aber es muss genau diese Tonhöhe sein, nicht ihre Oktave.'),
            root:p,rootName:nm(rn),exact:rm+v.semis,names:{[(rm+v.semis)%12]:nm(tn)},
            sol:nm(rn)+' → '+nm(tn)+(v.id==='r8'?' (eine Oktave höher)':'')+' · '+(tt?hs(6)+' · hier als '+(flat?'♭5':'♯4'):hs(v.semis))};
  });
  add('iv:'+v.id+':ear','iv','ear','iv:'+v.id,lab,()=>({
    prompt:'Welches Intervall hörst du? Erst nacheinander aufwärts, dann zusammen.',kind:'iv',root:48+rnd(13),correct:v.id,opts:IV.map(x=>({key:x.id,label:x.name}))}));
}

// Reihenfolge der Antwortknöpfe im Gehör-Teil: vom Gewohnten zum Seltenen
const EAR_ORDER=['maj','min','dim','aug','sus4','maj7','dom7','m7','mmaj7','m7b5','dim7','6','m6','maj7s5'];
for(const c of CH){
  const lab=()=>c.name+(c.sym?' – '+c.sym:''), cl=r=>nm(r)+c.sym+' ('+c.name+')', also=c.also?' · '+c.also:'';
  const tones=r=>c.toks.map(t=>nm(tr(r,t))).join(' '), n=c.toks.length-1, dim7=c.id==='dim7';
  add('ch:'+c.id+':form','ch','card','ch:'+c.id,lab,()=>{const r=pickRoot(c.toks);
    return {q:'Welche Stufenformel hat der Akkordtyp „'+lab()+'“?'+chordHint(c),a:degShow(c.f),
            x:c.toks.map(t=>TOKNAME[t]).join(' – ')+(dim7?' (°7 klingt wie die große Sexte; anderswo ♭♭7)':'')+'\nBeispiel: '+nm(r)+c.sym+' = '+tones(r)+also};});
  add('ch:'+c.id+':tone','ch','card','ch:'+c.id,lab,()=>{const r=pickRoot(c.toks);
    const ex=enhExample(c.toks.slice(1).map(t=>tr(r,t)));
    return {q:'Aus welchen Tönen besteht der Akkord '+cl(r)+'? (vom Grundton aufwärts)',a:tones(r),
            x:'Stufenformel '+degShow(c.f)+(dim7?' (°7 = verminderte Septime)':'')+also+(ex?'\nJeder Ton steht auf seiner Stufe; deshalb '+ex+'.':'')};});
  add('ch:'+c.id+':fret','ch','fret','ch:'+c.id,lab,()=>{const r=pickRoot(c.toks), p=rootPos(pc(r),0), names={};
    c.toks.slice(1).forEach(t=>{const x=tr(r,t); names[pc(x)]=nm(x);});
    return {prompt:'Tippe die '+n+' übrigen Töne des Akkords '+cl(r)+'. Der Grundton '+nm(r)+' ist markiert und muss nicht getippt werden. Jeder Ton einmal; Oktave und Reihenfolge sind egal.',root:p,rootName:nm(r),
            pcs:Object.keys(names).map(Number),names,sol:tones(r)+' · '+degShow(c.f)};});
  add('ch:'+c.id+':ear','ch','ear','ch:'+c.id,lab,()=>({
    prompt:(c.grp==='3'?'Welchen Dreiklang hörst du?':'Welchen Vierklang hörst du?')+' Grundstellung, erst Ton für Ton aufwärts, dann zusammen.',kind:'ch',root:48+rnd(10),correct:c.id,
    opts:CH.filter(x=>x.grp===c.grp).sort((a,b)=>EAR_ORDER.indexOf(a.id)-EAR_ORDER.indexOf(b.id)).map(x=>({key:x.id,label:x.short}))}));
}

for(const s of SC){
  const lab=()=>s.name, tones=r=>s.toks.map(t=>nm(tr(r,t))).join(' '), n=s.toks.length-1;
  const names=s.name+(s.also?' (auch: '+s.also+')':'');
  add('sc:'+s.id+':form','sc','card','sc:'+s.id,lab,()=>({q:'Welche Stufenformel hat die Tonleiter „'+s.name+'“?'+SEPT_HINT,a:degShow(s.f),x:'Merkhilfe: '+s.hint}));
  add('sc:'+s.id+':name','sc','card','sc:'+s.id,lab,()=>({q:'Welche Tonleiter hat die Stufenformel '+degShow(s.f)+'?'+SEPT_HINT,a:names,x:'Merkhilfe: '+s.hint}));
  add('sc:'+s.id+':tone','sc','card','sc:'+s.id,lab,()=>{const r=pickRoot(s.toks);
    const ex=enhExample(s.toks.slice(1).map(t=>tr(r,t)));
    return {q:'Welche Töne hat die Tonleiter '+s.full(nm(r))+'? (vom Grundton aufwärts)',a:tones(r),
            x:'Stufenformel '+degShow(s.f)+(ex?'\n'+(s.toks.length===7?'Jeder Stammton kommt genau einmal vor':'Jeder Ton steht auf seiner Stufe')+'; deshalb '+ex+'.':'')};});
  add('sc:'+s.id+':fret','sc','fret','sc:'+s.id,lab,()=>{const r=pickRoot(s.toks), p=rootPos(pc(r),0), nn={};
    s.toks.slice(1).forEach(t=>{const x=tr(r,t); nn[pc(x)]=nm(x);});
    return {prompt:'Tippe die '+n+' übrigen Töne der Tonleiter '+s.full(nm(r))+'. Der Grundton '+nm(r)+' ist markiert und muss nicht getippt werden. Jeder Ton einmal; Oktave und Reihenfolge sind egal.',root:p,rootName:nm(r),
            pcs:Object.keys(nn).map(Number),names:nn,sol:tones(r)+' · '+degShow(s.f)};});
  add('sc:'+s.id+':ear','sc','ear','sc:'+s.id,lab,()=>({
    prompt:'Welche Tonleiter hörst du? Aufwärts vom Grundton bis zur Oktave.',kind:'sc',root:48+rnd(10),correct:s.id,opts:SC.map(x=>({key:x.id,label:x.name}))}));
}

// „Die Stufen heißen nach der Tonleiter von A-Dur; deshalb C♯ und nicht D♭."
const keyEnh=(k,roots,minor=false)=>{const ex=enhExample(roots.filter(r=>pc(r)!==pc(k.root))); /* den Grundton der Tonart nennt schon die Frage */ return ex?'\nDie Stufen heißen nach den Tönen von '+keyName(k.root,minor)+'; deshalb '+ex+'.':'';};
for(const k of KEYS){
  const lab=()=>keyName(k.root,false), q=()=>keyQ(k.root,false), cid='ky:'+k.id, rel=()=>keyQ(tr(k.root,'6'),true), sym=k.k>0?'♯':'♭', fs=k.id==='Fs';
  const chords=()=>[DEG[1],DEG[4],DEG[0]].map(d=>degChord(k,d)).join(' – ');
  add(cid+':sig','ky','card',cid,lab,()=>({q:'Wie viele und welche Vorzeichen hat '+q()+'?',a:sigText(k.k),x:'Paralleltonart: '+rel()+(fs?' · das sechste ♯ ist E♯ (klingt wie F)':'')}));
  add(cid+':cnt','ky','card',cid,lab,()=>({q:'Welche Durtonart hat '+(k.k===0?'keine Vorzeichen':Math.abs(k.k)+' '+sym)+'?',a:q(),
    x:k.k===0?'Paralleltonart: '+rel():sigText(k.k)+(fs?' · klingt wie G♭-Dur (6 ♭)':'')}));
  add(cid+':rel','ky','card',cid,lab,()=>({q:'Welche Molltonart ist die Paralleltonart von '+q()+' (gleiche Vorzeichen)?',a:rel(),x:'VI. Stufe, eine kleine Terz unter dem Dur-Grundton'}));
  add(cid+':251','ky','card',cid,lab,()=>({q:'Wie heißen die Vierklänge der Kadenz II–V–I in '+q()+'?',a:chords(),
    x:'Passende Tonleitern: '+[DEG[1],DEG[4],DEG[0]].map(d=>nm(degRoot(k,d))+'-'+d.mode).join(' – ')+keyEnh(k,[DEG[1],DEG[4],DEG[0]].map(d=>degRoot(k,d)))}));
  add(cid+':251f','ky','fret',cid,lab,()=>{const ns=['2','5','1'].map(t=>tr(k.root,t)), names={}; ns.forEach(x=>names[pc(x)]=nm(x));
    return {prompt:'Tippe nacheinander die drei Grundtöne der Kadenz II–V–I in '+q()+': erst II, dann V, dann I. Die Oktave ist egal.',root:null,ordered:ns.map(pc),names,sol:chords()};});
}
// Weitere Kadenzen in Dur, je als Karte und als Folge von Grundtönen auf dem Griffbrett:
// die klassische Kadenz mit den drei Hauptdreiklängen, der Turnaround und die Kadenz aller Stufen in Quarten.
const TRI=['','m','m','','','m','°'];                       // Stufendreiklänge in Dur
const CAD=[
 {id:'1451',degs:[0,3,4,0],tri:true, name:'der Kadenz I–IV–V–I',what:'Dreiklänge',count:'vier',
  order:'erst I, dann IV, dann V, dann wieder I',note:'Tonika – Subdominante – Dominante – Tonika: die drei Hauptdreiklänge'},
 {id:'1625',degs:[0,5,1,4],tri:false,name:'des Turnarounds I–VI–II–V',what:'Vierklänge',count:'vier',
  order:'erst I, dann VI, dann II, dann V',note:'Der Turnaround führt zurück zur I. Stufe.'},
 {id:'q4',  degs:[0,3,6,2,5,1,4,0],tri:false,name:'der Kadenz in Quarten I–IV–VII–III–VI–II–V–I',what:'Vierklänge',count:'acht',
  order:'I – IV – VII – III – VI – II – V – I',note:'Auch Quartkadenz der Stufenvierklänge oder diatonische Kadenz genannt. Jeder Grundton liegt eine Quarte über dem vorigen; nur von IV nach VII ist es ein Tritonus.'}
];
for(const k of KEYS) for(const c of CAD){
  const lab=()=>keyName(k.root,false), cid='ky:'+k.id, roots=()=>c.degs.map(i=>degRoot(k,DEG[i]));
  const chords=()=>c.degs.map(i=>nm(degRoot(k,DEG[i]))+(c.tri?TRI[i]:DEG[i].sym)).join(' – ');
  add(cid+':'+c.id,'ky','card',cid,lab,()=>({q:'Wie heißen die '+c.what+' '+c.name+' in '+keyQ(k.root,false)+'?',a:chords(),x:c.note+keyEnh(k,roots())}));
  add(cid+':'+c.id+'f','ky','fret',cid,lab,()=>{const ns=roots(), names={}; ns.forEach(x=>names[pc(x)]=nm(x));
    return {prompt:'Tippe nacheinander die '+c.count+' Grundtöne '+c.name+' in '+keyQ(k.root,false)+': '+c.order+'. Die Oktave ist egal.',root:null,ordered:ns.map(pc),names,sol:chords()};});
}
// Moll-Kadenz II–V–I: II und V aus Harmonisch Moll (halbvermindert, Dominantseptakkord), Ziel ist der Moll-Dreiklang.
const MKEYS=[N(5,0),N(2,0),N(6,0),N(3,1),N(0,1),N(4,1),N(2,-1),N(1,0),N(4,0),N(0,0),N(3,0),N(6,-1)]
  .map(root=>({root,id:LET[root.l]+(root.a>0?'s':root.a<0?'b':'')}));
for(const k of MKEYS){
  const lab=()=>keyName(k.root,true), cid='mk:'+k.id, ns=()=>['2','5','1'].map(t=>tr(k.root,t));
  const chords=()=>{const [a,b,c]=ns(); return nm(a)+'m7/♭5 – '+nm(b)+'7 – '+nm(c)+'m';};
  add(cid+':251','ky','card',cid,lab,()=>({q:'Wie heißen die Akkorde der Moll-Kadenz II–V–I in '+keyQ(k.root,true)+'?',a:chords(),
    x:'II und V kommen aus '+nm(k.root)+'-Harmonisch-Moll. Als Vierklang wäre die I. Stufe dort '+nm(k.root)+'m(maj7); gespielt wird oft auch '+nm(k.root)+'m7 oder '+nm(k.root)+'m6.'+keyEnh(k,ns(),true)}));
  add(cid+':251f','ky','fret',cid,lab,()=>{const r=ns(), names={}; r.forEach(x=>names[pc(x)]=nm(x));
    return {prompt:'Tippe nacheinander die drei Grundtöne der Moll-Kadenz II–V–I in '+keyQ(k.root,true)+': erst II, dann V, dann I. Die Oktave ist egal.',root:null,ordered:r.map(pc),names,sol:chords()};});
}
// Klassische Kadenz in Moll (t – s – D – t): Tonika und Subdominante sind Moll-Dreiklänge, die Dominante bekommt
// durch den Leitton aus Harmonisch Moll die große Terz und wird zum Dominantseptakkord.
for(const k of MKEYS){
  const lab=()=>keyName(k.root,true), cid='mk:'+k.id, ns=()=>['1','4','5','1'].map(t=>tr(k.root,t));
  const chords=()=>{const [a,b,c]=ns(); return nm(a)+'m – '+nm(b)+'m – '+nm(c)+' (oder '+nm(c)+'7) – '+nm(a)+'m';};
  add(cid+':1451','ky','card',cid,lab,()=>({q:'Wie heißen die Akkorde der klassischen Kadenz I–IV–V–I in '+keyQ(k.root,true)+'?',a:chords(),
    x:'Tonika und Subdominante sind Moll-Dreiklänge. Die Dominante ist ein Dur-Akkord, als Dreiklang oder als Dominantseptakkord: Ihre große Terz '+(lt=>lt.a===2?LET[lt.l]+' mit Doppelkreuz (klingt wie '+nm(twin(lt))+')':nm(lt))(tr(k.root,'7'))+' ist der Leitton aus '+nm(k.root)+'-Harmonisch-Moll.'}));
  add(cid+':1451f','ky','fret',cid,lab,()=>{const r=ns(), names={}; r.forEach(x=>names[pc(x)]=nm(x));
    return {prompt:'Tippe nacheinander die vier Grundtöne der klassischen Kadenz I–IV–V–I in '+keyQ(k.root,true)+': erst I, dann IV, dann V, dann wieder I. Die Oktave ist egal.',root:null,ordered:r.map(pc),names,sol:chords()};});
}
// Stufenvierklänge von Harmonisch Moll: Typ je Stufe und Anwendung in einer Tonart.
const HM_TOK=['1','2','b3','4','5','b6','7'];
const HMDEG=[['I','m(maj7)'],['II','m7/♭5'],['III','maj7/♯5'],['IV','m7'],['V','7'],['VI','maj7'],['VII','°7']].map(([rn,sym],i)=>({i,rn,sym}));
const hmName=root=>nm(root)+'-Harmonisch-Moll'+(root.l===6&&root.a===0?' (Grundton B, nicht B♭)':'');
const hmScale=root=>HM_TOK.map(t=>nm(tr(root,t))).join(' ');
const HM_KEYS=MKEYS.filter(k=>HM_TOK.every(t=>Math.abs(tr(k.root,t).a)<=1));   // ohne Doppelkreuz, also ohne G♯-Moll
for(const d of HMDEG){
  const lab=()=>'Harmonisch Moll, Stufe '+d.rn, cid='hm:'+d.i, A=MKEYS[0].root;
  add(cid+':typ','ky','card',cid,lab,()=>({q:'Welcher Vierklang-Typ steht auf der '+d.rn+'. Stufe von Harmonisch Moll?',
    a:d.sym+(d.sym==='7'?' (Dominantseptakkord)':''),
    x:'In A-Harmonisch-Moll: '+nm(tr(A,HM_TOK[d.i]))+d.sym+'\nAlle Stufen: '+HMDEG.map(x=>x.rn+x.sym).join(' · ')}));
  add(cid+':app','ky','card',cid,lab,()=>{const k=pick(HM_KEYS), r=tr(k.root,HM_TOK[d.i]);
    return {q:'Wie heißt der Vierklang auf der '+d.rn+'. Stufe von '+hmName(k.root)+'?',a:nm(r)+d.sym,
            x:'Töne von '+nm(k.root)+'-Harmonisch-Moll: '+hmScale(k.root)+(d.i===6?'\nDie VII. Stufe steht auf dem Leitton, einen Halbton unter dem Grundton.':'')};});
}
for(const d of DEG){
  const lab=()=>'Stufe '+d.rn, cid='st:'+d.i;
  add(cid+':typ','ky','card',cid,lab,()=>({q:'Welcher Vierklang-Typ und welche Tonleiter (Modus) gehören zur '+d.rn+'. Stufe in Dur? Gewusst nur, wenn beides stimmt.',
    a:d.sym+(d.sym==='7'?' (Dominantseptakkord)':'')+' · '+d.mode,x:'In C-Dur: '+degChord(KEYS[0],d)+', '+nm(degRoot(KEYS[0],d))+'-'+d.mode}));
  add(cid+':app','ky','card',cid,lab,()=>{const k=pick(KEYS), r=degRoot(k,d), es=r.l===2&&r.a===1;
    return {q:'Wie heißt der Vierklang auf der '+d.rn+'. Stufe von '+keyQ(k.root,false)+'?',a:degChord(k,d),
            x:'Dazu passt '+nm(r)+'-'+d.mode+(es?' (E♯ klingt wie F, heißt in F♯-Dur aber E♯)':keyEnh(k,[r]))};});
  if(d.i>0) add(cid+':ear','ky','ear',cid,lab,()=>({
    prompt:'Du hörst zuerst den Vierklang der I. Stufe, danach einen zweiten aus derselben Tonart (beide in Grundstellung, der zweite liegt höher). Auf welcher Stufe steht der zweite?',kind:'st',root:48+rnd(8),correct:String(d.i),
    opts:DEG.slice(1).map(x=>({key:String(x.i),label:x.rn+' ('+x.sym+')'}))}));
}
const optLabel=(kind,key)=>kind==='iv'?IV.find(x=>x.id===key).name:kind==='ch'?CH.find(x=>x.id===key).short:kind==='sc'?SC.find(x=>x.id===key).name:DEG[+key].rn;

/* ================= Wiederholungsplan ================= */
const INT=[0,1,2,4,8,16], ROUND=10;   // Tage je Fach; Aufgaben je Runde
const fresh=()=>({items:{},conf:{},opt:{themes:{iv:1,ch:1,sc:1,ky:1},modes:{card:1,fret:1,ear:1}}});
const today=()=>{const d=new Date();return Math.floor((d.getTime()-d.getTimezoneOffset()*60000)/86400000);};
function grade(st,ok,retry,day,now=Date.now()){   // st darf undefined sein; gibt neuen Zustand zurück
  const wasOpen=isOpen(st);
  st=st?Object.assign({},st):{f:0,due:day,n:0,ok:0,t0:day};
  if(!retry){
    st.n++; if(ok) st.ok++;
    if(ok){ if(st.n===1) st.f=2; else if(day>=st.due) st.f=Math.min(5,st.f+1); st.due=day+INT[st.f]; }
    else { st.f=Math.max(0,st.f-2); st.due=day; }
  } else if(ok){ if(st.f===0) st.f=1; st.due=day+INT[st.f]; }
  else st.due=day;
  if(isOpen(st)){ if(!wasOpen) st.o=now; } else delete st.o;   // o: seit wann die Aufgabe offen ist (Platz in der Warteschlange)
  st.last=day; return st;
}
const pool=S=>ITEMS.filter(it=>S.opt.themes[it.theme]&&S.opt.modes[it.mode]);
// Was noch nicht sitzt (Fach 0 oder 1), wird dosiert: Höchstens ACTIVE solche Aufgaben sind gleichzeitig
// „in Arbeit", und zwar immer dieselben, bis sie Fach 2 erreichen; die übrigen warten. Pro Runde kommen
// höchstens HARD_MAX davon vor, der Rest der Runde ist Wiederholung und Neues. Ohne diese Grenze füllt sich
// jede Runde mit dem, was man noch nicht kann, und man rät nur noch.
const HARD_MAX=3, ACTIVE=6, BACKLOG=12, NEW_SLOW=2;   // ab BACKLOG wartenden Aufgaben nur noch NEW_SLOW neue je Runde
const isOpen=st=>!!st&&st.f<=1;
function activeSet(S,p=pool(S)){
  const key=it=>{const st=S.items[it.id]; return st.o??(st.t0??st.last??0)*864e5;};
  return new Set(p.filter(it=>isOpen(S.items[it.id])).sort((a,b)=>key(a)-key(b)||(a.id<b.id?-1:1)).slice(0,ACTIVE).map(it=>it.id));
}
function counts(S,t=today()){
  const p=pool(S), act=activeSet(S,p);
  let due=0,neu=0,safe=0,open=0,openDue=0,parked=0,nextDue=null;
  for(const it of p){const st=S.items[it.id];
    if(!st){neu++; continue;}
    if(st.f>=4) safe++;
    if(isOpen(st)){open++; if(!act.has(it.id)) parked++; if(st.due<=t) openDue++; else if(nextDue===null||st.due<nextDue) nextDue=st.due; continue;}
    if(st.due<=t) due++; else if(nextDue===null||st.due<nextDue) nextDue=st.due;
  }
  return {due,neu,safe,open,openDue,parked,nextDue:nextDue===null?null:nextDue-t};   // due: fällige Wiederholungen (ohne Offenes)
}
function buildRound(S,free,t=today()){
  const p=pool(S), act=activeSet(S,p), isDue=it=>S.items[it.id]&&S.items[it.id].due<=t;
  // 1. höchstens HARD_MAX fällige Aufgaben aus dem, was gerade in Arbeit ist (feste Reihenfolge)
  let hard=p.filter(it=>act.has(it.id)&&isDue(it)).sort((a,b)=>S.items[b.id].f-S.items[a.id].f||(a.id<b.id?-1:1)).slice(0,HARD_MAX);
  //    Sind von den sechs heute weniger als drei fällig (weil sie heute schon gelangen), rücken Wartende nach,
  //    die am längsten warten zuerst. Sonst hieße es „nichts fällig", obwohl vieles noch nicht sitzt.
  if(hard.length<HARD_MAX){
    const okey=it=>{const st=S.items[it.id]; return st.o??(st.t0??st.last??0)*864e5;};
    hard=hard.concat(p.filter(it=>isOpen(S.items[it.id])&&!act.has(it.id)&&isDue(it)).sort((a,b)=>okey(a)-okey(b)||(a.id<b.id?-1:1)).slice(0,HARD_MAX-hard.length));
  }
  // 2. fällige Wiederholungen von dem, was schon einmal saß
  let sel=hard.concat(shuffle(p.filter(it=>isDue(it)&&!isOpen(S.items[it.id]))).sort((a,b)=>S.items[a.id].due-S.items[b.id].due).slice(0,ROUND-hard.length));
  // 3. Neues, reihum aus allen gewählten Themen und Abfragearten. Wartet schon viel Ungelerntes, kommt nur
  //    wenig Neues dazu, damit der Berg nicht weiter wächst.
  const parked=p.filter(it=>isOpen(S.items[it.id])&&!act.has(it.id)).length;
  const groups={};
  for(const it of p) if(!S.items[it.id]) (groups[it.theme+it.mode]=groups[it.theme+it.mode]||[]).push(it);
  let gl=shuffle(Object.values(groups));
  const addNew=limit=>{
    while(sel.length<limit&&gl.length){
      for(const g of gl){ if(sel.length>=limit) break; sel.push(g.splice(rnd(Math.min(6,g.length)),1)[0]); }
      gl=gl.filter(g=>g.length);
    }
  };
  addNew(parked>=BACKLOG?Math.min(ROUND,sel.length+NEW_SLOW):ROUND);
  // 4. Noch Platz: mit Bekanntem auffrischen (am längsten nicht gesehen), damit die Runde gemischt bleibt
  if(sel.length&&sel.length<ROUND){
    const have=new Set(sel);
    sel=sel.concat(shuffle(p.filter(it=>S.items[it.id]&&!isOpen(S.items[it.id])&&!have.has(it))).sort((a,b)=>S.items[a.id].last-S.items[b.id].last).slice(0,ROUND-sel.length));
  }
  addNew(ROUND);   // gibt es zu wenig Bekanntes, doch mit Neuem auffüllen
  if(free&&!sel.length) sel=shuffle(p).slice(0,ROUND);
  sel=shuffle(sel);
  for(let i=1;i<sel.length;i++) if(sel[i].cid===sel[i-1].cid){
    const j=sel.findIndex((x,k)=>k>i&&x.cid!==sel[i-1].cid); if(j>0)[sel[i],sel[j]]=[sel[j],sel[i]];
  }
  return sel;
}


export {ITEMS,IV,CH,SC,KEYS,MKEYS,CAD,DEG,keyName,twin,ivName,THEMES,MODES,INT,ROUND,OPEN,MAXF,N,pc,nm,tr,sigText,midiAt,earSeq,optLabel,fresh,today,grade,pool,counts,buildRound,isOpen,activeSet,HARD_MAX,ACTIVE};
