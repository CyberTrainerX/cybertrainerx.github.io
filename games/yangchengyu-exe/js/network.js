export class NetworkManager {
  constructor() {
    this.playerId = 'p_' + Math.random().toString(36).substring(2, 9);
    this.others = {};
    this.client = null;
    this.bc = null;
    this.topic = 'ycy_school_v7_room';
    this.connected = false;
    this.currentSeed = null;
    this.hostId = null;
    this.seenMsgIds = new Set();

    this.onJoin = null;
    this.onLeave = null;
    this.onMove = null;
    this.onSeed = null;
    this.onEvent = null;
  }

  loadMqtt(cb) {
    if (typeof window.mqtt !== 'undefined') return cb();
    const urls = [
      'https://unpkg.com/mqtt@5.3.4/dist/mqtt.min.js',
      'https://cdn.jsdelivr.net/npm/mqtt@5.3.4/dist/mqtt.min.js'
    ];
    let idx = 0;
    const tryLoad = () => {
      if (idx >= urls.length) return;
      const s = document.createElement('script');
      s.src = urls[idx++];
      s.async = true;
      s.onload = () => cb();
      s.onerror = () => tryLoad();
      document.head.appendChild(s);
    };
    tryLoad();
  }

  connect(name, isYCY, mode = 'mp') {
    if (mode === 'sp') return;
    this.disconnect();

    // 1. 同浏览器标签页极速通道
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.bc = new BroadcastChannel(this.topic);
        this.bc.onmessage = (e) => this.handleMsg(e.data);
      }
    } catch (e) {}

    // 2. 异步加载 MQTT 做跨设备联机（加载失败也不影响同浏览器联机）
    this.loadMqtt(() => {
      if (!this.bc && typeof window.mqtt === 'undefined') return;
      try {
        this.client = window.mqtt.connect('wss://broker.emqx.io:8084/mqtt', {
          clientId: 'ycy_' + this.playerId + '_' + Date.now(),
          keepalive: 30,
          reconnectPeriod: 4000,
          connectTimeout: 5000,
          clean: true
        });

        this.client.on('connect', () => {
          this.connected = true;
          this.client.subscribe(this.topic);
          this.send({ type: 'join', id: this.playerId, name, isYCY, reqState: true });
        });
        this.client.on('error', () => {});
        this.client.on('close', () => { this.connected = false; });
        this.client.on('message', (topic, payload) => {
          if (topic !== this.topic) return;
          try { this.handleMsg(JSON.parse(payload.toString())); } catch (e) {}
        });
      } catch (e) {}
    });
  }

  broadcastSeed(seed, stateSnapshot = null) {
    this.currentSeed = seed;
    this.hostId = this.playerId;
    this.send({ type: 'seed', seed, hostId: this.playerId, players: stateSnapshot || this.others });
  }

  send(data) {
    const mid = this.playerId + '_' + Math.random().toString(36).substring(2, 7);
    const packet = { ...data, sender: this.playerId, mid };

    if (this.bc) {
      try { this.bc.postMessage(packet); } catch (e) {}
    }
    if (this.client && this.client.connected) {
      try { this.client.publish(this.topic, JSON.stringify(packet)); } catch (e) {}
    }
  }

  disconnect() {
    if (this.bc) {
      try { this.bc.close(); } catch (e) {}
      this.bc = null;
    }
    if (this.client) {
      try {
        this.send({ type: 'leave', id: this.playerId });
        this.client.end(true);
      } catch (e) {}
      this.client = null;
    }
    this.connected = false;
  }

  checkTimeout() {
    if (typeof document !== 'undefined' && document.hidden) return;
    const now = Date.now();
    for (const id in this.others) {
      if (now - this.others[id].lastSeen > 800) {
        delete this.others[id];
        if (this.onLeave) this.onLeave(id);
      }
    }
  }

  handleMsg(data) {
    if (!data || data.sender === this.playerId) return;
    if (data.mid && this.seenMsgIds.has(data.mid)) return;
    if (data.mid) {
      this.seenMsgIds.add(data.mid);
      if (this.seenMsgIds.size > 250) this.seenMsgIds.clear();
    }

    if (data.type === 'join') {
      const isNew = !this.others[data.id];
      this.others[data.id] = {
        id: data.id,
        name: data.name || '玩家',
        isYCY: !!data.isYCY,
        x: this.others[data.id]?.x,
        z: this.others[data.id]?.z,
        rot: this.others[data.id]?.rot || 0,
        lastSeen: Date.now()
      };
      if (this.currentSeed !== null && data.reqState) {
        this.send({ type: 'seed', seed: this.currentSeed, hostId: this.hostId || this.playerId, players: this.others });
      }
      if (isNew && this.onJoin) this.onJoin(data.id, this.others[data.id]);
    } else if (data.type === 'seed') {
      if (this.currentSeed === null && this.onSeed) {
        this.currentSeed = data.seed;
        this.hostId = data.hostId;
        if (data.players) {
          for (const pid in data.players) {
            if (pid !== this.playerId) this.others[pid] = data.players[pid];
          }
        }
        this.onSeed(data.seed);
      }
    } else if (data.type === 'leave') {
      if (this.others[data.id]) {
        delete this.others[data.id];
        if (this.onLeave) this.onLeave(data.id);
      }
    } else if (data.type === 'move') {
      if (typeof data.x !== 'number' || typeof data.z !== 'number' || isNaN(data.x) || isNaN(data.z)) return;
      let rec = this.others[data.id];
      if (!rec) {
        rec = {
          id: data.id,
          name: data.name || '玩家',
          isYCY: !!data.isYCY,
          x: data.x,
          z: data.z,
          rot: data.rot || 0,
          lastSeen: Date.now()
        };
        this.others[data.id] = rec;
        if (this.onJoin) this.onJoin(data.id, rec);
      }
      rec.name = data.name || rec.name;
      rec.isYCY = !!data.isYCY;
      rec.x = data.x;
      rec.z = data.z;
      rec.rot = data.rot || 0;
      rec.lastSeen = Date.now();
      if (this.onMove) this.onMove(data.id, rec);
    } else if (data.type === 'event') {
      if (this.others[data.sender]) this.others[data.sender].lastSeen = Date.now();
      if (this.onEvent) this.onEvent(data);
    }
  }
}
