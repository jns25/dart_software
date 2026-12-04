# Engine – Entwurfsentscheidungen (Phase 1)

`packages/engine` ist reine Logik: keine I/O, einzige Abhängigkeit `zod`. Einstiegspunkt: `reduce(events)`.

## Ablauf von `reduce`

1. **Undo auflösen.** `Undo(targetSeq)` macht ein früheres Ereignis wirkungslos (beliebig weit zurück,
   mehrstufig). Ungültige Ziele (unbekannt, `MatchCreated`, bereits zurückgenommen, ein anderes `Undo`) erzeugen
   eine Warnung, keinen Fehler. `undoTarget(events)` liefert die `seq` des jüngsten wirksamen Ereignisses.
2. **Wurf-Zeitleiste bauen.** Würfe, `BoardCleared` und `TurnEnded` werden in eine Liste gelegt;
   `DartCorrected` ersetzt das Segment, `DartRemoved` entfernt den Dart, `DartAdded` fügt ihn direkt nach dem
   Ereignis `afterSeq` ein (`null` = ans Ende). Die Dart-ID ist die `seq` des erzeugenden Ereignisses.
3. **Spiel simulieren.** Die Zeitleiste läuft einmal komplett durch die Regeln. Dadurch rechnet jede
   Korrektur alle Folgeaufnahmen neu, inklusive Busts, die entstehen oder wegfallen.

Das Ergebnis `MatchState` enthält alle Aufnahmen (`turns`) mit Darts, Zwischenständen, Bust-/Checkout-Flags,
die Leg-Ergebnisse mit Platzierungen, das Match-Ergebnis, abgeleitete Ereignisse (`derived`, z. B. für Töne)
und Warnungen.

## Spielregeln im Detail

- **Aufnahme:** höchstens 3 Darts. Nach dem 3. Dart, einem Bust oder einem Checkout ist die Aufnahme vorbei
  (`phase: 'awaiting-takeout'`), der Spieler wechselt aber erst bei `BoardCleared` oder `TurnEnded`. Weitere
  Darts landen in `turn.extraDarts` und werden nicht gewertet (Warnung `extra-dart`).
- **`BoardCleared` ohne geworfenen Dart** wird ignoriert (Board war schon leer). `TurnEnded` überspringt den
  Spieler auch ohne Darts.
- **Bust:** unter 0, Rest 1 bei Double/Master Out oder Rest 0 ohne gültiges Finish. Stand und Öffnungsstatus
  (Double/Master In) springen auf den Beginn der Aufnahme zurück.
- **Double/Master In:** Darts vor dem gültigen Eröffnungsdart haben `scored: 0`. Der Eröffnungsdart kann
  zugleich das Finish sein. Bull zählt als Doppel, Single Bull (25) nicht.
- **Legs/Sets:** `legsToWin` pro Set, `setsToWin: null` = keine Sets. Der Leg-Sieger wird beim Checkout des
  Ersten gezählt; das nächste Leg startet erst nach dem Takeout (`legOver`).
- **Startreihenfolge:** `fixed` (immer Spieler 1), `rotate` (Beginn wandert pro Leg um einen Sitz),
  `loser-starts` (Letzter der vorigen Platzierung), `random` (deterministisch aus `config.seed` und Leg-Nummer,
  damit `reduce` reproduzierbar bleibt). Die Sitzreihenfolge in `MatchCreated.players` wird vom Aufrufer
  (Spielauswahl, „Zufällig mischen“) festgelegt.
- **Weiterspielen (`continuePlaying`):** Fertige scheiden aus der Rotation aus; sobald nur noch einer übrig
  ist, bekommt er automatisch den letzten Platz. Ohne Weiterspielen endet das Leg beim ersten Checkout, die
  übrigen werden nach Rest gereiht (`finished: false`).
- **Match-Ranking:** Sieger zuerst, dann Sets, Legs gesamt, Platz im entscheidenden Leg, Sitzreihenfolge.
  Mit Weiterspielen endet das Match erst, wenn das entscheidende Leg komplett ausgespielt ist.
- **Rundenlimit:** Sobald alle noch nicht fertigen Spieler N Aufnahmen hatten, endet das Leg. Es gewinnt der
  niedrigste Rest; bei Gleichstand gewinnt, wer später in der Reihenfolge wirft (der Beginner hat sonst den
  Vorteil). Hat vorher schon jemand ausgecheckt, bleibt dieser Leg-Sieger.
- **Handicap:** `players[].startScore` überschreibt die Start-Punktzahl pro Spieler.
- **Nach Spielende** (`finished`/`aborted`) werden Darts ignoriert (Warnung `event-after-end`).

## Checkout-Rechner

`findCheckout({ remaining, dartsLeft, outRule, ... })` testet alle Folgen aus den 62 Treffer-Segmenten,
der letzte Dart erfüllt die Out-Regel, Zwischendarts bustet nie. Ranking:

1. wenigste Darts,
2. kein Bull als Vorbereitungsdart,
3. kein Doppel als Vorbereitungsdart (also `T19 S2 D20` statt `T19 D1 D20`),
4. bevorzugtes Zieldoppel (`DEFAULT_DOUBLE_PREFERENCE`, konfigurierbar; bei Single Out ein einfaches Segment),
5. große Segmente zuerst (T20 vor T19 …).

Die Treffer folgen der konfigurierten Präferenz und weichen deshalb teils von gedruckten Checkout-Tabellen ab
(`141` → `T20 T15 D18`, `130` → `T20 T10 D20`). Alle Vorschläge sind gültig und mit den wenigsten Darts
erreichbar; wer andere Standardwege will, ändert die Doppel-Reihenfolge in den Einstellungen.

Abweichung von `PLAN.md` §3.5: Dort stehen Doppel-Präferenz und „Bull nur wenn nötig“ in umgekehrter
Reihenfolge. Mit der Doppel-Präferenz zuerst würde `141` als `T17 BULL D20` vorgeschlagen, daher kommt
„Bull nur wenn nötig“ davor.

`suggestSetup` schlägt, wenn mit den restlichen Darts kein Finish möglich ist, den Dart vor, der den besten
Rest für die nächste Aufnahme hinterlässt (`92` → `T20`, Rest `32`, `D16`). `checkoutDisplay(state)` liefert
die drei Slots der Checkout-Leiste (geworfen / Vorschlag / leer).

## Zahlen für die Sprachausgabe

`zahlZuWort(141) === 'hunderteinundvierzig'`, `zahlZuWort(1) === 'eins'`, bis 999 999.
