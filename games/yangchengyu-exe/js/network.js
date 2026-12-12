
export class NetworkManager {
    constructor() {
        this.playerId = Math.random().toString(36).substring(2, 9);
        this.others = {}; // 存储其他玩家数据
        this.onJoin = null;
        this.onLeave = null;
        this.onMove = null;
        this.client = null;
        this.topic = "ycy_game_room_globle_001"; // 唯一的全局房间号
    }

    connect(name, isYCY) {
        // 连接免费公共 MQTT 服务器 (支持 WebSocket)
        this.client = mqtt.connect('wss://broker.emqx.io:8084/mqtt');

        this.client.on('connect', () => {
            console.log("已连接云端，加入房间:", this.topic);
            this.client.subscribe(this.topic);
            // 广播自己加入
            this.send({ type: 'join', id: this.playerId, name, isYCY });
        });

        this.client.on('message', (topic, message) => {
            if (topic !== this.topic) return;
            try {
                const data = JSON.parse(message.toString());
                this.handleMsg(data);
            } catch (e) { console.error("消息解析失败", e); }
        });
    }

    disconnect() {
        if (this.client) {
            this.send({ type: 'leave', id: this.playerId });
            this.client.end(); // 被大亖即退连
            this.client = null;
        }
    }

    send(data) {
        if (this.client && this.client.connected) {
            data.sender = this.playerId;
            this.client.publish(this.topic, JSON.stringify(data));
        }
    }

    handleMsg(data) {
        if (data.sender === this.playerId) return; // 过滤自己发出的消息

        if (data.type === 'join') {
            this.others[data.id] = { name: data.name, isYCY: data.isYCY };
            if (this.onJoin) this.onJoin(data.id, data);
            // 告诉新来的人我在哪
            this.send({ type: 'sync_req', id: this.playerId }); 
        } 
        else if (data.type === 'leave') {
            delete this.others[data.id];
            if (this.onLeave) this.onLeave(data.id);
        } 
        else if (data.type === 'move') {
            if (this.others[data.id]) {
                if (this.onMove) this.onMove(data.id, data);
            }
        }
    }
}
