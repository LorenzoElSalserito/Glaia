import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
} from 'react'
import type { AppSettings } from '../../shared/contracts'

type Locale = AppSettings['locale']

type Messages = Record<string, string>

type VarMap = Record<string, string | number>

const it: Messages = {
  'settings.zoom': 'Zoom interfaccia',
  'settings.zoomHint': 'Scala tutta l’interfaccia e i contenuti dei provider. La scelta viene salvata automaticamente.',
  'app.brand': 'Glaia',
  'app.dismissStatus': 'Chiudi il messaggio',
  'app.welcomeTitle': 'Benvenuto in Glaia',
  'app.welcomeBody':
    'Seleziona un provider dalla sidebar per aprirlo qui. Le sessioni restano locali, isolate e persistenti per ciascun provider.',
  'app.providerArea': 'Area provider',
  'app.providerContent': 'Contenuto provider',
  'app.providerCatalog': 'Catalogo provider',
  'app.providersAvailable': 'Provider AI disponibili',
  'app.navCommands': 'Comandi di navigazione provider',

  'sidebar.providers': 'Provider',
  'sidebar.empty': 'Nessun provider configurato.',
  'sidebar.add': '+ Aggiungi provider',
  'sidebar.import': 'Importa',
  'sidebar.importAria': 'Importa catalogo provider',
  'sidebar.export': 'Esporta',
  'sidebar.exportAria': 'Esporta catalogo provider',
  'sidebar.about': 'Informazioni',
  'sidebar.aboutAria': 'Informazioni su Glaia',
  'sidebar.settings': 'Impostazioni',
  'sidebar.settingsAria': 'Apri impostazioni',
  'sidebar.details': 'Dettagli',
  'sidebar.detailsAria': 'Dettagli del provider {name}',

  'toolbar.back': 'Indietro',
  'toolbar.forward': 'Avanti',
  'toolbar.reload': 'Ricarica',
  'toolbar.hardReload': 'Ricarica forzata',
  'toolbar.hardReloadAria': 'Ricarica ignorando la cache',
  'toolbar.home': 'Home',
  'toolbar.homeAria': 'Torna alla pagina iniziale del provider',
  'toolbar.openExternal': 'Apri nel browser',
  'toolbar.openExternalAria': 'Apri nel browser di sistema',
  'toolbar.loading': 'Caricamento…',

  'settings.title': 'Impostazioni',
  'settings.theme': 'Tema',
  'settings.themeSystem': 'Segui il sistema',
  'settings.themeLight': 'Chiaro',
  'settings.themeDark': 'Scuro',
  'settings.locale': 'Lingua',
  'settings.localeHint': 'La lingua cambia appena la scegli.',
  'settings.localeIt': 'Italiano',
  'settings.localeEn': 'English',
  'settings.compactSidebar': 'Sidebar compatta',
  'settings.reducedMotion': 'Riduci animazioni (accessibilità)',
  'settings.confirmReset': 'Chiedi conferma prima di rimuovere o resettare un provider',
  'settings.showLabels': 'Mostra etichette nei provider',
  'settings.localNote':
    'Glaia salva tutti i dati in locale. Nessuna telemetria, nessun backend remoto.',
  'settings.reportBug': 'Segnala un bug',
  'settings.reportBugHint':
    'Apre il programma mail di sistema con i log recenti nel corpo del messaggio.',
  'settings.reportBugFailed': 'Impossibile aprire il programma mail',
  'settings.close': 'Chiudi',
  'settings.updateFailed': 'Aggiornamento fallito',
  'assistants.title': 'Assistenti IA',
  'assistants.intro': 'Un assistente su questo computer, come Claude o Codex, può gestire i provider della barra laterale. Pagine, conversazioni e accessi dei provider restano sempre fuori dalla sua portata.',
  'assistants.access': 'Cosa può fare',
  'assistants.off': 'Niente',
  'assistants.read': 'Leggere il catalogo',
  'assistants.write': 'Leggere e modificare il catalogo',
  'assistants.offHint': 'Nessun assistente può collegarsi.',
  'assistants.readHint': 'Vede nome, indirizzo, nota e permessi di ogni provider.',
  'assistants.writeHint': 'Può anche aggiungere, modificare, ordinare e mostrare i provider. Non può eliminarli, né spostare un provider su un altro sito.',
  'assistants.preparing': 'Preparo la configurazione…',
  'assistants.unavailable': 'La configurazione non è disponibile. Riavvia Glaia e riprova.',
  'assistants.app': 'Assistente da collegare',
  'assistants.format.claude': 'Claude Code',
  'assistants.format.codex': 'Codex',
  'assistants.format.json': 'Claude Desktop, Gemini CLI e altri',
  'assistants.formatHint.claude': 'Incolla il comando in un terminale. Se Glaia è già collegata, prima esegui: claude mcp remove --scope user glaia',
  'assistants.formatHint.codex': 'Aggiungi queste righe in fondo a ~/.codex/config.toml. Se ci sono già, sostituiscile.',
  'assistants.formatHint.json': 'Unisci questo testo al file di configurazione dell’assistente: claude_desktop_config.json per Claude Desktop, ~/.gemini/settings.json per Gemini CLI.',
  'assistants.config': 'Configurazione da copiare',
  'assistants.copy': 'Copia',
  'assistants.copied': 'Copiata',
  'assistants.notice': 'Ciò che l’assistente legge qui arriva all’azienda che lo gestisce.',

  'about.title': 'Informazioni su Glaia',
  'about.version': 'Versione',
  'about.license': 'Licenza',
  'about.licenseBody':
    'AGPL-3.0-only. Il codice sorgente è disponibile e ogni modifica deve essere condivisa con la stessa licenza.',
  'about.intro':
    'Glaia è un AI Workspace Desktop open source che consente di usare in un unico ambiente una lista curata di provider AI web, mantenendo le sessioni isolate e persistenti per provider.',
  'about.principlesTitle': 'Principi chiave',
  'about.principleLocal': 'Local-first e privacy by design',
  'about.principleA11y': 'Accessibilità WCAG 2.2 AA come baseline',
  'about.principleSecurity': 'Sicurezza: sandbox + contextIsolation + default deny',
  'about.principleTransparency':
    'Trasparenza: nessun bypass dei provider, nessuna telemetria',
  'about.credit':
    'Glaia è un progetto open source di © Lorenzo De Marco (Lorenzo DM). Se ti è utile, puoi sostenerlo con una donazione.',
  'about.support': 'Sostieni Glaia',
  'about.supportFailed': 'Impossibile aprire il browser. Puoi donare da paypal.me/lorenzodemarco92.',
  'about.versionLine': '{version} © Lorenzo DM - 2026',
  'about.close': 'Chiudi',

  'form.editTitle': 'Modifica provider',
  'form.createTitle': 'Aggiungi provider',
  'form.name': 'Nome provider',
  'form.namePlaceholder': 'es. ChatGPT',
  'form.id': 'Identificativo (id)',
  'form.idPlaceholder': 'es. chatgpt',
  'form.idHint':
    'Solo lettere minuscole, numeri e trattini. Immutabile dopo la creazione.',
  'form.url': 'URL iniziale (https)',
  'form.urlPlaceholder': 'https://chatgpt.com/',
  'form.partition': 'Partition di sessione',
  'form.partitionPlaceholder': 'persist:provider.chatgpt.default',
  'form.partitionHint': 'Deve iniziare con persist:provider.',
  'form.permissions': 'Permessi del provider',
  'form.allowPopups': 'Consenti popup',
  'form.allowNotifications': 'Consenti notifiche',
  'form.allowClipboardRead': 'Consenti lettura appunti',
  'form.allowClipboardWrite': 'Consenti scrittura appunti',
  'form.cancel': 'Annulla',
  'form.saving': 'Salvataggio…',
  'form.saveChanges': 'Salva modifiche',
  'form.saveProvider': 'Salva provider',
  'form.errGeneric': 'Errore durante il salvataggio',
  'form.errIdRequired': 'Identificativo provider obbligatorio',
  'form.errNameRequired': 'Inserisci un nome per il provider',
  'form.errIdTaken': 'Esiste già un provider con questo identificativo: scegline un altro',
  'form.errUrlInvalid': 'Inserisci un indirizzo completo, per esempio https://chat.example.com/',
  'form.errHttps': 'L’URL iniziale deve usare https',
  'form.errPartition': 'La partition deve iniziare con "persist:provider."',

  'details.identifier': 'Identificativo',
  'details.startUrl': 'URL iniziale',
  'details.partition': 'Partition di sessione',
  'details.permissions': 'Permessi attivi',
  'details.permPopup': 'popup',
  'details.permNotifications': 'notifiche',
  'details.permClipboardRead': 'lettura appunti',
  'details.permClipboardWrite': 'scrittura appunti',
  'details.permNone': 'nessuno',
  'details.resetHint':
    'Azzerare i dati locali cancella cookie, cache e accesso di questo provider su questo computer. Quello che è nel tuo account resta.',
  'details.resetLocal': 'Azzera dati locali',
  'details.remove': 'Rimuovi dal catalogo',
  'details.edit': 'Modifica',
  'details.close': 'Chiudi',

  'confirm.deleteTitle': 'Rimuovere {name} dal catalogo?',
  'confirm.deleteBody':
    'Il provider esce dalla barra laterale. Il tuo accesso resta salvato su questo computer: per cancellare anche quello, azzera prima i dati locali.',
  'confirm.resetTitle': 'Azzerare i dati locali di {name}?',
  'confirm.resetBody':
    'Cookie, cache e dati salvati dal sito su questo computer vengono cancellati: dovrai accedere di nuovo. Quello che è nel tuo account resta.',

  'loadError.title': '{name} non si è caricato',
  'loadError.offline': 'Il computer non è connesso a internet. Controlla la rete e riprova.',
  'loadError.certificate': 'Il certificato del sito non è valido, quindi Glaia non lo apre: qualcuno potrebbe leggere quello che scrivi.',
  'loadError.other': 'Il sito non ha risposto. Può essere fermo per un momento, oppure l’indirizzo del provider non è giusto.',
  'loadError.retry': 'Riprova',

  'status.providerCreated': 'Provider "{name}" creato',
  'status.providerUpdated': 'Provider "{name}" aggiornato',
  'status.providerRemoved': 'Provider "{name}" rimosso',
  'status.sessionReset': 'Dati locali di "{name}" cancellati',
  'status.catalogExported': 'Catalogo esportato',
  'status.importResult':
    'Importati: {imported}, aggiornati: {updated}, scartati: {skipped}',
  'status.importFailed': 'Importazione fallita',

  'appeal.title': 'Glaia resta libera grazie a chi la usa',
  'appeal.body1':
    'Glaia è gratuita e open source (AGPL-3.0). Non mostra pubblicità, non chiede un account e non raccoglie dati: le tue sessioni restano sul tuo computer.',
  'appeal.body2':
    'La sviluppo e la mantengo da solo, nel tempo libero, per Linux, Windows e macOS. Ogni donazione, anche piccola, diventa tempo per correggere errori, stare al passo con i provider e costruire le prossime funzioni.',
  'appeal.usage.lastMonth.one': 'Il mese scorso hai aperto i tuoi provider AI 1 volta con Glaia.',
  'appeal.usage.lastMonth.other': 'Il mese scorso hai aperto i tuoi provider AI {count} volte con Glaia.',
  'appeal.usage.total.one': 'Finora hai aperto i tuoi provider AI 1 volta con Glaia.',
  'appeal.usage.total.other': 'Finora hai aperto i tuoi provider AI {count} volte con Glaia.',
  'appeal.usage.catalog.one': 'Il tuo catalogo raccoglie 1 provider AI in un’unica finestra.',
  'appeal.usage.catalog.other': 'Il tuo catalogo raccoglie {count} provider AI in un’unica finestra.',
  'appeal.valuesLabel': 'Cosa sostieni',
  'appeal.value.noAds': 'Niente pubblicità, niente tracciamento',
  'appeal.value.local': 'Sessioni e impostazioni restano sul tuo computer',
  'appeal.value.free': 'Ogni aggiornamento è gratuito, per tutti',
  'appeal.amountsLabel': 'Scegli un importo',
  'appeal.amount.5': 'Una sera di correzioni',
  'appeal.amount.10': 'Una nuova funzione più vicina',
  'appeal.amount.25': 'Un mese di manutenzione su tre sistemi',
  'appeal.amount.50': 'Uno sprint di sviluppo',
  'appeal.amountAria': '{amount}, {impact}: dona su PayPal',
  'appeal.amountAriaSuggested': '{amount}, {impact}, suggerito: dona su PayPal',
  'appeal.suggested': 'Suggerito',
  'appeal.otherAmount': 'Altro importo',
  'appeal.paypalNote':
    'Il pagamento avviene su PayPal, nel browser. Glaia non riceve i tuoi dati di pagamento.',
  'appeal.upcomingLabel': 'In arrivo',
  'appeal.upcoming.secondAccount': 'un secondo account dello stesso provider, con la sua sessione separata',
  'sidebar.reorderHint':
    'Alt+Freccia su e Alt+Freccia giù spostano il provider selezionato; si può anche trascinare. Ctrl+1…9 apre i primi nove.',
  'sidebar.moved': '{name} spostato in posizione {position} di {total}.',
  'sidebar.moveFailed': 'Impossibile salvare il nuovo ordine dei provider. Riprova.',
  'sidebar.shortcutTitle': '{name} ({shortcut})',
  'details.position': 'Posizione',
  'details.positionValue': '{position} di {total}',
  'details.moveUp': 'Sposta su',
  'details.moveDown': 'Sposta giù',
  'switcher.title': 'Passa a un provider',
  'switcher.inputLabel': 'Cerca un provider',
  'switcher.placeholder': 'Cerca un provider…',
  'switcher.listLabel': 'Provider',
  'switcher.active': 'Aperto',
  'switcher.empty': 'Nessun provider corrisponde a «{query}».',
  'switcher.noProviders': 'Il catalogo è vuoto: aggiungi un provider dalla barra laterale.',
  'switcher.keyEnter': 'Invio',
  'switcher.hintMove': 'scegli',
  'switcher.hintOpen': 'apri',
  'switcher.count.one': '1 provider',
  'switcher.count.other': '{count} provider',
  'appeal.signature': 'Lorenzo, sviluppatore di Glaia',
  'appeal.footnote':
    'Questo messaggio compare una volta al mese. Glaia funziona allo stesso modo, che tu doni o no.',
  'appeal.notNow': 'Non ora',
  'appeal.closeAria': 'Chiudi l’invito',
  'appeal.thanksTitle': 'Grazie di cuore',
  'appeal.thanksBody':
    'La pagina di PayPal si è aperta nel browser. Il tuo sostegno tiene viva Glaia.',
  'appeal.thanksClose': 'Torna a Glaia',
  'appeal.donateFailed':
    'Impossibile aprire il browser. Puoi donare da paypal.me/lorenzodemarco92.',

  'update.title': 'È ora di aggiornare Glaia',
  'update.body':
    'Stai usando Glaia {version}, costruita il {date}: ha più di sei mesi. Nel frattempo possono essere uscite correzioni di sicurezza, adattamenti ai cambiamenti dei provider e nuove funzioni.',
  'update.privacy':
    'Glaia non controlla gli aggiornamenti da sola e non contatta nessun server: per questo te lo ricorda ogni sei mesi. Se hai già aggiornato da un’altra parte, puoi chiudere questo messaggio.',
  'update.how': 'Come aggiornare',
  'update.channel.linux-package':
    'Se hai aggiunto il repository di Glaia, aggiorna dal gestore pacchetti (per esempio «sudo apt update && sudo apt upgrade» oppure «sudo dnf upgrade»). Altrimenti scarica il pacchetto DEB o RPM più recente dalla pagina delle release.',
  'update.channel.appimage':
    'Scarica la nuova AppImage dalla pagina delle release e usala al posto di quella attuale.',
  'update.channel.windows':
    'Scarica il nuovo installer dalla pagina delle release ed eseguilo: aggiorna la versione installata.',
  'update.channel.macos':
    'Scarica il nuovo DMG dalla pagina delle release e trascina Glaia nella cartella Applicazioni, sostituendo la versione attuale.',
  'update.channel.other': 'Scarica la versione più recente dalla pagina delle release.',
  'update.dataSafe': 'Impostazioni, catalogo e sessioni restano al loro posto dopo l’aggiornamento.',
  'update.footnote':
    'Compare al massimo una volta ogni sei mesi, solo se la versione in uso ha più di sei mesi.',
  'update.later': 'Più tardi',
  'update.openReleases': 'Apri la pagina delle release',
  'update.closeAria': 'Chiudi il promemoria',
  'update.opened': 'La pagina delle release si è aperta nel browser.',
  'update.openFailed':
    'Impossibile aprire il browser. Le release sono su github.com/LorenzoElSalserito/Glaia/releases.',
}

const en: Messages = {
  'settings.zoom': 'Interface zoom',
  'settings.zoomHint': 'Scales the entire interface and provider content. Your choice is saved automatically.',
  'app.brand': 'Glaia',
  'app.dismissStatus': 'Close the message',
  'app.welcomeTitle': 'Welcome to Glaia',
  'app.welcomeBody':
    'Pick a provider from the sidebar to open it here. Sessions stay local, isolated and persistent per provider.',
  'app.providerArea': 'Provider area',
  'app.providerContent': 'Provider content',
  'app.providerCatalog': 'Provider catalog',
  'app.providersAvailable': 'Available AI providers',
  'app.navCommands': 'Provider navigation commands',

  'sidebar.providers': 'Providers',
  'sidebar.empty': 'No providers configured.',
  'sidebar.add': '+ Add provider',
  'sidebar.import': 'Import',
  'sidebar.importAria': 'Import provider catalog',
  'sidebar.export': 'Export',
  'sidebar.exportAria': 'Export provider catalog',
  'sidebar.about': 'About',
  'sidebar.aboutAria': 'About Glaia',
  'sidebar.settings': 'Settings',
  'sidebar.settingsAria': 'Open settings',
  'sidebar.details': 'Details',
  'sidebar.detailsAria': 'Details for provider {name}',

  'toolbar.back': 'Back',
  'toolbar.forward': 'Forward',
  'toolbar.reload': 'Reload',
  'toolbar.hardReload': 'Hard reload',
  'toolbar.hardReloadAria': 'Reload ignoring cache',
  'toolbar.home': 'Home',
  'toolbar.homeAria': 'Go to provider home page',
  'toolbar.openExternal': 'Open in browser',
  'toolbar.openExternalAria': 'Open in system browser',
  'toolbar.loading': 'Loading…',

  'settings.title': 'Settings',
  'settings.theme': 'Theme',
  'settings.themeSystem': 'Follow system',
  'settings.themeLight': 'Light',
  'settings.themeDark': 'Dark',
  'settings.locale': 'Language',
  'settings.localeHint': 'The language changes as soon as you pick it.',
  'settings.localeIt': 'Italiano',
  'settings.localeEn': 'English',
  'settings.compactSidebar': 'Compact sidebar',
  'settings.reducedMotion': 'Reduce motion (accessibility)',
  'settings.confirmReset': 'Ask before removing or resetting a provider',
  'settings.showLabels': 'Show provider labels',
  'settings.localNote':
    'Glaia stores all data locally. No telemetry, no remote backend.',
  'settings.reportBug': 'Report a bug',
  'settings.reportBugHint':
    'Opens the system mail app with recent logs in the message body.',
  'settings.reportBugFailed': 'Unable to open the mail app',
  'settings.close': 'Close',
  'settings.updateFailed': 'Update failed',
  'assistants.title': 'AI assistants',
  'assistants.intro': 'An assistant on this computer, such as Claude or Codex, can manage the providers in the sidebar. Pages, conversations and sign-ins of the providers always stay out of its reach.',
  'assistants.access': 'What it may do',
  'assistants.off': 'Nothing',
  'assistants.read': 'Read the catalog',
  'assistants.write': 'Read and change the catalog',
  'assistants.offHint': 'No assistant can connect.',
  'assistants.readHint': 'It sees the name, address, note and permissions of each provider.',
  'assistants.writeHint': 'It can also add, change, order and show providers. It cannot delete them, nor move a provider to another site.',
  'assistants.preparing': 'Preparing the configuration…',
  'assistants.unavailable': 'The configuration is not available. Restart Glaia and try again.',
  'assistants.app': 'Assistant to connect',
  'assistants.format.claude': 'Claude Code',
  'assistants.format.codex': 'Codex',
  'assistants.format.json': 'Claude Desktop, Gemini CLI and others',
  'assistants.formatHint.claude': 'Paste the command into a terminal. If Glaia is already connected, first run: claude mcp remove --scope user glaia',
  'assistants.formatHint.codex': 'Add these lines at the end of ~/.codex/config.toml. If they are already there, replace them.',
  'assistants.formatHint.json': 'Merge this text into the configuration file of the assistant: claude_desktop_config.json for Claude Desktop, ~/.gemini/settings.json for Gemini CLI.',
  'assistants.config': 'Configuration to copy',
  'assistants.copy': 'Copy',
  'assistants.copied': 'Copied',
  'assistants.notice': 'What the assistant reads here is sent to the company that runs it.',

  'about.title': 'About Glaia',
  'about.version': 'Version',
  'about.license': 'License',
  'about.licenseBody':
    'AGPL-3.0-only. Source code is available and every modification must be shared under the same license.',
  'about.intro':
    'Glaia is an open-source AI Workspace Desktop that lets you use a curated list of web AI providers in one place, keeping sessions isolated and persistent per provider.',
  'about.principlesTitle': 'Core principles',
  'about.principleLocal': 'Local-first and privacy by design',
  'about.principleA11y': 'WCAG 2.2 AA accessibility baseline',
  'about.principleSecurity': 'Security: sandbox + contextIsolation + default deny',
  'about.principleTransparency':
    'Transparency: no provider bypass, no telemetry',
  'about.credit':
    'Glaia is an open-source project by © Lorenzo De Marco (Lorenzo DM). If it helps you, you can support it with a donation.',
  'about.support': 'Support Glaia',
  'about.supportFailed': 'Unable to open the browser. You can donate at paypal.me/lorenzodemarco92.',
  'about.versionLine': '{version} © Lorenzo DM - 2026',
  'about.close': 'Close',

  'form.editTitle': 'Edit provider',
  'form.createTitle': 'Add provider',
  'form.name': 'Provider name',
  'form.namePlaceholder': 'e.g. ChatGPT',
  'form.id': 'Identifier (id)',
  'form.idPlaceholder': 'e.g. chatgpt',
  'form.idHint':
    'Lowercase letters, digits and dashes only. Immutable after creation.',
  'form.url': 'Start URL (https)',
  'form.urlPlaceholder': 'https://chatgpt.com/',
  'form.partition': 'Session partition',
  'form.partitionPlaceholder': 'persist:provider.chatgpt.default',
  'form.partitionHint': 'Must start with persist:provider.',
  'form.permissions': 'Provider permissions',
  'form.allowPopups': 'Allow popups',
  'form.allowNotifications': 'Allow notifications',
  'form.allowClipboardRead': 'Allow clipboard read',
  'form.allowClipboardWrite': 'Allow clipboard write',
  'form.cancel': 'Cancel',
  'form.saving': 'Saving…',
  'form.saveChanges': 'Save changes',
  'form.saveProvider': 'Save provider',
  'form.errGeneric': 'Error while saving',
  'form.errIdRequired': 'Provider identifier is required',
  'form.errNameRequired': 'Enter a name for the provider',
  'form.errIdTaken': 'A provider with this identifier already exists: choose another one',
  'form.errUrlInvalid': 'Enter a full address, for example https://chat.example.com/',
  'form.errHttps': 'Start URL must use https',
  'form.errPartition': 'Partition must start with "persist:provider."',

  'details.identifier': 'Identifier',
  'details.startUrl': 'Start URL',
  'details.partition': 'Session partition',
  'details.permissions': 'Active permissions',
  'details.permPopup': 'popup',
  'details.permNotifications': 'notifications',
  'details.permClipboardRead': 'clipboard read',
  'details.permClipboardWrite': 'clipboard write',
  'details.permNone': 'none',
  'details.resetHint':
    'Resetting the local data deletes the cookies, cache and sign-in of this provider on this computer. What is in your account stays.',
  'details.resetLocal': 'Reset local data',
  'details.remove': 'Remove from catalog',
  'details.edit': 'Edit',
  'details.close': 'Close',

  'confirm.deleteTitle': 'Remove {name} from the catalog?',
  'confirm.deleteBody':
    'The provider leaves the sidebar. Your sign-in stays saved on this computer: to delete that too, reset the local data first.',
  'confirm.resetTitle': 'Reset the local data of {name}?',
  'confirm.resetBody':
    'Cookies, cache and what the site saved on this computer are deleted: you will have to sign in again. What is in your account stays.',

  'loadError.title': '{name} did not load',
  'loadError.offline': 'This computer is not connected to the internet. Check the network and try again.',
  'loadError.certificate': 'The certificate of the site is not valid, so Glaia does not open it: someone could read what you type.',
  'loadError.other': 'The site did not answer. It may be down for a moment, or the address of the provider may be wrong.',
  'loadError.retry': 'Try again',

  'status.providerCreated': 'Provider "{name}" created',
  'status.providerUpdated': 'Provider "{name}" updated',
  'status.providerRemoved': 'Provider "{name}" removed',
  'status.sessionReset': 'Local data of "{name}" deleted',
  'status.catalogExported': 'Catalog exported',
  'status.importResult':
    'Imported: {imported}, updated: {updated}, skipped: {skipped}',
  'status.importFailed': 'Import failed',

  'appeal.title': 'Glaia stays free thanks to the people who use it',
  'appeal.body1':
    'Glaia is free and open source (AGPL-3.0). It shows no ads, needs no account and collects no data: your sessions stay on your computer.',
  'appeal.body2':
    'I build and maintain it on my own, in my spare time, for Linux, Windows and macOS. Every donation, however small, becomes time to fix bugs, keep up with the providers and build what comes next.',
  'appeal.usage.lastMonth.one': 'Last month you opened your AI providers once with Glaia.',
  'appeal.usage.lastMonth.other': 'Last month you opened your AI providers {count} times with Glaia.',
  'appeal.usage.total.one': 'So far you have opened your AI providers once with Glaia.',
  'appeal.usage.total.other': 'So far you have opened your AI providers {count} times with Glaia.',
  'appeal.usage.catalog.one': 'Your catalog keeps 1 AI provider in a single window.',
  'appeal.usage.catalog.other': 'Your catalog keeps {count} AI providers in a single window.',
  'appeal.valuesLabel': 'What you support',
  'appeal.value.noAds': 'No ads, no tracking',
  'appeal.value.local': 'Sessions and settings stay on your computer',
  'appeal.value.free': 'Every update is free, for everyone',
  'appeal.amountsLabel': 'Choose an amount',
  'appeal.amount.5': 'An evening of bug fixes',
  'appeal.amount.10': 'A new feature, sooner',
  'appeal.amount.25': 'A month of upkeep on three systems',
  'appeal.amount.50': 'A development sprint',
  'appeal.amountAria': '{amount}, {impact}: donate on PayPal',
  'appeal.amountAriaSuggested': '{amount}, {impact}, suggested: donate on PayPal',
  'appeal.suggested': 'Suggested',
  'appeal.otherAmount': 'Another amount',
  'appeal.paypalNote':
    'Payment happens on PayPal, in your browser. Glaia never receives your payment details.',
  'appeal.upcomingLabel': 'Coming next',
  'appeal.upcoming.secondAccount': 'a second account of the same provider, with its own separate session',
  'sidebar.reorderHint':
    'Alt+Up arrow and Alt+Down arrow move the selected provider; dragging works too. Ctrl+1…9 opens the first nine.',
  'sidebar.moved': '{name} moved to position {position} of {total}.',
  'sidebar.moveFailed': 'Unable to save the new provider order. Try again.',
  'sidebar.shortcutTitle': '{name} ({shortcut})',
  'details.position': 'Position',
  'details.positionValue': '{position} of {total}',
  'details.moveUp': 'Move up',
  'details.moveDown': 'Move down',
  'switcher.title': 'Go to a provider',
  'switcher.inputLabel': 'Search for a provider',
  'switcher.placeholder': 'Search for a provider…',
  'switcher.listLabel': 'Providers',
  'switcher.active': 'Open',
  'switcher.empty': 'No provider matches "{query}".',
  'switcher.noProviders': 'The catalog is empty: add a provider from the sidebar.',
  'switcher.keyEnter': 'Enter',
  'switcher.hintMove': 'choose',
  'switcher.hintOpen': 'open',
  'switcher.count.one': '1 provider',
  'switcher.count.other': '{count} providers',
  'appeal.signature': 'Lorenzo, Glaia developer',
  'appeal.footnote':
    'This message appears once a month. Glaia works the same whether you donate or not.',
  'appeal.notNow': 'Not now',
  'appeal.closeAria': 'Close the appeal',
  'appeal.thanksTitle': 'Thank you so much',
  'appeal.thanksBody':
    'The PayPal page has opened in your browser. Your support keeps Glaia going.',
  'appeal.thanksClose': 'Back to Glaia',
  'appeal.donateFailed':
    'Unable to open the browser. You can donate at paypal.me/lorenzodemarco92.',

  'update.title': 'Time to update Glaia',
  'update.body':
    'You are using Glaia {version}, built on {date}: it is more than six months old. Security fixes, adjustments to provider changes and new features may have come out since.',
  'update.privacy':
    'Glaia does not check for updates on its own and contacts no server: that is why it reminds you every six months. If you have already updated elsewhere, you can close this message.',
  'update.how': 'How to update',
  'update.channel.linux-package':
    'If you added the Glaia repository, update from your package manager (for example "sudo apt update && sudo apt upgrade" or "sudo dnf upgrade"). Otherwise download the latest DEB or RPM package from the release page.',
  'update.channel.appimage':
    'Download the new AppImage from the release page and use it instead of the current one.',
  'update.channel.windows':
    'Download the new installer from the release page and run it: it updates the installed version.',
  'update.channel.macos':
    'Download the new DMG from the release page and drag Glaia into Applications, replacing the current version.',
  'update.channel.other': 'Download the latest version from the release page.',
  'update.dataSafe': 'Settings, catalog and sessions stay in place after the update.',
  'update.footnote':
    'Shown at most once every six months, and only when the version in use is more than six months old.',
  'update.later': 'Later',
  'update.openReleases': 'Open the release page',
  'update.closeAria': 'Close the reminder',
  'update.opened': 'The release page has opened in your browser.',
  'update.openFailed':
    'Unable to open the browser. Releases are at github.com/LorenzoElSalserito/Glaia/releases.',
}

const tables: Record<Locale, Messages> = { it, en }

function format(template: string, vars?: VarMap): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (_, k) =>
    vars[k] !== undefined ? String(vars[k]) : `{${k}}`
  )
}

export function translate(
  locale: Locale,
  key: string,
  vars?: VarMap
): string {
  const table = tables[locale] ?? tables.it
  const template = table[key] ?? tables.it[key] ?? key
  return format(template, vars)
}

interface I18nContextValue {
  locale: Locale
  t: (key: string, vars?: VarMap) => string
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'it',
  t: (key) => key,
})

export function I18nProvider({
  locale,
  children,
}: {
  locale: Locale
  children: React.ReactNode
}): JSX.Element {
  const t = useCallback(
    (key: string, vars?: VarMap): string => translate(locale, key, vars),
    [locale]
  )

  const value = useMemo(() => ({ locale, t }), [locale, t])
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useT(): I18nContextValue['t'] {
  return useContext(I18nContext).t
}

export function useLocale(): Locale {
  return useContext(I18nContext).locale
}
