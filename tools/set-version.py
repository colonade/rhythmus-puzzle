#!/usr/bin/env python3
"""Trägt eine Versionsnummer in alle Dateien der App ein.

    python3 tools/set-version.py 0.6
    python3 tools/set-version.py 0.6 /var/www/rhythmus-puzzle   (anderer Ordner)

Jede Datei wird unter einer Adresse mit ?v=<Version> geladen. Ändert sich die
Version, sind es für den Browser neue Adressen: Er kann dann keine alten Dateien
aus seinem Cache mit neuen mischen. Nach jeder Änderung am Programm die Version
erhöhen.
"""
import os
import re
import sys


def main():
    if len(sys.argv) < 2 or not re.fullmatch(r"[0-9A-Za-z.]+", sys.argv[1]):
        sys.exit("Aufruf: set-version.py VERSION [ORDNER]   (Version: Ziffern, Buchstaben, Punkte)")
    version = sys.argv[1]
    root = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")
    changed = 0

    def rewrite(rel, rules):
        nonlocal changed
        path = os.path.join(root, rel)
        text = open(path, encoding="utf-8").read()
        new = text
        for pattern, repl in rules:
            new, n = re.subn(pattern, repl, new)
            if n == 0:
                sys.exit("%s: Stelle für %r nicht gefunden" % (rel, pattern))
        if new != text:
            open(path, "w", encoding="utf-8").write(new)
            changed += 1

    v = "?v=" + version
    # Importe zwischen den Programmdateien
    scripts = [os.path.join("js", n) for n in sorted(os.listdir(os.path.join(root, "js")))]
    scripts += [os.path.join("harmonie", n) for n in sorted(os.listdir(os.path.join(root, "harmonie")))]
    for rel in scripts:
        if not rel.endswith(".js"):
            continue
        path = os.path.join(root, rel)
        text = open(path, encoding="utf-8").read()
        new = re.sub(r"(from '\./[a-z-]+\.js)(\?v=[^']*)?'", lambda m: m.group(1) + v + "'", text)
        new = re.sub(r"(new URL\('\./[a-z-]+\.js)(\?v=[^']*)?'", lambda m: m.group(1) + v + "'", new)
        if new != text:
            open(path, "w", encoding="utf-8").write(new)
            changed += 1

    rewrite("js/app.js", [(r"const VERSION = '[^']*';", "const VERSION = '%s';" % version)])
    rewrite("js/mic.js", [(r"const VERSION = '[^']*';", "const VERSION = '%s';" % version)])
    rewrite("js/onset-worklet.js", [(r"version: '[^']*'", "version: '%s'" % version)])
    rewrite("sw.js", [(r"const CACHE = 'rhythmus-puzzle-[^']*';", "const CACHE = 'rhythmus-puzzle-%s';" % version)])
    rewrite("index.html", [
        (r'(<meta name="rp-version" content=")[^"]*(")', r"\g<1>%s\g<2>" % version),
        (r'(href="css/app\.css)(\?v=[^"]*)?(")', r"\g<1>%s\g<3>" % v),
        (r'(src="js/boot\.js)(\?v=[^"]*)?(")', r"\g<1>%s\g<3>" % v),
        (r'(src="js/app\.js)(\?v=[^"]*)?(")', r"\g<1>%s\g<3>" % v),
    ])
    rewrite("harmonie/index.html", [
        (r'(href="\.\./css/app\.css)(\?v=[^"]*)?(")', r"\g<1>%s\g<3>" % v),
        (r'(href="harmonie\.css)(\?v=[^"]*)?(")', r"\g<1>%s\g<3>" % v),
        (r'(src="app\.js)(\?v=[^"]*)?(")', r"\g<1>%s\g<3>" % v),
    ])
    print("Version %s eingetragen (%d Dateien geändert)." % (version, changed))


if __name__ == "__main__":
    main()
