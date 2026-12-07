#!/usr/bin/env bash
# Installiert Rhythmus-Puzzle auf einem Apache-Server (Debian/Ubuntu).
#
#   sudo ./install.sh --domain rhythmus.example.de   eigene (Sub-)Domain, mit HTTPS wenn ein Zertifikat da ist
#   sudo ./install.sh --alias /rhythmus              Unterpfad auf allen vorhandenen Seiten
#   sudo ./install.sh --dir /var/www/html/rhythmus   nur Dateien kopieren
#
# Weitere Schalter:
#   --cert DATEI  Zertifikat samt Kette (fullchain.pem) für --domain
#   --key DATEI   privater Schlüssel (privkey.pem) für --domain
#   --dir PFAD    Zielverzeichnis (Standard: /var/www/rhythmus-puzzle)
#   --dry-run     nur anzeigen, was passieren würde
#
# Ohne --cert/--key sucht das Skript ein Let's-Encrypt-Zertifikat unter
# /etc/letsencrypt/live/<domain>/. Mit Zertifikat richtet es HTTPS ein und
# leitet HTTP dorthin um. Das Skript kopiert nur hinzu und löscht nichts im
# Zielverzeichnis. Ein Zielverzeichnis, das schon andere Dateien enthält (und
# nicht von einer früheren Installation stammt), lehnt es ab. Erneutes Ausführen
# aktualisiert Dateien und Konfiguration.

set -euo pipefail

NAME="rhythmus-puzzle"
DIR="/var/www/$NAME"
DOMAIN=""
ALIAS=""
CERT=""
KEY=""
DRY=0

die() { echo "Fehler: $*" >&2; exit 1; }
info() { echo "==> $*"; }

usage() { sed -n '2,18p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

run() {
  if [ "$DRY" = 1 ]; then echo "+ $*"; else "$@"; fi
}

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) [ $# -ge 2 ] || die "--domain braucht einen Wert"; DOMAIN="$2"; shift 2 ;;
    --alias) [ $# -ge 2 ] || die "--alias braucht einen Wert"; ALIAS="$2"; shift 2 ;;
    --dir) [ $# -ge 2 ] || die "--dir braucht einen Wert"; DIR="$2"; shift 2 ;;
    --cert) [ $# -ge 2 ] || die "--cert braucht einen Wert"; CERT="$2"; shift 2 ;;
    --key) [ $# -ge 2 ] || die "--key braucht einen Wert"; KEY="$2"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "Unbekannter Schalter: $1 (Hilfe: --help)" ;;
  esac
done

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/public"
[ -f "$SRC/index.html" ] || die "Ordner 'public' mit index.html nicht gefunden neben install.sh"

[ -n "$DOMAIN" ] && [ -n "$ALIAS" ] && die "Bitte nur --domain oder --alias angeben, nicht beides"
if [ -n "$DOMAIN" ]; then
  [[ "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || die "Ungültige Domain: $DOMAIN"
fi
if [ -n "$ALIAS" ]; then
  [[ "$ALIAS" =~ ^/[A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*$ ]] || die "Ungültiger Alias (Beispiel: /rhythmus): $ALIAS"
fi
[[ "$DIR" = /* ]] || die "--dir muss ein absoluter Pfad sein: $DIR"
[[ "$DIR" =~ ^[A-Za-z0-9/._-]+$ ]] || die "--dir enthält unzulässige Zeichen: $DIR"
# Auf die eigentliche Form bringen (// und /./ und /../ auflösen), dann prüfen: Systemordner und
# Ordner direkt unter / sind ausgeschlossen, ebenso ein Webroot selbst.
DIR="$(realpath -m -- "$DIR")"
case "$DIR" in
  /|/bin|/boot|/dev|/etc|/home|/lib|/lib32|/lib64|/media|/mnt|/opt|/proc|/root|/run|/sbin|/srv|/sys|/tmp|/usr|/var|/var/www|/var/www/html|/etc/*|/usr/*|/proc/*|/sys/*|/dev/*|/boot/*|/bin/*|/sbin/*|/lib/*|/lib64/*)
    die "--dir darf kein Systemordner und kein Webroot selbst sein: $DIR (Beispiel: /var/www/html/rhythmus)" ;;
esac
[[ "$DIR" =~ ^/[^/]+/[^/]+ ]] || die "--dir muss mindestens zwei Ebenen tief liegen: $DIR"

# Zertifikat: nur zusammen mit --domain sinnvoll
if [ -n "$CERT" ] || [ -n "$KEY" ]; then
  [ -n "$DOMAIN" ] || die "--cert und --key gehören zu --domain"
  [ -n "$CERT" ] && [ -n "$KEY" ] || die "Bitte --cert und --key zusammen angeben"
  for f in "$CERT" "$KEY"; do
    [[ "$f" = /* ]] || die "Bitte absoluten Pfad angeben: $f"
    [[ "$f" =~ ^[A-Za-z0-9/._-]+$ ]] || die "Pfad enthält unzulässige Zeichen: $f"
  done
fi

if [ "$DRY" != 1 ] && [ "$(id -u)" != 0 ]; then
  die "Bitte als root ausführen (sudo ./install.sh ...)"
fi

if [ -n "$DOMAIN" ] && [ -z "$CERT" ]; then
  LE="/etc/letsencrypt/live/$DOMAIN"
  if [ -f "$LE/fullchain.pem" ] && [ -f "$LE/privkey.pem" ]; then
    CERT="$LE/fullchain.pem"
    KEY="$LE/privkey.pem"
    info "Let's-Encrypt-Zertifikat gefunden: $LE"
  fi
fi
if [ -n "$CERT" ] && [ "$DRY" != 1 ]; then
  [ -f "$CERT" ] || die "Zertifikat nicht gefunden: $CERT"
  [ -f "$KEY" ] || die "Schlüssel nicht gefunden: $KEY"
fi

# ---------- 1. Dateien kopieren ----------

# Ein Ordner mit fremden Dateien wird nicht angefasst: Das Skript würde dort sonst Dateien wie
# index.html oder .htaccess überschreiben. Eine frühere Installation erkennt es an der Marke.
MARK="$DIR/.rhythmus-puzzle-installiert"
# Installationen vor dieser Marke erkennt es an der eigenen index.html.
if [ -d "$DIR" ] && [ ! -e "$MARK" ] && ! grep -qs 'name="rp-version"' "$DIR/index.html" && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then
  die "$DIR enthält schon andere Dateien. Bitte einen leeren oder neuen Ordner angeben."
fi

info "Kopiere die App nach $DIR"
run mkdir -p "$DIR"
# Eigentümer nicht übernehmen: Die Dateien gehören dann root, nicht dem, der das Archiv entpackt hat.
run cp -R --preserve=timestamps --no-preserve=ownership "$SRC/." "$DIR/"
# Lesbar machen nur, was eben kopiert wurde
if [ "$DRY" = 1 ]; then
  echo "+ chmod a+rX (nur die kopierten Dateien)"
else
  (cd "$SRC" && find . -print0) | (cd "$DIR" && xargs -0 chmod a+rX)
  printf 'Rhythmus-Puzzle, installiert von install.sh\n' > "$MARK"
fi

if [ -z "$DOMAIN" ] && [ -z "$ALIAS" ]; then
  info "Fertig. Es wurden nur Dateien kopiert, Apache wurde nicht verändert."
  echo "    Liegt $DIR in einem ausgelieferten Verzeichnis, ist die App dort sofort erreichbar."
  echo "    Mikrofon und Offline-Betrieb funktionieren nur über HTTPS."
  exit 0
fi

# ---------- 2. Apache einrichten ----------

DIRECTORY_BLOCK="<Directory $DIR>
    Options -Indexes
    AllowOverride None
    Require all granted
    AddType application/manifest+json .webmanifest
    <IfModule mod_headers.c>
        Header set Cache-Control \"no-cache\"
        Header always set Content-Security-Policy \"default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'\"
        Header always set X-Content-Type-Options \"nosniff\"
        Header always set Referrer-Policy \"no-referrer\"
    </IfModule>
</Directory>"

LOGS="    ErrorLog \${APACHE_LOG_DIR}/$NAME-error.log
    CustomLog \${APACHE_LOG_DIR}/$NAME-access.log combined"

SSL=0
if [ -n "$DOMAIN" ]; then
  KIND="site"
  CONF_DIR="/etc/apache2/sites-available"
  # Hat certbot schon eine eigene HTTPS-Konfiguration für diese Seite angelegt,
  # bleibt sie zuständig und wird hier nicht verdoppelt.
  LE_SITE=0
  if [ -e "/etc/apache2/sites-enabled/$NAME-le-ssl.conf" ]; then
    info "HTTPS-Konfiguration von certbot gefunden ($NAME-le-ssl.conf), lege keine zweite an."
    CERT=""
    LE_SITE=1
  fi
  if [ -n "$CERT" ]; then
    SSL=1
    LE_OPTIONS=""
    if [ -f /etc/letsencrypt/options-ssl-apache.conf ]; then
      LE_OPTIONS="
    Include /etc/letsencrypt/options-ssl-apache.conf"
    fi
    CONF_BODY="# Rhythmus-Puzzle, erzeugt von install.sh
$DIRECTORY_BLOCK

# HTTP leitet auf HTTPS um. Ausgenommen ist die Zertifikats-Erneuerung.
<VirtualHost *:80>
    ServerName $DOMAIN
    DocumentRoot $DIR
    RedirectMatch permanent \"^/(?!\\.well-known/acme-challenge/)(.*)\" \"https://$DOMAIN/\$1\"
$LOGS
</VirtualHost>

<VirtualHost *:443>
    ServerName $DOMAIN
    DocumentRoot $DIR
    SSLEngine on
    SSLCertificateFile $CERT
    SSLCertificateKeyFile $KEY$LE_OPTIONS
$LOGS
</VirtualHost>"
  elif [ "$LE_SITE" = 1 ]; then
    # HTTPS liefert die Konfiguration von certbot; hier bleibt nur die Umleitung von HTTP.
    CONF_BODY="# Rhythmus-Puzzle, erzeugt von install.sh (HTTPS: $NAME-le-ssl.conf von certbot)
$DIRECTORY_BLOCK

# HTTP leitet auf HTTPS um. Ausgenommen ist die Zertifikats-Erneuerung.
<VirtualHost *:80>
    ServerName $DOMAIN
    DocumentRoot $DIR
    RedirectMatch permanent \"^/(?!\\.well-known/acme-challenge/)(.*)\" \"https://$DOMAIN/\$1\"
$LOGS
</VirtualHost>"
  else
    CONF_BODY="# Rhythmus-Puzzle, erzeugt von install.sh
$DIRECTORY_BLOCK

<VirtualHost *:80>
    ServerName $DOMAIN
    DocumentRoot $DIR
$LOGS
</VirtualHost>"
  fi
else
  KIND="conf"
  CONF_DIR="/etc/apache2/conf-available"
  CONF_BODY="# Rhythmus-Puzzle, erzeugt von install.sh
Alias $ALIAS $DIR
$DIRECTORY_BLOCK"
fi
CONF="$CONF_DIR/$NAME.conf"

if [ ! -d "$CONF_DIR" ] || ! command -v "a2en$KIND" >/dev/null 2>&1; then
  info "Kein Debian/Ubuntu-Apache gefunden (a2en$KIND fehlt). Die Dateien liegen in $DIR."
  echo "    Bitte diese Konfiguration von Hand in deinen Apache einbinden:"
  echo
  printf '%s\n' "$CONF_BODY"
  [ "$DRY" = 1 ] && exit 0
  exit 1
fi

info "Schreibe $CONF"
BACKUP=""
WAS_ENABLED=0
[ -e "/etc/apache2/${KIND}s-enabled/$NAME.conf" ] && WAS_ENABLED=1
if [ "$DRY" = 1 ]; then
  printf '%s\n' "$CONF_BODY" | sed 's/^/    | /'
else
  if [ -f "$CONF" ] && ! printf '%s\n' "$CONF_BODY" | cmp -s - "$CONF"; then
    cp -a "$CONF" "$CONF.bak"
    BACKUP="$CONF.bak"
    echo "    Vorherige Fassung gesichert als $CONF.bak"
  fi
  printf '%s\n' "$CONF_BODY" > "$CONF"
fi

info "Aktiviere Module und Konfiguration"
run a2enmod -q headers
[ "$KIND" = "conf" ] && run a2enmod -q alias
[ "$SSL" = 1 ] && run a2enmod -q ssl
run "a2en$KIND" -q "$NAME"

info "Prüfe die Apache-Konfiguration"
if [ "$DRY" = 1 ]; then
  echo "+ apache2ctl configtest"
elif ! apache2ctl configtest; then
  # Zurück zum Stand vorher: alte Konfiguration wiederherstellen, sonst deaktivieren
  if [ -n "$BACKUP" ] && [ "$WAS_ENABLED" = 1 ]; then
    cp -a "$BACKUP" "$CONF"
    die "Apache meldet einen Konfigurationsfehler. Die vorherige Konfiguration ist wiederhergestellt, Apache läuft unverändert weiter."
  fi
  "a2dis$KIND" -q "$NAME" || true
  die "Apache meldet einen Konfigurationsfehler. $NAME wurde wieder deaktiviert, Apache läuft unverändert weiter."
fi

# Ein neu aktiviertes Modul (ssl) braucht einen Neustart, sonst genügt Neuladen.
info "Lade Apache neu"
if command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet apache2 2>/dev/null; then
  if [ "$SSL" = 1 ]; then run systemctl restart apache2; else run systemctl reload apache2; fi
elif [ "$SSL" = 1 ]; then
  run apache2ctl restart
else
  run apache2ctl graceful
fi

# ---------- 3. Hinweise ----------

echo
info "Fertig."
if [ "$SSL" = 1 ] || [ "${LE_SITE:-0}" = 1 ]; then
  echo "    Die App ist erreichbar unter https://$DOMAIN/"
  echo "    HTTP wird dorthin umgeleitet."
elif [ -n "$DOMAIN" ]; then
  echo "    Die App ist erreichbar unter http://$DOMAIN/"
  echo "    Mikrofon, Installation als App und Offline-Betrieb brauchen HTTPS."
  echo "    Mit vorhandenem Zertifikat:   sudo ./install.sh --domain $DOMAIN --cert /pfad/fullchain.pem --key /pfad/privkey.pem"
  echo "    Neues Let's-Encrypt-Zertifikat: sudo certbot --apache -d $DOMAIN"
else
  echo "    Die App ist auf jeder vorhandenen Seite dieses Servers unter $ALIAS/ erreichbar,"
  echo "    zum Beispiel https://<deine-domain>$ALIAS/"
  echo "    Mikrofon, Installation als App und Offline-Betrieb brauchen HTTPS."
fi
