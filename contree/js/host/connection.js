// Interface « Connection » que l'interface utilise, en solo comme en ligne.
//
// Événements émis (on(type, cb)) :
//   'view'     (view)            vue complète du joueur (voir TableHost.viewFor)
//   'lobby'    (lobby)           état du salon (en ligne uniquement, avant/pendant la partie)
//   'status'   ({ state, direct, detail })  state: 'connecting'|'online'|'reconnecting'|'offline'
//   'reaction' ({ seat, emoji })
//   'error'    ({ message })
//
// Méthodes :
//   act(action)        jouer / enchérir
//   ready()            « Continuer » après une donne
//   react(emoji)       réaction rapide
//   restart()          nouvelle partie (hôte uniquement)
//   close()

export class Emitter {
  constructor() { this.handlers = new Map(); }
  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type).add(fn);
    return () => this.handlers.get(type)?.delete(fn);
  }
  emit(type, payload) {
    const hs = this.handlers.get(type);
    if (hs) for (const fn of [...hs]) {
      try { fn(payload); } catch (e) { console.error(e); }
    }
  }
}

/** Connexion locale à un TableHost (solo, ou l'hôte lui-même en ligne). */
export class LocalConnection extends Emitter {
  constructor(host, seat, { isHost = true } = {}) {
    super();
    this.host = host;
    this.seat = seat;
    this.isHost = isHost;
    this.local = true;
    this.unsub = host.subscribe(() => this.push());
    queueMicrotask(() => {
      this.emit('status', { state: 'online', direct: true });
      this.push();
    });
  }
  push() { this.emit('view', this.host.viewFor(this.seat)); }
  current() { return this.host.viewFor(this.seat); }
  act(action) { return this.host.act(this.seat, action); }
  ready() { return this.host.act(this.seat, { type: 'ready' }); }
  react(emoji) { this.emit('reaction', { seat: this.seat, emoji }); }
  restart() { this.host.restart(); }
  close() { this.unsub?.(); }
}
