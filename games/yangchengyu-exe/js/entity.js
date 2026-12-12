// js/entity.js
import * as THREE from 'three';

export class Entity {
    constructor(scene, isYCY = false, name = "玩家", avatarUrl = "") {
        this.scene = scene;
        this.isYCY = isYCY;
        this.speed = isYCY ? 6.5 : 5.0;
        this.group = new THREE.Group();
        this.name = name;
        scene.add(this.group);
        this.yaw = 0;
        this.build(avatarUrl);
    }

    build(avatarUrl) {
        const color = this.isYCY ? 0xff2b3d : 0x4af0b0;
        const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });

        if (this.isYCY) {
            // 杨承谕：火柴人造型
            const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.2, 8), mat);
            body.position.y = 1.0;
            const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 16), mat);
            head.position.y = 1.8;
            this.group.add(body, head);
        } else {
            // 普通玩家胶囊体
            const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.8, 4, 8), mat);
            mesh.position.y = 0.8;
            this.group.add(mesh);
        }

        // 头顶名字与头像贴图
        const canvas = document.createElement('canvas');
        canvas.width = 512; canvas.height = 256;
        const ctx = canvas.getContext('2d');
        
        if (avatarUrl) {
            const img = new Image();
            img.crossOrigin = "Anonymous";
            img.src = avatarUrl;
            img.onload = () => {
                // 画头像
                ctx.save();
                ctx.beginPath();
                ctx.arc(256, 60, 50, 0, Math.PI * 2);
                ctx.clip();
                ctx.drawImage(img, 206, 10, 100, 100);
                ctx.restore();
                this.drawText(ctx);
            };
            img.onerror = () => this.drawText(ctx);
        } else {
            this.drawText(ctx);
        }
        
        this.texture = new THREE.CanvasTexture(canvas);
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, depthTest: false }));
        sprite.position.y = 2.6; 
        sprite.scale.set(3, 1.5, 1);
        this.group.add(sprite);
    }

    drawText(ctx) {
        ctx.fillStyle = this.isYCY ? 'rgba(255,0,0,0.5)' : 'rgba(0,255,150,0.5)';
        ctx.fillRect(0, 0, 512, 256);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 60px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(this.name, 256, 180);
        if (this.isYCY) {
            ctx.fillStyle = '#ffdd00';
            ctx.font = 'bold 40px sans-serif';
            ctx.fillText("[ 本尊 ]", 256, 230);
        }
        this.texture = new THREE.CanvasTexture(ctx.canvas);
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
