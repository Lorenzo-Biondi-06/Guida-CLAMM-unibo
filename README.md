# Guida CLAMM — Management e Marketing (UniBo)

Scheletro base del sito per raccogliere in modo progressivo guide pratiche, strategie d'esame, info sui docenti e feedback reali per il corso di laurea **Management e Marketing (CLAMM, Classe L-18)** dell'Università di Bologna.

## Filosofia del progetto
Questo progetto **cresce insieme alla carriera universitaria**:
- Non nasce come PDF statico o raccolta di dispense altrui.
- Ogni insegnamento parte con i **dati ufficiali UniBo A.A. 2026/2027** (marcato chiaramente come `In aggiornamento`).
- Man mano che l'autore (o amici fidati) sostiene un esame, la scheda viene aggiornata con:
  1. **Piano A — Per tempo** (strategia per un voto alto)
  2. **Piano B — All'ultimo** (strategia ad alta resa per passarlo in pochi giorni)
  3. **Svolgimento & Controllo** (modalità, durata, materiali ammessi, gestione aula/sorveglianza, rigore del prof — *nessuna guida per copiare*)
  4. **Libri & Risorse** (quali testi e capitoli servono davvero vs quali saltare — *nessun PDF piratato*)
  5. **Domande & Tranelli** (domande ricorrenti e consigli post-esame)

## Design system
- Costruito con **iOS 27 Liquid Glass** (`resources/ios27-foundation.css`, `resources/ios27-refraction.js`, `resources/sf-symbols-kit.svg`) + **colori ufficiali UniBo** (`#bb2e29` Rosso UniBo, `#7a161b` Borgogna, `#1d2d44` Blu profondo).
- Parità completa Light / Dark mode e slider live per la trasparenza del vetro (pulsante **Info & Vetro** in alto a destra).

## Struttura file
```text
Guida-CLAMM-unibo/
├── index.html       # Shell principale (iOS 27 Liquid Glass + Tab Bar Dock + Unified Sheets)
├── styles.css       # Palette ufficiale UniBo + adattamento responsive
├── app.js           # Ricerca, filtri, modale schede e tracker personale (localStorage)
├── resources/       # Kit zero-dipendenze iOS 27 (CSS, rifrazione SVG/molle, SF Symbols)
├── data/
│   └── courses.js   # Catalogo unico degli insegnamenti CLAMM (A.A. 2026/27)
└── README.md
```

## Come aprire il sito in locale
Per caricare correttamente i moduli JS e gli SF Symbols, avvia un mini server locale nella cartella:
```bash
python -m http.server 8080
```
e apri `http://localhost:8080` nel browser.

## Come aggiornare un esame (flusso a sforzo minimo)
1. Dopo un esame (tuo o di un amico), scrivi qui in chat le info grezze anche disordinate.
2. L'agente aggiorna la voce corrispondente in `data/courses.js`, imposta `status: "disponibile"`, aggiorna `lastUpdated` e compila i campi HTML delle tab.

## Roadmap futura (anti-condivisione)
Quando il catalogo avrà le prime schede complete pronte per essere distribuite/vendute:
- Integrazione autenticazione **senza password** tramite **Magic Link / OTP solo su email `@studio.unibo.it`** (es. Supabase Auth free tier).
- Limite di **sessione singola attiva** (se si accede da un nuovo dispositivo, la sessione precedente si scollega).
- Watermark discreto con l'email dell'utente autenticato.
- Sincronizzazione del tracker personale degli esami sul profilo.

## Fonti ufficiali dei dati base
- Corso: https://corsi.unibo.it/laurea/ManagementMarketing
- Insegnamenti: https://corsi.unibo.it/laurea/ManagementMarketing/insegnamenti
- Piano didattico A.A. 2026/2027 (codice `6613`): https://corsi.unibo.it/laurea/ManagementMarketing/insegnamenti/piano/2026/6613/000/000/2026
