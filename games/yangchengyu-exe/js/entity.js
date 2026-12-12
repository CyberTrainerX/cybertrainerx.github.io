// js/entity.js
import * as THREE from 'three';

export class Entity {
    constructor(scene, isYCY = false, name = "玩家") {
        this.scene = scene;
        this.isYCY = isYCY;
        this.name = name;
        this.speed = isYCY ? 5.5 : 4.5;
        this.group = new THREE.Group();
        scene.add(this.group);
        this.yaw = 0;
        this.isStunned = false;
        this.slowTimer = 0;
        this.build();
    }

    build() {
        const color = this.isYCY ? 0xff2b3d : 0x4af0b0;
        const mat = new THREE.MeshLambertMaterial({ color }); // 用 Lambert 材质更省性能

        if (this.isYCY) {
            const body = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.2, 6), mat);
            body.position.y = 1.0;
            const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 8), mat);
            head.position.y = 1.8;
            this.group.add(body, head);
        } else {
            const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.8, 4, 8), mat);
            mesh.position.y = 0.8;
            this.group.add(mesh);
        }

        // 头顶名字（取消 Shadow 和深度测试，提性能）
        const canvas = document.createElement('canvas');
        canvas.width = 256; canvas.height = 64;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = this.isYCY ? '#ff4757' : '#4af0b0';
        ctx.font = 'bold 40px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(this.isYCY ? "杨承谕" : this.name, 128, 48);
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false, transparent: true }));
        sprite.position.y = 2.4; 
        sprite.scale.set(2, 0.5, 1);
        this.group.add(sprite);
    }

    setPos(x, z) { this.group.position.set(x, 0, z); }
}
