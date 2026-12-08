# Changelog

Tutte le modifiche rilevanti di Glaia sono documentate in questo file.

Formato ispirato a [Keep a Changelog](https://keepachangelog.com/it/1.1.0/) e
[Semantic Versioning](https://semver.org/lang/it/).

Scrivi le modifiche in corso sotto `## [Unreleased]`: una build di distribuzione
le consolida automaticamente nella nuova versione.

## [Unreleased]

## [0.2.2] - 2026-12-08

- Aggiunto un invito mensile a sostenere Glaia: compare alla prima accensione di ogni nuovo mese (non al primo avvio dopo l'installazione), si chiude con «Non ora», ✕ o Esc e propone importi su PayPal. Non si disattiva e non limita nessuna funzione.
- Aggiunto il pulsante «Sostieni Glaia» nella finestra Informazioni.
- Migliorati gli errori del modulo provider: ogni errore compare sotto il suo campo e il cursore va sul primo da correggere; un identificativo già usato viene segnalato prima del salvataggio.
- I messaggi di stato ora compaiono nella barra laterale, restano visibili anche con un provider aperto, si fermano sotto il puntatore e si possono chiudere.
- Barra di navigazione: un solo tasto Tab per entrarci, poi frecce, Home e Fine; icone disegnate al posto dei simboli di testo.
- Aggiunto l'ordine personale dei provider: trascinamento nella sidebar, Alt+Freccia su/giù, oppure «Sposta su» e «Sposta giù» nei dettagli. L'ordine resta dopo il riavvio e nell'export.
- Aggiunte le scorciatoie Ctrl+1…9 (Cmd+1…9 su macOS) per aprire i primi nove provider, anche con il focus dentro la pagina del provider.
- Aggiunto il selettore rapido: Ctrl+K (Cmd+K su macOS) apre una ricerca fra i provider, anche con il focus dentro la pagina del provider; frecce, Invio ed Esc.
- Aggiunto un promemoria di aggiornamento: se la versione in uso ha più di sei mesi, Glaia spiega come aggiornarla per il proprio sistema, al massimo una volta ogni sei mesi. Nessun controllo in rete; la pagina delle release si apre solo su richiesta.
- Accessibilità (verifica WCAG 2.2 AA): contrasto corretto per testo secondario, bordi dei campi, focus nel tema chiaro, pulsanti primari nel tema scuro e barre di scorrimento; i dialoghi tengono il focus al loro interno e lo restituiscono alla chiusura; F6 sposta il focus fra interfaccia e provider; la lingua del documento segue quella scelta; rispettata l'impostazione di sistema «riduci movimento».
- Zoom esteso a 175% e 200% (WCAG 2.2, criterio 1.4.4), anche da menu e scorciatoie; Ctrl+= ingrandisce come Ctrl++.
- README riscritto in modo più diretto, con la sezione sul sostegno al progetto.

## [0.2.1] - 2026-09-10

- Corretto `npm run dist` su Linux: genera DEB, RPM e AppImage nella stessa versione.
- Aggiunta certificazione automatica dei tre pacchetti, con controlli di struttura, avvio e migrazione dei dati dalle release precedenti.
- Corretti launcher e script di disinstallazione durante gli aggiornamenti, dipendenze Linux, licenza AGPL inclusa e icona portabile AppImage.
- Aggiornata CI per caricare tutti i formati Linux e i rapporti di certificazione.

## [0.2.0] - 2026-09-10

- Aggiunto zoom globale persistente al 25%, 50%, 75%, 100%, 125% e 150%, sincronizzato fra interfaccia, provider, menu e scorciatoie.
- Adattamento della finestra all’area utile del monitor e layout responsive da 800×600 a 3840×2160, con modali e pannelli scorrevoli.
- Eliminati troncamenti dei nomi provider e degli URL: testi completi a capo o consultabili tramite scorrimento, anche con contenuti lunghi.
- Corrette coordinate della vista provider con zoom e ridimensionamento; mantenuta copertura dei provider durante l’apertura delle finestre di dialogo.
- Aggiunti test E2E su 42 combinazioni risoluzione/zoom, testi italiani e inglesi, persistenza, navigazione e regressioni copia/incolla; dati di test isolati.
- Corretta pipeline Linux/Windows/macOS: upload del binario versionato realmente generato, verifica del file e aggiornamento Actions al runtime Node 24 e comandi di test compatibili con Node 22.

## [0.1.3] - 2026-08-30

- Maintenance release, now with fully documented support

## [0.1.2] - 2026-08-30

- Maintenance release with support for copy-paste functions

## [0.1.1] - 2026-08-30

- Prima release inserita nella pipeline di packaging versionata.
