// SPDX-License-Identifier: GPL-3.0-or-later
// Harmonielehre: Aufgaben und Wiederholungsplan, ohne Oberfläche (getestet).
// Themen: Notenlesen (eigener Schlüssel je Instrument, Notenwerte und Pausen), Intervalle, Drei- und Vierklänge, Tonleitern und Modi, Tonarten und Stufenakkorde.
// Abfragearten: Karteikarte, Griffbrett (Bass E A D G oder Gitarre E A D G B E, 12 Bünde), Gehör.
// Jede Aufgabe liegt in einem Fach 0 bis 5. Gelingt sie an einem fälligen Tag, kommt sie nach
// 1, 2, 4, 8, 16 Tagen wieder; misslingt sie, geht es zwei Fächer zurück. Was noch nicht sitzt, wird dosiert
// (höchstens sechs solche Aufgaben gleichzeitig in Arbeit, höchstens drei je Runde). Was beim allerersten
// Versuch sitzt, beginnt in Fach 2. Alle Zahlen sind begründete Startwerte, keine Messwerte.
// Der Inhalt ist allgemeine Harmonielehre.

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
// Instrumente: leere Saiten von tief nach hoch als MIDI-Nummern, dazu die Saitennamen. Die Griffbrett-Aufgaben rechnen
// mit dem gerade gewählten Instrument; der Lernstand ist für beide derselbe, weil die Theorie dieselbe ist.
const INSTR={
  bass:{name:'Bass',   open:[28,33,38,43],      strings:['E','A','D','G']},            // E1 A1 D2 G2
  git: {name:'Gitarre',open:[40,45,50,55,59,64],strings:['E','A','D','G','B','E']}     // E2 A2 D3 G3 B3 E4
};
const INSTR_NAMES={bass:'Bass',git:'Gitarre'};
let instrId='bass', OPEN=INSTR.bass.open; const MAXF=12;
// Nur die eigenen Einträge zählen: Ein kaputter Lernstand könnte sonst mit „constructor" oder einer Liste ein Instrument vortäuschen.
const setInstr=id=>{instrId=(typeof id==='string'&&Object.hasOwn(INSTR,id))?id:'bass'; OPEN=INSTR[instrId].open; return instrId;};
const instr=()=>({id:instrId,...INSTR[instrId]});
const midiAt=(s,f)=>OPEN[s]+f;
function rootPos(pcWanted,reach){
  const c=[];   // Grundton auf einer der beiden tiefsten Saiten, damit darüber Platz bleibt
  for(const s of [0,1]){const f=((pcWanted-OPEN[s])%12+12)%12; if(OPEN[s]+f+reach<=OPEN[OPEN.length-1]+MAXF) c.push({s,f});}
  return pick(c);
}
// Schreibweise des markierten Tons so wählen, dass der gesuchte Ton keinen sperrigen Namen bekommt (C statt H♯)
const SPELL=ROOTS.concat([N(4,-1),N(1,1),N(4,1),N(5,1)]);
const rootForPc=(p,tok)=>{const c=SPELL.filter(r=>pc(r)===p); return c.find(r=>!awkward(tr(r,tok)))||c[0];};

/* ================= Aufgaben ================= */
// Jede Aufgabe sagt, was genau verlangt ist: welche Akkordart, wie viele Töne, ob Lage und Reihenfolge zählen.
const THEMES={iv:'Intervalle',ch:'Drei- und Vierklänge',sc:'Tonleitern und Modi',ky:'Tonarten und Stufenakkorde',no:'Notenlesen'};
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
  add(cid+':sig','ky','card',cid,lab,()=>({q:'Wie viele und welche Vorzeichen hat '+q()+'?',a:sigText(k.k),x:'Paralleltonart: '+rel()+(fs?' · das sechste ♯ ist E♯ (klingt wie F)':'')}));
  add(cid+':cnt','ky','card',cid,lab,()=>({q:'Welche Durtonart hat '+(k.k===0?'keine Vorzeichen':Math.abs(k.k)+' '+sym)+'?',a:q(),
    x:k.k===0?'Paralleltonart: '+rel():sigText(k.k)+(fs?' · klingt wie G♭-Dur (6 ♭)':'')}));
  add(cid+':rel','ky','card',cid,lab,()=>({q:'Welche Molltonart ist die Paralleltonart von '+q()+' (gleiche Vorzeichen)?',a:rel(),x:'VI. Stufe, eine kleine Terz unter dem Dur-Grundton'}));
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
  order:'I – IV – VII – III – VI – II – V – I',note:'Auch Quartkadenz der Stufenvierklänge oder diatonische Kadenz genannt. Jeder Grundton liegt eine Quarte über dem vorigen; nur von IV nach VII ist es ein Tritonus.'},
 {id:'6251',degs:[5,1,4,0],tri:false,name:'der Akkordfolge VI–II–V–I',what:'Vierklänge',count:'vier',
  order:'erst VI, dann II, dann V, dann I',note:'Ein Ausschnitt aus der Quartkadenz: II–V–I mit vorangestellter VI. Stufe.'},
 {id:'36251',degs:[2,5,1,4,0],tri:false,name:'der Akkordfolge III–VI–II–V–I',what:'Vierklänge',count:'fünf',
  order:'III – VI – II – V – I',note:'Die letzten fünf Akkorde der Quartkadenz.'},
 {id:'2514',degs:[1,4,0,3],tri:false,name:'der Akkordfolge II–V–I–IV',what:'Vierklänge',count:'vier',
  order:'erst II, dann V, dann I, dann IV',note:'II–V–I, weitergeführt zur IV. Stufe: wieder eine Quarte aufwärts.'}
];
// Jede Kadenz ist EINE Aufgabe (Karte und Griffbrett); die Tonart wird bei jeder Abfrage neu gezogen.
// Früher gab es jede Kadenz je Tonart einzeln: zwölfmal so viele Aufgaben, ohne dass man mehr lernt.
const CAD_TITLE={'1451':'Kadenz I–IV–V–I','1625':'Turnaround I–VI–II–V','q4':'Quartkadenz aller Stufen','6251':'Akkordfolge VI–II–V–I','36251':'Akkordfolge III–VI–II–V–I','2514':'Akkordfolge II–V–I–IV'};
const fretSeq=(ns,prompt,sol)=>{const names={}; ns.forEach(x=>names[pc(x)]=nm(x)); return {prompt,root:null,ordered:ns.map(pc),names,sol};};
{
  const cid='kd:251', lab=()=>'Kadenz II–V–I', ds=[DEG[1],DEG[4],DEG[0]], chords=k=>ds.map(d=>degChord(k,d)).join(' – ');
  add(cid,'ky','card',cid,lab,()=>{const k=pick(KEYS); return {q:'Wie heißen die Vierklänge der Kadenz II–V–I in '+keyQ(k.root,false)+'?',a:chords(k),
    x:'Passende Tonleitern: '+ds.map(d=>nm(degRoot(k,d))+'-'+d.mode).join(' – ')+keyEnh(k,ds.map(d=>degRoot(k,d)))};});
  add(cid+'f','ky','fret',cid,lab,()=>{const k=pick(KEYS);
    return fretSeq(ds.map(d=>degRoot(k,d)),'Tippe nacheinander die drei Grundtöne der Kadenz II–V–I in '+keyQ(k.root,false)+': erst II, dann V, dann I. Die Oktave ist egal.',chords(k));});
}
for(const c of CAD){
  const cid='kd:'+c.id, lab=()=>CAD_TITLE[c.id], roots=k=>c.degs.map(i=>degRoot(k,DEG[i]));
  const chords=k=>c.degs.map(i=>nm(degRoot(k,DEG[i]))+(c.tri?TRI[i]:DEG[i].sym)).join(' – ');
  add(cid,'ky','card',cid,lab,()=>{const k=pick(KEYS); return {q:'Wie heißen die '+c.what+' '+c.name+' in '+keyQ(k.root,false)+'?',a:chords(k),x:c.note+keyEnh(k,roots(k))};});
  add(cid+'f','ky','fret',cid,lab,()=>{const k=pick(KEYS);
    return fretSeq(roots(k),'Tippe nacheinander die '+c.count+' Grundtöne '+c.name+' in '+keyQ(k.root,false)+': '+c.order+'. Die Oktave ist egal.',chords(k));});
}
// Moll-Kadenz II–V–I: II und V aus Harmonisch Moll (halbvermindert, Dominantseptakkord), Ziel ist der Moll-Dreiklang.
const MKEYS=[N(5,0),N(2,0),N(6,0),N(3,1),N(0,1),N(4,1),N(2,-1),N(1,0),N(4,0),N(0,0),N(3,0),N(6,-1)]
  .map(root=>({root,id:LET[root.l]+(root.a>0?'s':root.a<0?'b':'')}));
{
  const cid='kd:m251', lab=()=>'Moll-Kadenz II–V–I', ns=k=>['2','5','1'].map(t=>tr(k.root,t));
  const chords=k=>{const [a,b,c]=ns(k); return nm(a)+'m7/♭5 – '+nm(b)+'7 – '+nm(c)+'m';};
  add(cid,'ky','card',cid,lab,()=>{const k=pick(MKEYS); return {q:'Wie heißen die Akkorde der Moll-Kadenz II–V–I in '+keyQ(k.root,true)+'?',a:chords(k),
    x:'II und V kommen aus '+nm(k.root)+'-Harmonisch-Moll. Als Vierklang wäre die I. Stufe dort '+nm(k.root)+'m(maj7); gespielt wird oft auch '+nm(k.root)+'m7 oder '+nm(k.root)+'m6.'+keyEnh(k,ns(k),true)};});
  add(cid+'f','ky','fret',cid,lab,()=>{const k=pick(MKEYS);
    return fretSeq(ns(k),'Tippe nacheinander die drei Grundtöne der Moll-Kadenz II–V–I in '+keyQ(k.root,true)+': erst II, dann V, dann I. Die Oktave ist egal.',chords(k));});
}
// Klassische Kadenz in Moll (t – s – D – t): Tonika und Subdominante sind Moll-Dreiklänge, die Dominante bekommt
// durch den Leitton aus Harmonisch Moll die große Terz und wird zum Dominantseptakkord.
{
  const cid='kd:m1451', lab=()=>'Klassische Kadenz in Moll', ns=k=>['1','4','5','1'].map(t=>tr(k.root,t));
  const chords=k=>{const [a,b,c]=ns(k); return nm(a)+'m – '+nm(b)+'m – '+nm(c)+' (oder '+nm(c)+'7) – '+nm(a)+'m';};
  add(cid,'ky','card',cid,lab,()=>{const k=pick(MKEYS); return {q:'Wie heißen die Akkorde der klassischen Kadenz I–IV–V–I in '+keyQ(k.root,true)+'?',a:chords(k),
    x:'Tonika und Subdominante sind Moll-Dreiklänge. Die Dominante ist ein Dur-Akkord, als Dreiklang oder als Dominantseptakkord: Ihre große Terz '+(lt=>lt.a===2?LET[lt.l]+' mit Doppelkreuz (klingt wie '+nm(twin(lt))+')':nm(lt))(tr(k.root,'7'))+' ist der Leitton aus '+nm(k.root)+'-Harmonisch-Moll.'};});
  add(cid+'f','ky','fret',cid,lab,()=>{const k=pick(MKEYS);
    return fretSeq(ns(k),'Tippe nacheinander die vier Grundtöne der klassischen Kadenz I–IV–V–I in '+keyQ(k.root,true)+': erst I, dann IV, dann V, dann wieder I. Die Oktave ist egal.',chords(k));});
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

/* ---------- Weitere Inhalte: Schlüsse, Funktionen, Akkordsynonyme, Umkehrungen, Optionen ---------- */
const anyKey=()=>pick(KEYS), triOn=(k,i)=>nm(degRoot(k,DEG[i]))+TRI[i];

// Schlüsse
const SCHL=[
 {id:'auth',name:'authentischer Schluss',gen:'authentischen Schlusses',degs:[4,0],a:'V – I',ord:'erst V, dann I',def:'Die Dominante löst sich in die Tonika auf.'},
 {id:'plag',name:'plagaler Schluss',gen:'plagalen Schlusses',degs:[3,0],a:'IV – I',ord:'erst IV, dann I',def:'Die Subdominante löst sich direkt in die Tonika auf; auch Gospel- oder Amen-Kadenz genannt.'},
 {id:'trug',name:'Trugschluss',gen:'Trugschlusses',degs:[4,5],a:'V – VIm',ord:'erst V, dann VI',def:'Statt der erwarteten Tonika folgt meist die Tonikaparallele auf der VI. Stufe.'}
];
for(const s of SCHL){
  const lab=()=>s.name[0].toUpperCase()+s.name.slice(1), cid='sl:'+s.id;
  add(cid+':def','ky','card',cid,lab,()=>({q:'Mit welchen zwei Stufen endet ein '+s.name+' in Dur?',a:s.a,x:s.def}));
  add(cid+':app','ky','card',cid,lab,()=>{const k=anyKey(); return {q:'Wie heißen die zwei Dreiklänge des '+s.gen+' in '+keyQ(k.root,false)+'?',a:s.degs.map(i=>triOn(k,i)).join(' – '),x:s.a+' · '+s.def};});
  add(cid+':fret','ky','fret',cid,lab,()=>{const k=anyKey(), ns=s.degs.map(i=>degRoot(k,DEG[i])), names={}; ns.forEach(x=>names[pc(x)]=nm(x));
    return {prompt:'Tippe nacheinander die zwei Grundtöne des '+s.gen+' in '+keyQ(k.root,false)+': '+s.ord+'. Die Oktave ist egal.',root:null,ordered:ns.map(pc),names,sol:s.degs.map(i=>triOn(k,i)).join(' – ')+' · '+s.a};});
}
add('sl:halb:def','ky','card','sl:halb',()=>'Halbschluss',()=>({q:'Auf welcher Stufe endet ein Halbschluss?',a:'auf der V. Stufe, der Dominante',x:'Die Akkordfolge bleibt auf der Dominante stehen und klingt deshalb offen.'}));
add('sl:ganz:def','ky','card','sl:ganz',()=>'Ganzschluss',()=>({q:'Was ist ein Ganzschluss?',a:'eine Schlusswendung, die auf der Tonika (I. Stufe) endet',x:'Authentischer und plagaler Schluss sind beide Ganzschlüsse.'}));
add('sl:plagv:app','ky','card','sl:plagv',()=>'Plagaler Schluss mit Moll-Subdominante',()=>{const k=anyKey(), iv=nm(degRoot(k,DEG[3])), i=nm(k.root);
  return {q:'Wie heißen die Dreiklänge der Folge I–IV–IVm–I in '+keyQ(k.root,false)+'?',a:i+' – '+iv+' – '+iv+'m – '+i,x:'Eine Variante des plagalen Schlusses: erst die Dur-Subdominante, dann dieselbe Stufe als Moll-Dreiklang.'};});

// Funktionen
const FB=['Tonikabereich','Subdominantbereich','Tonikabereich','Subdominantbereich','Dominantbereich','Tonikabereich','Dominantbereich'];
const FB_ALL='Tonikabereich: I, IIIm, VIm · Subdominantbereich: IV, IIm · Dominantbereich: V, VII°';
for(const d of DEG) add('fn:'+d.i+':ber','ky','card','fn:'+d.i,()=>'Funktion der Stufe '+d.rn,()=>({q:'Zu welchem Funktionsbereich gehört der Dreiklang der '+d.rn+'. Stufe in Dur?',a:FB[d.i],x:FB_ALL+(d.i===2?'\nIIIm heißt in der klassischen Funktionslehre Dominantparallele, wird hier aber zum Tonikabereich gezählt.':'')}));
for(const [id,name,a,x] of [['T','Tonikabereich','I, IIIm, VIm','Stabil. Keiner dieser Dreiklänge enthält die Quarte der Tonleiter.'],
  ['S','Subdominantbereich','IV, IIm','Weniger stabil. Beide Dreiklänge enthalten die Quarte der Tonleiter.'],
  ['D','Dominantbereich','V, VII°','Labil, drängt zur Tonika. VII° gilt als verkürzter Dominantseptakkord (ohne Grundton).']])
  add('fn:'+id+':alle','ky','card','fn:'+id,()=>name,()=>({q:'Welche Stufendreiklänge gehören in Dur zum '+name+'?',a,x}));
add('fn:TSD:def','ky','card','fn:TSD',()=>'Tonika, Subdominante, Dominante',()=>({q:'Auf welchen Stufen stehen Tonika, Subdominante und Dominante?',a:'Tonika = I, Subdominante = IV, Dominante = V',
  x:'Die drei Hauptdreiklänge sind quintverwandt: Subdominante und Dominante liegen je eine Quinte unter und über der Tonika.'}));
for(const [id,name,i,haupt] of [['Tp','Tonikaparallele',5,0],['Sp','Subdominantparallele',1,3],['Dp','Dominantparallele',2,4]]){
  const cid='fn:'+id, lab=()=>name+' ('+id+')';
  add(cid+':def','ky','card',cid,lab,()=>({q:'Auf welcher Stufe steht in Dur die '+name+' ('+id+')?',a:'auf der '+DEG[i].rn+'. Stufe ('+DEG[i].rn+'m)',
    x:'Jeder Hauptdreiklang hat einen Moll-Dreiklang als Parallele, eine kleine Terz tiefer: Tp = VIm, Sp = IIm, Dp = IIIm.'+(id==='Dp'?'\nTrotz des Namens zählt IIIm bei den Funktionsbereichen zum Tonikabereich.':'')}));
  add(cid+':app','ky','card',cid,lab,()=>{const k=anyKey(); return {q:'Wie heißt die '+name+' ('+id+') in '+keyQ(k.root,false)+'?',a:triOn(k,i),x:DEG[i].rn+'. Stufe, die Parallele von '+triOn(k,haupt)+'.'};});
}
add('qz:nb','ky','card','qz:nb',()=>'Nachbarn im Quintenzirkel',()=>{const k=anyKey();
  return {q:'Welche zwei Durtonarten sind mit '+keyQ(k.root,false)+' am engsten verwandt (Nachbarn im Quintenzirkel)?',a:nm(tr(k.root,'4'))+'-Dur und '+nm(tr(k.root,'5'))+'-Dur',
          x:'Eine Quinte tiefer und eine Quinte höher, je ein Vorzeichen Unterschied. Noch enger verwandt ist nur die Paralleltonart.'};});
add('nm:V','ky','card','nm:V',()=>'Natürlich Moll, Stufe V',()=>({q:'Welcher Vierklang steht auf der V. Stufe von Natürlich Moll, und warum taugt er nicht als Dominante?',a:'ein Moll-Septakkord (m7); ihm fehlen Leitton und Tritonus',
  x:'Erst der Leitton von Harmonisch Moll macht daraus einen Dominantseptakkord. In A-Moll: aus Em7 wird E7.'}));

// Akkordsynonyme und verkürzte Vierklänge
const chBy=id=>CH.find(c=>c.id===id), spell=(r,toks)=>toks.map(t=>nm(tr(r,t))).join(' ');
const SYNW={'m7':'Moll-Septakkord (m7)','6':'Dur-Akkord mit Sexte (6)','m7/♭5':'halbverminderte Septakkord (m7/♭5)','m6':'Moll-Akkord mit Sexte (m6)'};
for(const [from,to,tok] of [['6','m7','6'],['m7','6','b3'],['m6','m7b5','6'],['m7b5','m6','b3']]){
  const f=chBy(from), t=chBy(to), cid='syn:'+from;
  add(cid+':card','ch','card',cid,()=>'Akkordsynonym zu '+f.sym,()=>{const r=pickRoot(f.toks);
    return {q:'Welcher '+SYNW[t.sym]+' besteht aus denselben Tönen wie '+nm(r)+f.sym+'?',a:nm(tr(r,tok))+t.sym,
            x:'Beide bestehen aus '+spell(r,f.toks)+'. Nur der Grundton ist ein anderer; deshalb sind die beiden nicht beliebig austauschbar.'};});
}
add('syn:dim7:card','ch','card','syn:dim7',()=>'Akkordsynonyme zu °7',()=>{const r=pickRoot(['b3','b5','6']);
  return {q:'Welche drei anderen verminderten Septakkorde bestehen aus denselben Tönen wie '+nm(r)+'°7?',a:['b3','b5','6'].map(t=>nm(tr(r,t))+'°7').join(', '),
          x:'Der Akkord besteht nur aus kleinen Terzen; jeder seiner Töne kann Grundton sein. Deshalb gibt es nur drei verschiedene °7-Akkorde. Die Grundtöne sind zum Teil enharmonisch umgedeutet.'};});
add('syn:aug:card','ch','card','syn:aug',()=>'Akkordsynonyme zu +',()=>{const r=pickRoot(['3','#5']);
  return {q:'Welche zwei anderen übermäßigen Dreiklänge bestehen aus denselben Tönen wie '+nm(r)+'+?',a:['3','#5'].map(t=>nm(tr(r,t))+'+').join(', '),
          x:'Lauter große Terzen: Jede Umkehrung ist wieder ein übermäßiger Dreiklang, jeder Ton kann Grundton sein. Deshalb gibt es nur vier verschiedene.'};});
for(const [id,tok,tri] of [['maj7s5','3',''],['maj7','3','m'],['dom7','3','°'],['mmaj7','b3','+'],['m7','b3',''],['m7b5','b3','m'],['dim7','b3','°']]){
  const c=chBy(id), cid='vk:'+id;
  add(cid+':card','ch','card',cid,()=>'Verkürzter Vierklang: '+c.sym,()=>{const r=pickRoot(c.toks);
    return {q:'Welcher Dreiklang bleibt übrig, wenn man bei '+nm(r)+c.sym+' den Grundton weglässt?',a:nm(tr(r,tok))+tri,
            x:'Übrig bleiben '+spell(r,c.toks.slice(1))+'. Einen Vierklang ohne Grundton nennt man verkürzt.'};});
}
// Terzverwandte Dreiklänge: Grundton eine Terz höher, zwei gemeinsame Töne
for(const [id,tok,tri] of [['maj','3','m'],['min','b3',''],['aug','3',''],['dim','b3','m']]){
  const c=chBy(id), cid='tv:'+id;
  add(cid+':card','ch','card',cid,()=>'Terzverwandt: '+c.name,()=>{const r=pickRoot(c.toks);
    return {q:'Welcher Dur- oder Moll-Dreiklang, dessen Grundton eine Terz über '+nm(r)+' liegt, hat mit dem Dreiklang '+nm(r)+c.sym+' zwei Töne gemeinsam?',a:nm(tr(r,tok))+tri,
            x:'Gemeinsam sind '+spell(r,c.toks.slice(1)).replace(' ',' und ')+'. Dreiklänge, deren Grundtöne eine Terz auseinanderliegen, heißen terzverwandt; diese beiden haben sogar zwei Töne gemeinsam.'};});
}

// Umkehrungen und Dreiklänge mit zusätzlichem Basston
add('um:1:def','ch','card','um:1',()=>'1. Umkehrung',()=>({q:'Welcher Akkordton liegt bei der 1. Umkehrung eines Dreiklangs unten?',a:'die Terz',x:'Die 1. Umkehrung heißt auch Sextakkord. Man kehrt um, indem man den untersten Ton eine Oktave höher setzt.'}));
add('um:2:def','ch','card','um:2',()=>'2. Umkehrung',()=>({q:'Welcher Akkordton liegt bei der 2. Umkehrung eines Dreiklangs unten?',a:'die Quinte',x:'Die 2. Umkehrung heißt auch Quartsextakkord.'}));
const umPick=()=>{const c=chBy(pick(['maj','min'])), r=pickRoot(c.toks); return {c,r};};
for(const n of [1,2]) add('um:'+n+':app','ch','card','um:'+n,()=>n+'. Umkehrung',()=>{const {c,r}=umPick(), b=nm(tr(r,c.toks[n]));
  return {q:'Wie schreibt man die '+n+'. Umkehrung von '+nm(r)+c.sym+' als Akkordsymbol mit Basston?',a:nm(r)+c.sym+'/'+b,x:'Der tiefste Ton steht nach dem Schrägstrich: hier die '+(n===1?'Terz':'Quinte')+' '+b+'.'};});
add('um:x:name','ch','card','um:x',()=>'Umkehrung erkennen',()=>{const {c,r}=umPick(), n=1+rnd(2), b=nm(tr(r,c.toks[n]));
  return {q:'Welche Umkehrung von '+nm(r)+c.sym+' ist '+nm(r)+c.sym+'/'+b+'?',a:n+'. Umkehrung ('+(n===1?'Terz':'Quinte')+' im Bass)',x:nm(r)+c.sym+' besteht aus '+spell(r,c.toks)+'.'};});
for(const [id,tri,up] of [['maj7','m','3'],['m7','','b3'],['maj7s5','','3'],['m7b5','m','b3']]){
  const c=chBy(id), cid='slc:'+id;
  add(cid+':card','ch','card',cid,()=>'Dreiklang mit Basston: '+c.sym,()=>{const r=pickRoot(c.toks);
    return {q:'Welcher Vierklang ist '+nm(tr(r,up))+tri+'/'+nm(r)+', ein Dreiklang mit zusätzlichem Basston?',a:nm(r)+c.sym,
            x:'Der Basston '+nm(r)+' ist der Grundton, darüber liegen '+spell(r,c.toks.slice(1))+'.'};});
}

// Optionen und Regeln der Akkordsymbolschrift
const OPTS=[['b9','b2','kleine Sekunde','♭9','Eine Oktave höher gedacht: kleine None.'],['9','2','große Sekunde','9','Ohne Septime im Akkord schreibt man add9.'],
 ['s9','#2','übermäßige Sekunde','♯9','Klingt wie die kleine Terz, steht aber neben der großen Terz.'],['11','4','reine Quarte','11','Ersetzt die Quarte die Terz, schreibt man sus4.'],
 ['s11','#4','übermäßige Quarte','♯11','Derselbe Ton wie ♭5; als ♯11 bleibt aber die reine Quinte im Akkord.'],['b13','b6','kleine Sexte','♭13','Derselbe Ton wie ♯5; als ♭13 bleibt aber die reine Quinte im Akkord.'],['13','6','große Sexte','13','Ohne Septime im Akkord schreibt man 6.']];
for(const [id,tok,iv,sym,note] of OPTS){
  const cid='op:'+id, lab=()=>'Option '+sym;
  add(cid+':name','ch','card',cid,lab,()=>({q:'Wie heißt die '+iv+' als Option im Akkordsymbol?',a:sym,x:note}));
  add(cid+':tone','ch','card',cid,lab,()=>{const r=pickRoot([tok]); return {q:'Welcher Ton ist die Option '+sym+' über dem Grundton '+nm(r)+'?',a:nm(tr(r,tok)),x:'Die '+sym+' ist die '+iv+', eine Oktave höher gedacht.'};});
}
for(const [id,name,q,a,x] of [
 ['13','Sexte neben Septime','Ein Akkord enthält eine Septime und eine große Sexte. Wie wird die Sexte im Akkordsymbol geschrieben?','als 13','Die Septime steht immer an erster Stelle; die Sexte wird dafür eine Oktave höher gedacht, zum Beispiel C7/13. Verbreitet ist auch die Kurzform C13, die die Septime einschließt.'],
 ['add9','add9','Was bedeutet der Zusatz add9?','eine große None ohne Septime','Die None wird dem Dreiklang einfach hinzugefügt: Cadd9 besteht aus C E G D.'],
 ['5','Power Chord','Aus welchen Tönen besteht ein Power Chord wie C5?','Grundton und Quinte, ohne Terz','C5 besteht aus C und G. Ob Dur oder Moll gemeint ist, bleibt bewusst offen.'],
 ['alt','7/alt','Wofür steht der Zusatz 7/alt meistens?','meist für 7/♯9/♭13','Allgemeiner: ein Dominantseptakkord mit alterierter None (♭9 oder ♯9) und alterierter Quinte (♭5 oder ♯5). Welche genau, bleibt dem Spieler überlassen; der Tonvorrat ist die alterierte Skala.'],
 ['q5','♭5 und ♯5','Was geschieht mit der reinen Quinte, wenn im Akkordsymbol ♭5 oder ♯5 steht?','Sie entfällt: ♭5 oder ♯5 ersetzt die reine Quinte.','Reine und veränderte Quinte kommen nie gleichzeitig vor. In der hier verwendeten Schreibweise stehen ♭5, ♯5 und sus4 am Ende des Symbols.']])
  add('rg:'+id,'ch','card','rg:'+id,()=>'Akkordsymbol: '+name,()=>({q,a,x}));

// Halbtonverwandte Skalenpaare: gleicher Grundton, ein Ton verschieden
const SCN={ion:'Ionisch',dor:'Dorisch',phr:'Phrygisch',lyd:'Lydisch',mix:'Mixolydisch',aeo:'Äolisch',lok:'Lokrisch'};
for(const [a,b,ta,tb,oa,ob] of [['ion','lyd','4','#4','11','♯11'],['ion','mix','7','b7','maj7','7'],['dor','aeo','6','b6','13','♭13'],
  ['dor','mix','b3','3','♭3','3'],['aeo','phr','2','b2','9','♭9'],['phr','lok','5','b5','5','♭5']])
  add('sp:'+a+b,'sc','card','sp:'+a+b,()=>SCN[a]+' und '+SCN[b],()=>({q:'Welcher eine Ton unterscheidet '+SCN[a]+' von '+SCN[b]+' bei gleichem Grundton?',
    a:SCN[a]+' hat die '+degShow(ta)+', '+SCN[b]+' die '+degShow(tb),x:'Die übrigen sechs Töne sind gleich; die beiden Skalen heißen halbtonverwandt. '+(a==='dor'&&b==='mix'?'Im Akkordsymbol: m gegenüber Dur ohne Zeichen.':a==='phr'?'Im Akkordsymbol: reine Quinte ohne Angabe gegenüber ♭5.':'In Akkordsymbolschrift: '+oa+' und '+ob+'.')}));
add('sp:zm','sc','card','sp:zm',()=>'Ungarisches Moll',()=>({q:'Wodurch unterscheidet sich das ungarische Moll (auch Zigeuner-Moll genannt) von Harmonisch Moll?',a:'durch die erhöhte 4. Stufe (♯4)',
  x:'Stufenformel 1 2 ♭3 ♯4 5 ♭6 maj7. Die ♯4 wirkt als Leitton zur Quinte; mit zwei übermäßigen Sekundschritten klingt die Tonleiter orientalisch.'}));

/* ---------- Notenlesen: Noten im Schlüssel des gewählten Instruments ---------- */
// Bass liest im Bassschlüssel, Gitarre im Violinschlüssel; beide klingen eine Oktave tiefer als notiert.
// Eine Note ist hier ihre diatonische Nummer d = Oktave·7 + Stammton (C=0); step zählt ab der untersten Linie
// (0 = unterste Linie, 1 = erster Zwischenraum … 8 = oberste Linie, darunter und darüber Hilfslinien).
const NL={
  bass:{clef:'F',key:'b',name:'Bassschlüssel',  d0:18,lo:16,hi:30,lines:'G B D F A',spaces:'A C E G'},   // E unter dem System bis E über dem System
  git: {clef:'G',key:'v',name:'Violinschlüssel',d0:30,lo:23,hi:40,lines:'E G B D F',spaces:'F A C E'}    // tiefe E-Saite bis A über dem System
};
const dMidi=(d,a=0)=>12*(Math.floor(d/7)+1)+[0,2,4,5,7,9,11][d%7]+a;
function posText(step){
  if(step>=0&&step<=8) return step%2===0?(step/2+1)+'. Linie':((step+1)/2)+'. Zwischenraum';
  if(step===9) return 'über dem System';
  if(step===-1) return 'unter dem System';
  if(step>8) return step%2===0?((step-8)/2)+'. Hilfslinie oben':'über der '+((step-9)/2)+'. Hilfslinie oben';
  return step%2===0?(-step/2)+'. Hilfslinie unten':'unter der '+((-step-1)/2)+'. Hilfslinie unten';
}
for(const id of Object.keys(NL)){
  const c=NL[id], I=INSTR[id], addI=(...a)=>{add(...a); ITEMS[ITEMS.length-1].instr=id;};
  const octave=I.name+' klingt eine Oktave tiefer als notiert.';
  const hint=step=>step>=0&&step<=8?(step%2===0?'Linien von unten: '+c.lines:'Zwischenräume von unten: '+c.spaces)
                                   :'Von der '+(step<0?'untersten Linie ('+c.lines[0]+') abwärts':'obersten Linie ('+c.lines[c.lines.length-1]+') aufwärts')+' Schritt für Schritt weiterzählen.';
  const fretQ=(d,a)=>{const n=N(d%7,a); return {prompt:'Tippe diese Note auf dem Griffbrett. Es muss genau diese Tonhöhe sein; die Saite ist egal. '+I.name+' klingt eine Oktave tiefer als notiert.',
    staff:{clef:c.clef,notes:[{step:d-c.d0,acc:a}]},root:null,exact:dMidi(d,a)-12,names:{[(dMidi(d,a)%12+12)%12]:nm(n)},sol:nm(n)+' · '+posText(d-c.d0)+' · '+octave};};
  for(let d=c.lo;d<=c.hi;d++){
    const step=d-c.d0, n=N(d%7,0), cid='no:'+c.key+':'+d, lab=()=>nm(n)+' · '+posText(step);
    addI(cid+':name','no','card',cid,lab,()=>({q:'Wie heißt diese Note im '+c.name+'?',staff:{clef:c.clef,notes:[{step,acc:0}]},a:nm(n),x:(t=>t[0].toUpperCase()+t.slice(1))(posText(step))+'. '+hint(step)}));
    addI(cid+':fret','no','fret',cid,lab,()=>fretQ(d,0));
  }
  for(const [kind,a,sign,verb] of [['kreuz',1,'♯','erhöht'],['be',-1,'♭','erniedrigt']]){
    const cid='no:'+c.key+':'+kind, lab=()=>'Noten mit '+sign, top=I.open[I.open.length-1]+MAXF;
    const ds=[]; for(let d=c.lo;d<=c.hi;d++) if(!awkward(N(d%7,a))&&dMidi(d,a)-12>=I.open[0]&&dMidi(d,a)-12<=top) ds.push(d);
    addI(cid+':name','no','card',cid,lab,()=>{const d=pick(ds), n=N(d%7,a);
      return {q:'Wie heißt diese Note im '+c.name+'?',staff:{clef:c.clef,notes:[{step:d-c.d0,acc:a}]},a:nm(n),
              x:'Das '+sign+' vor der Note '+verb+' sie um einen Halbton: Aus '+nm(N(d%7,0))+' wird '+nm(n)+'.'};});
    addI(cid+':fret','no','fret',cid,lab,()=>fretQ(pick(ds),a));
  }
  addI('no:'+c.key+':sig','no','card','no:'+c.key+':sig',()=>'Vorzeichen am Zeilenanfang',()=>{const k=pick(KEYS.filter(x=>x.k!==0));
    return {q:'Welche Dur-Tonart hat diese Vorzeichen?',staff:{clef:c.clef,sig:k.k,notes:[]},a:keyQ(k.root,false),
            x:sigText(k.k)+'. Dieselben Vorzeichen hat die Paralleltonart '+keyName(tr(k.root,'6'),true)+'.'};});
}

/* ---------- Notenlesen: Notenwerte und Pausen (für beide Instrumente gleich) ---------- */
// ch: Zeichen in der Notenschrift; step: Höhe in der Notenzeile (Noten im 2. Zwischenraum, die ganze Pause hängt
// unter der 4. Linie, die halbe liegt auf der 3. Linie, die übrigen Pausen stehen mittig).
const NW=[
  {id:'g', name:'ganze Note',            ch:0xE1D2,step:3,beats:4,   rel:'So lang wie zwei Halbe oder vier Viertel.'},
  {id:'h', name:'halbe Note',            ch:0xE1D3,step:3,beats:2,   rel:'So lang wie zwei Viertel.'},
  {id:'v', name:'Viertelnote',           ch:0xE1D5,step:3,beats:1,   rel:'So lang wie zwei Achtel.'},
  {id:'a', name:'Achtelnote',            ch:0xE1D7,step:3,beats:.5,  rel:'Ein Fähnchen. Zwei davon füllen einen Schlag.'},
  {id:'s', name:'Sechzehntelnote',       ch:0xE1D9,step:3,beats:.25, rel:'Zwei Fähnchen. Vier davon füllen einen Schlag.'},
  {id:'hp',name:'punktierte halbe Note', ch:0xE1D3,step:3,beats:3,   dot:1,sum:'2 + 1 = 3 Schläge'},
  {id:'vp',name:'punktierte Viertelnote',ch:0xE1D5,step:3,beats:1.5, dot:1,sum:'1 + ½ = anderthalb Schläge'},
  {id:'ap',name:'punktierte Achtelnote', ch:0xE1D7,step:3,beats:.75, dot:1,sum:'½ + ¼ = ein Dreiviertelschlag'},
  {id:'gr',name:'ganze Pause',           ch:0xE4E3,step:6,beats:4,   rest:1,rel:'Sie hängt unter der vierten Linie; die halbe Pause liegt auf der dritten.'},
  {id:'hr',name:'halbe Pause',           ch:0xE4E4,step:4,beats:2,   rest:1,rel:'Sie liegt auf der dritten Linie; die ganze Pause hängt unter der vierten.'},
  {id:'vr',name:'Viertelpause',          ch:0xE4E5,step:4,beats:1,   rest:1,rel:'So lang wie eine Viertelnote.'},
  {id:'ar',name:'Achtelpause',           ch:0xE4E6,step:4,beats:.5,  rest:1,rel:'So lang wie eine Achtelnote; ein Häkchen, wie das eine Fähnchen der Achtelnote.'},
  {id:'sr',name:'Sechzehntelpause',      ch:0xE4E7,step:4,beats:.25, rest:1,rel:'So lang wie eine Sechzehntelnote; zwei Häkchen, wie die zwei Fähnchen der Sechzehntelnote.'}
];
const beatsText=b=>({4:'4 Schläge',3:'3 Schläge',2:'2 Schläge',1.5:'anderthalb Schläge',1:'1 Schlag',.75:'einen Dreiviertelschlag',.5:'einen halben Schlag',.25:'einen Viertelschlag'})[b];
for(const v of NW){
  const cid='nw:'+v.id, lab=()=>v.name[0].toUpperCase()+v.name.slice(1), staff=()=>({sym:{ch:v.ch,step:v.step,dot:v.dot?1:0,rest:v.rest?1:0}});
  const more=v.dot?'Der Punkt verlängert die Note um die Hälfte ihres Werts: '+v.sum+'.':v.rel;
  add(cid+':name','no','card',cid,lab,()=>({q:'Wie heißt '+(v.rest?'diese Pause':'dieser Notenwert')+'?',staff:staff(),a:v.name,x:'Dauert im 4/4-Takt '+beatsText(v.beats)+'. '+more}));
  add(cid+':dauer','no','card',cid,lab,()=>({q:'Wie lange dauert '+(v.rest?'diese Pause':'diese Note')+' im 4/4-Takt?',staff:staff(),a:beatsText(v.beats),x:lab()+'. '+more}));
}
add('nw:punkt','no','card','nw:punkt',()=>'Punkt hinter der Note',()=>({q:'Was bewirkt ein Punkt hinter einer Note?',a:'Er verlängert sie um die Hälfte ihres Werts.',
  x:'Punktierte Halbe: 3 Schläge. Punktierte Viertel: anderthalb Schläge. Punktierte Achtel: ein Dreiviertelschlag.'}));
add('nw:pausen','no','card','nw:pausen',()=>'Ganze und halbe Pause',()=>({q:'Woran unterscheidet man die ganze von der halben Pause?',a:'Die ganze Pause hängt unter der vierten Linie, die halbe liegt auf der dritten.',
  x:'Beide sind kleine Balken. Die ganze Pause dauert im 4/4-Takt 4 Schläge, die halbe 2.'}));

const optLabel=(kind,key)=>kind==='iv'?IV.find(x=>x.id===key).name:kind==='ch'?CH.find(x=>x.id===key).short:kind==='sc'?SC.find(x=>x.id===key).name:DEG[+key].rn;

// Bis 0.63 gab es jede Kadenz je Tonart als eigene Aufgabe (ky:C:251, mk:A:1451f …). Ihr Lernstand geht auf die eine
// Aufgabe je Kadenz über: maßgeblich ist der schwächste geübte Stand, damit nichts als gekonnt gilt, was noch wackelt.
function migrate(items){
  const groups={};
  for(const id of Object.keys(items)){
    const m=/^(ky|mk):[A-G][sb]?:(251|1451|1625|q4)(f?)$/.exec(id); if(!m) continue;
    (groups['kd:'+(m[1]==='mk'?'m':'')+m[2]+m[3]]||=[]).push(items[id]); delete items[id];
  }
  for(const [nid,list] of Object.entries(groups)){
    if(items[nid]) continue;
    const worst=list.slice().sort((a,b)=>(a.f-b.f)||(a.due-b.due))[0];
    items[nid]={...worst,n:list.reduce((t,x)=>t+(x.n||0),0),ok:list.reduce((t,x)=>t+(x.ok||0),0)};
  }
  return items;
}

/* ================= Wiederholungsplan ================= */
const INT=[0,1,2,4,8,16], ROUND=10;   // Tage je Fach; Aufgaben je Runde
const fresh=()=>({items:{},conf:{},opt:{themes:{iv:1,ch:1,sc:1,ky:1,no:1},modes:{card:1,fret:1,ear:1},instr:'bass'}});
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
// Aufgaben, die nur zu einem Instrument gehören (Notenlesen im jeweiligen Schlüssel), zählen nur für dieses.
const forInstr=it=>!it.instr||it.instr===instrId;
const pool=S=>ITEMS.filter(it=>S.opt.themes[it.theme]&&S.opt.modes[it.mode]&&forInstr(it));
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
  let due=0,neu=0,safe=0,known=0,open=0,openDue=0,parked=0,nextDue=null;
  for(const it of p){const st=S.items[it.id];
    if(!st){neu++; continue;}
    if(st.f>=4) safe++;
    if(st.f>=2) known++;   // gekonnt: mindestens einmal gesessen und nicht wieder verlernt; sicher ist die strengere Teilmenge
    if(isOpen(st)){open++; if(!act.has(it.id)) parked++; if(st.due<=t) openDue++; else if(nextDue===null||st.due<nextDue) nextDue=st.due; continue;}
    if(st.due<=t) due++; else if(nextDue===null||st.due<nextDue) nextDue=st.due;
  }
  return {size:p.length,due,neu,safe,known,open,openDue,parked,nextDue:nextDue===null?null:nextDue-t};   // due: fällige Wiederholungen (ohne Offenes)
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
  // 4. Noch Platz: mit Bekanntem auffrischen (am längsten nicht gesehen), damit die Runde gemischt bleibt.
  //    Jede Aufgabe höchstens einmal am Tag: Was heute schon dran war, kommt nicht noch einmal zum Auffrischen.
  //    Sonst drehen sich bei mehreren Runden am Tag immer dieselben paar gekonnten Aufgaben im Kreis.
  if(sel.length&&sel.length<ROUND){
    const have=new Set(sel);
    sel=sel.concat(shuffle(p.filter(it=>S.items[it.id]&&!isOpen(S.items[it.id])&&!have.has(it)&&!((S.items[it.id].last??-1)>=t))).sort((a,b)=>S.items[a.id].last-S.items[b.id].last).slice(0,ROUND-sel.length));
  }
  addNew(ROUND);   // gibt es zu wenig Bekanntes, doch mit Neuem auffüllen
  if(free&&!sel.length) sel=shuffle(p).slice(0,ROUND);
  sel=shuffle(sel);
  for(let i=1;i<sel.length;i++) if(sel[i].cid===sel[i-1].cid){
    const j=sel.findIndex((x,k)=>k>i&&x.cid!==sel[i-1].cid); if(j>0)[sel[i],sel[j]]=[sel[j],sel[i]];
  }
  return sel;
}


export {NW,NL,posText,forInstr,INSTR,INSTR_NAMES,setInstr,instr,migrate,ITEMS,IV,CH,SC,KEYS,MKEYS,CAD,DEG,keyName,twin,ivName,THEMES,MODES,INT,ROUND,OPEN,MAXF,N,pc,nm,tr,sigText,midiAt,earSeq,optLabel,fresh,today,grade,pool,counts,buildRound,isOpen,activeSet,HARD_MAX,ACTIVE};
