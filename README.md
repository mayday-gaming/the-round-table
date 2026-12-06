# Il Tavolo Rotondo

Gioca: https://mayday-gaming.github.io/the-round-table/

Gioco di carte 2D da browser ispirato a *The Traitors*: Fedeli contro Traditori, attorno allo stesso tavolo.

- **Stanza online**: uno schermo al centro del tavolo (tablet, TV, telefono) e ognuno entra col proprio telefono da QR o codice di 4 lettere. Ruolo, carte, voti e scelte notturne arrivano sul telefono di ognuno, tutti in contemporanea. I telefoni si collegano direttamente allo schermo del tavolo (WebRTC via PeerJS): nessun server di gioco. Se un telefono si spegne, si riaggancia da solo; se non torna, lo schermo del tavolo può giocare quel turno al suo posto.
- **Pass-and-play**: amici sullo stesso telefono, che si passano il dispositivo per le scelte segrete. Funziona anche offline.
- **Bot**: riempiono i posti vuoti. Puoi giocare da solo (tu + bot) o in gruppo misto.
- **Salvataggio automatico**: la partita si salva a ogni fase; se chiudi e riapri, compare "Riprendi la partita".
- Niente emoji: icone, carte, sfondo e suoni sono disegnati o generati in codice (Canvas 2D + Web Audio): nessun asset esterno.

## Come si gioca

1. Ognuno riceve in segreto una carta: **Fedele** o **Traditore**. I Traditori si conoscono.
2. **Missione**: un capo missione (a turno) sceglie una squadra di circa metà tavolo. Solo la squadra gioca carte coperte: l'Oro riempie il montepremi, il Sabotaggio (solo Traditori) lo svuota. Un sabotaggio significa che il colpevole è in squadra.
3. **Premi segreti** a chi ha dato oro: **Scudo** (salva da un omicidio), **Pugnale** (voto doppio), **Lanterna** (di notte illumini due persone e scopri se tra loro c'è un Traditore).
4. **Tavolo Rotondo**: "Cosa sappiamo", il **Taccuino** (squadre, voti, ruoli rivelati, prove contro ognuno) e l'**Interrogatorio** dei bot, che rispondono con le prove... e a volte si tradiscono. Poi si vota in segreto e il bandito rivela il ruolo.
5. **Notte**: i Traditori uccidono un Fedele (lo Scudo lo salva) oppure, dopo aver perso un compagno, reclutano qualcuno con una lettera.
6. **Fuoco finale**: quando restate in pochi, si vota se chiudere. Se tutti dicono basta e c'è ancora un Traditore, il montepremi è suo.

## Cosa rende ogni partita diversa

- **Eventi del castello**: ogni giorno una carta cambia le regole (Tempesta, Banchetto, Voto a Catena, Luna Piena, Testimone, Nebbia, Specchio).
- **Sei tipi di prova**, ognuno rivela un indizio diverso:
  - *Precisione* (lancetta): risultato anonimo, i Traditori possono sbagliare apposta.
  - *Catena*: si gioca in ordine; il primo sabotaggio spezza la corda in un tratto di tre persone.
  - *Barche*: squadra divisa in coppie; si sa quale barca è affondata.
  - *Indovinelli*: le risposte di ognuno sono lette davanti a tutti.
  - *Memoria*: i punteggi di ognuno sono pubblici.
  - *Testimoni*: ognuno vede in segreto la carta di un compagno, e al tavolo può dirlo… o mentire.
- **Ultime parole e diario**: chi viene bandito lascia un nome prima di rivelare il ruolo; i bot uccisi lasciano un diario con il loro sospetto.
- **Tavolo vivo**: i bot si accusano, si rispondono e si accodano; reagiscono quando vengono votati.
- **Bot con carattere**: sospettoso, chiacchierone, freddo, permaloso, diplomatico, teatrale. Ognuno parla a modo suo, sbaglia più o meno nel giudicare e si lega al dito le accuse in modo diverso.
- **Strumenti del Traditore**: ogni notte un'azione d'ombra (incastrare qualcuno con un indizio falso, identico a quelli veri del castello, oppure rubare un oggetto), la scelta tra omicidio e veleno (muore la mattina dopo, lo Scudo non basta) e un segnale segreto per il voto che solo i compagni vedono. I Fedeli possono vegliare e a volte sentono passi nei corridoi.
- **Situazioni al Tavolo**: durante la discussione succedono cose a cui reagire o da lasciar correre: due bot che si sussurrano (chiedete di cosa parlavano: due Traditori spesso raccontano versioni diverse), patti di non aggressione, domande dirette («tu chi voti?»), gesti nervosi, liti in cui schierarsi. Promesse e patti vengono controllati al voto.
- **Movimenti**: il taccuino mostra chi vota sempre con chi, e chi votava come un Traditore poi smascherato.
- **Bugie da smascherare**: il gioco ricorda tutto ciò che viene dichiarato al tavolo e lo confronta con il taccuino. Chi cambia versione su una carta vista, si inventa un voto o vota chi aveva detto di difendere viene segnalato con una contraddizione, che pesa sulla credibilità.

## Sviluppo

```bash
npm install
npm run dev          # server locale
npm test             # logica + 600 partite simulate di soli bot
npm run build        # build per GitHub Pages (base /the-round-table/)
npm run build:single # un unico file HTML autonomo (solo passa-e-gioca: la stanza online richiede la rete)
```

Per provare la stanza senza rete, in più schede dello stesso browser: aggiungi `?net=local` all'indirizzo dello schermo del tavolo.

```bash
```

Stack: TypeScript, Vite, Canvas 2D, Web Audio. Deploy automatico su GitHub Pages da `main`.
