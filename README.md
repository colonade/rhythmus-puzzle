# Rhythmus-Puzzle – erster Prototyp

Web-App zum Üben von Rhythmus mit 22 Puzzleteilen (15 Sechzehntel-Figuren, 7 Triolen-Figuren).
Vier Teile ergeben einen 4/4-Takt. Die App spielt ihn vor und bewertet dein Spiel,
per Tippen oder per Mikrofon. Es gibt keine Konten und keinen Server-Dienst:
Takt, Einstellungen und Fortschritt liegen nur im Browser des jeweiligen Geräts.

## Installation auf Apache (Debian/Ubuntu)

Archiv auf den Server kopieren, entpacken und das Skript als root starten:

    rm -rf rhythmus-puzzle            # alten entpackten Ordner entfernen, falls vorhanden
    unzip rhythmus-puzzle-prototyp.zip
    cd rhythmus-puzzle
    sudo bash install.sh --domain rhythmus.example.de

Drei Wege, je nach Wunsch:

| Aufruf | Ergebnis |
| --- | --- |
| `sudo bash install.sh --domain rhythmus.example.de` | eigener VirtualHost für die Domain, mit HTTPS, wenn ein Zertifikat da ist |
| `sudo bash install.sh --alias /rhythmus` | Unterpfad `/rhythmus/` auf allen vorhandenen Seiten des Servers |
| `sudo bash install.sh --dir /var/www/html/rhythmus` | kopiert nur die Dateien in einen eigenen Ordner, Apache bleibt unverändert |

Weitere Schalter: `--cert DATEI` und `--key DATEI` nennen Zertifikat und Schlüssel für `--domain`,
`--dir PFAD` ändert das Zielverzeichnis (Standard `/var/www/rhythmus-puzzle`),
`--dry-run` zeigt nur an, was passieren würde.

Das Skript kopiert die Dateien, schreibt eine Apache-Konfiguration, aktiviert sie,
prüft sie mit `apache2ctl configtest` und lädt Apache neu. Schlägt die Prüfung fehl,
stellt es die vorherige Konfiguration wieder her oder deaktiviert die eigene. Es löscht nichts im
Zielverzeichnis und macht nur die eigenen Dateien lesbar; erneutes Ausführen aktualisiert die App.
Das Zielverzeichnis muss leer oder neu sein oder von einer früheren Installation stammen; Systemordner
und ein Webroot selbst (`/var/www/html`) werden abgelehnt. Hat certbot schon eine eigene
HTTPS-Konfiguration angelegt, bleibt sie zuständig, und das Skript behält die Umleitung von HTTP bei.

**HTTPS ist nötig** für Mikrofon, Installation als App und Offline-Betrieb.

Bei `--domain` richtet das Skript HTTPS selbst ein, sobald es ein Zertifikat hat, und leitet
HTTP dorthin um. Ein Let's-Encrypt-Zertifikat unter `/etc/letsencrypt/live/<domain>/` findet es
von allein. Liegt das Zertifikat woanders (zum Beispiel ein Wildcard-Zertifikat), die Pfade angeben:

    sudo bash install.sh --domain rhythmus.example.de \
      --cert /etc/letsencrypt/live/example.de/fullchain.pem \
      --key /etc/letsencrypt/live/example.de/privkey.pem

`sudo certbot certificates` zeigt, welche Zertifikate es gibt, für welche Namen sie gelten und wo sie liegen.
Gibt es noch keines für die Domain: `sudo certbot --apache -d rhythmus.example.de`.

Ohne eigenen HTTPS-VirtualHost beantwortet Apache `https://<domain>/` mit der ersten
HTTPS-Seite des Servers, also meist mit der Standardseite.

Bei `--alias` gilt das Zertifikat der vorhandenen Seite.

## Auf Android als App nutzen

Seite in Chrome öffnen, dann im Menü „App installieren" bzw. „Zum Startbildschirm hinzufügen".
Die App startet danach ohne Browserleiste und läuft auch ohne Netz.

## GitHub Pages

Die App läuft auch ohne eigenen Server. Der Ablauf in `.github/workflows/pages.yml` lässt bei jedem Push
auf `main` die Tests laufen und stellt bereit: `main` (neue Bedienung) unter `/`, den Zweig `alt` (alte
Bedienung, 0.50.x) unter `/alt/`; `/neu/` leitet auf `/` um. Die Fassung unter `/alt/` bekommt beim
Bereitstellen eigene Cache-Namen und den App-Namen „Rhythmus-Puzzle (alt)"; beide teilen sich Takt,
Einstellungen und Fortschritt (derselbe Speicher im Browser). In den Einstellungen wechselt ein Schalter
zwischen alter und neuer Bedienung; die Wahl wird gemerkt (`rhythmus-puzzle.ui`), und `/` schickt dann
gleich nach `/alt/`. Nach einem Push auf `alt` den Ablauf von Hand starten (Actions › Run workflow).

Einmalig im Repo auf GitHub: **Settings › Pages › Build and deployment › Source: „GitHub Actions"**.
Für ein privates Repo braucht es dafür GitHub Pro; mit dem kostenlosen Konto muss das Repo öffentlich sein.
Die Seite selbst ist in beiden Fällen öffentlich erreichbar, unter `https://<konto>.github.io/<repo>/`.

Unterschiede zum eigenen Apache: GitHub Pages setzt keine eigenen Antwortköpfe. Die Sicherheitsvorgabe (CSP)
steht deshalb zusätzlich in der Seite selbst, und der Service Worker fragt bei jedem Abruf nach neuen Dateien.
Beim allerersten Besuch nach einem Update kann die alte Fassung noch bis zu zehn Minuten erscheinen.

## Bedienung

**Neue Bedienung (0.51, Zweig `neu`, unter `/neu/`):** Jeder Bildschirm hat eine Aufgabe und unten einen
Hauptknopf über der Leiste.

- **Üben:** Takt, darunter alle Teile in zwei Gruppen (Sechzehntel, Triolen; nur die Punkte, schon im Takt
  verwendete umrandet), „Bewerten: Aus, Tippen, Bass, Klatschen" in einer Zeile, Tempo, unten „Los".
  Stützklick, Vorspielen, Noten, Takt verdecken und „Neu messen" stehen im Fenster „Optionen" (Knopf oben
  rechts).
- **Runde läuft:** dunkle Ansicht nur mit Takt und Befund je Schlag, groß der letzte Schlag, darunter
  Zwischenstand und Tippfeld bzw. Mikrofon-Anzeige, unten „Stopp". Oben steht „Einzählen" bzw. „Takt 3"
  mit Tempo und Eingabe. Leiste unten und Optionen sind ausgeblendet.
- **Runde fertig:** Befund auf dem Takt, Prozent mit Tendenz und Streuung, Stand beim Freischalten des
  Tempos, dazu „Schneller" (+4 BPM, wenn frei), „… allein üben" (das Teil, das am häufigsten daneben ging)
  und „Zurück zum Takt". Der Hauptknopf heißt dann „Nochmal".
- **Erkennen:** großer Anhören-Knopf, Antwortfeld, alle Teile, unten „Auflösen". Teile (Zufall, Alle einmal,
  Auswahl), Teile je Aufgabe, Tempo und Noten stehen in den Optionen. Bei „Alle einmal" zeigt ein Balken den
  Stand des Durchgangs.
- **Einrichtung beim ersten Start:** „Wie spielst du mit?" (Bass über Verstärker, Tippen, Klatschen), dann
  startet gleich die Messung. „Erst einmal ohne Bewertung üben" überspringt. Wer schon gemessen hat, sieht sie
  nicht; in den Einstellungen unter Kalibrierung lässt sie sich wiederholen. Messen geht wie bisher jederzeit
  in den Einstellungen, aus den Optionen über „Neu messen".

**Nach der Prüfung (0.52):**

- Der Hauptknopf sagt, was passiert: „Los" mit Tempo und Bewertung darunter („60 BPM, Tippen"). Ist die
  gewählte Bewertung noch nicht gemessen, heißt er „Erst messen" und startet die Messung; danach führt
  „Weiter zum Üben" zurück. Ohne Messung läuft also keine Runde mehr unbewertet.
- Ergebnis passend zum Ergebnis: „Schneller" erst ab 90 %, unter 60 % „Langsamer"; beide starten gleich die
  nächste Runde. Hat das Mikrofon gar nichts gehört, steht dort „Mikrofon prüfen". „… allein üben" nimmt das
  Teil, das über die ganze Runde am häufigsten daneben ging (nicht nur im letzten Takt).
- Einzählen groß in der Mitte. Die Runde füllt den Bildschirm ohne Rollen, auch bei 360×640.
- Der Link für die Mikrofon-Aufnahme steht nicht mehr in der Runde, sondern unter Einstellungen › Diagnose:
  Er merkt die nächste Mikrofon-Runde zum Aufnehmen vor.
- Der eigene Takt bleibt: „Ein Teil" und „… allein üben" legen ihn beiseite, „Ganzer Takt" holt ihn zurück.
  „Im Wechsel üben" aus Erkennen spielt nur vor (ohne Bewertung, mit Vorspielen) und stellt beim Verlassen
  den vorigen Takt wieder her.
- Erkennen: Der Knopf unten heißt erst „Anhören", dann „Auflösen", dann „Weiter".
- Escape in der Einrichtung ändert nichts mehr an den Einstellungen. Teile sind 44 px hoch; auf sehr
  schmalen Geräten werden die Punkte kleiner. Texte: „2 fehlen", „Alle Schläge lagen außerhalb der
  Toleranz", „Das Mikrofon hat keinen Schlag erkannt".

**0.53:** Beim Erkennen klingen Klick und Rhythmus deutlich verschieden, beides kurze Töne: der Klick hoch
(E7, 2,6 kHz) und leise, der Rhythmus gut zwei Oktaven tiefer (A4, 440 Hz) und deutlich lauter.
Beim Üben bleibt alles wie gehabt.

**0.54 (Gesamtprüfung):**

- Bass-Erkennung „eingefroren" behoben: Die Bezugslautstärke war der lauteste Ton und klang erst in
  15 Sekunden auf die Hälfte ab; ein lauter erster Ton oder ein Handy, das nach der Stille des
  Einzählens die Mikrofon-Lautstärke herunterregelt, sperrte dann alle folgenden Töne als „leise".
  Jetzt ist sie der Median der letzten zwölf Töne (ältere abgeklungen), halbiert sich ohne Töne in
  4 Sekunden, und nahe einem erwarteten Ton reicht ein Sechzehntel statt ein Fünftel. Die Sperre gegen
  App-Töne ist nahe einem erwarteten Ton milder (dort spielt die App ihren Vorspiel-Ton). Verworfene
  Ansätze sperren keinen echten Ton danach.
- Die gelernte Spielerlautstärke wird jede Runde nachgeführt (geometrisches Mittel) und beim Neu-Messen
  zurückgesetzt. Der gelernte Rest der App-Töne wird nur aus mindestens drei Tönen übernommen.
- Werden mehrere Töne nahe dem Soll hintereinander als zu leise verworfen, erscheint ein Hinweis
  (Handy regelt vermutlich nach). „Letzter Schlag" zeigt nach einem verpassten Ton „nicht gehört".
- Fällt das Mikrofon aus (beendet, stummgeschaltet, Erkennung abgestürzt) oder hält das System die
  Tonausgabe an, endet die Runde mit einer Meldung statt stummer Fehlschläge.
- „Abbrechen" bricht einen laufenden Start ab. Ein Tipp auf den verdeckten Takt zeigt ihn nur für den
  Rest der Runde (statt die Einstellung umzuschalten). Abgebrochene Runden zählen nicht fürs Freischalten.
- Aufnahme zur Fehlersuche: danach „Aufnahme speichern oder teilen" (auf dem Handy über Teilen).
- Fokus bleibt nach Auswahl per Tastatur am Knopf; „Letzter Schlag" wird nicht mehr bei jedem Ton
  vorgelesen. Service Worker wartet höchstens 3 Sekunden aufs Netz. Listen in langen Runden begrenzt.
  Programmfehler im Bild-Takt werden einmal sichtbar gemeldet.

**0.55 (Spielelemente):**

- **Serie:** In einer bewerteten Runde zählen genaue Treffer in Folge hoch („×12"); daneben, verpasst
  oder zu viel setzt auf 0. Bei ×10, ×25, ×50 und ×100 leuchtet die Anzeige kurz auf.
- **Sterne je Teil** (22 Teile, also 66): aus mindestens 8 Tönen des Teils in einer Runde ein Stern ab
  70 % genau, zwei ab 85 %, drei ab 95 % bei mindestens 80 BPM. Sterne bleiben. Sie stehen an den
  Kacheln im Takt, an den Teilen und im Fortschritt.
- **Punkte und Stufen:** 10 je genauem Treffer, je 10 in Folge ein Punkt mehr pro Treffer, 20 je
  fertiger Runde (mindestens 8 Töne, nicht abgebrochen), 20 je richtig erkanntem Teil. Stufe n braucht
  n × 500 Punkte. Die Stufe steht oben auf dem Üben-Bildschirm.
- **Abzeichen:** Erste Runde, 100 %, Serie 25, Serie 50, 80 BPM frei, 100 BPM frei, alle Teile mit
  Stern, zehn Teile mit drei Sternen.
- Regeln in `public/js/game.js` (Tests: `test/game.test.mjs`). Der Spielstand liegt in einem eigenen
  Speicherplatz (`rhythmus-puzzle.game.v1`), weil die ältere Fassung auf derselben Adresse unbekannte
  Felder beim Speichern wegwirft.
- Üben-Bildschirm: Stützklick (ein Knopf schaltet Aus, Viertel, Hi-Hat durch), Vorspielen und Verdecken
  stehen wieder direkt auf dem Bildschirm; in den Optionen bleiben Noten und Messen. Tempo steht links
  neben „Los", „Ganzer Takt / Ein Teil" klein im Takt-Feld. Bei 390×844 passt alles ohne Rollen.

**0.57 (Fälligkeit je Teil, erster Schritt aus der Lernforschung):**

- Je Teil und Modus (Üben mit Bewertung, Erkennen) ein Fach 0 bis 5 mit Abständen von 1, 2, 4, 8 und
  16 Tagen. Gezählt wird nur der erste Versuch an einem Tag, an dem das Teil fällig ist: gelungen ein
  Fach weiter, misslungen eines zurück (beim Üben unter 60 % zwei). Weitere Runden am selben Tag ändern
  das Fach nicht.
- Beim Üben zählt ein Teil als versucht ab 8 Tönen in der Runde und als gelungen ab 90 % sauber;
  abgebrochene Runden und Runden ohne Bewertung zählen nicht.
- „Fällig: n" im Takt-Feld legt das nächste fällige Teil allein in den Takt; nach der Runde steht im
  Ergebnis, ob es sitzt und wann es wiederkommt, dazu „Nächstes fälliges Teil". Ist nichts fällig, steht
  dort „Nichts fällig".
- „Zufall" und die Aufgaben beim Erkennen ziehen fällige und zuletzt fehlerhafte Teile dreimal so oft
  und nie dasselbe Teil zweimal hintereinander.
- Fortschritt: je Teil Fach, „zuletzt gelungen vor n Tagen" und wann es wieder fällig ist.
- Regeln und alle Startwerte in `public/js/learn.js` (Tests: `test/learn.test.mjs`), eigener
  Speicherplatz `rhythmus-puzzle.learn.v1`.
- Beim Bauen zeigt der Takt keine Befunde der letzten Runde mehr (nur in der Runde und im Ergebnis).

Die Abschnitte darunter beschreiben die Funktionen; Orte und Namen von Knöpfen können in der neuen Bedienung
anders sein.

- **Üben, Takt bauen:** Schlag antippen, Teil oder Pause wählen, abspielen. Tempo 30–160 BPM (seit 0.43,
  vorher 40–200), Zufallstakt.
- **Tempo Schritt für Schritt (seit 0.46):** Anfangs ist das Tempo bis 60 BPM frei. Drei bewertete Runden mit
  mindestens 90 % (ab 8 Soll-Schlägen) bei höchstens 10 BPM unter der Grenze schalten 20 BPM mehr frei: 80, 100
  … bis 160. Unter dem Regler steht, was noch fehlt; der gesperrte Teil des Reglers ist gestrichelt, eine
  Runde, die zählt, steht im Ergebnis („Diese Runde zählt", „Neu frei"). Wer vorher schon schneller geübt
  hat, behält sein Tempo (Grenze auf die nächste Stufe aufgerundet). Die Grenze gilt auch beim Erkennen,
  das dasselbe Tempo nutzt. Der Tempo-Regler reagiert mit dem Finger nur auf Wischen zur Seite: Wer über ihn
  hinweg scrollt oder ihn antippt, verstellt nichts; gezogen wird vom bisherigen Wert aus.
- **Noten (seit 0.43):** Der Knopf „Noten" bei „Dein Takt" zeigt den Takt zusätzlich in Notenschrift: eine
  Linie, 4/4, Wiederholungszeichen. Seit 0.45 ist jede Stelle eines Teils ein eigener Wert wie auf den
  Puzzleteilen: bei vier Stellen jede 1 eine Sechzehntel, jede 0 eine Sechzehntelpause; bei Triolen jede 1
  eine Triolenachtel, jede 0 eine Achtelpause. Punktierte Noten gibt es deshalb nicht. Zwei Sechzehntelpausen
  auf derselben Hälfte des Schlags stehen als Achtelpause, ein ganzer Schlag als Viertelpause. Ab zwei Noten
  hängen alle Noten eines Schlags an einem Balken, auch über Pausen; einzelne Sechzehntel bekommen einen
  Stummel des zweiten Balkens. Triolen immer mit 3, mit Klammer, wenn der Balken nicht durchgeht. Beim
  Abspielen wird der laufende Schlag blau, bei „Takt verdecken" blenden die Noten mit aus. Beim Erkennen
  erscheinen die Noten erst nach dem Auflösen, so wie vorgespielt (ein Teil also im Wechsel mit Pausen).
  Gezeichnet mit der Notenschrift Bravura (nur die nötigen Zeichen, 5 KB).
- **Eingangsanzeige (Mikrofon, seit 0.33):** In einer Runde mit Mikrofon zeigt das Feld unten einen Takt von
  links nach rechts: blaue Streifen sind die Soll-Schläge (so breit wie die Toleranz), darunter der Pegel des
  Mikrofons, darüber die erkannten Anschläge (blau genau, orange daneben, orange Ring zu viel, grauer Ring
  gehört, aber nicht gewertet). Ein Strich läuft mit; rechts davon steht blass der vorige Durchgang. Die
  Zeiten sind um den gemessenen Versatz verschoben, ein genauer Schlag steht also mitten im Streifen. Bei
  verdecktem Takt blenden auch die Streifen aus.
- **Üben, ein Teil:** Ein Teil wählen; es wechselt sich mit einem Schlag Pause ab (Teil, Pause, Teil, Pause).
- **Stützklick:** Aus, Viertel (Klick auf jede Zählzeit) oder Hi-Hat. Bei Hi-Hat spielt eine Snare die 1 und
  eine Hi-Hat die Unterteilung jedes Schlags, betont auf der Zählzeit: Sechzehntel bei Sechzehntel-Teilen,
  Triolen bei Triolen-Teilen. Eine Pause übernimmt die Unterteilung des Teils danach
  (seit 0.42; vorher des Teils davor), eine Pause auf der 4 also die der 1 im nächsten Durchgang.
- **Bewerten** ist eine Option beim Üben: Aus, Tippen oder Mikrofon. Ist sie an, zählt die App einen Takt ein
  und bewertet dann jeden Schlag, solange die Schleife läuft.
  Die Anzeige unter dem Takt zeigt sofort beim Spielen, wie der Schlag lag: ein Punkt links der Mitte heißt zu früh,
  rechts zu spät, im hellen Feld genau. Im Takt steht unter jedem Schlag das Ergebnis vom letzten Durchgang
  in Worten („genau", „93 ms früh", „1 fehlt"). Blau heißt genau, Orange daneben; der weiße Rahmen markiert
  den gerade laufenden Schlag. Darunter stehen Trefferquote und Schnitt seit dem Start.
  Jeder gespielte Schlag gehört zum nächstgelegenen Soll-Schlag. Ein Schlag zu viel (auch in einer Pause)
  zählt wie ein nicht gespielter. Am Rechner zählt auch die Leertaste als Schlag.
- **Während einer bewerteten Runde** zeigt der Bildschirm nur, was beim Spielen zählt, und passt ohne Rollen
  auf ein Handy: oben der Takt mit dem Befund je Schlag, darunter der letzte Schlag mit Zwischenstand, dann
  das Tippfeld über die ganze freie Höhe, unten Stopp und Tempo. Nach dem Stopp steht das Ergebnis direkt
  unter dem Takt.
- **Einstellungen:** Oben führt „Zurück" in den Bereich, aus dem man gekommen ist.
- **Einstellungen, Kalibrierung:** Vor dem ersten Bewerten nötig. Die App misst, wie stark das Gerät Ton
  und Eingabe verzögert, und zieht das beim Bewerten ab, getrennt für Tippen und Mikrofon. Gemessen wird
  über Lautsprecher und Mikrofon, ohne zu spielen; das Spielgefühl (on top, laid back) steckt deshalb nicht
  im Versatz. Bis 0.24 gab es zusätzlich „Mitspielen" (acht Takte auf den Klick); das ist seit 0.25 entfallen,
  weil es das Spielgefühl in den Versatz mischte (ein Profi kam je nach Spielweise auf −7 oder +24 ms). Alte,
  mitgespielte Werte bleiben gültig, stehen aber mit dem Hinweis „neu messen" da.
  Neben dem Versatz steht, auf wie viele Millisekunden genau er gemessen ist (95 %). Die App merkt sich dabei
  den Tonweg (Abtastrate, vom Browser gemeldete Tonverzögerung, Mikrofon, beim Tippen auch, ob die Zeit vom
  Zeitstempel des Browsers kommt). Ändert er sich deutlich (Kopfhörer, Bluetooth), weist sie darauf hin,
  auch mitten in einer Runde.
  - **Messen** (seit 0.32 ein einziger Knopf für Tippen und Mikrofon), in zwei Teilen mit einem einzigen
    Start des Mikrofons:
    1. **Messtöne:** Die App spielt zwölf kurze Gleittöne (500 Hz bis 8 kHz, 40 ms) in unregelmäßigen
       Abständen und sucht sie in der Aufnahme des Mikrofons per Kreuzkorrelation. Nach dem ersten Ton folgt
       gut eine Sekunde Stille; daran wird die Verzögerung grob bestimmt, bis zu einer Sekunde (Bluetooth),
       danach jeder Ton nur nahe dieser Verzögerung gesucht. Es zählt die erste deutliche Spitze (der direkte
       Schall, nicht ein lauteres Echo von der Wand). Zu jedem Ton steht, wie deutlich er herausragte (dB,
       verlässlich ab 15 dB); mindestens 8 der 12 müssen verlässlich sein, Ausreißer fallen heraus, und der
       Rest darf höchstens ±3 ms streuen. Das ergibt den Mikrofon-Versatz und wird sofort gespeichert, auch
       wenn das Tippen danach nicht klappt. Genau heißt danach: Der Ton kommt am Mikrofon gleichzeitig mit dem
       Klick an. Die Erkennung legt Bass- und Klatschtöne auf ihren tatsächlichen Einsatz (im Labor im Mittel
       0 bzw. 0,2 ms daneben), deshalb gilt der Wert für beide Hörweisen und bleibt beim Wechsel erhalten.
    2. **Tippen:** Man klopft 16-mal auf das Feld, ohne Klick. Jeder Tipp ist zugleich ein Geräusch: Das
       Mikrofon hört es um seine Eingangsverzögerung später, der Bildschirm meldet ihn um seine Verzögerung
       später. Der Abstand beider Meldungen (Median, Ausreißer fallen heraus, höchstens ±10 ms Streuung) plus
       die eben gemessene Verzögerung von Lautsprecher und Mikrofon ist genau der Versatz, den Tippen braucht:
       Verzögerung des Bildschirms plus die des Lautsprechers. Mit der Tastatur geht es genauso.
    Geht nur über Lautsprecher und in stiller Umgebung. Auf manchen Geräten springt die Verzögerung des
    Mikrofons von Start zu Start um einige zehn Millisekunden (auf einem Android-Handy gemessen: 146, 125
    und 116 ms, mit dem kleinsten Puffer). Mit 0,03 s lag sie dort innerhalb einer Messung auf 0,01 ms gleich; ob sie auch
    von Start zu Start stabil bleibt, ist noch nicht geprüft. Eine Selbstmessung
    beim Einzählen jeder Runde (0.25 bis 0.31) ist wieder entfallen, weil die Messtöne beim Üben störten.
  - **Von Hand nachstellen:** in Schritten von 5 ms, für Tippen und Mikrofon getrennt; „auf 0" nimmt
    alles Nachgestellte und einen persönlichen Nullpunkt zurück. Kleinerer Versatz heißt: Dieselben
    Schläge gelten als später.
  - Seit 0.22 gilt eine in der Hörweise „Bass" gespielte Kalibrierung aus 0.20 oder älter nicht mehr.
- **Auswertung einer Runde (kompakt seit 0.50):** Prozent groß, daneben die Treffer, dann die **Tendenz**
  (Median der Abweichungen: wo man im Mittel liegt, „22 ms vor dem Klick") und die **Streuung** (robuste
  Standardabweichung, ±ms: wie stark man darum streut). Wer gleichmäßig 20 ms hinter dem Klick spielt, hat ein
  Gefühl, keinen Wackler. Unterscheidet sich die Tendenz je Lage im Schlag um 8 ms oder mehr, steht auch das
  da (z. B. „Und −37 ms, Sechzehntel −27 ms"). Das Angebot, die Tendenz als persönlichen Nullpunkt zu
  übernehmen, gibt es seit 0.50 nicht mehr; nachstellen geht weiter von Hand in den Einstellungen.
  Hört das Mikrofon in der Hörweise „Klatschen" den Klick der App mit (über Lautsprecher), erkennt die App das
  an seiner maschinellen Gleichmäßigkeit (bei mindestens 40 % der Klicks ein Ereignis auf ±1,5 ms im selben
  Abstand) und weist darauf hin; sauber werten kann sie die Runde dann nicht.
- **„Mikrofon hört auf" (Einstellungen, seit 0.34 auch beim Üben unter „Hört auf", wenn mit Mikrofon
  bewertet wird):** Bass oder Klatschen. Gemessen wird für beide gleich.
  - **Bass:** Die App wertet nur tiefe Töne aus (seit 0.47 etwa 40 bis 1300 Hz, vorher ab 90 Hz) und spielt Klick, Hi-Hat, Snare und
    den vorgespielten Takt hoch (über 2 kHz). So darf der Ton über Lautsprecher laufen, ohne dass die App
    sich selbst bewertet. Ein kleiner Rest dieser hohen Töne kommt über den Handylautsprecher trotzdem in
    den Tiefen an (Klirren). Seit 0.34 lernt die Erkennung beim Einzählen, wo nur die App spielt, wie groß
    dieser Rest im Verhältnis zu den Höhen ist (seit 0.47 das untere Viertel der Töne im Einzählen, höchstens 0,25;
    gespeichert für die nächste Runde). Spielt die App gerade, zählt ein Anschlag nur, wenn er mindestens dreimal so viel
    ist wie dieser Rest. Vorher hat die App ihre eigenen Töne als Treffer gewertet, sobald man eine Weile
    nicht spielte. Die Diagnose zeigt den gelernten Rest unter „Sperre gegen App-Töne".
    **Erwartete Töne (seit 0.47):** Die App teilt der Erkennung mit, wann laut Takt ein Ton kommen soll
    (um den gemessenen Versatz verschoben). Wird derselbe Ton noch einmal angeschlagen, während er klingt
    (etwa 1100: zweimal dieselbe Saite), kommt im Frequenzbild nur ein Drittel bis die Hälfte des sonst
    nötigen Neuen dazu; an einer Aufnahme mit Bass über Verstärker gingen so alle zweiten Töne verloren.
    Von 60 ms vor bis 120 ms nach einem erwarteten Ton reicht deshalb weniger (Zuwachs 3 in 2 Abschnitten
    statt 5 in 4), und die Echo-Sperre nach dem vorigen Ton gilt dort nicht; jeder erwartete Ton wird
    höchstens einmal verbraucht. Außerhalb dieser Fenster bleibt alles streng, ein nur klingender Ton
    zählt nicht doppelt (Test).
    **Fuß und Klopfen (seit 0.48):** Ein kurzer dumpfer Schlag ohne Ton (Fuß, der mitklopft) zählt nicht.
    Erkannt daran, dass 60–90 ms nach dem Anschlag weniger als ein Fünftel der Energie der ersten 40 ms
    übrig ist (Fußschläge in einer Aufnahme: 10–12 dB leiser, Basstöne höchstens 3 dB), oder dass ein
    Schlag in einen klingenden Ton hinein mindestens achtmal so laut ist wie dieser und danach kaum
    etwas Neues weiterklingt (ein Wiederanschlag derselben Saite bringt nur das Zwei- bis Fünffache).
    Die Diagnose meldet solche Schläge als „kurzer Schlag ohne Ton, etwa der Fuß".
    **Seit 0.49:** Die Sperre gegen Nachklang (ein schwacher Ansatz kurz nach einem Ton) richtet sich nach
    dem Tempo: höchstens 60 % einer Sechzehntel, zwischen 50 und 140 ms. So verwerfen schnelle Sechzehntel
    keine echten Töne mehr. Was als Nachklang verworfen wird, steht jetzt in der Diagnose („als Nachklang
    verworfen"). War das Mikrofon in einer Runde übersteuert oder hörte es kaum etwas, sagt das Ergebnis
    es und rät zum Abstand (30 bis 60 cm vom Verstärker, Verstärker auf Sprechlautstärke). Die Browser-
    Einstellung `voiceIsolation` ist ausdrücklich aus. Die Testaufnahme läuft 30 statt 10 Sekunden. Sie erkennt einen Anschlag daran, dass im tiefen Bereich neue Töne dazukommen,
    und zwar in mehreren Teilen des Frequenzbands zugleich. Wie laut ein Anschlag sein muss, richtet sich
    nach dem Spieler: Beim Kalibrieren merkt sich die App die Lautstärke der Töne; was später weniger als
    ein Fünftel davon erreicht (Griffgeräusche, Abdämpfen), zählt nicht. Beim Kalibrieren selbst kennt sie
    diese Lautstärke noch nicht und sortiert deshalb am Ende aus, was nicht mindestens ein Viertel so laut
    war wie die lauten Töne; außerdem muss ein Ton dort mindestens 1 % so laut sein wie die Töne, die die
    App gerade spielt, denn ein Rest davon kommt über Lautsprecher und Mikrofon auch in den Tiefen an.
    Als Lautstärke eines Anschlags gilt, um wie viel ein Frequenzanteil gegenüber dem leisesten Stand
    kurz davor wächst. So zählt ein leises Geräusch nicht deshalb als laut, weil gerade noch ein Ton
    klingt, und ein neu angeschlagener Ton auf derselben Saite (die kurz davor einbricht) so laut, wie er klingt. Was schon kurz
    nach dem Einsetzen klar zu leise ist (etwa ein Rest der Hi-Hat), wird sofort verworfen und sperrt
    einen Ton, der gleich danach gespielt wird, nicht aus.
    Der feste Mindestpegel liegt bewusst niedrig, weil Browser und Mikrofone sehr unterschiedlich laut
    aufnehmen. Das Geräusch beim
    Abdämpfen einer klingenden Saite sortiert die App zusätzlich daran aus, dass danach kein Ton klingt.
    Die genaue Zeit bestimmt sie an der Energie unter 900 Hz: über eine ganze Schwingung des tiefen E
    gemittelt, damit das Pulsieren eines noch klingenden Tons nicht wie ein Anschlag aussieht, und an
    einem klaren Sprung aus der Stille, wenn die Saite vorher abgedämpft war. Klingt beim Saitenwechsel die
    alte Saite weiter, sucht die App deren Schwingungsdauer und zählt nur, was nicht in diesem Takt
    weiterschwingt; so hält sie das Pulsieren der alten Saite nicht für den neuen Ton. Alles steht gut 0,15 s
    nach dem Anschlag fest. Bis dahin zeigt die Anzeige als Ring, ungefähr wo der Schlag lag; kommt der Ton
    aus der Stille, liegt schon der Ring auf der genauen Zeit.
    Die Erkennung rechnet bei jeder Abtastrate (44,1 bis 192 kHz) mit denselben Zeitspannen; über
    48 kHz rechnet sie das Signal vorher herunter, damit 96 und 192 kHz das Gerät nicht mehr belasten.
  - **Mikrofon-Empfindlichkeit** (Hörweise Bass): „hoch" wertet auch sehr leise gezupfte Töne, löst aber
    eher einmal mitten in einem klingenden Ton aus; „niedrig" verlangt deutliche Anschläge.
  - Kommen beim Kalibrieren zu wenige Schläge an, nennt die App den Grund: wie viele Ansätze sie gehört,
    aber als zu leise, zu undeutlich oder als Abdämpfen verworfen hat, mit Pegel und nötigem Pegel, und
    was der Browser am Mikrofon eingestellt hat (Echo-Unterdrückung, Rauschminderung, Pegelautomatik).
  - **Klatschen:** Für Klatschen und helle Schläge. Hier hört das Mikrofon alles mit, also beim Üben nur mit
    Kopfhörern (mit Kabel). Gemessen wird vorher über den Lautsprecher. Bluetooth-Kopfhörer passen nicht dazu.
  Ein Wechsel der Hörweise behält eine gemessene Verzögerung, nimmt aber den persönlichen Nullpunkt zurück.
- **Testaufnahme:** Ist „Bewerten: Mikrofon" gewählt und der Takt läuft, nimmt der Link unter dem Ergebnis
  zehn Sekunden vom Mikrofon auf und speichert sie als Datei auf dem Gerät. Die App schickt nichts weg.
  Mit so einer Aufnahme lässt sich die Erkennung an echtem Klang nachstellen.
- **Einstellungen, Diagnose:** Zeigt für die letzte bewertete Runde jeden Soll-Schlag mit Abweichung und jeden
  überzähligen Schlag, dazu die Audio-Angaben des Browsers. Lässt sich kopieren. In der Hörweise „Bass" steht
  bei jedem verpassten Schlag, ob das Mikrofon dort nichts gehört hat, etwas zu Leises oder zu Schwaches
  gehört hat oder den Schlag als Abdämpfen verworfen hat. Darunter steht das Protokoll der letzten
  Kalibrierung mit Mikrofon: jedes gehörte Ereignis mit Lage zum Klick, Pegel und was daraus wurde.
- **Erkennen:** Der umgekehrte Weg. Die App spielt Teile vor, du tippst an, welche es waren. Nach einem Takt
  Einzählen läuft die Aufgabe einmal mit Viertel-Klick; sie lässt sich beliebig oft wiederholen.
  - **Teile:** „Zufall" zieht aus allen Teilen, „Auswahl" nur aus den selbst gewählten (mindestens
    zwei); zum Antippen stehen dann auch nur diese bereit. „Alle einmal" (seit 0.35) ist ein Durchgang:
    Jedes Teil kommt genau einmal dran, in zufälliger Reihenfolge, je Aufgabe so viele wie unter „Anzahl"
    (bei 4 Teilen hat die letzte Aufgabe nur 1). Oben rechts steht der Stand (8 von 21, davon richtig).
  - **100 und 1000 (seit 0.36):** Die Triole 100 klingt genau wie das Teil 1000, ein Schlag auf der Eins.
    Beim Erkennen wird deshalb nur nach 1000 gefragt („Zufall" und „Alle einmal" haben 21 Teile, 100 steht
    nicht zum Antippen bereit); sind in der eigenen Auswahl beide gewählt, gilt dasselbe. Der Durchgang bleibt gespeichert, auch beim Wechsel zu „Zufall" oder nach dem Schließen der
    App. Am Ende wird er im Fortschritt eingetragen; „Neuer Durchgang" mischt neu.
  - **Anzahl:** 1 Teil (klingt als Teil, Pause, Teil, Pause), 2 Teile (zweimal hintereinander) oder
    4 Teile (ein ganzer Takt).
  - „Auflösen" zeigt die Lösung und zählt als falsch. Das Tempo ist dasselbe wie beim Üben.
  - **Falsch erkannt:** Unter den Teilen steht eine Liste dessen, was verwechselt oder nicht erkannt wurde
    (richtiges Teil, eigene Antwort, wie oft). „Üben" wechselt in den Bereich Üben und spielt sofort
    richtige Lösung, Pause, eigene Antwort, Pause; von dort führt „Zurück zu Erkennen" wieder her.
    Derselbe Knopf erscheint direkt nach einer falschen Antwort. Die Liste merkt sich bis zu 40 Einträge.
- **Farben:** Sechzehntel-Teile sind blau, Triolen grün, die Pause grau.
- **Fortschritt (neu gestaltet in 0.40):**
  - Oben wählt man „Spielen" (bewertete Schläge beim Üben) oder „Erkennen" (Antworten beim Erkennen).
  - Darunter die Tafel: alle Teile als Kacheln auf der dunklen Fläche, die Sechzehntel als 4×4 (Zeile =
    erste Hälfte, Spalte = zweite Hälfte, oben links wäre die Pause), darunter die sieben Triolen. Eine
    Kachel füllt sich von unten so weit, wie das Teil richtig war, mit Prozentzahl; blass gefüllt heißt
    noch wenig gezählt (unter 8 Schlägen bzw. 3 Antworten), leer heißt noch nichts. Die Triole 100 zeigt
    beim Erkennen „= 1000".
  - Antippen einer Kachel zeigt das Teil genauer: Trefferquote, mittlere Abweichung, sauber bis welches
    Tempo, wie oft erkannt und wofür es gehalten wurde. Knöpfe: „Im Takt üben" und „Mit … vergleichen"
    (richtiges und häufigstes falsches Teil abwechselnd mit Pausen).
  - „Am wackeligsten": bis zu vier Teile unter 80 %, mit Knopf „Diese in den Takt legen" (Spielen; läuft
    sofort los) bzw. „Diese beim Erkennen üben" (setzt sie als eigene Auswahl).
  - „Durchgänge beim Erkennen": Säulen der letzten zehn Durchgänge (richtig von 21, neuester rechts),
    antippen zeigt Datum und die falschen Teile; ein angefangener Durchgang mit „Weiter".
  - „Fortschritt löschen" löscht alles davon. Gespeichert wird nur auf dem Gerät.

## Harmonielehre

Der fünfte Reiter „Harmonie" führt auf eine eigene Seite unter `harmonie/`. Sie fragt Harmonielehre für
Bass und Gitarre ab: Intervalle, Drei- und Vierklänge, Tonleitern und Modi, Tonarten und Stufenakkorde (Vorzeichen,
Paralleltonart, Stufenvierklänge und Kadenzen, jede als eine Aufgabe mit wechselnder Tonart: II–V–I, I–IV–V–I mit den Hauptdreiklängen,
der Turnaround I–VI–II–V, die Kadenz aller Stufen in Quarten, die Moll-Kadenz II–V–I und die klassische Kadenz
I–IV–V–I in Moll; dazu die Stufenvierklänge von Harmonisch Moll). Akkordsymbole stehen mit
hochgestellten Zusätzen. Dazu kommen die Akkordfolgen VI–II–V–I, III–VI–II–V–I und II–V–I–IV,
Schlüsse (authentisch, plagal, Halb-, Ganz- und Trugschluss), Funktionsbereiche und Parallelen, Akkordsynonyme,
verkürzte Vierklänge, Umkehrungen, Dreiklänge mit Basston, Optionen (9, 11, 13) und halbtonverwandte Skalenpaare. Der Inhalt ist allgemeine Harmonielehre.

- **Karteikarten:** erst selbst antworten, dann aufdecken und „Gewusst" oder „Nicht gewusst" wählen. Die
  Grundtöne wechseln bei jeder Abfrage.
- **Notenlesen** (eigene Rubrik): einzelne Noten im Schlüssel des gewählten Instruments benennen und auf dem
  Griffbrett greifen (Bass: Bassschlüssel, Gitarre: Violinschlüssel, beide klingen eine Oktave tiefer als notiert),
  dazu Noten mit ♯ und ♭, Vorzeichen am Zeilenanfang sowie Notenwerte und Pausen (ganze bis Sechzehntel, punktierte
  Werte) mit Namen und Dauer. Schlüssel, Noten, Pausen und Vorzeichen stammen aus Bravura
  (fonts/harmonie-noten.woff2, 17 Zeichen, umbenannt gemäß SIL OFL). Mit Gitarre klingen die Gehör-Aufgaben eine
  Oktave höher.
- **Griffbrett:** wahlweise viersaitiger Bass (E A D G) oder Gitarre (E A D G B E), 12 Bünde; die Auswahl steht
  auf dem Startbildschirm, der Lernstand ist für beide derselbe. Getippt werden Intervalle, Akkordtöne, Skalen oder
  die Grundtöne von II–V–I. Jeder Tipp klingt; als gekonnt zählt nur ein Durchgang ohne Fehlgriff.
- **Gehör:** Intervalle, Akkorde, Tonleitern und Stufen erkennen. Nach einem Fehler lassen sich die eigene
  Antwort und die richtige direkt nacheinander anhören; was oft verwechselt wird, steht im Fortschritt.
- **Wiederholungsplan:** Jede Aufgabe liegt in einem Fach. Gelingt sie an einem fälligen Tag, kommt sie nach
  1, 2, 4, 8 und 16 Tagen wieder. Ein Fehler führt zwei Fächer zurück; die Aufgabe kommt in derselben Runde
  noch einmal und am nächsten Tag wieder. Was beim allerersten Versuch sitzt, beginnt in Fach 2. Eine Runde
  hat zehn Aufgaben: zuerst Fälliges, dann Neues, gemischt aus allen gewählten Themen.
- **Was noch nicht sitzt, wird dosiert:** Aufgaben in Fach 0 oder 1 kommen höchstens zu dritt in eine Runde,
  und höchstens sechs sind gleichzeitig in Arbeit, immer dieselben, bis sie Fach 2 erreichen; die übrigen
  warten in der Reihenfolge, in der sie offen wurden. Sind von den sechs heute weniger als drei fällig,
  rücken Wartende für diese Runde nach. Der Rest der Runde ist Wiederholung und Neues; gibt es nichts Neues mehr, wird mit Bekanntem
  aufgefüllt. Warten schon zwölf oder mehr Aufgaben, kommen nur noch zwei neue je Runde dazu. Eine
  misslungene Aufgabe kommt in derselben Runde genau einmal wieder.
- Jede Aufgabe sagt, was genau verlangt ist: welche Akkordart, wie viele Töne, ob Lage und Reihenfolge
  zählen. Auf dem Griffbrett zählt bei Intervallen die genaue Tonhöhe, bei Akkorden und Tonleitern jeder Ton
  einmal in beliebiger Lage; der markierte Grundton muss nicht noch einmal getippt werden. Wer den Grundton
  in einer anderen Lage antippt, sieht ihn markiert, es zählt weder als Treffer noch als Fehlgriff. Nach
  jeder Griffbrett-Aufgabe bleibt jede richtige Stelle im Bild: beim Intervall jede Stelle mit genau diesem
  Ton, sonst die Töne in allen Lagen.
- Notennamen sind international: B und B♭. Ein H wird nie geschrieben. Bei der Tonart auf B steht
  „(Grundton B, nicht B♭)" dabei, weil „B-Dur" im Deutschen sonst als B♭-Dur gelesen wird.
- Akkorde folgen der üblichen Ordnung: vier Basis-Dreiklänge (dazu sus4) und sieben Haupt-Vierklänge
  (maj7/♯5, maj7, 7, m(maj7), m7, m7/♭5, °7), dazu 6 und m6.
- Enharmonische Verwechslung: Trägt die Lösung einer Karte ein Vorzeichen, nennt sie den gleich klingenden Ton
  und sagt, warum er hier nicht die Antwort ist (zu D♭: „C♯ klingt gleich, wäre aber eine übermäßige Prime").
  Bei Akkord- und Tonleitertönen, II–V–I und Stufenakkorden steht die Regel mit einem Beispiel dabei.
- Stufenformeln schreiben die Septimen wie im Akkordsymbol: 7 ist die kleine, maj7 die große, °7 die
  verminderte Septime (Ionisch: 1 2 3 4 5 6 maj7, Mixolydisch: 1 2 3 4 5 6 7).
- Themen, Abfragearten und Notennamen stehen auf dem Startbildschirm. Der Stand liegt in
  einem eigenen Speicherplatz (`rhythmus-puzzle.harmonie.v1`), getrennt vom Rhythmus-Teil, und lässt sich
  im Fortschritt als Datei sichern und laden.

Die Seite teilt sich mit der App Schrift, Farben und die Leiste unten (`css/app.css`); eigene Klassen
beginnen mit `h-`. Der Service Worker hält sie mit bereit, sie läuft also auch ohne Netz.

## Bekannte Grenzen

- iPhone und iPad sind nicht getestet. Die App meldet ihren Ton dort als Wiedergabe an, damit ihn der
  Stummschalter nicht abschaltet (ab iOS 17); auf älteren Geräten muss der Stummschalter aus sein.
  Mit Mikrofon kann iOS den Ton leiser oder über den Hörer ausgeben.
- Hörweise „Klatschen" nur mit Kopfhörern nutzen, sonst erkennt die App Klick, Hi-Hat und Ton aus dem Lautsprecher
  als Anschläge. Erkennt die App schon im Einzählen Anschläge, weist sie darauf hin.
- Bluetooth-Kopfhörer verzögern stark. Kabel oder Lautsprecher verwenden.
- Die Hörweise „Bass" ist an Aufnahmen eines echten E-Basses ausgemessen und geprüft (`test/onset.test.mjs`),
  die direkt vom Instrument stammen, dazu an einer einzelnen Testaufnahme aus der App (Bass im Raum,
  App-Töne aus dem Lautsprecher). Ein anderes Instrument, ein anderer Raum oder ein anderes Mikrofon
  können anders ausfallen.
- Sehr leise nachgezupfte Töne auf einer noch klingenden Saite liegen an der Grenze dessen, was die
  Empfindlichkeit „mittel" wertet. Fehlen solche Töne, hilft „hoch".
- In Firefox kamen beim Kalibrieren mit Mikrofon in Version 0.15 kaum Schläge an. Seit 0.16 liegt der
  Mindestpegel deutlich niedriger; ob das die Ursache war, ist nicht geprüft. Die Meldung nach einer
  misslungenen Kalibrierung zeigt, woran es lag.
- Spielt beim Kalibrieren niemand, kann die App leise Geräusche im Raum nicht von leisen Tönen
  unterscheiden: Sie kennt die Lautstärke des Instruments dann noch nicht. Solche Geräusche zählt sie
  mit; für eine gültige Kalibrierung müssten sie aber zehnmal im Takt liegen.
- Das Abdämpfen wird nicht immer aussortiert: Ist der Ton schon fast verklungen, wirkt das Geräusch wie ein
  leiser neuer Anschlag. Umgekehrt kann ein sehr leiser Ton direkt nach einem lauten als Abdämpfen gelten.
- Die genaue Zeit eines Anschlags trifft die Erkennung meist auf wenige Millisekunden. In Folgen echter
  Basstöne (abgedämpft, im Moment des Anschlags gestoppt, auf zwei Saiten abwechselnd, direkt vom
  Instrument und über ein nachgestelltes Handymikrofon) lagen in 0.22 knapp 4 % der Töne mehr als 5 ms
  daneben (0.21: rund 10 %, bis 0.20: 17 bis 20 %), unter 1 % mehr als 20 ms. Am schwersten ist der
  Wechsel zwischen A und E, wenn die alte Saite ungedämpft weiterklingt: dort noch 8 bis 17 % mehr als
  5 ms daneben. Das beste Mittel ist Abdämpfen.
  Geprüft ist das an künstlich gemischten Folgen; eine echte Aufnahme dieses Falls fehlt noch.
- Tiefe Geräusche im Raum (Schritte, Stimme, Musik) zählen als Anschläge, wenn sie ähnlich laut sind wie
  das Instrument. Sehr laute App-Töne neben einem leisen Bass stören.
- Das Messen ohne Spielen ist nur mit Tondateien als Mikrofon und an nachgebauten Aufnahmen geprüft
  (Verfärbung, Echos, Rauschen, 44,1 bis 192 kHz), nicht mit echtem Lautsprecher und Mikrofon. Lässt der
  Browser die Echo-Unterdrückung an, nimmt er den Messton womöglich weg; die Meldung nach der Messung
  zeigt die Einstellung.
- Das Mikrofon wird bei jedem Start einer Runde neu geöffnet und danach wieder geschlossen. In Chromium-Browsern
  kann die Verzögerung dabei von Start zu Start um einige Millisekunden schwanken. Wie stark, zeigt mehrmaliges
  „Messen ohne Spielen". Dauerhaft offen bleibt das Mikrofon bewusst nicht.
- Ton: Die App fordert seit 0.30 einen Puffer von 0,03 s an (`latencyHint: 0.03`). Gemessen auf einem
  Android-Handy mit Chrome 156:

  | Puffer | Tonverzögerung (Browser) | Lautsprecher → Mikrofon | Aussetzer |
  |---|---|---|---|
  | 'interactive' (bis 0.24) | 20 ms | 116–146 ms, schwankend | ja |
  | 'balanced' (0.25) | 40 ms | 117 → 130 ms, sprang | ja |
  | 'playback' (0.26–0.29) | 240 ms | 334 ms | keine |
  | 0,03 s (seit 0.30) | 49 ms | 162 ms | keine in 184 s |

  'playback' schickt den Ton in Chrome auf Android über den Energiespar-Weg von Android; eine Zahl bleibt
  auf dem schnellen Weg. Der Puffer lässt sich über die Adresse ändern, etwa `?puffer=0.05` oder
  `?puffer=playback`; die Wahl bleibt gespeichert, auch für die installierte App, und `?puffer=standard`
  nimmt sie zurück. Die Diagnose zeigt den Puffer und, wo der Browser sie zählt (`AudioContext.playbackStats`,
  Chrome ab 146), die Aussetzer insgesamt und in der letzten Runde. Nach einem Wechsel des Puffers neu
  messen: Seit 0.31 merkt sich jede Messung die Puffer-Einstellung. Weicht sie ab, steht neben dem Versatz
  „gemessen mit Puffer …, jetzt …: neu messen", und beim Start einer Runde weist die App darauf hin. Bei
  älteren Messungen ohne diese Angabe warnt sie nur, wenn sich die gemeldete Tonverzögerung um mehr als 25 ms
  oder der Puffer um mehr als 10 ms ändert.
- Klänge: Seit 0.29 werden Klick, Hi-Hat, Snare und Vorspiel-Ton beim Start einmal in einem
  `OfflineAudioContext` fertig berechnet (Hi-Hat und Snare in vier Fassungen) und je Note als ein einziger
  Knoten abgespielt. Vorher entstanden je Note zwei bis vier neue Knoten, eine Last für den Audio-Thread und
  die Speicherbereinigung. Zeitlich ändert sich nichts: Jeder Klang beginnt im Puffer 5 ms nach dessen Anfang
  und wird 5 ms früher gestartet.
- Getestet ist die App automatisch nur in Chrome. In Firefox und auf echten Handys ist sie nicht geprüft.
- Auf Android läuft der Ton im Browser über Web Audio. Das native Audio-Modul (Oboe)
  für noch geringere Latenz gehört zur späteren Android-Hülle.

## Gestaltung

Die App soll sich aus Spielabstand lesen lassen, mit dem Instrument in der Hand. Deshalb:

- Schrift Atkinson Hyperlegible: 0 und 1 sind auch klein und aus der Entfernung nicht zu verwechseln.
  Die Schriftdateien liegen in der App selbst, es wird nichts von fremden Servern geladen.
- Zwei dunkle Flächen heben das Wichtigste ab: der Takt (beim Erkennen die Aufgabe) und die Leiste unten.
  Alles andere ist ruhig und hell. Auf den dunklen Flächen ist das Gewählte ein helles Feld: der aktive
  Bereich in der Leiste, der gewählte Schlag im Takt.
- Farben haben je eine Bedeutung: Blau für Sechzehntel, Grün für Triolen, Orange für „daneben",
  Dunkelblau für „gewählt".

## Aufbau

    install.sh                  Installation auf Apache
    public/                     alles, was der Webserver ausliefert
      index.html, css/app.css
      js/pieces.js              Katalog der 22 Teile
      js/audio.js               Klick und Töne, auf der Audio-Uhr vorausgeplant
      js/judge.js               Bewertung: ordnet gespielte Schläge den Soll-Schlägen zu
      js/mic.js                 Mikrofon-Eingang
      js/sensitivity.js         Stufen der Mikrofon-Empfindlichkeit
      js/calib.js               Auswertung der Kalibrierung (ohne Oberfläche, getestet)
      js/loopback.js            Messen ohne Spielen: Gleitton und Kreuzkorrelation (ohne Oberfläche, getestet)
      js/onset-worklet.js       Anschlag-Erkennung im Audio-Thread, Hörweisen „Bass" und „Klatschen"
      js/store.js               Speichern im Browser (localStorage)
      js/app.js                 Oberfläche und Ablauf
      js/boot.js                Fehlermeldung, Notausgang „Neu laden", Anmeldung des Service Workers
      sw.js, manifest.webmanifest, icons/   Offline-Betrieb und Installation als App
      favicon.ico, favicon.svg  Symbol im Browser-Tab
      fonts/                    Schrift Atkinson Hyperlegible (Next und Mono) und Notenschrift Bravura
                                harmonie-noten.woff2: 17 Zeichen aus Bravura für die Notenzeile (Schlüssel,
                                Noten, Pausen, Vorzeichen), ebenfalls umbenannt gemäß SIL OFL
                                harmonie-vorzeichen.woff2: fünf Vorzeichen (♭ ♮ ♯, doppelt) aus Bravura Text,
                                umbenannt gemäß SIL OFL (siehe BRAVURA-OFL.txt); nur die Harmonielehre lädt sie
                                (Teilmenge, BRAVURA-OFL.txt), beide SIL Open Font License
      js/notation.js            Takt in Noten als SVG
      harmonie/                 Harmonielehre als eigene Seite: index.html, harmonie.css,
                                theorie.js (Aufgaben und Wiederholungsplan, ohne Oberfläche, getestet), app.js (Oberfläche)
    test/judge.test.mjs         Tests für Katalog und Bewertung
    test/calib.test.mjs         Tests für die Kalibrierung und das Prüfen gespeicherter Daten
    test/onset.test.mjs         Tests für die Anschlag-Erkennung
    test/loopback.test.mjs      Tests für das Messen ohne Spielen (nachgebaute Aufnahmen)
    test/notation.test.mjs      Tests für den Notensatz (Noten und Pausen je Stelle, Balken, Triolen jedes Teils)
    test/harmonie.test.mjs      Tests für die Harmonielehre (Tonnamen, Aufgaben, Wiederholungsplan)
    test/fixtures/              kurze Aufnahmen eines echten E-Basses für diese Tests (CC0, siehe LIESMICH.txt)
    tools/set-version.py        trägt eine neue Versionsnummer in alle Dateien ein

Es gibt keinen Build-Schritt und keine Abhängigkeiten. Dateien ändern, neu kopieren, fertig.
## Updates und Browser-Cache

Ein Browser darf Dateien ohne eigene Vorgabe eine Weile aus seinem Cache nehmen, ohne beim Server
nachzufragen. Nach einem Update mischt er dann alte und neue Dateien, und die App bricht beim Start ab.
Dagegen ist dreifach vorgesorgt:

- `install.sh` setzt für alle Dateien `Cache-Control: no-cache`: Der Browser muss vor jeder Nutzung nachfragen.
- Jede Programmdatei (HTML-Verweise, CSS, JavaScript, Erkennung) wird unter einer Adresse mit `?v=<Version>`
  geladen. Eine neue Version hat neue Adressen. Schriften, Symbole und das Manifest nicht; sie ändern sich kaum.
- Die Erkennung meldet beim Start ihre Fassung. Passt sie nicht zum Programm (Seite blieb über ein Update
  offen), hält die App an und bietet „Neu laden" an.
- Die App prüft beim Start, ob Seite und Programm dieselbe Version haben, und lädt sonst einmal neu.

Tritt trotzdem ein Fehler auf, erscheint oben ein dunkler Balken mit der Meldung und dem Knopf „Neu laden".
Er leert den Cache der App und lädt neu; Takt, Einstellungen und Fortschritt bleiben erhalten. Caches und
Service Worker anderer Apps auf derselben Domain bleiben unberührt.

Wer selbst am Programm ändert, erhöht danach die Version:

    python3 tools/set-version.py 0.6

Die Versionsnummer steht unten in den Einstellungen. `install.sh` setzt außerdem eine strenge
Content-Security-Policy: Die App lädt nur eigene Dateien.

## Tests

    node --test test/*.test.mjs

## Lizenz

Rhythmus-Puzzle ist freie Software: Du kannst es unter den Bedingungen der GNU General Public License,
Version 3 oder (nach deiner Wahl) jeder späteren Version, wie von der Free Software Foundation
veröffentlicht, weitergeben und/oder verändern (SPDX: `GPL-3.0-or-later`). Das Programm wird ohne jede
Gewährleistung verbreitet. Den vollständigen Text enthält die Datei [LICENSE](LICENSE).

Ausgenommen sind die Testaufnahmen in `test/fixtures/`; für sie gilt, was in `test/fixtures/LIESMICH.txt` steht.
