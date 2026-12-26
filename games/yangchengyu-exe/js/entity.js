import * as THREE from 'three';

const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _mid = new THREE.Vector3();

function setSegment(mesh, ax, ay, az, bx, by, bz) {
  _dir.set(bx - ax, by - ay, bz - az);
  const len = _dir.length();
  if (len < 0.0001) return;
  _mid.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
  mesh.position.copy(_mid);
  mesh.scale.set(1, len, 1);
  _dir.normalize();
  mesh.quaternion.setFromUnitVectors(_up, _dir);
}

// 完全还原 DEMO 版的 3D 火柴人模型与骨骼动画
export class StickEntity {
  constructor(scene, isChaser = false, name = '玩家', isGhost = false) {
    this.scene = scene;
    this.isChaser = isChaser;
    this.name = name;
    this.isGhost = isGhost;
    this.group = new THREE.Group();
    this.phase = Math.random() * 6;
    this.wave = 0;
    this.awake = false;

    scene.add(this.group);
    this.build();
  }

  build() {
    this.bodyMat = new THREE.MeshBasicMaterial({
      color: 0x5f6b8c,
      transparent: this.isGhost,
      opacity: this.isGhost ? 0.55 : 1,
      depthTest: !this.isGhost
    });
    this.headMat = new THREE.MeshBasicMaterial({
      color: 0x7b87a8,
      transparent: this.isGhost,
      opacity: this.isGhost ? 0.65 : 1,
      depthTest: !this.isGhost
    });
    this.eyeWhiteMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: !this.isGhost });
    this.eyeBlackMat = new THREE.MeshBasicMaterial({ color: 0x111111, depthTest: !this.isGhost });

    const segGeo = new THREE.CylinderGeometry(1, 1, 1, 6);
    const torsoGeo = new THREE.CylinderGeometry(1.6, 1.6, 1, 6);

    this.segTorso = new THREE.Mesh(torsoGeo, this.bodyMat);
    this.segHipL = new THREE.Mesh(segGeo, this.bodyMat);
    this.segHipR = new THREE.Mesh(segGeo, this.bodyMat);
    this.segLegL = new THREE.Mesh(segGeo, this.bodyMat);
    this.segLegR = new THREE.Mesh(segGeo, this.bodyMat);
    this.segArmL = new THREE.Mesh(segGeo, this.bodyMat);
    this.segArmR = new THREE.Mesh(segGeo, this.bodyMat);
    this.segNeck = new THREE.Mesh(segGeo, this.headMat);

    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), this.headMat);

    this.eyeW1 = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), this.eyeWhiteMat);
    this.eyeW2 = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), this.eyeWhiteMat);
    this.eyeB1 = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), this.eyeBlackMat);
    this.eyeB2 = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), this.eyeBlackMat);

    this.group.add(
      this.segTorso, this.segHipL, this.segHipR, this.segLegL, this.segLegR,
      this.segArmL, this.segArmR, this.segNeck, this.head,
      this.eyeW1, this.eyeW2, this.eyeB1, this.eyeB2
    );

    // 头顶名字牌（Demo 圆角黑底）
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 96;
    this.nameCanvas = canvas;
    this.nameCtx = canvas.getContext('2d');
    this.nameTex = new THREE.CanvasTexture(canvas);
    this.nameMat = new THREE.SpriteMaterial({
      map: this.nameTex,
      transparent: true,
      depthTest: false
    });
    this.nameSprite = new THREE.Sprite(this.nameMat);
    this.nameSprite.scale.set(1.9, 0.72, 1);
    this.nameSprite.renderOrder = 999;
    this.group.add(this.nameSprite);

    this.drawNamePlate();
    if (this.isGhost) {
      this.group.traverse((o) => {
        if (o.material) o.material.depthTest = false;
        o.renderOrder = 998;
      });
    }
  }

  drawNamePlate(state = 'idle') {
    const ctx = this.nameCtx;
    ctx.clearRect(0, 0, 256, 96);
    const label = this.isChaser ? (state === 'wake' ? '快跑！！！' : '杨承谕') : this.name;
    const col = state === 'wake' ? '#ffd24a' : (state === 'chase' ? '#ff4757' : (this.isChaser ? '#8fa0c8' : '#4af0b0'));

    ctx.font = '900 42px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const pw = tw + 36, ph = 58, rr = 16;
    const bx = 128 - pw / 2, by = 19;

    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    ctx.beginPath();
    ctx.moveTo(bx + rr, by);
    ctx.lineTo(bx + pw - rr, by);
    ctx.quadraticCurveTo(bx + pw, by, bx + pw, by + rr);
    ctx.lineTo(bx + pw, by + ph - rr);
    ctx.quadraticCurveTo(bx + pw, by + ph, bx + pw - rr, by + ph);
    ctx.lineTo(bx + rr, by + ph);
    ctx.quadraticCurveTo(bx, by + ph, bx, by + ph - rr);
    ctx.lineTo(bx, by + rr);
    ctx.quadraticCurveTo(bx, by, bx + rr, by);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = col;
    ctx.fillText(label, 128, 49);
    this.nameTex.needsUpdate = true;
  }

  setPos(x, z) {
    if (typeof x !== 'number' || typeof z !== 'number' || isNaN(x) || isNaN(z)) return;
    this.group.position.x = x;
    this.group.position.z = z;
  }

  updateAnim(dt, moving, awake = false, stunned = false, slowed = false) {
    const x = this.group.position.x;
    const z = this.group.position.z;
    const yaw = this.group.rotation.y;

    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);

    const prevAwake = this.awake;
    this.awake = awake;

    if (stunned) {
      this.phase += dt * 26;
    } else if (awake || moving) {
      this.phase += dt * (slowed ? 6 : 11);
    } else {
      this.phase += dt * 1.4;
    }

    const sw = (stunned || !awake)
      ? Math.sin(this.phase * (stunned ? 3 : 0.6)) * 0.18
      : Math.sin(this.phase) * 0.42;
    const sw2 = (stunned || !awake)
      ? Math.sin(this.phase * (stunned ? 3 : 0.6) + Math.PI) * 0.18
      : Math.sin(this.phase + Math.PI) * 0.42;

    const bob = (!awake && !stunned) ? 0 : Math.abs(Math.sin(this.phase)) * 0.06;
    const wave = (awake && this.isChaser && !stunned)
      ? Math.abs(Math.sin(this.phase * 1.9)) * 0.52
      : 0;
    this.wave = wave;

    const jx = (stunned || (awake && this.phase < 30 && this.isChaser && !moving)) ? (Math.random() - 0.5) * 0.1 : 0;
    const jz = (stunned || (awake && this.phase < 30 && this.isChaser && !moving)) ? (Math.random() - 0.5) * 0.1 : 0;
    const bx = x + jx, bz = z + jz;

    const hipY = 0.95 + bob;
    const shY = 1.50 + bob;
    const headY = 1.84 + bob;

    // 髋与颈
    const hipCX = bx, hipCZ = bz;
    const neckX = bx, neckZ = bz;

    const hipLX = bx + rx * -0.12, hipLZ = bz + rz * -0.12;
    const hipRX = bx + rx * 0.12, hipRZ = bz + rz * 0.12;

    const footLX = bx + rx * -0.16 + fx * sw * 0.42;
    const footLZ = bz + rz * -0.16 + fz * sw * 0.42;
    const footRX = bx + rx * 0.16 + fx * sw2 * 0.42;
    const footRZ = bz + rz * 0.16 + fz * sw2 * 0.42;

    const shLX = bx + rx * -0.23, shLZ = bz + rz * -0.23;
    const shRX = bx + rx * 0.23, shRZ = bz + rz * 0.23;

    const handLX = bx + rx * -0.34 + fx * sw2 * 0.28;
    const handLZ = bz + rz * -0.34 + fz * sw2 * 0.28;
    const handLY = shY + 0.08 + wave;

    const handRX = bx + rx * 0.34 + fx * sw * 0.28;
    const handRZ = bz + rz * 0.34 + fz * sw * 0.28;
    const handRY = shY + 0.08 + wave;

    setSegment(this.segTorso, hipCX, hipY, hipCZ, neckX, shY, neckZ);
    setSegment(this.segHipL, hipCX, hipY, hipCZ, hipLX, hipY, hipLZ);
    setSegment(this.segHipR, hipCX, hipY, hipCZ, hipRX, hipY, hipRZ);
    setSegment(this.segLegL, hipLX, hipY, hipLZ, footLX, 0.04, footLZ);
    setSegment(this.segLegR, hipRX, hipY, hipRZ, footRX, 0.04, footRZ);
    setSegment(this.segArmL, shLX, shY, shLZ, handLX, handLY, handLZ);
    setSegment(this.segArmR, shRX, shY, shRZ, handRX, handRY, handRZ);
    setSegment(this.segNeck, neckX, shY, neckZ, bx, headY - 0.16, bz);

    // 粗细缩放（对应 Demo 宽度）
    this.segTorso.scale.x = this.segTorso.scale.z = 0.085;
    this.segHipL.scale.x = this.segHipL.scale.z = 0.07;
    this.segHipR.scale.x = this.segHipR.scale.z = 0.07;
    this.segLegL.scale.x = this.segLegL.scale.z = 0.065;
    this.segLegR.scale.x = this.segLegR.scale.z = 0.065;
    this.segArmL.scale.x = this.segArmL.scale.z = 0.055;
    this.segArmR.scale.x = this.segArmR.scale.z = 0.055;
    this.segNeck.scale.x = this.segNeck.scale.z = 0.06;

    this.head.position.set(bx, headY, bz);

    // 眼睛（追逐时显露）
    const showEyes = awake && this.isChaser;
    this.eyeW1.visible = this.eyeW2.visible = showEyes;
    this.eyeB1.visible = this.eyeB2.visible = showEyes;
    if (showEyes) {
      const efx = fx * 0.2;
      const efz = fz * 0.2;
      this.eyeW1.position.set(bx - rx * 0.09 + efx, headY + 0.02, bz - rz * 0.09 + efz);
      this.eyeW2.position.set(bx + rx * 0.09 + efx, headY + 0.02, bz + rz * 0.09 + efz);
      const bfx = fx * 0.23, bfz = fz * 0.23;
      this.eyeB1.position.set(bx - rx * 0.09 + bfx, headY + 0.02, bz - rz * 0.09 + bfz);
      this.eyeB2.position.set(bx + rx * 0.09 + bfx, headY + 0.02, bz + rz * 0.09 + bfz);
    }

    // 名字牌位置
    this.nameSprite.position.set(bx, headY + 0.58, bz);

    // 颜色状态（完全还原 Demo 配色）
    let bodyCol = 0x4af0b0;
    let headCol = 0x7b87a8;
    if (stunned) {
      bodyCol = 0xff2b3d; headCol = 0xff2030;
    } else if (slowed) {
      bodyCol = 0x7d4fff; headCol = 0x9d6fff;
    } else if (this.isChaser) {
      if (awake) { bodyCol = 0xff4757; headCol = 0xff6b7a; }
      else { bodyCol = 0x5f6b8c; headCol = 0x7b87a8; }
    } else {
      bodyCol = this.isGhost ? 0xffd24a : 0x4af0b0;
      headCol = this.isGhost ? 0xffe74a : 0x7b87a8;
    }
    this.bodyMat.color.setHex(bodyCol);
    this.headMat.color.setHex(headCol);

    if (prevAwake !== awake || stunned) {
      this.drawNamePlate(stunned ? 'wake' : (awake && this.isChaser ? 'chase' : 'idle'));
    }
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (o.material.map) o.material.map.dispose();
        o.material.dispose();
      }
    });
  }
}

// 2D Emoji 贴图道具模型
export class EmojiItem {
  constructor(scene, type, x, z, id) {
    this.scene = scene;
    this.type = type; // shoes | flash | trap | gun
    this.id = id;
    this.pos = new THREE.Vector3(x, 1.1, z);

 
