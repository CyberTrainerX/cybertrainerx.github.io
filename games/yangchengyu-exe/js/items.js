import { EmojiItem } from './entity.js';
import { CONFIG } from './constants.js';

export class ItemManager {
  constructor(scene) {
    this.scene = scene;
    this.worldItems = [];
    this.inventory = [];
    this.selectedIndex = 0;
    this.projectiles = [];
    this.sticks = [];
    this.buffSpeed = 0;
    this.buffStun = 0;
    this.buffSlow = 0;
  }

  spawnFromSpots(spots, seed) {
    this.worldItems.forEach((it) => it.dispose());
    this.worldItems = [];
    const others = ['shoes', 'flash', 'trap', 'gun'].sort(() => Math.random() - 0.5).slice(0, 2);
    const pool = ['apple', ...others];
    for (let i = 0; i < spots.length && i < pool.length; i++) {
      const p = spots[i];
      this.worldItems.push(new EmojiItem(this.scene, pool[i], p.x, p.z, `item_${seed}_${i}`));
    }
  }

  giveDebug(type) {
    if (this.inventory.length >= 5) {
      this.inventory.shift();
      this.selectedIndex = Math.max(0, this.inventory.length - 1);
    }
    this.inventory.push(type);
    this.selectedIndex = this.inventory.length - 1;
  }

  getHandItem() {
    if (this.inventory.length === 0) return null;
    if (this.selectedIndex >= this.inventory.length) this.selectedIndex = this.inventory.length - 1;
    if (this.selectedIndex < 0) this.selectedIndex = 0;
    return this.inventory[this.selectedIndex];
  }

  selectIndex(idx) {
    if (idx < 0 || idx >= this.inventory.length) return false;
    if (this.selectedIndex === idx) return false;
    this.selectedIndex = idx;
    return true;
  }

  switchItem() {
    if (this.inventory.length <= 1) return false;
    this.selectedIndex = (this.selectedIndex + 1) % this.inventory.length;
    return true;
  }

  consumeSelected() {
    if (this.inventory.length === 0) return null;
    if (this.selectedIndex >= this.inventory.length) this.selectedIndex = this.inventory.length - 1;
    const [removed] = this.inventory.splice(this.selectedIndex, 1);
    if (this.selectedIndex >= this.inventory.length) {
      this.selectedIndex = Math.max(0, this.inventory.length - 1);
    }
    return removed;
  }

  spawnStick(fromPos, toPos) {
    const THREE = window.THREE;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 1.15, 6),
      new THREE.MeshBasicMaterial({ color: 0xc89b4b })
    );
    const dx = toPos.x - fromPos.x;
    const dz = toPos.z - fromPos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const spd = CONFIG.YCY_STICK_SPEED;
    mesh.position.set(fromPos.x, 1.25, fromPos.z);
    mesh.rotation.z = Math.PI / 2;
    mesh.rotation.y = Math.atan2(dx, dz);
    this.scene.add(mesh);
    this.sticks.push({
      mesh,
      vx: (dx / dist) * spd,
      vz: (dz / dist) * spd,
      life: Math.min(1.8, dist / spd + 0.35),
      hit: false
    });
  }

  update(dt, nowT, playerPos = null, onStickHit = null, ignoreHit = false) {
    this.worldItems.forEach((it) => it.update(nowT));
    if (this.buffSpeed > 0) this.buffSpeed = Math.max(0, this.buffSpeed - dt);
    if (this.buffStun > 0) this.buffStun = Math.max(0, this.buffStun - dt);
    if (this.buffSlow > 0) this.buffSlow = Math.max(0, this.buffSlow - dt);

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.z += p.vz * dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    for (let i = this.sticks.length - 1; i >= 0; i--) {
      const s = this.sticks[i];
      s.life -= dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.rotation.x += dt * 12;
      if (!s.hit && !ignoreHit && playerPos) {
        const d = Math.hypot(s.mesh.position.x - playerPos.x, s.mesh.position.z - playerPos.z);
        if (d < 0.85) {
          s.hit = true;
          if (onStickHit) onStickHit();
          this.scene.remove(s.mesh);
          this.sticks.splice(i, 1);
          continue;
        }
      }
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        this.sticks.splice(i, 1);
      }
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
    this.sticks.forEach((s) => this.scene.remove(s.mesh));
    this.sticks = [];
    this.inventory = [];
    this.selectedIndex = 0;
    this.buffSpeed = 0;
    this.buffStun = 0;
    this.buffSlow = 0;
  }
}