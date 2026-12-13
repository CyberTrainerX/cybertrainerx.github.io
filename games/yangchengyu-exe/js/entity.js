import * as THREE from 'three';

export class Entity {
    constructor(scene, isYCY = false, name = "玩家") {
        this.scene = scene;
        this.isYCY = isYCY;
        this.name = name;
        this.group = new THREE.Group();
        scene.add(this.group);
        this.parts = {}; 
        this.phase = 0;
        this.build();
    }

    build() {
        // 恢复经典红色火柴人
        if (this.isYCY) {
            const mat = new THREE.MeshLambertMaterial({ color: 0xff2b3d });
            
            this.parts.body = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.2, 8), mat);
            this.parts.body.position.y = 1.0;
            this.group.add(this.parts.body);

            this.parts.head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 16), mat);
            this.parts.head.position.y = 1.8;
            this.group.add(this.parts.head);

            const limbGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.9, 6);
            limbGeo.translate(0, -0.45, 0); 

            this.parts.armL = new THREE.Mesh(limbGeo, mat);
            this.parts.armL.position.set(-0.15, 1.45, 0);
            this.parts.armL.rotation.z = 0.3;
            this.group.add(this.parts.armL);

            this.parts.armR = new THREE.Mesh(limbGeo, mat);
            this.parts.armR.position.set(0.15, 1.45, 0);
            this.parts.armR.rotation.z = -0.3;
            this.group.add(this.parts.armR);

            this.parts.legL = new THREE.Mesh(limbGeo, mat);
            this.parts.legL.position.set(-0.1, 0.45, 0);
            this.group.add(this.parts.legL);

            this.parts.legR = new THREE.Mesh(limbGeo, mat);
            this.parts.legR.position.set(0.1, 0.45, 0);
            this.group.add(this.parts.legR);

            const nameCanvas = document.createElement('canvas');
            nameCanvas.width = 256; nameCanvas.height = 64;
            const nCtx = nameCanvas.getContext('2d');
            nCtx.fillStyle = '#ff4757'; nCtx.font = 'bold 36px sans-serif'; nCtx.textAlign = 'center';
            nCtx.fillText("杨承谕", 128, 48);
            const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(nameCanvas), depthTest: false, transparent: true }));
            sprite.position.y = 2.4; sprite.scale.set(2, 0.5, 1);
            this.group.add(sprite);
        } else {
            // 普通玩家
            const mat = new THREE.MeshLambertMaterial({ color: 0x4af0b0 });
            const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.8, 4, 8), mat);
            mesh.position.y = 0.8;
            this.group.add(mesh);

            const canvas = document.createElement('canvas');
            canvas.width = 256; canvas.height = 64;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#4af0b0'; ctx.font = 'bold 36px sans-serif'; ctx.textAlign = 'center';
            ctx.fillText(this.name, 128, 48);
            const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), depthTest: false, transparent: true }));
            sprite.position.y = 1.8; sprite.scale.set(2, 0.5, 1);
            this.group.add(sprite);
        }
    }

    setPos(x, z) { this.group.position.set(x, 0, z); }

    updateAnim(dt, speed) {
        if (!this.isYCY) return;
        this.phase += dt * speed * 10;
        if (this.parts.armL) {
            this.parts.armL.rotation.x = Math.sin(this.phase) * 0.8;
            this.parts.armR.rotation.x = -Math.sin(this.phase) * 0.8;
            this.parts.legL.rotation.x = -Math.sin(this.phase) * 0.8;
            this.parts.legR.rotation.x = Math.sin(this.phase) * 0.8;
        }
    }
}

// ★ 新增：独立的 3D 道具生成器
export class ItemMesh {
    static create(type, scene, x, z) {
        const group = new THREE.Group();
        group.position.set(x, 1, z);
        
        if (type === 'shoes') {
            // 加速鞋：两只小鞋子
            const mat = new THREE.MeshLambertMaterial({ color: 0x4af0b0 });
            const geo = new THREE.BoxGeometry(0.3, 0.15, 0.6);
            const shoe1 = new THREE.Mesh(geo, mat);
            shoe1.position.set(-0.2, 0, 0);
            const shoe2 = new THREE.Mesh(geo, mat);
            shoe2.position.set(0.2, 0, 0.2);
            group.add(shoe1, shoe2);
        } else if (type === 'flash') {
            // 闪光弹：黄色发光球体
            const mat = new THREE.MeshLambertMaterial({ color: 0xffe74a, emissive: 0xaa8800 });
            const ball = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 16), mat);
            group.add(ball);
        } else if (type === 'trap') {
            // 陷阱：紫色扁平圆盘
            const mat = new THREE.MeshLambertMaterial({ color: 0xb27aff });
            const base = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.1, 16), mat);
            group.add(base);
        }

        // 悬浮光环
        const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, side: THREE.DoubleSide });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 16), glowMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = -0.8; // 放在脚底
        group.add(ring);

        scene.add(group);
        return group;
    }
}
