export class NetworkManager {
  constructor() {
    this.playerId = 'p_' + Math.random().toString(36).substring(2, 9);
    this.others = {};
    this.client = null;
    this.topic = 'ycy_school_room_v3_2026';
    this.connected = false;
    this.currentSeed = null;
    this.hostId = null;
    this.lastSyncTime = 0;
    // 事件回调
    this.onJoin = null;
    this.onLeave = null;
    this.onMove = null;
    this.onSeed = null;
    this.onEvent = null; // item_taken, stun, trap, gun_hit, start_chase
  }

  connect(name, isYCY, mode = 'mp') {
    if (mode === 'sp' || typeof mqtt === 'undefined') return;
    this.client = mqtt.connect('wss://broker.emqx.io:8084/mqtt', {
      clientId: 'ycy_' + this.playerId + '_' + Math.floor(Math.random() * 999),
      keepalive: 20,
      reconnectPeriod: 2000,
      connectTimeout: 5000
    });
    this.client.on('connect', () => {
      this.connected = true;
      this.client.subscribe(this.topic);
      this.send({ type: 'join', id: this.playerId, name, isYCY, reqSeed: true, t: Date.now() });
    });
    this.client.on('message', (topic, payload) => {
      if (topic !== this.topic) return;
      try {
        const data = JSON.parse(payload.toString());
        this.handleMsg(data);
      } catch (e) {}
    });
  }

  broadcastSeed(seed) {
    this.currentSeed = seed;
    this.hostId = this.playerId;
    this.send({ type: 'seed', seed, hostId: this.playerId });
  }

  send(data) {
    if (this.client && this.client.connected) {
      data.sender = this.playerId;
      this.client.publish(this.topic, JSON.stringify(data));
    }
  }

  disconnect() {
    if (this.client) {
      this.send({ type: 'leave', id: this.playerId });
      try { this.client.end(true); } catch (e) {}
      this.client = null;
      this.connected = false;
    }
  }

  // 每帧由 main.js 调用：600ms 没心跳就刷掉挂机玩家
  checkTimeout() {
    const now = Date.now();
    for (const id in this.others) {
      if (now - this.others[id].lastSeen > 600) {
        delete this.others[id];
        if (this.onLeave) this.onLeave(id);
      }
    }
  }

  handleMsg(data) {
    if (data.sender === this.playerId) return;
    if (data.type === 'join') {
      // 防止位置未同步时显示在(0,0)角落：仅当有有效坐标才建实体
      this.others[data.id] = {
        id: data.id,
        name: data.name || '玩家',
        isYCY: !!data.isYCY,
        x: undefined,
        z: undefined,
        rot: 0,
        lastSeen: Date.now()
      };
      if (this.currentSeed !== null && data.reqSeed) {
        this.send({ type: 'seed', seed: this.currentSeed, hostId: this.hostId || this.playerId });
      }
      if (this.onJoin) this.onJoin(data.id, this.others[data.id]);
      // 立刻回发当前位置
      this.send({ type: 'ping', id: this.playerId, t: Date.now() });
    } else if (data.type === 'seed') {
      if (this.currentSeed === null && this.onSeed) {
        this.currentSeed = data.seed;
        this.hostId = data.hostId;
        this.onSeed(data.seed);
      }
    } else if (data.type === 'leave') {
      delete this.others[data.id];
      if (this.onLeave) this.onLeave(data.id);
    } else if (data.type === 'move') {
      if (!this.others[data.id]) {
        this.others[data.id] = { id: data.id, name: data.name || '玩家', isYCY: !!data.isYCY, x: data.x, z: data.z, rot: data.rot, lastSeen: Date.now() };
        if (this.onJoin) this.onJoin(data.id, this.others[data.id]);
      }
      const o = this.others[data.id];
      o.x = data.x;
      o.z = data.z;
      o.rot = data.rot || 0;
      o.lastSeen = Date.now();
      if (this.onMove) this.onMove(data.id, o);
    } else if (data.type === 'ping') {
      if (this.others[data.id]) this.others[data.id].lastSeen = Date.now();
    } else if (data.type === 'event') {
      if (this.others[data.sender]) this.others[data.sender].lastSeen = Date.now();
      if (this.onEvent) this.onEvent(data);
    }
  }
}
