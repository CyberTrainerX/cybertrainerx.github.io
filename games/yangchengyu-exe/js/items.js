import { EmojiItem } from './entity.js';

export class ItemManager {
  constructor(scene) {
    this.scene = scene;
    this.worldItems = [];
    this.inventory = [];
    this.projectiles = [];
    this.buffSpeed = 0;
    this.buffStun = 0;
    this.buffSlow = 0;
  }

  spawnFromSpots(spots, seed) {
    this.worldItems.forEach((it) => it.dispose());
    this.worldItems = [];
    const pool = ['shoes', 'flash', 'trap', 'gun'].sort(() => Math.random() - 0.5).slice(0, 3);
    for (let i = 0; i < spots.length && i < pool.length; i++) {
      const p = spots[i];
      this.worldItems.push(new EmojiItem(this.scene, pool[i], p.x, p.z, `item_${seed}_${i}`));
    }
  }

  giveDebug(type) {
    if (this.inventory.length >= 5) return;
    this.inventory.push(type);
  }

  update(dt, nowT) {
    this.worldItems.forEach((it) => it.update(nowT));
    if (this.buffSpeed > 0) this.buffSpeed = Math.max(0, this.buffSpeed - dt);
    if (this.buffStun > 0) this.buffStun = Math.max(0, this.buffStun - dt);
    if (this.buffSlow > 0) this.buffSlow = Math.max(0, this.buffSlow - dt);
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt; p.mesh.position.x += p.vx * dt; p.mesh.position.z += p.vz * dt;
      if (p.life <= 0) { this.scene.remove(p.mesh); this.projectiles.splice(i, 1); }
    }
  }

  spawnProjectile(type, playerPos, yaw) {
    const THREE = window.THREE;
    const color = type === 'flash' ? 0xffe74a : (type === 'trap' ? 0xb27aff : 0xff4757);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), new THREE.MeshBasicMaterial({ color }));
    mesh.position.set(playerPos.x, 1.4, playerPos.z);
    this.scene.add(mesh);
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    this.projectiles.push({ mesh, type, vx: fx * 26, vz: fz * 26, life: 0.55 });
  }

  clear() {
    this.worldItems.forEach((it) => it.dispose());
    this.worldItems = [];
    this.projectiles.forEach((p) => this.scene.remove(p.mesh));
    this.projectiles = [];
    this.inventory = [];
    this.buffSpeed = 0; this.buffStun = 0; this.buffSlow = 0;
  }
}
