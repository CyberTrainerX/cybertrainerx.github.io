export class StickEntity {
  constructor(scene, isChaser = false, name = '玩家', isGhost = false) {
    const THREE = window.THREE;
    this.scene = scene;
    this.isChaser = isChaser;
    this.name = name;
    this.isGhost = isGhost;
    this.group = new THREE.Group();
    this.phase = Math.random() * 6;
    this.awake = false;
    this.path = [];
    this.stickThrowAnim = 0;
    this._dir = new THREE.Vector3();
    this._mid = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    scene.add(this.group);
    this.build();
  }

  build() {
    const THREE = window.THREE;
    this.bodyMat = new THREE.MeshBasicMaterial({ color: 0x5f6b8c, transparent: this.isGhost, opacity: this.isGhost ? 0.55 : 1, depthTest: !this.isGhost });
    this.headMat = new THREE.MeshBasicMaterial({ color: 0x7b87a8, transparent: this.isGhost, opacity: this.isGhost ? 0.65 : 1, depthTest: !this.isGhost });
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
    this.group.add(this.segTorso, this.segHipL, this.segHipR, this.segLegL, this.segLegR, this.segArmL, this.segArmR, this.segNeck, this.head, this.eyeW1, this.eyeW2, this.eyeB1, this.eyeB2);

    if (this.isChaser) {
      const stickGeo = new THREE.CylinderGeometry(1, 1, 1, 6);
      const stickMat = new THREE.MeshBasicMaterial({ color: 0xc89b4b, transparent: this.isGhost, opacity: this.isGhost ? 0.65 : 1, depthTest: !this.isGhost });
      this.stickMesh = new THREE.Mesh(stickGeo, stickMat);
      this.stickMesh.visible = false;
      this.group.add(this.stickMesh);
    }

    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 96;
    this.nameCanvas = canvas;
    this.nameCtx = canvas.getContext('2d');
    this.nameTex = new THREE.CanvasTexture(canvas);
    this.nameMat = new THREE.SpriteMaterial({ map: this.nameTex, transparent: true, depthTest: false });
    this.nameSprite = new THREE.Sprite(this.nameMat);
    this.nameSprite.scale.set(1.9, 0.72, 1);
    this.nameSprite.renderOrder = 999;
    this.group.add(this.nameSprite);
    this.drawNamePlate('idle');

    if (this.isGhost) {
      this.group.traverse((o) => { if (o.material) o.material.depthTest = false; o.renderOrder = 998; });
    }
  }

  drawNamePlate(state = 'idle') {
    const ctx = this.nameCtx;
    ctx.clearRect(0, 0, 256, 96);
    const label = this.isChaser ? (state === 'wake' ? '快跑！！！' : (state === 'eat' ? '吃苹果中…' : (state === 'phase2' ? '暴走·穿墙！' : '杨承谕'))) : this.name;
    const col = state === 'wake' ? '#ffd24a' : (state === 'eat' ? '#ff9f43' : (state === 'phase2' ? '#ff2b3d' : (state === 'chase' ? '#ff4757' : (this.isChaser ? '#8fa0c8' : '#2ecc71'))));
    ctx.font = '900 42px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const pw = tw + 36, ph = 58, rr = 16;
    const bx = 128 - pw / 2, by = 19;
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    ctx.beginPath();
    ctx.moveTo(bx + rr, by); ctx.lineTo(bx + pw - rr, by);
    ctx.quadraticCurveTo(bx + pw, by, bx + pw, by + rr);
    ctx.lineTo(bx + pw, by + ph - rr);
    ctx.quadraticCurveTo(bx + pw, by + ph, bx + pw - rr, by + ph);
    ctx.lineTo(bx + rr, by + ph);
    ctx.quadraticCurveTo(bx, by + ph, bx, by + ph - rr);
    ctx.lineTo(bx, by + rr);
    ctx.quadraticCurveTo(bx, by, bx + rr, by);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = col; ctx.fillText(label, 128, 49);
    this.nameTex.needsUpdate = true;
  }

  setPos(x, z) {
    if (typeof x !== 'number' || typeof z !== 'number' || isNaN(x) || isNaN(z)) return;
    this.group.position.x = x; this.group.position.z = z;
  }

  setSegment(mesh, ax, ay, az, bx, by, bz) {
    this._dir.set(bx - ax, by - ay, bz - az);
    const len = this._dir.length();
    if (len < 0.0001) return;
    this._mid.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    mesh.position.copy(this._mid);
    mesh.scale.set(1, len, 1);
    this._dir.normalize();
    mesh.quaternion.setFromUnitVectors(this._up, this._dir);
  }

  updateAnim(dt, moving, awake = false, stunned = false, slowed = false, distracted = false, phase2 = false) {
    const prevAwake = this.awake;
    this.awake = awake;
    if (stunned) this.phase += dt * 26;
    else if (awake || moving) this.phase += dt * (slowed ? 6 : 11);
    else this.phase += dt * 1.4;
    const sw = (stunned || !awake || distracted) ? Math.sin(this.phase * (stunned ? 3 : 0.6)) * 0.12 : Math.sin(this.phase) * 0.42;
    const sw2 = (stunned || !awake || distracted) ? Math.sin(this.phase * (stunned ? 3 : 0.6) + Math.PI) * 0.12 : Math.sin(this.phase + Math.PI) * 0.42;
    const bob = (!awake && !stunned) ? 0 : Math.abs(Math.sin(this.phase)) * 0.06;
    const wave = (awake && this.isChaser && !stunned && !distracted) ? Math.abs(Math.sin(this.phase * 1.9)) * 0.52 : 0;
    const jx = (stunned || (awake && this.phase < 30 && this.isChaser && !moving)) ? (Math.random() - 0.5) * 0.08 : 0;
    const jz = (stunned || (awake && this.phase < 30 && this.isChaser && !moving)) ? (Math.random() - 0.5) * 0.08 : 0;
    const bx = jx, bz = jz;
    const hipY = 0.95 + bob, shY = 1.50 + bob, headY = 1.84 + bob;
    const hipLX = bx - 0.12, hipLZ = bz, hipRX = bx + 0.12, hipRZ = bz;
    const footLX = bx - 0.16, footLZ = bz + sw * 0.42, footRX = bx + 0.16, footRZ = bz + sw2 * 0.42;
    const shLX = bx - 0.23, shLZ = bz, shRX = bx + 0.23, shRZ = bz;
    const handLX = bx - 0.34, handLZ = bz + sw2 * 0.28, handLY = shY + 0.08 + wave;
    const handRX = bx + 0.34, handRZ = bz + sw * 0.28, handRY = shY + 0.08 + wave;

    this.setSegment(this.segTorso, bx, hipY, bz, bx, shY, bz);
    this.setSegment(this.segHipL, bx, hipY, bz, hipLX, hipY, hipLZ);
    this.setSegment(this.segHipR, bx, hipY, bz, hipRX, hipY, hipRZ);
    this.setSegment(this.segLegL, hipLX, hipY, hipLZ, footLX, 0.04, footLZ);
    this.setSegment(this.segLegR, hipRX, hipY, hipRZ, footRX, 0.04, footRZ);
    this.setSegment(this.segArmL, shLX, shY, shLZ, handLX, handLY, handLZ);
    this.setSegment(this.segArmR, shRX, shY, shRZ, handRX, handRY, handRZ);
    this.setSegment(this.segNeck, bx, shY, bz, bx, headY - 0.16, bz);

    this.segTorso.scale.x = this.segTorso.scale.z = 0.085;
    this.segHipL.scale.x = this.segHipL.scale.z = 0.07;
    this.segHipR.scale.x = this.segHipR.scale.z = 0.07;
    this.segLegL.scale.x = this.segLegL.scale.z = 0.065;
    this.segLegR.scale.x = this.segLegR.scale.z = 0.065;
    this.segArmL.scale.x = this.segArmL.scale.z = 0.055;
    this.segArmR.scale.x = this.segArmR.scale.z = 0.055;
    this.segNeck.scale.x = this.segNeck.scale.z = 0.06;

    if (this.stickMesh) {
      this.stickMesh.visible = !!(this.isChaser && phase2 && awake);
      if (this.stickMesh.visible) {
        const throwK = this.stickThrowAnim > 0 ? (this.stickThrowAnim / 0.4) : 0;
        const tipX = handRX + (throwK > 0 ? 0.35 : 0.18);
        const tipY = handRY + 0.55;
        const tipZ = handRZ + (throwK > 0 ? 0.65 : 0.22);
        this.setSegment(this.stickMesh, handRX, handRY, handRZ, tipX, tipY, tipZ);
        this.stickMesh.scale.x = this.stickMesh.scale.z = 0.04;
      }
      if (this.stickThrowAnim > 0) this.stickThrowAnim = Math.max(0, this.stickThrowAnim - dt);
    }

    this.head.position.set(bx, headY, bz);
    const showEyes = awake && this.isChaser;
    this.eyeW1.visible = this.eyeW2.visible = showEyes;
    this.eyeB1.visible = this.eyeB2.visible = showEyes;
    if (showEyes) {
      this.eyeW1.position.set(bx - 0.09, headY + 0.02, bz + 0.20);
      this.eyeW2.position.set(bx + 0.09, headY + 0.02, bz + 0.20);
      this.eyeB1.position.set(bx - 0.09, headY + 0.02, bz + 0.23);
      this.eyeB2.position.set(bx + 0.09, headY + 0.02, bz + 0.23);
    }
    this.nameSprite.position.set(bx, headY + 0.58, bz);

    let bodyCol = 0x4af0b0, headCol = 0x7b87a8;
    if (stunned) { bodyCol = 0xff2b3d; headCol = 0xff2030; }
    else if (slowed) { bodyCol = 0x7d4fff; headCol = 0x9d6fff; }
    else if (distracted) { bodyCol = 0xff9f43; headCol = 0xffc078; }
    else if (this.isChaser) {
      if (awake) { bodyCol = phase2 ? 0xff1e2e : 0xff4757; headCol = phase2 ? 0xff3b4a : 0xff6b7a; }
      else { bodyCol = 0x5f6b8c; headCol = 0x7b87a8; }
    } else {
      bodyCol = this.isGhost ? 0xffd24a : 0x4af0b0;
      headCol = this.isGhost ? 0xffe74a : 0x7b87a8;
    }
    this.bodyMat.color.setHex(bodyCol);
    this.headMat.color.setHex(headCol);

    const plateState = stunned ? 'wake' : (distracted ? 'eat' : (awake && this.isChaser ? (phase2 ? 'phase2' : 'chase') : 'idle'));
    if (prevAwake !== awake || stunned || distracted || phase2) this.drawNamePlate(plateState);
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
    });
  }
}

export class EmojiItem {
  constructor(scene, type, x, z, id) {
    const THREE = window.THREE;
    this.scene = scene; this.type = type; this.id = id;
    this.pos = new THREE.Vector3(x, 1.1, z);
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (type === 'apple') {
      ctx.save();
      ctx.fillStyle = '#e63946';
      ctx.beginPath(); ctx.arc(64, 72, 40, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath(); ctx.arc(48, 56, 12, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#6b4423'; ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(64, 34); ctx.quadraticCurveTo(70, 20, 82, 18); ctx.stroke();
      ctx.fillStyle = '#2ecc71';
      ctx.beginPath(); ctx.ellipse(88, 24, 15, 7, 0.4, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath(); ctx.arc(98, 72, 22, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(84, 94, 16, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    } else {
      const map = { shoes: '👟', flash: '💥', trap: '🐌', gun: '🔫' };
      ctx.font = '88px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(map[type] || '❓', 64, 68);
    }
    this.tex = new THREE.CanvasTexture(canvas);
    this.mat = new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthTest: true });
    this.sprite = new THREE.Sprite(this.mat);
    this.sprite.scale.set(1.25, 1.25, 1);
    this.sprite.position.copy(this.pos);
    scene.add(this.sprite);
    this.ringMat = new THREE.MeshBasicMaterial({ color: type === 'apple' ? 0xff5a66 : 0xffe74a, transparent: true, opacity: 0.5, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 16), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.set(x, 0.06, z);
    scene.add(this.ring);
  }
  update(t) {
    this.sprite.position.y = 1.1 + Math.sin(t * 3 + this.pos.x) * 0.14;
    this.ring.rotation.z = t * 1.5;
  }
  dispose() {
    this.scene.remove(this.sprite); this.scene.remove(this.ring);
    if (this.tex) this.tex.dispose();
    if (this.mat) this.mat.dispose();
    if (this.ringMat) this.ringMat.dispose();
    if (this.ring.geometry) this.ring.geometry.dispose();
  }
}