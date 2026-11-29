# Il Tavolo Rotondo

Gioco di carte 2D da browser ispirato a *The Traitors*: Fedeli contro Traditori, attorno allo stesso tavolo.

- **Pass-and-play**: amici sullo stesso telefono, che si passano il dispositivo per le scelte segrete.
- **Bot**: riempiono i posti vuoti. Puoi giocare da solo (tu + bot) o in gruppo misto.
- Carte, sfondo e suoni generati in codice (Canvas 2D + Web Audio): nessun asset esterno.

## Come si gioca

1. Ognuno riceve in segreto una carta: **Fedele** o **Traditore**. I Traditori si conoscono.
2. **Missione**: tutti giocano una carta coperta. L'Oro riempie il montepremi, il Sabotaggio (solo Traditori) lo svuota. Se riesce, uno **Scudo** o un **Pugnale** va in segreto a chi ha dato oro.
3. **Tavolo Rotondo**: si discute a voce, poi si vota in segreto chi bandire. Il bandito rivela il ruolo. Il Pugnale fa valere doppio un voto.
4. **Notte**: i Traditori uccidono un Fedele (lo Scudo lo salva) oppure, dopo aver perso un compagno, reclutano qualcuno con una lettera.
5. **Fuoco finale**: quando restate in pochi, si vota se chiudere. Se tutti dicono basta e c'è ancora un Traditore, il montepremi è suo.

## Sviluppo

```bash
npm install
npm run dev          # server locale
npm test             # logica + 600 partite simulate di soli bot
npm run build        # build per GitHub Pages (base /tavolo-rotondo/)
npm run build:single # un unico file HTML autonomo
```

Stack: TypeScript, Vite, Canvas 2D, Web Audio. Deploy automatico su GitHub Pages da `main`.
