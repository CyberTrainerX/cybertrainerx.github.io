import * as THREE from 'three';

// 统一火柴人模型（Demo 风格：杨承谕与玩家同款）
export class StickEntity {
  constructor(scene, isYCY = false, name = '玩家', isGhost = false) {
    this.scene = scene;
    this.isYCY = isYCY;
    this.name = name;
    this.group = new THREE.Group();
    this.parts = {};
    this.phase = Math.random() * 6;
    this.isGhost = isGhost; // 本尊视角下的透视模型
    scene.add(this.group);
    this.build();
  }

  build() {
    const bodyColor = this.isYCY ? 0xff2b3d : 0x4af0b0;
    const headColor = this.isYCY ? 0xff6b7a : 0x7b87a8;
    const mat = new THREE.MeshBasicMaterial({
      color: bodyColor,
      transparent: this.isGhost,
      opacity: this.isGhost ? 0.5 : 1.0
    });
    const headMat = new THREE.MeshBasicMaterial({
      color: headColor,
      transparent: this.isGhost,
      opacity: this.isGhost ? 0.55 : 1.0
    });

    // 躯干
    this.parts.torso = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.75, 6), mat);
    this.parts.torso.position.y = 1.0;
    this.group.add(this.parts.torso);

    // 头
    this.parts.head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), headMat);
    this.parts.head.position.y = 1.62;
    this.group.add(this.parts.head);

    // 四肢（旋转支点在顶部）
    const limbGeo = new THREE.CylinderGeometry(0.055, 0.045, 0.72, 6);
    limbGeo.translate(0, -0.36, 0);

    this.parts.armL = new THREE.Mesh(limbGeo, mat);
    this.parts.armL.position.set(-0.12, 1.34, 0);
    this.group.add(this.parts.armL);

    this.parts.armR = new THREE.Mesh(limbGeo, mat);
    this.parts.armR.position.set(0.12, 1.34, 0);
    this.group.add(this.parts.armR);

    this.parts.legL = new THREE.Mesh(limbGeo, mat);
    this.parts.legL.position.set(-0.08, 0.62, 0);
    this.group.add(this.parts.legL);

    this.parts.legR = new THREE.Mesh(limbGeo, mat);
    this.parts.legR.position.set(0.08, 0.62, 0);
    this.group.add(this.parts.legR);

    // 头顶名字牌
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const label = this.isYCY ? (this.name.includes('本尊') ? '杨承谕(本尊)' : '杨承谕') : this.name;
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = 'rgba(0,0,0,0.72)';
    ctx.fillRect(128 - tw / 2 - 14, 8, tw + 28, 48);
    ctx.fillStyle = this.isYCY ? '#ff4757' : '#4af0b0';
    ctx.fillText(label, 128, 34);

    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(canvas),
      depthTest: false,
      transparent: true
    }));
    sprite.position.y = 2.15;
    sprite.scale.set(1.8, 0.45, 1);
    this.group.add(sprite);
  }

  setPos(x, z) {
    if (typeof x !== 'number' || typeof z !== 'number' || isNaN(x) || isNaN(z)) return;
    this.group.position.set(x, 0, z);
  }

  updateAnim(dt, moving, isStunned, isSlowed) {
    if (moving) this.phase += dt * (isSlowed ? 5 : 11);
    const sw = moving ? Math.sin(this.phase) * 0.75 : 0;
    const sw2 = moving ? Math.sin(this.phase + Math.PI) * 0.75 : 0;
    const bob = moving ? Math.abs(Math.sin(this.phase)) * 0.06 : 0;
    const jitter = isStunned ? (Math.random() - 0.5) * 0.12 : 0;

    this.group.position.y = bob;
    this.parts.torso.position.x = jitter;
    this.parts.head.position.x = jitter;
    this.parts.armL.rotation.x = sw;
    this.parts.armR.rotation.x = sw2;
    this.parts.legL.rotation.x = sw2;
    this.parts.legR.rotation.x = sw;

    if (isStunned) {
      this.parts.torso.material.color.setHex(0xffd24a);
    } else if (isSlowed) {
      this.parts.torso.material.color.setHex(0xb27aff);
    } else {
      this.parts.torso.material.color.setHex(this.isYCY ? 0xff2b3d : 0x4af0b0);
    }
  }

  dispose() {
    this.scene.remove(this.group);
  }
}

// 2D Emoji 贴图道具（对应手稿第5、6条）
export class EmojiItem {
  constructor(scene, type, x, z, id) {
    this.scene = scene;
    this.type = type; // shoes | flash | trap | gun
    this.id = id;
    this.pos = new THREE.Vector3(x, 1.1, z);

    const emojiMap = {
      shoes: '👟',
      flash: '💥',
      trap: '🐌',
      gun: '🔫'
    };
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.font = '88px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emojiMap[type] || '❓', 64, 68);

    const tex = new THREE.CanvasTexture(canvas);
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    this.sprite = new THREE.Sprite(mat);
    this.sprite.scale.set(1.25, 1.25, 1);
    this.sprite.position.copy(this.pos);
    scene.add(this.sprite);
  }
  update(t) {
    this.sprite.position.y = 1.1 + Math.sin(t * 3 + this.pos.x) * 0.14;
  }
  dispose() {
    this.scene.remove(this.sprite);
  }
}
