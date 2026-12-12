// js/network.js
export class NetworkManager {
    constructor() {
        this.playerId = Math.random().toString(36).substring(2, 9);
        this.others = {};
        this.onJoin = null;
        this.onLeave = null;
        this.onMove = null;
        this.client = null;
        this.topic = "ycy_game_room_globle_001";
        this.isConnected = false;
    }

    connect(name, isYCY) {
        if (typeof mqtt === 'undefined') {
            console.warn("MQTT 未加载，已切换为单机模式");
            return; // 单机降级，不影响玩
        }
        try {
            this.client = mqtt.connect('wss://broker.emqx.io:8084/mqtt', {
                clientId: 'ycy_' + this.playerId, reconnectPeriod: 2000, connectTimeout: 5000
            });
            this.client.on('connect', () => {
                this.isConnected = true;
                this.client.subscribe(this.topic);
                this.send({ type: 'join', id: this.playerId, name, isYCY });
            });
            this.client.on('message', (topic, message) => {
                if (topic !== this.topic) return;
                try { this.handleMsg(JSON.parse(message.toString())); } catch (e) {}
            });
        } catch(e) {
            console.warn("MQTT连接失败，单机模式运行");
        }
    }

    disconnect() {
        if (this.client) {
            this.send({ type: 'leave', id: this.playerId });
            this.client.end(true); this.client = null;
        }
    }

    send(data) {
        if (this.client && this.client.connected) {
            data.sender = this.playerId;
            this.client.publish(this.topic, JSON.stringify(data));
        }
    }

    handleMsg(data) {
        if (data.sender === this.playerId) return;
        if (data.type === 'join') {
            this.others[data.id] = { name: data.name, isYCY: data.isYCY };
            if (this.onJoin) this.onJoin(data.id, data);
            this.send({ type: 'sync_req', id: this.playerId }); 
        } else if (data.type === 'leave') {
            delete this.others[data.id];
            if (this.onLeave) this.onLeave(data.id);
        } else if (data.type === 'move') {
            if (this.others[data.id] && this.onMove) this.onMove(data.id, data);
        }
    }
}
