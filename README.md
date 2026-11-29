# Il Tavolo Rotondo

Gioco di carte 2D da browser ispirato a *The Traitors*: Fedeli contro Traditori, attorno allo stesso tavolo.

- **Pass-and-play**: amici sullo stesso telefono, che si passano il dispositivo per le scelte segrete.
- **Bot**: riempiono i posti vuoti. Puoi giocare da solo (tu + bot) o in gruppo misto.
- **Salvataggio automatico**: la partita si salva a ogni fase; se chiudi e riapri, compare "Riprendi la partita".
- Carte, sfondo e suoni generati in codice (Canvas 2D + Web Audio): nessun asset esterno.

## Come si gioca

1. Ognuno riceve in segreto una carta: **Fedele** o **Traditore**. I Traditori si conoscono.
2. **Missione**: un capo missione (a turno) sceglie una squadra di circa metà tavolo. Solo la squadra gioca carte coperte: l'Oro riempie il montepremi, il Sabotaggio (solo Traditori) lo svuota. Un sabotaggio significa che il colpevole è in squadra.
3. **Premi segreti** a chi ha dato oro: **Scudo** (salva da un omicidio), **Pugnale** (voto doppio), **Lanterna** (di notte illumini due persone e scopri se tra loro c'è un Traditore).
4. **Tavolo Rotondo**: "Cosa sappiamo", il 📜 **Taccuino** (squadre, voti, ruoli rivelati, prove contro ognuno) e l'**Interrogatorio** dei bot, che rispondono con le prove... e a volte si tradiscono. Poi si vota in segreto e il bandito rivela il ruolo.
5. **Notte**: i Traditori uccidono un Fedele (lo Scudo lo salva) oppure, dopo aver perso un compagno, reclutano qualcuno con una lettera.
6. **Fuoco finale**: quando restate in pochi, si vota se chiudere. Se tutti dicono basta e c'è ancora un Traditore, il montepremi è suo.

## Sviluppo

```bash
npm install
npm run dev          # server locale
npm test             # logica + 600 partite simulate di soli bot
npm run build        # build per GitHub Pages (base /tavolo-rotondo/)
npm run build:single # un unico file HTML autonomo
```

Stack: TypeScript, Vite, Canvas 2D, Web Audio. Deploy automatico su GitHub Pages da `main`.
