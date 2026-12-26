import * as THREE from 'three';
import { NetworkManager } from './network.js';
import { Pathfinder } from './pathfinding.js';
import { StickEntity, EmojiItem } from './entity.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && innerWidth < 900);

window.addEventListener('error', (e) => {
  const el = $('error-log');
  if (el) { el.classList.remove('hidden'); el.textContent = '⚠️ 错误: ' + e.message; }
});

function mulberry32(a) {
  return function () {
    let t = a += 0x6D2B79F5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const flashDiv = document.createElement('div');
flashDiv.id = 'flash-overlay';
document.body.appendChild(flashDiv);

class Game {
  constructor() {
    this.scene = new THREE.Scene();
    // 明亮室内校园背景与雾
    this.scene.background = new THREE.Color(0xe7e1d0);
    this.scene.fog = new THREE.Fog(0xe7e1d0, 34, 95);

    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 140);
    this.renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setSize(innerWidth, innerHeight);

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.95));
    const dir = new THREE.DirectionalLight(0xffffff, 0.75);
    dir.position.set(20, 40, 20);
    this.scene.add(dir);

    this.network = new NetworkManager();
    this.clock = new THREE.Clock();

    // 校园大尺寸：64 x 48 格，每格2米 = 128m x 96m
    this.cols = 64;
    this.rows = 48;
    this.cellSize = 2.0;
    this.wallH = 4.2;

    this.grid = [];
    this.walls = [];
    this.floorMesh = null;
    this.ceilingMesh = null;
    this.lightMeshes = [];
    this.goalMesh = null;
    this.player = null;
    this.aiChaser = null;
    this.humanYCY = null;
    this.remoteEntities = {};
    this.worldItems = [];
    this.projectiles = [];

    this.userName = localStorage.getItem('ycy_player_name') || '';
    this.gameMode = 'sp';
    this.specialMode = 'normal';
    this.isYCY = false;
    this.isPlaying = false;
    this.chaseStarted = false;
    this.timeLeft = 50;
    this.seatPos = { x: 0, z: 0 };
    this.chaserSpawn = { x: 0, z: 0 };
    this.playerSpawn = { x: 0, z: 0 };
    this.pathfinder = null;

    this.yaw = 0; this.pitch = 0;
    this.moveInput = { x: 0, y: 0 };
    this.keys = { w: 0, a: 0, s: 0, d: 0 };
    this.isMirror = false;
    this.pointerLocked = false;

    this.pathCooldown = 0;
    this.netCooldown = 0;
    this.timeoutCooldown = 0;
    this.chaserRespawnTimer = 0;
    this.buffSpeed = 0;
    this.buffStun = 0;
    this.buffSlow = 0;
    this.inventory = [];
    this.attackCooldown = 0;
    this.autoStarted = false;

    this.bindUI();
    this.bindInput();
    this.animate();
  }

  bindUI() {
    if (this.userName) $('input-name').value = this.userName;

    $('btn-login-sp').onclick = () => this.enterMainMenu('sp');
    $('btn-login-mp').onclick = () => this.enterMainMenu('mp');
    $('btn-m-sp').onclick = () => this.startGame(false, 'sp');
    $('btn-m-mp').onclick = () => this.startGame(false, 'mp');

    $('btn-m-more').onclick = () => { $('main-menu').classList.add('hidden'); $('more-menu').classList.remove('hidden'); };
    $('btn-more-back').onclick = () => { $('more-menu').classList.add('hidden'); $('main-menu').classList.remove('hidden'); };
    $('btn-m-help').onclick = () => { $('main-menu').classList.add('hidden'); $('help-menu').classList.remove('hidden'); };
    $('btn-help-back').onclick = () => { $('help-menu').classList.add('hidden'); $('main-menu').classList.remove('hidden'); };

    $('mode-ycy').onclick = () => {
      if (new URLSearchParams(location.search).get('ycymode') !== '1') {
        this.toast('需在网址后加 ?ycymode=1 才能开启本尊模式');
        return;
      }
      const pwd = prompt('请输入本尊模式密码:');
      if (pwd === '123456') {
        this.specialMode = 'ycy';
        this.startGame(true, 'mp');
      } else this.toast('密码错误');
    };
    $('mode-pro').onclick = () => { this.specialMode = 'pro'; this.startGame(false, this.gameMode); };
    $('mode-debug').onclick = () => { this.specialMode = 'debug'; this.startGame(false, this.gameMode); };
    $('mode-god').onclick = () => { this.specialMode = 'god'; this.startGame(false, this.gameMode); };

    $('btn-retry-death').onclick = () => location.reload();
    $('btn-retry-win').onclick = () => location.reload();

    if (new URLSearchParams(location.search).get('ycymode') === '1') {
      setTimeout(() => {
        if (this.autoStarted) return;
        this.autoStarted = true;
        const pwd = prompt('检测到 ?ycymode=1，请输入本尊密码:');
        if (pwd === '123456') {
          this.specialMode = 'ycy';
          this.userName = this.userName || '杨承谕本尊';
          $('login-screen').classList.add('hidden');
          $('main-menu').classList.add('hidden');
          this.startGame(true, 'mp');
        }
      }, 300);
    }
  }

  enterMainMenu(mode) {
    const name = $('input-name').value.trim() || ('学生' + Math.floor(Math.random() * 900 + 100));
    this.userName = name;
    localStorage.setItem('ycy_player_name', name);
    this.gameMode = mode;
    $('menu-user-info').textContent = `当前玩家: ${name} · ${mode === 'mp' ? '联机模式' : '单机模式'} · CYX Studio © 2026`;
    $('login-screen').classList.add('hidden');
    $('main-menu').classList.remove('hidden');
  }

  // ============ 大尺寸室内学校生成：走廊 + 教室 + 办公室 + 天花板 ============
  generateCampus(seed) {
    const rng = mulberry32(seed);
    const cols = this.cols, rows = this.rows, cs = this.cellSize, wallH = this.wallH;

    this.walls.forEach((w) => this.scene.remove(w));
    this.walls = [];
    this.lightMeshes.forEach((l) => this.scene.remove(l));
    this.lightMeshes = [];

    this.grid = Array.from({ length: rows }, () => Array(cols).fill(0));

    // 1. 室内地板（瓷砖/水泥纹理）
    if (!this.floorMesh) {
      const floorCanvas = document.createElement('canvas');
      floorCanvas.width = 256; floorCanvas.height = 256;
      const fctx = floorCanvas.getContext('2d');
      fctx.fillStyle = '#9a9080';
      fctx.fillRect(0, 0, 256, 256);
      fctx.strokeStyle = 'rgba(0,0,0,0.12)';
      fctx.lineWidth = 2;
      fctx.strokeRect(0, 0, 256, 256);
      const floorTex = new THREE.CanvasTexture(floorCanvas);
      floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
      floorTex.repeat.set(cols / 2, rows / 2);

      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(cols * cs, rows * cs),
        new THREE.MeshLambertMaterial({ map: floorTex, color: 0xffffff })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(cols * cs / 2, 0, rows * cs / 2);
      this.scene.add(floor);
      this.floorMesh = floor;
    }

    // 2. 封闭室内天花板（不再是露天！）
    if (!this.ceilingMesh) {
      const ceil = new THREE.Mesh(
        new THREE.PlaneGeometry(cols * cs, rows * cs),
        new THREE.MeshLambertMaterial({ color: 0xe7e1d0, side: THREE.DoubleSide })
      );
      ceil.rotation.x = Math.PI / 2;
      ceil.position.set(cols * cs / 2, wallH, rows * cs / 2);
      this.scene.add(ceil);
      this.ceilingMesh = ceil;
    }

    // 3. 外墙
    for (let i = 0; i < cols; i++) {
      this.grid[0][i] = 1;
      this.grid[rows - 1][i] = 1;
    }
    for (let j = 0; j < rows; j++) {
      this.grid[j][0] = 1;
      this.grid[j][cols - 1] = 1;
    }

    // 4. 规划走廊带（宽3格，横纵交错，自由楼房大小）
    const corridorSet = new Set();
    const markCorridor = (x, z) => {
      if (x > 1 && x < cols - 2 && z > 1 && z < rows - 2) {
        this.grid[z][x] = 0;
        corridorSet.add(`${x},${z}`);
      }
    };

    // 横向走廊：z = 8..10, 23..25, 38..40
    const hCorridors = [8, 23, 38];
    // 纵向走廊：x = 8..10, 25..27, 42..44, 55..57
    const vCorridors = [8, 25, 42, 55];

    for (const hc of hCorridors) {
      for (let x = 2; x < cols - 2; x++) {
        for (let dz = 0; dz < 3; dz++) markCorridor(x, hc + dz);
      }
    }
    for (const vc of vCorridors) {
      for (let z = 2; z < rows - 2; z++) {
        for (let dx = 0; dx < 3; dx++) markCorridor(vc + dx, z);
      }
    }

    // 5. 根据走廊分割出的区块自由生成教室与办公室
    const rooms = [];
    const hBands = [[2, 7], [11, 22], [26, 37], [41, rows - 3]];
    const vBands = [[2, 7], [11, 24], [28, 41], [45, 54], [58, cols - 3]];

    for (let bi = 0; bi < vBands.length; bi++) {
      for (let bj = 0; bj < hBands.length; bj++) {
        const rx1 = vBands[bi][0], rx2 = vBands[bi][1];
        const rz1 = hBands[bj][0], rz2 = hBands[bj][1];
        if (rx2 - rx1 < 4 || rz2 - rz1 < 4) continue;

        const roomType = rng() < 0.3 ? 'office' : 'classroom';
        rooms.push({ rx1, rz1, rx2, rz2, type: roomType });

        // 房间墙体与门洞
        const doorX = Math.floor((rx1 + rx2) / 2);
        const doorZ = Math.floor((rz1 + rz2) / 2);
        for (let x = rx1; x <= rx2; x++) {
          if (Math.abs(x - doorX) > 1) { this.grid[rz1][x] = 1; this.grid[rz2][x] = 1; }
        }
        for (let z = rz1; z <= rz2; z++) {
          if (Math.abs(z - doorZ) > 1) { this.grid[z][rx1] = 1; this.grid[z][rx2] = 1; }
        }

        // 室内课桌 / 办公桌布局
        const step = roomType === 'office' ? 3 : 2;
        for (let x = rx1 + 2; x <= rx2 - 2; x += step) {
          for (let z = rz1 + 2; z <= rz2 - 2; z += step) {
            if (rng() < 0.65) this.grid[z][x] = 2;
          }
        }
      }
    }

    // 6. 生成 3D 学校材质墙体与木质课桌
    const wallGeo = new THREE.BoxGeometry(cs, wallH, cs);
    const deskGeo = new THREE.BoxGeometry(cs * 0.72, 1.1, cs * 0.72);
    const wallMat = new THREE.MeshLambertMaterial({ color: 0xd6cdb6 });
    const deskMat = new THREE.MeshLambertMaterial({ color: 0xb08050 });

    // 合并静态墙体提高性能：这里直接实例化但限制材质共享
    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < cols; x++) {
        if (this.grid[z][x] > 0) {
          const isWall = this.grid[z][x] === 1;
          const mesh = new THREE.Mesh(isWall ? wallGeo : deskGeo, isWall ? wallMat : deskMat);
          mesh.position.set(x * cs + cs / 2, isWall ? wallH / 2 : 0.55, z * cs + cs / 2);
          this.scene.add(mesh);
          this.walls.push(mesh);
        }
      }
    }

    // 走廊天花板灯板（增强室内学校氛围）
    const lightGeo = new THREE.PlaneGeometry(2.4, 1.2);
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfffdf0, side: THREE.DoubleSide });
    for (const hc of hCorridors) {
      for (let x = 6; x < cols - 4; x += 8) {
        const lm = new THREE.Mesh(lightGeo, lightMat);
        lm.rotation.x = Math.PI / 2;
        lm.position.set(x * cs, wallH - 0.05, (hc + 1.5) * cs);
        this.scene.add(lm);
        this.lightMeshes.push(lm);
      }
    }

    this.pathfinder = new Pathfinder(this.grid, cs);

    // 7. 杨承谕统一生成在走廊
    const corridorCells = Array.from(corridorSet).map((s) => s.split(',').map(Number));
    const pickCorridor = () => {
      const c = corridorCells[Math.floor(rng() * corridorCells.length)];
      return { x: c[0] * cs + cs / 2, z: c[1] * cs + cs / 2 };
    };
    this.chaserSpawn = pickCorridor();
    this.playerSpawn = pickCorridor();

    // 8. 出口座位统一生成在教室里，没打醒前隐藏
    const classRooms = rooms.filter((r) => r.type === 'classroom');
    let seatCell = { x: 15, z: 15 };
    if (classRooms.length > 0) {
      const rm = classRooms[Math.floor(rng() * classRooms.length)];
      seatCell = {
        x: Math.floor((rm.rx1 + rm.rx2) / 2),
        z: Math.floor((rm.rz1 + rm.rz2) / 2)
      };
      // 清空座位周围课桌
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (this.grid[seatCell.z + dz] && this.grid[seatCell.z + dz][seatCell.x + dx] === 2) {
            this.grid[seatCell.z + dz][seatCell.x + dx] = 0;
          }
        }
      }
    }
    this.seatPos = { x: seatCell.x * cs + cs / 2, z: seatCell.z * cs + cs / 2 };

    if (this.goalMesh) this.scene.remove(this.goalMesh);
    this.goalMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.3, 2.0, 24),
      new THREE.MeshBasicMaterial({ color: 0x1fbf7a, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    this.goalMesh.rotation.x = -Math.PI / 2;
    this.goalMesh.position.set(this.seatPos.x, 0.08, this.seatPos.z);
    this.goalMesh.visible = false;
    this.scene.add(this.goalMesh);

    // 9. 减少道具平衡游戏：每局生成3个，统一生成在走廊/教室通道
    this.worldItems.forEach((it) => it.dispose());
    this.worldItems = [];
    const pool = ['shoes', 'flash', 'trap', 'gun'];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const chosen = pool.slice(0, 3);
    for (let i = 0; i < chosen.length; i++) {
      const pos = pickCorridor();
      const item = new EmojiItem(this.scene, chosen[i], pos.x, pos.z, `item_${seed}_${i}`);
      this.worldItems.push(item);
    }
  }

  clearEntities() {
    if (this.player) { this.player.dispose(); this.player = null; }
    if (this.aiChaser) { this.aiChaser.dispose(); this.aiChaser = null; }
    if (this.humanYCY) { this.humanYCY.dispose(); this.humanYCY = null; }
    for (const id in this.remoteEntities) {
      this.remoteEntities[id].entity.dispose();
    }
    this.remoteEntities = {};
    this.projectiles.forEach((p) => this.scene.remove(p.mesh));
    this.projectiles = [];
  }

  startGame(forceYCY = false, overrideMode = null) {
    if (overrideMode) this.gameMode = overrideMode;
    $('login-screen').classList.add('hidden');
    $('main-menu').classList.add('hidden');
    $('more-menu').classList.add('hidden');
    $('help-menu').classList.add('hidden');
    $('death-card').classList.add('hidden');
    $('win-card').classList.add('hidden');
    $('hud').classList.remove('hidden');

    if (isMobile) {
      document.body.classList.add('mobile');
      $('mobile-ui').classList.remove('hidden');
      $('crosshair').classList.add('hidden');
    } else {
      document.body.classList.remove('mobile');
      $('mobile-ui').classList.add('hidden');
      $('crosshair').classList.remove('hidden');
    }

    this.network.disconnect();
    this.clearEntities();
    this.isYCY = forceYCY || this.specialMode === 'ycy';
    this.isPlaying = true;
    this.chaseStarted = this.isYCY;
    this.timeLeft = this.specialMode === 'pro' ? 42 : 50;
    this.inventory = [];
    this.buffSpeed = 0; this.buffStun = 0; this.buffSlow = 0;
    this.chaserRespawnTimer = 0;
    this.updateInventoryUI();

    $('role-name').textContent = this.isYCY ? '杨承谕(本尊)' : '逃生学生';
    $('alive-box').classList.toggle('hidden', !this.isYCY);
    $('btn-pick').classList.toggle('hidden', this.isYCY);

    if (this.gameMode === 'mp') {
      this.toast('正在同步联机房间...');
      let gotSeed = false;
      const finishSeed = (seed) => {
        if (gotSeed) return;
        gotSeed = true;
        this.initWorld(seed);
      };
      this.network.onSeed = (seed) => finishSeed(seed);
      this.network.connect(this.userName, this.isYCY, 'mp');
      setTimeout(() => {
        if (!gotSeed) {
          const seed = Math.floor(Math.random() * 900000) + 100000;
          this.network.broadcastSeed(seed);
          finishSeed(seed);
        }
      }, 650);
      return;
    }

    const seed = Math.floor(Math.random() * 900000) + 100000;
    this.initWorld(seed);
  }

  initWorld(seed) {
    this.generateCampus(seed);

    this.player = new StickEntity(this.scene, this.isYCY, this.userName, false);
    if (this.isYCY) {
      this.player.setPos(this.chaserSpawn.x, this.chaserSpawn.z);
    } else {
      this.player.setPos(this.playerSpawn.x, this.playerSpawn.z);
      this.yaw = Math.atan2(-(this.chaserSpawn.x - this.playerSpawn.x), -(this.chaserSpawn.z - this.playerSpawn.z));
    }
    this.player.group.visible = false;

    if (!this.isYCY) {
      this.aiChaser = new StickEntity(this.scene, true, '杨承谕', false);
      this.aiChaser.setPos(this.chaserSpawn.x, this.chaserSpawn.z);
      $('timer').textContent = '快揍他！';
      $('target-tip').classList.remove('hidden');
      $('target-tip').textContent = '👊 去走廊找到打瞌睡的杨承谕并揍醒他！';
    } else {
      $('timer').textContent = '猎杀中';
      $('target-tip').classList.remove('hidden');
      $('target-tip').textContent = '👹 本尊模式：第一视角追杀全部玩家！';
    }

    if (this.gameMode === 'mp') {
      this.network.onJoin = (id, data) => this.spawnRemotePlayer(id, data);
      this.network.onMove = (id, data) => this.updateRemotePlayer(id, data);
      this.network.onLeave = (id) => this.removeRemotePlayer(id);
      this.network.onEvent = (ev) => this.handleNetEvent(ev);

      for (const id in this.network.others) {
        this.spawnRemotePlayer(id, this.network.others[id]);
      }
      this.network.send({
        type: 'move',
        name: this.userName,
        isYCY: this.isYCY,
        x: Number(this.player.group.position.x.toFixed(2)),
        z: Number(this.player.group.position.z.toFixed(2)),
        rot: Number(this.yaw.toFixed(2))
      });
    }

    this.toast('室内校园已生成！');
  }

  spawnRemotePlayer(id, data) {
    if (id === this.network.playerId) return;
    if (this.remoteEntities[id]) return;

    const hasValid = typeof data.x === 'number' && typeof data.z === 'number' && !isNaN(data.x) && !isNaN(data.z);
    if (!hasValid) {
      data.x = this.playerSpawn.x;
      data.z = this.playerSpawn.z;
    }

    if (data.isYCY) {
      if (!this.isYCY && this.aiChaser) {
        this.aiChaser.dispose();
        this.aiChaser = null;
      }
      const ent = new StickEntity(this.scene, true, '杨承谕(本尊)', false);
      ent.setPos(data.x, data.z);
      this.remoteEntities[id] = { data, entity: ent };
      this.humanYCY = ent;
      this.toast('⚠️ 本尊降临！');
    } else {
      // 本尊视角下，其他玩家透视高亮模型
      const ent = new StickEntity(this.scene, false, data.name, this.isYCY);
      ent.setPos(data.x, data.z);
      this.remoteEntities[id] = { data, entity: ent };
    }
    this.updateAliveCount();
  }

  updateRemotePlayer(id, data) {
    if (id === this.network.playerId) return;
    if (!this.remoteEntities[id]) {
      this.spawnRemotePlayer(id, data);
      return;
    }
    const rec = this.remoteEntities[id];
    rec.data = data;
    if (typeof data.x === 'number' && typeof data.z === 'number' && !isNaN(data.x) && !isNaN(data.z)) {
      rec.entity.setPos(data.x, data.z);
      rec.entity.group.rotation.y = data.rot || 0;
    }
  }

  removeRemotePlayer(id) {
    if (this.remoteEntities[id]) {
      this.remoteEntities[id].entity.dispose();
      if (this.remoteEntities[id].data.isYCY) this.humanYCY = null;
      delete this.remoteEntities[id];
    }
    this.updateAliveCount();
  }

  updateAliveCount() {
    const othersAlive = Object.values(this.remoteEntities).filter((r) => !r.data.isYCY).length;
    $('alive-count').textContent = String(othersAlive + (this.isYCY ? 0 : 1));
  }

  handleNetEvent(ev) {
    if (ev.action === 'item_taken') {
      const idx = this.worldItems.findIndex((i) => i.id === ev.itemId);
      if (idx !== -1) {
        this.worldItems[idx].dispose();
        this.worldItems.splice(idx, 1);
      }
    } else if (ev.action === 'flash') {
      this.triggerScreenFlash();
      if (!this.isYCY) this.buffStun = Math.max(this.buffStun, 2.5);
    } else if (ev.action === 'trap') {
      if (!this.isYCY) this.buffSlow = Math.max(this.buffSlow, 3.5);
    } else if (ev.action === 'gun_hit') {
      if (!this.isYCY) this.hideChaserFor5s();
    } else if (ev.action === 'start_chase') {
      this.chaseStarted = true;
      if (this.goalMesh) this.goalMesh.visible = true;
    } else if (ev.action === 'caught' && ev.targetId === this.network.playerId) {
      this.die('被本尊杨承谕抓住了，直接大亖！');
    }
  }

  triggerScreenFlash() {
    flashDiv.style.opacity = '0.92';
    setTimeout(() => { flashDiv.style.opacity = '0'; }, 160);
  }

  spawnProjectileMesh(type) {
    const color = type === 'flash' ? 0xffe74a : (type === 'trap' ? 0xb27aff : 0xff4757);
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 8, 8),
      new THREE.MeshBasicMaterial({ color })
    );
    const sx = this.player.group.position.x;
    const sz = this.player.group.position.z;
    mesh.position.set(sx, 1.4, sz);
    this.scene.add(mesh);

    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    this.projectiles.push({
      mesh,
      type,
      vx: fx * 26,
      vz: fz * 26,
      life: 0.55,
      color
    });
  }

  hideChaserFor5s() {
    if (this.aiChaser) this.aiChaser.group.visible = false;
    if (this.humanYCY) this.humanYCY.group.visible = false;
    this.chaserRespawnTimer = 5.0;
    this.toast('🔫 真理(枪)命中！杨承谕消失5秒');
  }

  doAttack() {
    if (!this.isPlaying || this.attackCooldown > 0) return;
    this.attackCooldown = 0.45;

    if (!this.isYCY && !this.chaseStarted) {
      const target = this.humanYCY || this.aiChaser;
      if (!target) return;
      const d = Math.hypot(this.player.group.position.x - target.group.position.x, this.player.group.position.z - target.group.position.z);
      if (d < 3.2) {
        this.chaseStarted = true;
        this.timeLeft = this.specialMode === 'pro' ? 42 : 50;
        if (this.goalMesh) this.goalMesh.visible = true;
        this.buffStun = 3.0;
        $('shout-box').textContent = '快跑！！！';
        $('shout-box').classList.add('show');
        setTimeout(() => $('shout-box').classList.remove('show'), 1500);
        this.toast('你揍醒了杨承谕！快跑向教室座位！');
        if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'start_chase' });
      } else {
        this.toast('太远了！靠近走廊里的杨承谕再打');
      }
    } else if (this.isYCY) {
      for (const id in this.remoteEntities) {
        const r = this.remoteEntities[id];
        if (!r.data.isYCY && typeof r.data.x === 'number') {
          const d = Math.hypot(this.player.group.position.x - r.data.x, this.player.group.position.z - r.data.z);
          if (d < 2.2) {
            this.toast('👊 抓住了 ' + r.data.name + '！');
            if (this.gameMode === 'mp') {
              this.network.send({ type: 'event', action: 'caught', targetId: id });
            }
          }
        }
      }
    }
  }

  tryPickup() {
    if (!this.isPlaying || this.isYCY) return;
    if (this.inventory.length >= 3) return this.toast('背包满了！先按使用');
    for (let i = 0; i < this.worldItems.length; i++) {
      const it = this.worldItems[i];
      const d = Math.hypot(this.player.group.position.x - it.pos.x, this.player.group.position.z - it.pos.z);
      if (d < 2.2) {
        this.inventory.push(it.type);
        if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'item_taken', itemId: it.id });
        it.dispose();
        this.worldItems.splice(i, 1);
        this.updateInventoryUI();
        this.toast('拾取了 ' + it.type);
        return;
      }
    }
    this.toast('附近没有道具');
  }

  aimedAt(target, maxDist) {
    if (!target || typeof target.group.position.x !== 'number') return false;
    const dx = target.group.position.x - this.player.group.position.x;
    const dz = target.group.position.z - this.player.group.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > maxDist) return false;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const dot = (dx * fx + dz * fz) / (dist || 1);
    return dot > 0.2;
  }

  useItem() {
    if (!this.isPlaying || this.isYCY) return;
    if (this.inventory.length === 0) return this.toast('背包是空的');
    const type = this.inventory.shift();
    this.updateInventoryUI();

    const target = this.humanYCY || this.aiChaser;
    if (type === 'shoes') {
      this.buffSpeed = 5.0;
      this.spawnProjectileMesh('shoes');
      this.toast('👟 加速鞋生效！5秒极速');
    } else if (type === 'flash') {
      this.spawnProjectileMesh('flash');
      if (this.aimedAt(target, 9.0)) {
        setTimeout(() => this.triggerScreenFlash(), 120);
        this.buffStun = Math.max(this.buffStun, 2.5);
        this.toast('💥 闪光弹扔中！杨承谕被爆闪！');
        if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'flash' });
      } else {
        this.toast('💥 没扔中！需对准杨承谕9米内投掷');
      }
    } else if (type === 'trap') {
      this.spawnProjectileMesh('trap');
      if (this.aimedAt(target, 9.0)) {
        this.buffSlow = Math.max(this.buffSlow, 3.5);
        this.toast('🐌 减速药水扔中！杨承谕减速3.5秒');
        if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'trap' });
      } else {
        this.toast('🐌 没扔中！需对准杨承谕9米内投掷');
      }
    } else if (type === 'gun') {
      this.spawnProjectileMesh('gun');
      if (this.aimedAt(target, 20.0)) {
        this.hideChaserFor5s();
        if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'gun_hit' });
      } else {
        this.toast('🔫 需瞄准杨承谕且20米内');
      }
    }
  }

  updateInventoryUI() {
    const box = $('inventory');
    box.innerHTML = '';
    const icons = { shoes: '👟', flash: '💥', trap: '🐌', gun: '🔫' };
    this.inventory.forEach((t, idx) => {
      const div = document.createElement('div');
      div.className = 'inv-slot' + (idx === 0 ? ' next' : '');
      div.textContent = icons[t] || '❓';
      box.appendChild(div);
    });
  }

  toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), 2000);
  }

  bindInput() {
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
    });

    addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (this.keys.hasOwnProperty(k)) this.keys[k] = 1;
      if (k === ' ' || k === 'j') { e.preventDefault(); this.doAttack(); }
      if (k === 'e') this.tryPickup();
      if (k === 'q') this.useItem();
      if (k === 'r') this.isMirror = true;
    });
    addEventListener('keyup', (e) => {
      const k = e.key.toLowerCase();
      if (this.keys.hasOwnProperty(k)) this.keys[k] = 0;
      if (k === 'r') this.isMirror = false;
    });

    $('game').addEventListener('click', () => {
      if (this.isPlaying && !isMobile && !this.pointerLocked) $('game').requestPointerLock();
    });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === $('game');
    });
    addEventListener('mousemove', (e) => {
      if (this.pointerLocked && this.isPlaying) {
        this.yaw -= e.movementX * 0.0023;
        this.pitch = clamp(this.pitch - e.movementY * 0.0023, -1.15, 1.15);
      }
    });

    const base = $('stick-base'), knob = $('stick-knob');
    const STICK_R = 50, STICK_HALF = 63;
    let stickId = null, stickOX = 0, stickOY = 0;
    let lookId = null, lookLX = 0, lookLY = 0;

    const resetStick = () => {
      stickId = null; this.moveInput.x = 0; this.moveInput.y = 0;
      knob.style.transform = 'translate(0,0)';
      base.style.left = ''; base.style.top = ''; base.style.bottom = '';
    };

    window.addEventListener('touchstart', (e) => {
      if (!this.isPlaying) return;
      for (const t of e.changedTouches) {
        if (t.target.closest && t.target.closest('.m-btn')) continue;
        if (stickId === null && t.clientX < innerWidth * 0.5) {
          stickId = t.identifier; stickOX = t.clientX; stickOY = t.clientY;
          base.style.left = (t.clientX - STICK_HALF) + 'px';
          base.style.top = (t.clientY - STICK_HALF) + 'px';
          base.style.bottom = 'auto';
          e.preventDefault();
        } else if (lookId === null) {
          lookId = t.identifier; lookLX = t.clientX; lookLY = t.clientY;
          e.preventDefault();
        }
      }
    }, { passive: false });

    window.addEventListener('touchmove', (e) => {
      if (!this.isPlaying) return;
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) {
          e.preventDefault();
          let dx = t.clientX - stickOX, dy = t.clientY - stickOY;
          const d = Math.hypot(dx, dy);
          if (d > STICK_R) { dx = dx / d * STICK_R; dy = dy / d * STICK_R; }
          knob.style.transform = `translate(${dx}px,${dy}px)`;
          this.moveInput.x = dx / STICK_R;
          this.moveInput.y = -dy / STICK_R;
        } else if (t.identifier === lookId) {
          e.preventDefault();
          const dx = t.clientX - lookLX, dy = t.clientY - lookLY;
          lookLX = t.clientX; lookLY = t.clientY;
          this.yaw -= dx * 0.0055;
          this.pitch = clamp(this.pitch - dy * 0.0055, -1.15, 1.15);
        }
      }
    }, { passive: false });

    const endTouch = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) resetStick();
        if (t.identifier === lookId) lookId = null;
      }
    };
    window.addEventListener('touchend', endTouch, { passive: false });
    window.addEventListener('touchcancel', endTouch, { passive: false });

    $('btn-attack').ontouchstart = (e) => { e.preventDefault(); this.doAttack(); };
    $('btn-pick').ontouchstart = (e) => { e.preventDefault(); this.tryPickup(); };
    $('btn-use').ontouchstart = (e) => { e.preventDefault(); this.useItem(); };
    $('btn-mirror').ontouchstart = (e) => { e.preventDefault(); this.isMirror = true; };
    $('btn-mirror').ontouchend = (e) => { e.preventDefault(); this.isMirror = false; };
  }

  canStand(x, z) {
    const r = 0.34;
    const pts = [[x - r, z - r], [x + r, z - r], [x - r, z + r], [x + r, z + r]];
    for (const [px, pz] of pts) {
      const gx = Math.floor(px / this.cellSize);
      const gz = Math.floor(pz / this.cellSize);
      if (gx < 0 || gx >= this.cols || gz < 0 || gz >= this.rows) return false;
      if (this.grid[gz][gx] > 0) return false;
    }
    return true;
  }

  moveWithCollision(objPos, dx, dz) {
    if (dx !== 0 && this.canStand(objPos.x + dx, objPos.z)) objPos.x += dx;
    if (dz !== 0 && this.canStand(objPos.x, objPos.z + dz)) objPos.z += dz;
  }

  update(dt) {
    if (!this.isPlaying || !this.player) return;
    if (this.attackCooldown > 0) this.attackCooldown -= dt;

    this.timeoutCooldown -= dt;
    if (this.gameMode === 'mp' && this.timeoutCooldown <= 0) {
      this.timeoutCooldown = 0.5;
      this.network.checkTimeout();
    }

    const nowT = performance.now() * 0.001;
    this.worldItems.forEach((it) => it.update(nowT));

    // 投掷物动画推进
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

    if (!this.isYCY && this.chaseStarted) {
      this.timeLeft -= dt;
      $('timer').textContent = Math.max(0, this.timeLeft).toFixed(1);
      if (this.timeLeft <= 0) {
        this.die('上课铃响了，你还没跑回教室座位！');
        return;
      }
    }

    if (this.buffSpeed > 0) this.buffSpeed = Math.max(0, this.buffSpeed - dt);
    if (this.buffStun > 0) this.buffStun = Math.max(0, this.buffStun - dt);
    if (this.buffSlow > 0) this.buffSlow = Math.max(0, this.buffSlow - dt);

    if (this.chaserRespawnTimer > 0) {
      this.chaserRespawnTimer -= dt;
      if (this.chaserRespawnTimer <= 0) {
        const target = this.aiChaser || this.humanYCY;
        if (target) {
          target.setPos(this.chaserSpawn.x, this.chaserSpawn.z);
          target.group.visible = true;
        }
        this.toast('⚠️ 杨承谕已在走廊出生点重生！');
      }
    }

    let spd = this.isYCY ? 5.8 : 5.0;
    if (this.specialMode === 'debug') spd *= 2.2;
    if (this.specialMode === 'pro' && !this.isYCY) spd *= 0.9;
    if (this.isYCY && this.buffStun > 0) spd = 0;
    if (this.buffSpeed > 0) spd *= 1.7;
    if (!this.isYCY && this.buffSlow > 0) spd *= 0.65;

    let ix = (this.keys.d - this.keys.a) + this.moveInput.x;
    let iy = (this.keys.w - this.keys.s) + this.moveInput.y;
    const len = Math.hypot(ix, iy);
    if (len > 0.01) {
      ix /= Math.max(1, len);
      iy /= Math.max(1, len);
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
      const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      const dx = (fx * iy + rx * ix) * spd * dt;
      const dz = (fz * iy + rz * ix) * spd * dt;
      this.moveWithCollision(this.player.group.position, dx, dz);
    }

    this.netCooldown -= dt;
    if (this.gameMode === 'mp' && this.netCooldown <= 0) {
      this.netCooldown = 0.08;
      this.network.send({
        type: 'move',
        name: this.userName,
        isYCY: this.isYCY,
        x: Number(this.player.group.position.x.toFixed(2)),
        z: Number(this.player.group.position.z.toFixed(2)),
        rot: Number(this.yaw.toFixed(2))
      });
    }

    this.camera.position.set(this.player.group.position.x, 1.55, this.player.group.position.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw + (this.isMirror ? Math.PI : 0);
    this.camera.rotation.x = this.pitch;
    this.player.group.visible = false;

    // 远程玩家动画
    for (const id in this.remoteEntities) {
      const rec = this.remoteEntities[id];
      rec.entity.updateAnim(dt, true, rec.data.isYCY, false, false);
    }

    if (!this.isYCY) {
      if (!this.chaseStarted) {
        const t = this.humanYCY || this.aiChaser;
        if (t) {
          const d = Math.hypot(this.player.group.position.x - t.group.position.x, this.player.group.position.z - t.group.position.z);
          $('target-tip').textContent = d < 3.2 ? '👊 就在眼前！按攻击键揍他！' : `👀 寻找走廊里的杨承谕 (${d.toFixed(1)}m)`;
          t.updateAnim(dt, false, false, this.buffStun > 0, this.buffSlow > 0);
        }
      } else if (this.chaseStarted) {
        const ds = Math.hypot(this.player.group.position.x - this.seatPos.x, this.player.group.position.z - this.seatPos.z);
        $('target-tip').textContent = `🏃 距教室座位 ${ds.toFixed(1)}m | ⏱ ${Math.max(0, this.timeLeft).toFixed(1)}s`;
        if (ds < 2.2) {
          this.win(`你在上课铃响前回到了教室座位！剩余时间 ${this.timeLeft.toFixed(1)}s`);
          return;
        }
      }

      const chaserTarget = this.humanYCY || this.aiChaser;
      if (this.chaseStarted && chaserTarget && chaserTarget.group.visible && this.buffStun <= 0 && this.chaserRespawnTimer <= 0) {
        const dx = this.player.group.position.x - chaserTarget.group.position.x;
        const dz = this.player.group.position.z - chaserTarget.group.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 1.15) {
          this.die(this.humanYCY ? '被本尊杨承谕抓住了，直接大亖！' : '杨承谕抓到了你，直接大亖！');
          return;
        }

        if (!this.humanYCY && this.aiChaser) {
          const aiSpd = (this.specialMode === 'pro' ? 5.7 : 4.9) * (this.buffSlow > 0 ? 0.45 : 1.0);
          this.pathCooldown -= dt;
          if (this.pathCooldown <= 0 || !this.aiChaser.path || this.aiChaser.path.length === 0) {
            this.pathCooldown = 0.35;
            this.aiChaser.path = this.pathfinder.findPath(
              this.aiChaser.group.position.x, this.aiChaser.group.position.z,
              this.player.group.position.x, this.player.group.position.z
            );
          }
          if (this.aiChaser.path && this.aiChaser.path.length > 0) {
            const next = this.aiChaser.path[0];
            const tx = next.x - this.aiChaser.group.position.x;
            const tz = next.z - this.aiChaser.group.position.z;
            const td = Math.hypot(tx, tz);
            if (td < 0.45) this.aiChaser.path.shift();
            else {
              this.moveWithCollision(this.aiChaser.group.position, (tx / td) * aiSpd * dt, (tz / td) * aiSpd * dt);
              this.aiChaser.group.rotation.y = Math.atan2(tx, tz);
            }
          } else if (dist < 12 && dist > 0.1) {
            this.moveWithCollision(this.aiChaser.group.position, (dx / dist) * aiSpd * dt, (dz / dist) * aiSpd * dt);
            this.aiChaser.group.rotation.y = Math.atan2(dx, dz);
          }
        }
      }

      if (chaserTarget) {
        chaserTarget.updateAnim(dt, this.chaseStarted, this.chaseStarted, this.buffStun > 0, this.buffSlow > 0);
      }
    } else {
      // 本尊第一视角检查学生模型动画与抓人
      for (const id in this.remoteEntities) {
        const r = this.remoteEntities[id];
        if (!r.data.isYCY && typeof r.data.x === 'number') {
          const d = Math.hypot(this.player.group.position.x - r.data.x, this.player.group.position.z - r.data.z);
          if (d < 1.4) {
            this.toast('👹 抓到 ' + r.data.name + '，他已大亖！');
            if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'caught', targetId: id });
          }
        }
      }
    }
  }

  die(reason) {
    if (this.specialMode === 'god') {
      this.toast('🛡️ 无敌模式生效：免疫本次大亖！');
      this.player.setPos(this.playerSpawn.x, this.playerSpawn.z);
      return;
    }
    this.isPlaying = false;
    if (this.gameMode === 'mp') this.network.disconnect();
    if (document.pointerLockElement) document.exitPointerLock();
    $('death-reason').textContent = reason;
    $('death-card').classList.remove('hidden');
  }

  win(reason) {
    this.isPlaying = false;
    if (this.gameMode === 'mp') this.network.disconnect();
    if (document.pointerLockElement) document.exitPointerLock();
    $('win-reason').textContent = reason;
    $('win-card').classList.remove('hidden');
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}

new Game();