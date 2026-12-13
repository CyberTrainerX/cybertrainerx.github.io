export class NetworkManager {
    constructor() {
        this.playerId = Math.random().toString(36).substring(2, 9);
        this.others = {};
        this.onJoin = null;
        this.onLeave = null;
        this.onMove = null;
        this.onSeed = null;
        this.onItemTaken = null; // 道具被捡走
        this.client = null;
        this.topic = "ycy_game_school_001";
        this.currentSeed = null;
    }

    connect(name, isYCY) {
        if (typeof mqtt === 'undefined') return;
        this.client = mqtt.connect('wss://broker.emqx.io:8084/mqtt', {
            clientId: 'ycy_' + this.playerId, reconnectPeriod: 2000
        });

        this.client.on('connect', () => {
            this.client.subscribe(this.topic);
            this.send({ type: 'join', id: this.playerId, name, isYCY, requestSeed: true });
        });

        this.client.on('message', (topic, message) => {
            if (topic !== this.topic) return;
            try { this.handleMsg(JSON.parse(message.toString())); } catch (e) {}
        });
    }

    broadcastSeed(seed) {
        this.currentSeed = seed;
        this.send({ type: 'sendSeed', seed: seed });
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
            if (data.requestSeed && this.currentSeed !== null) {
                this.send({ type: 'sendSeed', seed: this.currentSeed });
            }
        } 
        else if (data.type === 'sendSeed') {
            if (this.onSeed) this.onSeed(data.seed);
        }
        else if (data.type === 'item_taken') {
            if (this.onItemTaken) this.onItemTaken(data.itemId);
        }
        else if (data.type === 'leave') {
            delete this.others[data.id];
            if (this.onLeave) this.onLeave(data.id);
        } 
        else if (data.type === 'move') {
            if (this.others[data.id] && this.onMove) this.onMove(data.id, data);
        }
    }
}
