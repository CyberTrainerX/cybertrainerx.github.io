function encodeRemainingLength(len) {
  const bytes = [];
  do {
    let b = len % 128;
    len = Math.floor(len / 128);
    if (len > 0) b |= 128;
    bytes.push(b);
  } while (len > 0);
  return bytes;
}

function strToUtf8(str) {
  return new TextEncoder().encode(str);
}

class RawMqttClient {
  constructor(url, clientId, onConnect, onMessage) {
    this.url = url;
    this.clientId = clientId;
    this.onConnect = onConnect;
    this.onMessage = onMessage;
    this.ws = null;
    this.connected = false;
    this.closed = false;
    this.recvBuf = new Uint8Array(0);
    this.keepTimer = null;
    this.reconnectTimer = null;
  }

  connect() {
    if (this.closed) return;
    try {
      this.ws = new WebSocket(this.url, ['mqtt']);
      this.ws.binaryType = 'arraybuffer';

      this.ws.onopen = () => {
        this.sendConnectPacket();
      };
      this.ws.onmessage = (ev) => {
        const incoming = new Uint8Array(ev.data);
        const merged = new Uint8Array(this.recvBuf.length + incoming.length);
        merged.set(this.recvBuf);
        merged.set(incoming, this.recvBuf.length);
        this.recvBuf = merged;
        this.parsePackets();
      };
      this.ws.onerror = () => {};
      this.ws.onclose = () => {
        this.connected = false;
        if (this.keepTimer) { clearInterval(this.keepTimer); this.keepTimer = null; }
        if (!this.closed) {
          this.reconnectTimer = setTimeout(() => this.connect(), 2500);
        }
      };
    } catch (e) {
      if (!this.closed) this.reconnectTimer = setTimeout(() => this.connect(), 2500);
    }
  }

  sendConnectPacket() {
    const cidBytes = strToUtf8(this.clientId);
    const vh = [
      0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, // "MQTT"
      0x04, // 3.1.1
      0x02, // Clean Session
      0x00, 0x3c // keepalive 60s
    ];
    const payload = [ (cidBytes.length >> 8) & 255, cidBytes.length & 255, ...cidBytes ];
    const remLen = encodeRemainingLength(vh.length + payload.length);
    const packet = new Uint8Array([0x10, ...remLen, ...vh, ...payload]);
    this.ws.send(packet);
  }

  subscribe(topic) {
    if (!this.ws || this.ws.readyState !== 1) return;
    const tBytes = strToUtf8(topic);
    const payload = [
      0x00, 0x01, // packetId
      (tBytes.length >> 8) & 255, tBytes.length & 255, ...tBytes,
      0x00 // QoS 0
    ];
    const remLen = encodeRemainingLength(payload.length);
    const packet = new Uint8Array([0x82, ...remLen, ...payload]);
    try { this.ws.send(packet); } catch (e) {}
  }

  publish(topic, text) {
    if (!this.ws || this.ws.readyState !== 1) return;
    const tBytes = strToUtf8(topic);
    const pBytes = strToUtf8(text);
    const body = [
      (tBytes.length >> 8) & 255, tBytes.length & 255, ...tBytes,
      ...pBytes
    ];
    const remLen = encodeRemainingLength(body.length);
    const packet = new Uint8Array([0x30, ...remLen, ...body]);
    try { this.ws.send(packet); } catch (e) {}
  }

  parsePackets() {
    let offset = 0;
    const buf = this.recvBuf;
    while (offset < buf.length) {
      if (offset + 2 > buf.length) break;
      const header = buf[offset];
      let mult = 1, remLen = 0, pos = offset + 1;
      let completeLen = false;
      while (pos < buf.length) {
        const b = buf[pos++];
        remLen += (b & 127) * mult;
        if ((b & 128) === 0) { completeLen = true; break; }
        mult *= 128;
        if (mult > 128 * 128 * 128) break;
      }
      if (!completeLen || pos + remLen > buf.length) break;

      const packet = buf.slice(pos, pos + remLen);
      offset = pos + remLen;
      this.handlePacket(header, packet);
    }
    this.recvBuf = buf.slice(offset);
  }

  handlePacket(header, packet) {
    const type = (header >> 4) & 15;
    if (type === 2) { // CONNACK
      this.connected = true;
      if (this.keepTimer) clearInterval(this.keepTimer);
      this.keepTimer = setInterval(() => {
        if (this.ws && this.ws.readyState === 1) {
          try { this.ws.send(new Uint8Array([0xc0, 0x00])); } catch (e) {}
        }
      }, 25000);
      if (this.onConnect) this.onConnect();
    } else if (type === 3) { // PUBLISH
      const qos = (header >> 1) & 3;
      let pos = 0;
      const tLen = (packet[pos] << 8) | packet[pos + 1];
      pos += 2;
      const topic = new TextDecoder().decode(packet.slice(pos, pos + tLen));
      pos += tLen;
      if (qos > 0) pos += 2;
      const payload = new TextDecoder().decode(packet.slice(pos));
      if (this.onMessage) this.onMessage(topic, payload);
    }
  }

  close() {
    this.closed = true;
    if (this.keepTimer) clearInterval(this.keepTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      try { this.ws.close(); } catch (e) {}
      this.ws = null;
    }
    this.connected = false;
  }
}

export class NetworkManager {
  constructor() {
    this.playerId = 'p_' + Math.random().toString(36).substring(2, 9);
    this.others = {};
    this.mqtt = null;
    this.bc = null;
    this.topic = 'ycy_school_v10_room';
    this.connected = false;
    this.currentSeed = null;
    this.hostId = null;
    this.seenMsgIds = new Set();

    this.onJoin = null;
    this.onLeave = null;
    this.onMove = null;
    this.onSeed = null;
    this.onEvent = null;

    this._onUnload = () => { this.disconnect(); };
    window.addEventListener('pagehide', this._onUnload);
    window.addEventListener('beforeunload', this._onUnload);
  }

  connect(name, isYCY, mode = 'mp') {
    if (mode === 'sp') return;
    this.disconnect();

    // 1. 同浏览器多标签极速通道
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.bc = new BroadcastChannel(this.topic);
        this.bc.onmessage = (e) => this.handleMsg(e.data);
      }
    } catch (e) {}

    // 2. 跨设备原生 WebSocket MQTT
    try {
      const clientId = 'ycy_' + this.playerId + '_' + Math.floor(Math.random() * 999);
      this.mqtt = new RawMqttClient(
        'wss://broker.emqx.io:8084/mqtt',
        clientId,
        () => {
          this.connected = true;
          this.mqtt.subscribe(this.topic);
          this.send({ type: 'join', id: this.playerId, name, isYCY, reqState: true });
        },
        (topic, payload) => {
          if (topic !== this.topic) return;
          try { this.handleMsg(JSON.parse(payload)); } catch (e) {}
        }
      );
      this.mqtt.connect();
    } catch (e) {}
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
    if (this.mqtt && this.mqtt.connected) {
      try { this.mqtt.publish(this.topic, JSON.stringify(packet)); } catch (e) {}
    }
  }

  disconnect() {
    if (this.bc) {
      try { this.bc.close(); } catch (e) {}
      this.bc = null;
    }
    if (this.mqtt) {
      try {
        this.send({ type: 'leave', id: this.playerId });
        this.mqtt.close();
      } catch (e) {}
      this.mqtt = null;
    }
    this.connected = false;
  }

  // 600ms 刷掉挂机玩家（切后台时豁免，防误杀）
  checkTimeout() {
    if (typeof document !== 'undefined' && document.hidden) return;
    const now = Date.now();
    for (const id in this.others) {
      if (now - this.others[id].lastSeen > 600) {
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
