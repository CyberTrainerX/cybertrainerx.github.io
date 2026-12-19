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

// 闪光弹白色爆闪层
const flashDiv = document.createElement('div');
flashDiv.id = 'flash-overlay';
document.body.appendChild(flashDiv);

class Game {
  constructor() {
    this.scene = new THREE.Scene();
    // 明亮校园风
    this.scene.background = new THREE.Color(0xd9d2c0);
    this.scene.fog = new THREE.Fog(0xd9d2c0, 26, 68);

    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 120);
    this.renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setSize(innerWidth, innerHeight);

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.95));
    const dir = new THREE.DirectionalLight(0xffffff, 0.75);
    dir.position.set(15, 30, 15);
    this.scene.add(dir);

    this.network = new NetworkManager();
    this.clock = new THREE.Clock();

    // 地图与实体
    this.mapSize = 36; // 36x36格，每格2米 => 72x72米自由校园
    this.cellSize = 2;
    this.grid = [];
    this.walls = [];
    this.floorMesh = null;
    this.goalMesh = null;
    this.player = null;
    this.aiChaser = null;
    this.humanYCY = null;
    this.remoteEntities = {}; // id -> { data, entity }
    this.worldItems = []; // EmojiItem[]
    this.thrownItems = []; // 飞行中的投掷物/枪线

    // 状态
    this.userName = localStorage.getItem('ycy_player_name') || '';
    this.gameMode = 'sp'; // sp | mp
    this.specialMode = 'normal'; // normal | ycy | pro | debug | god
    this.isYCY = false;
    this.isPlaying = false;
    this.chaseStarted = false;
    this.timeLeft = 50;
    this.seatPos = { x: 0, z: 0 };
    this.chaserSpawn = { x: 0, z: 0 };
    this.playerSpawn = { x: 0, z: 0 };
    this.pathfinder = null;

    // 视角与输入
    this.yaw = 0; this.pitch = 0;
    this.moveInput = { x: 0, y: 0 };
    this.keys = { w: 0, a: 0, s: 0, d: 0 };
    this.isMirror = false;
    this.pointerLocked = false;

    // 计时器与 Buff
    this.pathCooldown = 0;
    this.netCooldown = 0;
    this.chaserRespawnTimer = 0; // 真理(枪)击中后5秒重生
    this.buffSpeed = 0;
    this.buffStun = 0;
    this.buffSlow = 0;
    this.inventory = []; // 最多3个
    this.attackCooldown = 0;

    this.bindUI();
    this.bindInput();
    this.animate();
  }

  bindUI() {
    if (this.userName) $('input-name').value = this.userName;

    $('btn-login-sp').onclick = () => this.enterMainMenu('sp');
    $('btn-login-mp').onclick = () => this.enterMainMenu('mp');

    $('btn-m-sp').onclick = () => this.startGame(false);
    $('btn-m-mp').onclick = () => this.startGame(false);

    $('btn-m-more').onclick = () => { $('main-menu').classList.add('hidden'); $('more-menu').classList.remove('hidden'); };
    $('btn-more-back').onclick = () => { $('more-menu').classList.add('hidden'); $('main-menu').classList.remove('hidden'); };
    $('btn-m-help').onclick = () => { $('main-menu').classList.add('hidden'); $('help-menu').classList.remove('hidden'); };
    $('btn-help-back').onclick = () => { $('help-menu').classList.add('hidden'); $('main-menu').classList.remove('hidden'); };

    // 更多模式
    $('mode-ycy').onclick = () => {
      if (new URLSearchParams(location.search).get('ycymode') !== '1') {
        this.toast('需在网址后加 ?ycymode=1 才能开启本尊模式');
        return;
      }
      const pwd = prompt('请输入本尊模式密码:');
      if (pwd === '123456') {
        this.specialMode = 'ycy';
        this.startGame(true);
      } else {
        this.toast('密码错误');
      }
    };
    $('mode-pro').onclick = () => { this.specialMode = 'pro'; this.startGame(false); };
    $('mode-debug').onclick = () => { this.specialMode = 'debug'; this.startGame(false); };
    $('mode-god').onclick = () => { this.specialMode = 'god'; this.startGame(false); };

    $('btn-retry-death').onclick = () => { location.reload(); };
    $('btn-retry-win').onclick = () => { location.reload(); };

    // URL ?ycymode=1 直接要密码（手稿第9条）
    if (new URLSearchParams(location.search).get('ycymode') === '1') {
      setTimeout(() => {
        const pwd = prompt('检测到 ?ycymode=1，请输入本尊密码:');
        if (pwd === '123456') {
          this.specialMode = 'ycy';
          $('login-screen').classList.add('hidden');
          this.startGame(true);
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

  // ================= 动态校园生成（教室+走廊+办公室+自由楼房） =================
  generateCampus(seed) {
    const rng = mulberry32(seed);
    this.walls.forEach((w) => this.scene.remove(w));
    this.walls = [];
    this.grid = Array.from({ length: this.mapSize }, () => Array(this.mapSize).fill(0));

    if (!this.floorMesh) {
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(this.mapSize * this.cellSize, this.mapSize * this.cellSize),
        new THREE.MeshLambertMaterial({ color: 0xc2b9a5 })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(this.mapSize * this.cellSize / 2, 0, this.mapSize * this.cellSize / 2);
      this.scene.add(floor);
      this.floorMesh = floor;
    }

    // 1. 外墙
    for (let i = 0; i < this.mapSize; i++) {
      this.grid[0][i] = 1; this.grid[this.mapSize - 1][i] = 1;
      this.grid[i][0] = 1; this.grid[i][this.mapSize - 1] = 1;
    }

    // 2. 主走廊十字骨架 + 教室/办公室切分
    const corridorSet = new Set();
    const markCorridor = (x, z) => {
      if (x > 1 && x < this.mapSize - 2 && z > 1 && z < this.mapSize - 2) {
        this.grid[z][x] = 0;
        corridorSet.add(`${x},${z}`);
      }
    };

    const midX = Math.floor(this.mapSize / 2);
    const midZ = Math.floor(this.mapSize / 2);
    const subCorridors = [
      Math.floor(this.mapSize * 0.25),
      Math.floor(this.mapSize * 0.75)
    ];

    for (let x = 2; x < this.mapSize - 2; x++) {
      for (let dz = -1; dz <= 1; dz++) markCorridor(x, midZ + dz);
      if (rng() < 0.7) {
        const cz = subCorridors[rng() < 0.5 ? 0 : 1];
        for (let z = 2; z < this.mapSize - 2; z++) markCorridor(x, cz);
      }
    }
    for (let z = 2; z < this.mapSize - 2; z++) {
      for (let dx = -1; dx <= 1; dx++) markCorridor(midX + dx, z);
      if (rng() < 0.7) {
        const cx = subCorridors[rng() < 0.5 ? 0 : 1];
        for (let x = 2; x < this.mapSize - 2; x++) markCorridor(cx, z);
      }
    }

    // 3. 在非走廊区域动态划分教室/办公室房间（自由楼房大小）
    const rooms = [];
    const addRoomWalls = (rx1, rz1, rx2, rz2, roomType) => {
      if (rx2 - rx1 < 4 || rz2 - rz1 < 4) return;
      rooms.push({ rx1, rz1, rx2, rz2, type: roomType });

      // 房间四面墙，留门洞
      const doorX = Math.floor((rx1 + rx2) / 2);
      const doorZ = Math.floor((rz1 + rz2) / 2);
      for (let x = rx1; x <= rx2; x++) {
        if (Math.abs(x - doorX) > 1) {
          this.grid[rz1][x] = 1;
          this.grid[rz2][x] = 1;
        }
      }
      for (let z = rz1; z <= rz2; z++) {
        if (Math.abs(z - doorZ) > 1) {
          this.grid[z][rx1] = 1;
          this.grid[z][rx2] = 1;
        }
      }

      // 室内课桌/办公桌（教室=课桌；办公室=办公桌）
      const isOffice = roomType === 'office';
      for (let x = rx1 + 2; x <= rx2 - 2; x += 2) {
        for (let z = rz1 + 2; z <= rz2 - 2; z += 2) {
          if (rng() < (isOffice ? 0.35 : 0.45)) {
            this.grid[z][x] = 2; // 课桌/办公桌阻挡
          }
        }
      }
    };

    // 把地图分成 4~6 个区块生成教室和办公室
    const splitsX = [2, Math.floor(this.mapSize * 0.28), midX - 2, midX + 2, Math.floor(this.mapSize * 0.72), this.mapSize - 3];
    const splitsZ = [2, Math.floor(this.mapSize * 0.32), midZ - 2, midZ + 2, Math.floor(this.mapSize * 0.68), this.mapSize - 3];
    for (let i = 0; i < splitsX.length - 1; i++) {
      for (let j = 0; j < splitsZ.length - 1; j++) {
        const rx1 = splitsX[i], rx2 = splitsX[i + 1];
        const rz1 = splitsZ[j], rz2 = splitsZ[j + 1];
        // 跳过纯走廊块
        let isCorridorBlock = true;
        for (let x = rx1; x <= rx2 && isCorridorBlock; x++) {
          for (let z = rz1; z <= rz2; z++) {
            if (!corridorSet.has(`${x},${z}`) && x < this.mapSize - 2 && z < this.mapSize - 2) {
              isCorridorBlock = false; break;
            }
          }
        }
        if (!isCorridorBlock && rng() < 0.85) {
          addRoomWalls(rx1 + 1, rz1 + 1, rx2 - 1, rz2 - 1, rng() < 0.3 ? 'office' : 'classroom');
        }
      }
    }

    // 生成 3D 墙体与课桌
    const wallGeo = new THREE.BoxGeometry(this.cellSize, 3.8, this.cellSize);
    const deskGeo = new THREE.BoxGeometry(this.cellSize * 0.72, 1.1, this.cellSize * 0.72);
    const wallMat = new THREE.MeshLambertMaterial({ color: 0xe3dbc7 });
    const deskMat = new THREE.MeshLambertMaterial({ color: 0xb08050 });

    for (let z = 0; z < this.mapSize; z++) {
      for (let x = 0; x < this.mapSize; x++) {
        if (this.grid[z][x] > 0) {
          const isWall = this.grid[z][x] === 1;
          const mesh = new THREE.Mesh(isWall ? wallGeo : deskGeo, isWall ? wallMat : deskMat);
          mesh.position.set(x * this.cellSize + 1, isWall ? 1.9 : 0.55, z * this.cellSize + 1);
          this.scene.add(mesh);
          this.walls.push(mesh);
        }
      }
    }

    this.pathfinder = new Pathfinder(this.grid, this.cellSize);

    // 4. 杨承谕统一生成在走廊
    const corridorCells = Array.from(corridorSet).map((s) => s.split(',').map(Number));
    const pickCorridor = () => {
      const c = corridorCells[Math.floor(rng() * corridorCells.length)];
      return { x: c[0] * this.cellSize + 1, z: c[1] * this.cellSize + 1 };
    };
    this.chaserSpawn = pickCorridor();

    // 5. 出口/座位统一生成在教室里，没打之前不显示（handled in startGame）
    const classroomRooms = rooms.filter((r) => r.type === 'classroom');
    let seatCell = { x: midX, z: midZ };
    if (classroomRooms.length > 0) {
      const rm = classroomRooms[Math.floor(rng() * classroomRooms.length)];
      seatCell = {
        x: Math.floor((rm.rx1 + rm.rx2) / 2),
        z: Math.floor((rm.rz1 + rm.rz2) / 2)
      };
    } else {
      // 兜底找空地
      for (let tries = 0; tries < 100; tries++) {
        const tx = Math.floor(rng() * (this.mapSize - 4)) + 2;
        const tz = Math.floor(rng() * (this.mapSize - 4)) + 2;
        if (this.grid[tz][tx] === 0) { seatCell = { x: tx, z: tz }; break; }
      }
    }
    // 确保座位格清空
    this.grid[seatCell.z][seatCell.x] = 0;
    this.seatPos = { x: seatCell.x * this.cellSize + 1, z: seatCell.z * this.cellSize + 1 };

    // 玩家出生点：走廊另一头
    this.playerSpawn = pickCorridor();

    // 重建座位绿圈，但初始隐藏（打醒前不显示）
    if (this.goalMesh) this.scene.remove(this.goalMesh);
    this.goalMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.3, 2.0, 24),
      new THREE.MeshBasicMaterial({ color: 0x1fbf7a, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    this.goalMesh.rotation.x = -Math.PI / 2;
    this.goalMesh.position.set(this.seatPos.x, 0.08, this.seatPos.z);
    this.goalMesh.visible = false;
    this.scene.add(this.goalMesh);

    // 6. 减少道具数量平衡游戏（共 3 个），统一生成在走廊/教室空地
    this.worldItems.forEach((it) => it.dispose());
    this.worldItems = [];
    const pool = ['shoes', 'flash', 'gun']; // 减少数量，随机抽取
    const itemTypes = ['shoes', 'trap', 'gun'].sort(() => rng() - 0.5).slice(0, 3);
    for (let i = 0; i < itemTypes.length; i++) {
      const pos = pickCorridor();
      const item = new EmojiItem(this.scene, itemTypes[i], pos.x, pos.z, `item_${seed}_${i}`);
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
    this.thrownItems.forEach((t) => this.scene.remove(t.mesh));
    this.thrownItems = [];
  }

  startGame(forceYCY = false) {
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
    $('btn-pick').classList.toggle('hidden', this.isYCY); // 本尊不能拾道具

    // 单机/联机分离
    if (this.gameMode === 'mp' && !this.isYCY) {
      this.toast('正在同步联机房间...');
      this.network.connect(this.userName, this.isYCY, 'mp');
      let gotSeed = false;
      this.network.onSeed = (seed) => {
        if (gotSeed) return;
        gotSeed = true;
        this.initWorld(seed);
      };
      setTimeout(() => {
        if (!gotSeed) {
          gotSeed = true;
          const seed = Math.floor(Math.random() * 900000) + 100000;
          this.network.broadcastSeed(seed);
          this.initWorld(seed);
        }
      }, 800);
    } else if (this.isYCY && new URLSearchParams(location.search).get('ycymode') === '1') {
      // 本尊联机
      this.network.connect(this.userName, true, 'mp');
      let gotSeed = false;
      this.network.onSeed = (seed) => {
        if (gotSeed) return;
        gotSeed = true;
        this.initWorld(seed);
      };
      setTimeout(() => {
        if (!gotSeed) {
          gotSeed = true;
          const seed = Math.floor(Math.random() * 900000) + 100000;
          this.network.broadcastSeed(seed);
          this.initWorld(seed);
        }
      }, 600);
    } else {
      // 单机直接生成
      const seed = Math.floor(Math.random() * 900000) + 100000;
      this.initWorld(seed);
    }
  }

  initWorld(seed) {
    this.generateCampus(seed);

    // 创建本地玩家（统一火柴人）
    this.player = new StickEntity(this.scene, this.isYCY, this.userName, false);
    if (this.isYCY) {
      // 本尊第一视角
      this.player.setPos(this.chaserSpawn.x, this.chaserSpawn.z);
      this.player.group.visible = false;
      this.yaw = 0;
      this.camera.position.set(this.chaserSpawn.x, 1.55, this.chaserSpawn.z);
    } else {
      this.player.setPos(this.playerSpawn.x, this.playerSpawn.z);
      this.player.group.visible = false; // 第一人称隐藏自己模型
      // 朝向杨承谕出生走廊
      this.yaw = Math.atan2(-(this.chaserSpawn.x - this.playerSpawn.x), -(this.chaserSpawn.z - this.playerSpawn.z));
    }

    if (!this.isYCY) {
      this.aiChaser = new StickEntity(this.scene, true, '杨承谕', false);
      this.aiChaser.setPos(this.chaserSpawn.x, this.chaserSpawn.z);
      $('timer').textContent = '快揍他！';
      $('target-tip').classList.remove('hidden');
      $('target-tip').textContent = '👊 找到走廊里的杨承谕并打醒他！';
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
    }

    this.toast('校园已生成！');
  }

  // ================= 联机远程玩家同步 =================
  spawnRemotePlayer(id, data) {
    if (id === this.network.playerId) return;
    if (!this.remoteEntities[id]) {
      if (data.isYCY) {
        // 对方是本尊：如果我是学生，隐藏AI杨承谕
        if (!this.isYCY && this.aiChaser) {
          this.scene.remove(this.aiChaser.group);
          this.aiChaser = null;
        }
        const ent = new StickEntity(this.scene, true, '杨承谕(本尊)', false);
        if (typeof data.x === 'number') ent.setPos(data.x, data.z);
        this.remoteEntities[id] = { data, entity: ent };
        this.humanYCY = ent;
        this.toast('⚠️ 本尊降临！');
      } else {
        // 普通学生；如果我是本尊，则透视高亮模型
        const ent = new StickEntity(this.scene, false, data.name, this.isYCY);
        if (typeof data.x === 'number') ent.setPos(data.x, data.z);
        this.remoteEntities[id] = { data, entity: ent };
      }
    }
    this.updateAliveCount();
  }

  updateRemotePlayer(id, data) {
    if (id === this.network.playerId) return;
    if (!this.remoteEntities[id]) this.spawnRemotePlayer(id, data);
    const rec = this.remoteEntities[id];
    if (!rec) return;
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
      // 爆闪效果
      this.triggerScreenFlash();
      if (!this.isYCY) this.buffStun = Math.max(this.buffStun, 2.5);
    } else if (ev.action === 'trap') {
      if (!this.isYCY) this.buffSlow = Math.max(this.buffSlow, 3.5);
    } else if (ev.action === 'gun_hit') {
      if (!this.isYCY) {
        this.hideChaserFor5s();
      }
    } else if (ev.action === 'start_chase') {
      this.chaseStarted = true;
      if (this.goalMesh) this.goalMesh.visible = true;
    }
  }

  triggerScreenFlash() {
    flashDiv.style.opacity = '0.92';
    setTimeout(() => { flashDiv.style.opacity = '0'; }, 160);
  }

  hideChaserFor5s() {
    if (this.aiChaser) this.aiChaser.group.visible = false;
    if (this.humanYCY) this.humanYCY.group.visible = false;
    this.chaserRespawnTimer = 5.0;
    this.toast('🔫 真理(枪)命中！杨承谕消失5秒');
  }

  // ================= 攻击 / 道具交互 =================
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
        if (this.goalMesh) this.goalMesh.visible = true; // 打醒后才显示座位
        this.buffStun = 3.0; // 3秒起身缓冲
        this.toast('你揍醒了杨承谕！快跑向教室座位！');
        if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'start_chase' });
      } else {
        this.toast('太远了！靠近走廊里的杨承谕再打');
      }
    } else if (this.isYCY) {
      // 本尊近身抓人判定
      for (const id in this.remoteEntities) {
        const r = this.remoteEntities[id];
        if (!r.data.isYCY && typeof r.data.x === 'number') {
          const d = Math.hypot(this.player.group.position.x - r.data.x, this.player.group.position.z - r.data.z);
          if (d < 2.2) {
            this.toast('👊 抓住了 ' + r.data.name + '！');
          }
        }
      }
    }
  }

  tryPickup() {
    if (!this.isPlaying || this.isYCY) return; // 本尊不能拾道具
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

  useItem() {
    if (!this.isPlaying || this.isYCY) return;
    if (this.inventory.length === 0) return this.toast('背包是空的');
    const type = this.inventory.shift();
    this.updateInventoryUI();

    const target = this.humanYCY || this.aiChaser;
    if (type === 'shoes') {
      this.buffSpeed = 5.0;
      this.toast('👟 加速鞋生效！5秒极速');
    } else if (type === 'flash') {
      // 必须扔中杨承谕附近才有爆闪
      if (target && typeof target.group.position.x === 'number') {
        const d = Math.hypot(this.player.group.position.x - target.group.position.x, this.player.group.position.z - target.group.position.z);
        if (d < 8.0) {
          this.triggerScreenFlash();
          this.buffStun = Math.max(this.buffStun, 2.5);
          this.toast('💥 闪光弹爆闪命中！杨承谕被闪瞎！');
          if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'flash' });
        } else {
          this.toast('💥 没扔中！需靠近杨承谕8米内投掷');
        }
      }
    } else if (type === 'trap') {
      if (target && typeof target.group.position.x === 'number') {
        const d = Math.hypot(this.player.group.position.x - target.group.position.x, this.player.group.position.z - target.group.position.z);
        if (d < 8.0) {
          this.buffSlow = Math.max(this.buffSlow, 3.5);
          this.toast('🐌 减速陷阱药水命中！杨承谕减速3.5秒');
          if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'trap' });
        } else {
          this.toast('🐌 没扔中！需靠近杨承谕8米内投掷');
        }
      }
    } else if (type === 'gun') {
      if (target && typeof target.group.position.x === 'number') {
        const d = Math.hypot(this.player.group.position.x - target.group.position.x, this.player.group.position.z - target.group.position.z);
        if (d < 18.0) {
          this.hideChaserFor5s();
          if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'gun_hit' });
        } else {
          this.toast('🔫 太远了，射程18米');
        }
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

  // ================= 输入绑定（PC + 手机） =================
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
      if (this.isPlaying && !isMobile && !this.pointerLocked) {
        $('game').requestPointerLock();
      }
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

    // 移动端摇杆 + 右滑视角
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

  // 防穿墙单轴碰撞检测
  canStand(x, z) {
    const r = 0.32;
    const pts = [[x - r, z - r], [x + r, z - r], [x - r, z + r], [x + r, z + r]];
    for (const [px, pz] of pts) {
      const gx = Math.floor(px / this.cellSize);
      const gz = Math.floor(pz / this.cellSize);
      if (gx < 0 || gx >= this.mapSize || gz < 0 || gz >= this.mapSize) return false;
      if (this.grid[gz][gx] > 0) return false;
    }
    return true;
  }

  moveWithCollision(objPos, dx, dz) {
    if (dx !== 0 && this.canStand(objPos.x + dx, objPos.z)) objPos.x += dx;
    if (dz !== 0 && this.canStand(objPos.x, objPos.z + dz)) objPos.z += dz;
  }

  // ================= 主更新循环 =================
  update(dt) {
    if (!this.isPlaying || !this.player) return;
    if (this.attackCooldown > 0) this.attackCooldown -= dt;

    // 联机 600ms 刷掉挂机
    if (this.gameMode === 'mp') this.network.checkTimeout();

    // 道具飘浮动画
    const nowT = performance.now() * 0.001;
    this.worldItems.forEach((it) => it.update(nowT));

    // 倒计时与胜负
    if (!this.isYCY && this.chaseStarted) {
      this.timeLeft -= dt;
      $('timer').textContent = Math.max(0, this.timeLeft).toFixed(1);
      if (this.timeLeft <= 0) {
        this.die('上课铃响了，你还没跑回教室座位！');
        return;
      }
    }

    // Buff 倒计时
    if (this.buffSpeed > 0) this.buffSpeed = Math.max(0, this.buffSpeed - dt);
    if (this.buffStun > 0) this.buffStun = Math.max(0, this.buffStun - dt);
    if (this.buffSlow > 0) this.buffSlow = Math.max(0, this.buffSlow - dt);

    // 杨承谕被真理(枪)击中后5秒重生在走廊生成点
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

    // 移动速度（调试模式贼快 / 专业模式高难）
    let spd = this.isYCY ? 5.8 : 5.0;
    if (this.specialMode === 'debug') spd *= 2.2;
    if (this.specialMode === 'pro' && !this.isYCY) spd *= 0.9;

    // 本尊被闪光/陷阱影响
    if (this.isYCY && this.buffStun > 0) spd = 0;
    if (this.buffSpeed > 0) spd *= 1.7;
    if (!this.isYCY && this.buffSlow > 0) spd *= 0.65;

    // 玩家移动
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

    // 联机同步发送（每 50ms 一次）
    this.netCooldown -= dt;
    if (this.gameMode === 'mp' && this.netCooldown <= 0) {
      this.netCooldown = 0.05;
      this.network.send({
        type: 'move',
        name: this.userName,
        isYCY: this.isYCY,
        x: this.player.group.position.x,
        z: this.player.group.position.z,
        rot: this.yaw
      });
    }

    // 第一人称视角（普通玩家 & 本尊模式均为第一人称）
    this.camera.position.set(this.player.group.position.x, 1.55, this.player.group.position.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw + (this.isMirror ? Math.PI : 0);
    this.camera.rotation.x = this.pitch;

    // 同步本地玩家模型可见性：本尊模式下自己第一人称也隐藏自身头部穿模
    this.player.group.visible = false;

    // 远程玩家动画
    for (const id in this.remoteEntities) {
      const rec = this.remoteEntities[id];
      rec.entity.updateAnim(dt, true, false, false);
    }

    // 玩家拾取/胜利/抓人逻辑
    if (!this.isYCY) {
      // 提示条更新
      if (!this.chaseStarted) {
        const t = this.humanYCY || this.aiChaser;
        if (t) {
          const d = Math.hypot(this.player.group.position.x - t.group.position.x, this.player.group.position.z - t.group.position.z);
          $('target-tip').textContent = d < 3.2 ? '👊 就在眼前！按攻击键揍他！' : `👀 寻找走廊里的杨承谕 (${d.toFixed(1)}m)`;
        }
      } else if (this.chaseStarted) {
        const ds = Math.hypot(this.player.group.position.x - this.seatPos.x, this.player.group.position.z - this.seatPos.z);
        $('target-tip').textContent = `🏃 距教室座位 ${ds.toFixed(1)}m | ⏱ ${Math.max(0, this.timeLeft).toFixed(1)}s`;
        // 到达教室座位胜利
        if (ds < 2.0) {
          this.win(`你在上课铃响前回到了教室座位！剩余时间 ${this.timeLeft.toFixed(1)}s`);
          return;
        }
      }

      // AI 杨承谕寻路追击（不穿墙）
      if (this.chaseStarted && !this.humanYCY && this.aiChaser && this.aiChaser.group.visible && this.buffStun <= 0 && this.chaserRespawnTimer <= 0) {
        const aiSpd = (this.specialMode === 'pro' ? 5.6 : 4.8) * (this.buffSlow > 0 ? 0.45 : 1.0);
        const dx = this.player.group.position.x - this.aiChaser.group.position.x;
        const dz = this.player.group.position.z - this.aiChaser.group.position.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 1.15) {
          this.die('杨承谕抓到了你，直接大亖！');
          return;
        }

        // 每 0.35s 重新计算 A* 路径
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
          if (td < 0.45) {
            this.aiChaser.path.shift();
          } else {
            this.moveWithCollision(this.aiChaser.group.position, (tx / td) * aiSpd * dt, (tz / td) * aiSpd * dt);
            this.aiChaser.group.rotation.y = Math.atan2(tx, tz);
          }
        } else if (dist < 12) {
          // 直线视野内贴脸追
          this.moveWithCollision(this.aiChaser.group.position, (dx / dist) * aiSpd * dt, (dz / dist) * aiSpd * dt);
        }
        this.aiChaser.updateAnim(dt, true, this.buffStun > 0, this.buffSlow > 0);
      }
    } else {
      // 本尊第一视角抓远程学生
      for (const id in this.remoteEntities) {
        const r = this.remoteEntities[id];
        if (!r.data.isYCY && typeof r.data.x === 'number') {
          const d = Math.hypot(this.player.group.position.x - r.data.x, this.player.group.position.z - r.data.z);
          if (d < 1.35) {
            this.toast('👹 抓到 ' + r.data.name + '，他已大亖！');
          }
        }
      }
    }
  }

  die(reason) {
    if (this.specialMode === 'god') {
      this.toast('🛡️ 无敌模式生效：免疫本次大亖！');
      // 传送回走廊安全点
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