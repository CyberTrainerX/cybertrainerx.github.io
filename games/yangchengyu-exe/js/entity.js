import * as THREE from 'three';

export class Entity {
    constructor(scene, isYCY = false, name = "玩家") {
        this.scene = scene;
        this.isYCY = isYCY;
        this.speed = isYCY ? 6.0 : 4.5; // 杨承谕速度快
        this.group = new THREE.Group();
        this.name = name;
        scene.add(this.group);
        this.yaw = 0;
        this.build();
    }

    build() {
        const color = this.isYCY ? 0xff2b3d : 0x4af0b0;
        const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });

        if (this.isYCY) {
            // 杨承谕专属：火柴人造型 + "本人"标签
            const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.2, 8), mat);
            body.position.y = 1.0;
            const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 16), mat);
            head.position.y = 1.8;
            this.group.add(body, head);

            // 头顶名字 (Canvas 贴图)
            const canvas = document.createElement('canvas');
            canvas.width = 256; canvas.height = 128;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = 'rgba(0,0,0,0.7)';
            ctx.fillRect(0, 0, 256, 128);
            ctx.fillStyle = '#ff4757'; 
            ctx.font = 'bold 60px sans-serif'; 
            ctx.textAlign = 'center';
            ctx.fillText("杨承谕", 128, 80);
            if (this.name === "杨承谕") {
                 ctx.fillStyle = '#fff'; 
                 ctx.font = 'bold 40px sans-serif'; 
                 ctx.fillText("[本人]", 128, 120);
            }
            const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false }));
            sprite.position.y = 2.6; 
            sprite.scale.set(2.5, 1.25, 1);
            this.group.add(sprite);
        } else {
            // 普通玩家胶囊体
            const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.8, 4, 8), mat);
            mesh.position.y = 0.8;
            this.group.add(mesh);

            // 玩家名字
            const canvas = document.createElement('canvas');
            canvas.width = 256; canvas.height = 64;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#4af0b0'; ctx.font = 'bold 36px sans-serif'; ctx.textAlign = 'center';
            ctx.fillText(this.name, 128, 48);
            const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false }));
            sprite.position.y = 1.8; sprite.scale.set(2, 0.5, 1);
            this.group.add(sprite);
        }
    }

    setPos(x, z) { this.group.position.set(x, 0, z); }

    move(dx, dz, dt) {
        if (dx !== 0 || dz !== 0) {
            const len = Math.hypot(dx, dz);
            this.group.position.x += (dx / len) * this.speed * dt;
            this.group.position.z += (dz / len) * this.speed * dt;
            this.yaw = Math.atan2(dx, dz);
            this.group.rotation.y = this.yaw;
        }
    }
}
