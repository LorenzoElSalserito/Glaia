# Glaia

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL%20v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Release](https://img.shields.io/github/v/release/LorenzoElSalserito/Glaia)](https://github.com/LorenzoElSalserito/Glaia/releases)

![Glaia icon](src/renderer/assets/icon.svg)

Glaia is a desktop app that keeps the web AI services you use (ChatGPT, Claude,
Gemini and others) in one window. Each provider runs in its own isolated
session that survives restarts, so you log in once per provider and switch with
one click. Glaia is open source (AGPL-3.0) and keeps everything on your computer.

## Features

- **Provider sidebar.** A built-in catalog of 18 providers. Add, edit or remove providers; open one with a click.
- **Persistent, isolated sessions.** Each provider has its own cookie and storage
  partition. One provider cannot read another's data.
- **Quick switcher.** Press Ctrl+K (Cmd+K on macOS) anywhere, even inside a provider page, type part of a name and press Enter. Ctrl+1…9 opens the first nine providers directly.
- **Your own order.** Drag providers in the sidebar, use Alt+Up/Down, or the Move buttons in the provider details.
- **Navigation bar.** Back, forward, reload, hard reload, home and "open in browser".
- **Per-provider reset.** Clear cookies, cache and storage for one provider only.
- **Catalog import/export** as JSON.
- **AI assistants.** Claude, Codex, Gemini CLI and other MCP clients can read the provider catalog or, if you allow it, change it. Off until you turn it on.
- **Zoom** from 25% to 200%, saved and applied to the interface and the providers.
- **Light and dark themes**, Italian and English interface, reduced-motion option.
- Linux (DEB, RPM, AppImage), Windows and macOS builds.

## Principles

- **Local-first.** Settings, catalog and logs live in `Documents/Glaia`. No account,
  no telemetry, no Glaia server.
- **Isolation.** Provider pages run sandboxed with `contextIsolation`; permissions
  are denied unless a provider is granted them in its manifest.
- **Accessibility.** The target is WCAG 2.2 level AA: keyboard navigation, visible
  focus, readable contrast in both themes.
- **No dark patterns.** Destructive actions are confirmed and explained.

## AI assistants

Glaia includes an MCP server, so an AI assistant on your computer can manage the
providers in the sidebar: list them, add one, change its name, note or address,
put them in order, and show one in the open window.

1. Open **Settings → AI assistants** and choose what an assistant may do: read
   the catalog, or read and change it. It is off by default.
2. Choose your assistant and copy the configuration Glaia shows.
3. Paste it where the text below the choice says.

The assistant starts the server itself. The server opens no port and makes no
network connection. It never gives out provider pages, conversations, cookies
or sign-ins, it cannot delete a provider, and it cannot move one to another
site. What the assistant reads from the catalog is sent to the company that
runs it. Choosing **Nothing** again stops it at once.

## What Glaia does not do

- It is not a general-purpose browser.
- It does not scrape pages or automate provider UIs.
- It does not bypass paywalls or provider limits.
- It has no cloud backend or sync.

## Support the project

Glaia is free and has no ads. I build it on my own, in my spare time. If it is
useful to you, you can donate on [PayPal](https://www.paypal.com/paypalme/lorenzodemarco92)
or from **About → Support Glaia** inside the app.

Once a month, on the first launch of a new month, Glaia shows a short donation
message. You can close it at once with **Not now**, the close button or Esc, and
it does not come back until the next month. It is not shown on the very first
launch after installing. It cannot be turned off, and Glaia works the same
whether you donate or not. Glaia never knows whether you donated.

## Updates

Glaia never checks for updates over the network. On Linux, packages from the
Glaia repository update with your package manager. If the version you are
running was built more than six months ago, Glaia shows a reminder with the
update steps for your platform, at most once every six months. If both
messages are due on the same launch, the donation message shows and the
update reminder waits for the next launch.

## License

Glaia is distributed under the GNU Affero General Public License v3.0. The full
text is in [`LICENSE`](LICENSE).

© Lorenzo DM - 2026

## Contributing

Issues and pull requests are welcome on
[GitHub](https://github.com/LorenzoElSalserito/Glaia/issues).

## Risoluzioni e zoom

Glaia adatta la finestra all’area utile del monitor e dispone di un layout responsive
per schermi da 800×600 a 3840×2160 (4K). In **Impostazioni → Zoom interfaccia** sono
disponibili 25%, 50%, 75%, 100%, 125%, 150%, 175% e 200%. La scelta viene salvata e applicata
sia alla GUI sia ai contenuti dei provider, anche dopo il riavvio. Il menu Visualizza
e le scorciatoie Ctrl/Cmd +, − e 0 usano gli stessi livelli; 0 ripristina il 100%.

Nomi provider e testi vanno a capo senza ellissi. URL molto lunghi, elenchi e
finestre di dialogo possono richiedere scorrimento per leggere tutto. I campi di
inserimento mantengono lo scorrimento nativo del testo. Il layout dei siti esterni
resta sotto il controllo dei rispettivi provider: Glaia ne scala la vista, ma non
può garantire l’assenza di difetti nel CSS di terzi.

Per ripetere la certificazione su Linux senza i limiti del monitor fisico:

```sh
npm run build
xvfb-run -a -s "-screen 0 4096x2304x24" npm run test:e2e
```

I test usano un profilo temporaneo e un provider HTTPS locale deterministico;
non modificano documenti e sessioni personali. La CI verifica il nome effettivo
`dist/glaia_v<versione>.<estensione>` prima di caricare ciascun artefatto.

Rapporti di verifica e limiti: vedere [Release Linux: DEB, RPM e AppImage](#release-linux-deb-rpm-e-appimage).

## Release Linux: DEB, RPM e AppImage

Su Linux `npm run dist` genera **tutti e tre** i file
`dist/glaia_v<versione>.deb`, `.rpm` e `.AppImage`. Mantiene il bump automatico
della versione; `GLAIA_NO_BUMP=1 npm run dist` ricostruisce la versione corrente.
Il comando termina con errore se manca un formato o fallisce la certificazione.
Commit e push non fanno parte del comando.

Prerequisiti di build su Debian/Ubuntu: `fakeroot`, `rpm`, `cpio`,
`desktop-file-utils`, `appstream`, `binutils`, `lintian`, `xvfb`, `util-linux`, `tar`, `xz-utils` e Git con
cronologia delle release. Servono user namespace abilitati per i test isolati.
È possibile indicare Xvfb con `GLAIA_XVFB=/percorso/Xvfb`.

RPM usa una spec nativa, a partire dai file del DEB già rifinito. DEB e AppImage
usano electron-builder; gli script verificano che i tre formati contengano lo stesso
`app.asar`. L’icona usa il nome di tema `glaia`, valido anche nell’AppImage.

La certificazione automatica controlla struttura e licenze, desktop entry,
dipendenze ELF sull’host, installazione/upgrade/rimozione DEB e RPM in root
isolate, GUI reale di ogni formato e migrazione da codice storico 0.1.3 e 0.2.0.
I profili di prova contengono impostazioni, catalogo, cookie, localStorage e
IndexedDB. Viene verificato anche il passaggio DEB → RPM → AppImage e il
recupero dei vecchi file dalla cartella del profilo.

I rapporti si trovano in `dist/certification-<versione>/`: `result.json` viene
creato **solo al completamento di tutti i controlli**. Gli hash identificano i
binari verificati. `npm run certify:linux` ripete i controlli sui file già creati.

I test dei package manager usano database vuoti e disabilitano la risoluzione
delle dipendenze: verificano il ciclo di installazione, non ogni distribuzione
Fedora/Debian disponibile. Le release precedenti sono ricostruite da Git con lo
stesso runtime Electron. Lintian viene applicato al DEB con sole eccezioni
esplicite per `/opt` e librerie/simboli del runtime Electron originale; non si
tratta di un pacchetto candidato all’archivio Debian. Nella certificazione AppImage
viene avviata con `APPIMAGE_EXTRACT_AND_RUN=1`; sul computer si apre senza FUSE 2.

`node scripts/verify-linux-packages.cjs` controlla che ogni libreria di sistema
usata sia dichiarata, che ci siano scheda per i centri software, licenza per
esteso e icone nelle misure standard, e che il comando resti dopo un
aggiornamento. La certificazione avvia anche il server per gli assistenti IA dal
programma di ogni pacchetto; per Windows e macOS lo fa la CI.

Per aggiornare, chiudere Glaia e installare il nuovo DEB/RPM con il package manager
oppure sostituire l’AppImage. Conservare `Documenti/Glaia` e il profilo Glaia in
XDG config: i pacchetti non cancellano dati e sessioni personali, neppure alla
rimozione dell’applicazione. Non cambiare macchina, portachiavi o directory di
profilo durante una migrazione che deve conservare le sessioni.
