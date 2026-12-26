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
    const THREE = window.THREE;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xbfdcff);
    this.scene.fog = new THREE.Fog(0xbfdcff, 60, 140);

    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 160);
    this.renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setSize(innerWidth, innerHeight);

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.1));
    const dir = new THREE.DirectionalLight(0xfff6e0, 0.9);
    dir.position.set(25, 50, 30);
    this.scene.add(dir);

    this.network = new NetworkManager();
    this.clock = new THREE.Clock();

    this.cols = 64;
    this.rows = 48;
    this.cellSize = 2.0;
    this.wallH = 3.8;

    this.grid = [];
    this.wallInst = null;
    this.deskInst = null;
    this.lockerInst = null;
    this.decorGroup = null;
    this.floorMesh = null;
    this.ceilingMesh = null;
    this.goalMesh = null;
    this.player = null;
    this.aiChaser = null;
    this.humanYCY = null;
    this.remoteEntities = {};
    this.worldItems = [];
    this.projectiles = [];

    this.userName = (() => { try { return localStorage.getItem('ycy_player_name') || '学生'; } catch (e) { return '学生'; } })();
    this.gameMode = 'sp';
    this.specialMode = 'normal';
    this.isYCY = false;
    this.isPlaying = false;
    this.chaseStarted = false;
    this.timeLeft = 90;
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

    // 巴迪老师相关状态
    this.baldi = null;
    this.baldiFrames = [];
    this.baldiUnit = 2.3 / 240;
    this.baldiAngry = false;
    this.baldiChasing = false;
    this.baldiChaseTimer = 0;
    this.baldiQuizActive = false;
    this.baldiQuizStep = 0;
    this.baldiQuizProblems = [];
    this.baldiCooldown = 0;
    this.baldiPatrolPath = [];
    this.baldiStepTimer = 0;
    this.baldiFrameTimer = 0;
    this.baldiFrameIdx = 0;
    this.baldiAnimPlaying = false;
    this.quizOverlay = null;

    this.bindInput();
    this.animate();
  }

  makeFloorTexture(THREE, cols, rows) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#d9e2dc';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#eef3ef';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillRect(128, 128, 128, 128);
    ctx.strokeStyle = '#b7c4bd';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, 128, 128);
    ctx.strokeRect(128, 0, 128, 128);
    ctx.strokeRect(0, 128, 128, 128);
    ctx.strokeRect(128, 128, 128, 128);
    ctx.strokeRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(cols, rows);
    return tex;
  }

  makeCarpetTexture(THREE, w, d) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#2f5fa8';
    ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.strokeRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(w, d);
    return tex;
  }

  makeBlackboardTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1c5c38';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#9c6b3c';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 498, 242);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.font = 'bold 44px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText('好好学习  天天向上', 48, 98);
    ctx.font = 'bold 30px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillStyle = 'rgba(255,235,130,0.95)';
    ctx.fillText('今日值日：杨承谕', 120, 168);
    return new THREE.CanvasTexture(c);
  }

  makeWindowTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 192;
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 192);
    grad.addColorStop(0, '#66c2ff');
    grad.addColorStop(0.75, '#c2e7ff');
    grad.addColorStop(1, '#eef9ff');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 192);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(36, 62, 18, 0, Math.PI * 2); ctx.arc(60, 56, 22, 0, Math.PI * 2); ctx.arc(84, 64, 16, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#f5f7fa';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 118, 182);
    ctx.beginPath();
    ctx.moveTo(64, 5); ctx.lineTo(64, 187);
    ctx.moveTo(5, 96); ctx.lineTo(123, 96);
    ctx.stroke();
    return new THREE.CanvasTexture(c);
  }

  makePosterTexture(THREE, title, sub, bgColor) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 160;
    const ctx = c.getContext('2d');
    ctx.fillStyle = bgColor || '#f7c948';
    ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#1e2430';
    ctx.fillRect(8, 8, 240, 144);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 32px "PingFang SC",sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, 128, 72);
    ctx.fillStyle = '#ffd24a';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(sub, 128, 118);
    return new THREE.CanvasTexture(c);
  }

  generateCampus(seed) {
    const THREE = window.THREE;
    const rng = mulberry32(seed);
    const cols = this.cols, rows = this.rows, cs = this.cellSize, wallH = this.wallH;

    if (this.wallInst) { this.scene.remove(this.wallInst); this.wallInst.geometry.dispose(); this.wallInst.material.dispose(); this.wallInst = null; }
    if (this.deskInst) { this.scene.remove(this.deskInst); this.deskInst.geometry.dispose(); this.deskInst.material.dispose(); this.deskInst = null; }
    if (this.lockerInst) { this.scene.remove(this.lockerInst); this.lockerInst.geometry.dispose(); this.lockerInst.material.dispose(); this.lockerInst = null; }
    if (this.decorGroup) {
      this.scene.remove(this.decorGroup);
      this.decorGroup.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
      });
      this.decorGroup = null;
    }
    this.decorGroup = new THREE.Group();
    this.scene.add(this.decorGroup);

    this.grid = Array.from({ length: rows }, () => Array(cols).fill(3));

    const corridorSet = new Set();
    const corridorCells = [];
    const inBounds = (x, z) => x >= 2 && x < cols - 2 && z >= 2 && z < rows - 2;

    const carveCell = (x, z) => {
      if (!inBounds(x, z)) return;
      this.grid[z][x] = 0;
      const key = `${x},${z}`;
      if (!corridorSet.has(key)) {
        corridorSet.add(key);
        corridorCells.push({ x, z });
      }
    };

    const carveLine = (x1, z1, x2, z2, width = 3) => {
      const half = Math.floor(width / 2);
      if (z1 === z2) {
        const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
        for (let x = minX; x <= maxX; x++) {
          for (let dz = -half; dz <= half; dz++) carveCell(x, z1 + dz);
        }
      } else {
        const minZ = Math.min(z1, z2), maxZ = Math.max(z1, z2);
        for (let z = minZ; z <= maxZ; z++) {
          for (let dx = -half; dx <= half; dx++) carveCell(x1 + dx, z);
        }
      }
    };

    const clampZ = (z) => Math.max(6, Math.min(rows - 7, z));
    const clampX = (x) => Math.max(6, Math.min(cols - 7, x));

    const z0 = clampZ(Math.floor(rows * 0.45));
    const x1 = Math.floor(cols * 0.3);
    const z1 = clampZ(z0 - 6);
    const x2 = Math.floor(cols * 0.68);
    const z2 = clampZ(z1 + 6);

    const mainPts = [
      [5, z0],
      [x1, z0],
      [x1, z1],
      [x2, z1],
      [x2, z2],
      [cols - 6, z2]
    ];
    for (let i = 0; i < mainPts.length - 1; i++) {
      carveLine(mainPts[i][0], mainPts[i][1], mainPts[i + 1][0], mainPts[i + 1][1], 3);
    }

    const addBranch = (ax, az, bx, bz) => {
      carveLine(ax, az, bx, bz, 3);
      const midX = Math.round((ax + bx) / 2);
      const midZ = clampZ(az + (rng() < 0.5 ? -6 : 6));
      carveLine(midX, az, midX, midZ, 3);
      carveLine(midX, midZ, Math.round(bx + (rng() < 0.5 ? -4 : 4)), midZ, 3);
    };

    for (let i = 0; i < mainPts.length - 1; i++) {
      const [ax, az] = mainPts[i];
      const [bx, bz] = mainPts[i + 1];
      if (az === bz) {
        const cx = Math.round((ax + bx) / 2);
        const ez = clampZ(az + (rng() < 0.5 ? -8 : 8));
        addBranch(cx, az, cx, ez);
      } else {
        const cz = Math.round((az + bz) / 2);
        const ex = clampX(ax + (rng() < 0.5 ? -8 : 8));
        addBranch(ax, cz, ex, cz);
      }
    }

    const roomUsed = Array.from({ length: rows }, () => Array(cols).fill(false));
    const rooms = [];

    const tryAttachRoom = (cx, cz, dir) => {
      const iw = 4 + Math.floor(rng() * 3);
      const id = 4 + Math.floor(rng() * 2);
      let rx1, rx2, rz1, rz2, doorSide;
      if (dir === 0) {
        rx1 = cx - Math.floor(iw / 2);
        rx2 = rx1 + iw + 1;
        rz2 = cz - 1;
        rz1 = rz2 - (id + 1);
        doorSide = 'S';
      } else if (dir === 1) {
        rx1 = cx - Math.floor(iw / 2);
        rx2 = rx1 + iw + 1;
        rz1 = cz + 1;
        rz2 = rz1 + (id + 1);
        doorSide = 'N';
      } else if (dir === 2) {
        rz1 = cz - Math.floor(id / 2);
        rz2 = rz1 + id + 1;
        rx2 = cx - 1;
        rx1 = rx2 - (iw + 1);
        doorSide = 'E';
      } else {
        rz1 = cz - Math.floor(id / 2);
        rz2 = rz1 + id + 1;
        rx1 = cx + 1;
        rx2 = rx1 + (iw + 1);
        doorSide = 'W';
      }

      if (rx1 < 2 || rx2 >= cols - 2 || rz1 < 2 || rz2 >= rows - 2) return false;
      for (let z = rz1; z <= rz2; z++) {
        for (let x = rx1; x <= rx2; x++) {
          if (roomUsed[z][x]) return false;
          if (this.grid[z][x] === 0 || this.grid[z][x] === 2) return false;
        }
      }

      const isClassroom = rng() < 0.75;
      const roomType = isClassroom ? 'classroom' : 'office';
      rooms.push({ rx1, rz1, rx2, rz2, type: roomType, doorSide });

      const carpetTex = this.makeCarpetTexture(THREE, rx2 - rx1, rz2 - rz1);
      const carpet = new THREE.Mesh(
        new THREE.PlaneGeometry((rx2 - rx1) * cs, (rz2 - rz1) * cs),
        new THREE.MeshLambertMaterial({ map: carpetTex, color: isClassroom ? 0xffffff : 0xf3e6b8 })
      );
      carpet.rotation.x = -Math.PI / 2;
      carpet.position.set(((rx1 + rx2) / 2 + 0.5) * cs, 0.02, ((rz1 + rz2) / 2 + 0.5) * cs);
      this.decorGroup.add(carpet);

      for (let z = rz1; z <= rz2; z++) {
        for (let x = rx1; x <= rx2; x++) {
          roomUsed[z][x] = true;
          if (x === rx1 || x === rx2 || z === rz1 || z === rz2) {
            this.grid[z][x] = 1;
          } else {
            this.grid[z][x] = 0;
          }
        }
      }

      if (doorSide === 'S') {
        const dx = Math.floor((rx1 + rx2) / 2);
        this.grid[rz2][dx] = 0;
        this.grid[rz2][dx + 1] = 0;
      } else if (doorSide === 'N') {
        const dx = Math.floor((rx1 + rx2) / 2);
        this.grid[rz1][dx] = 0;
        this.grid[rz1][dx + 1] = 0;
      } else if (doorSide === 'E') {
        const dz = Math.floor((rz1 + rz2) / 2);
        this.grid[dz][rx2] = 0;
        this.grid[dz + 1][rx2] = 0;
      } else {
        const dz = Math.floor((rz1 + rz2) / 2);
        this.grid[dz][rx1] = 0;
        this.grid[dz + 1][rx1] = 0;
      }

      if (isClassroom) {
        const ix1 = rx1 + 1, ix2 = rx2 - 1, iz1 = rz1 + 1, iz2 = rz2 - 1;
        for (let z = iz1 + 1; z <= iz2 - 1; z += 2) {
          for (let x = ix1 + 1; x <= ix2 - 1; x += 2) {
            if (rng() < 0.85) this.grid[z][x] = 2;
          }
        }
      } else {
        for (let z = rz1 + 2; z <= rz2 - 2; z += 3) {
          for (let x = rx1 + 2; x <= rx2 - 2; x += 3) {
            this.grid[z][x] = 2;
          }
        }
      }
      return true;
    };

    const shuffledCorridor = corridorCells.slice().sort(() => rng() - 0.5);
    for (const c of shuffledCorridor) {
      const dirs = [0, 1, 2, 3].sort(() => rng() - 0.5);
      for (const dir of dirs) {
        if (tryAttachRoom(c.x, c.z, dir)) break;
      }
    }

    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < cols; x++) {
        if (this.grid[z][x] === 3) {
          let nearWalk = false;
          for (let dz = -1; dz <= 1 && !nearWalk; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx, nz = z + dz;
              if (nx >= 0 && nx < cols && nz >= 0 && nz < rows) {
                const g = this.grid[nz][nx];
                if (g === 0 || g === 2) { nearWalk = true; break; }
              }
            }
          }
          if (nearWalk) this.grid[z][x] = 1;
        }
      }
    }

    if (!this.floorMesh) {
      const tex = this.makeFloorTexture(THREE, cols, rows);
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(cols * cs, rows * cs),
        new THREE.MeshLambertMaterial({ map: tex })
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(cols * cs / 2, 0, rows * cs / 2);
      this.scene.add(floor);
      this.floorMesh = floor;
    }

    if (!this.ceilingMesh) {
      const ceil = new THREE.Mesh(
        new THREE.PlaneGeometry(cols * cs, rows * cs),
        new THREE.MeshLambertMaterial({ color: 0xf5f8fc, side: THREE.DoubleSide })
      );
      ceil.rotation.x = Math.PI / 2;
      ceil.position.set(cols * cs / 2, wallH, rows * cs / 2);
      this.scene.add(ceil);
      this.ceilingMesh = ceil;
    }

    const wallCells = [];
    const deskCells = [];
    const lockerCells = [];

    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < cols; x++) {
        const v = this.grid[z][x];
        if (v === 1) wallCells.push([x, z]);
        else if (v === 2) deskCells.push([x, z]);
        else if (v === 0 && corridorSet.has(`${x},${z}`)) {
          const hasWallN = z > 1 && this.grid[z - 1][x] === 1;
          const hasWallS = z < rows - 2 && this.grid[z + 1][x] === 1;
          if ((hasWallN || hasWallS) && rng() < 0.38) {
            lockerCells.push([x, z, hasWallN ? 'N' : 'S']);
          }
        }
      }
    }

    const dummy = new THREE.Object3D();

    if (wallCells.length > 0) {
      const wallGeo = new THREE.BoxGeometry(cs, wallH, cs);
      const wallMat = new THREE.MeshLambertMaterial({ color: 0xf2f5f8 });
      const inst = new THREE.InstancedMesh(wallGeo, wallMat, wallCells.length);
      for (let i = 0; i < wallCells.length; i++) {
        const [x, z] = wallCells[i];
        dummy.position.set(x * cs + cs / 2, wallH / 2, z * cs + cs / 2);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.scene.add(inst);
      this.wallInst = inst;

      const dadoGeo = new THREE.BoxGeometry(cs + 0.04, 1.2, cs + 0.04);
      const dadoMat = new THREE.MeshLambertMaterial({ color: 0x5da4c9 });
      const dadoInst = new THREE.InstancedMesh(dadoGeo, dadoMat, wallCells.length);
      for (let i = 0; i < wallCells.length; i++) {
        const [x, z] = wallCells[i];
        dummy.position.set(x * cs + cs / 2, 0.6, z * cs + cs / 2);
        dummy.updateMatrix();
        dadoInst.setMatrixAt(i, dummy.matrix);
      }
      dadoInst.instanceMatrix.needsUpdate = true;
      this.decorGroup.add(dadoInst);
    }

    if (deskCells.length > 0) {
      const deskGeo = new THREE.BoxGeometry(cs * 0.72, 0.88, cs * 0.58);
      const deskMat = new THREE.MeshLambertMaterial({ color: 0xd09a62 });
      const inst = new THREE.InstancedMesh(deskGeo, deskMat, deskCells.length);
      for (let i = 0; i < deskCells.length; i++) {
        const [x, z] = deskCells[i];
        dummy.position.set(x * cs + cs / 2, 0.48, z * cs + cs / 2);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.scene.add(inst);
      this.deskInst = inst;
    }

    if (lockerCells.length > 0) {
      const lockerGeo = new THREE.BoxGeometry(cs * 0.45, 1.8, cs * 0.35);
      const lockerMat = new THREE.MeshLambertMaterial({ color: 0x49aab8 });
      const inst = new THREE.InstancedMesh(lockerGeo, lockerMat, lockerCells.length);
      for (let i = 0; i < lockerCells.length; i++) {
        const [x, z, side] = lockerCells[i];
        const lx = x * cs + cs / 2;
        const lz = side === 'N' ? z * cs + 0.45 : z * cs + cs - 0.45;
        dummy.position.set(lx, 0.95, lz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.scene.add(inst);
      this.lockerInst = inst;
    }

    const blackboardMat = new THREE.MeshBasicMaterial({ map: this.makeBlackboardTexture(THREE) });
    const podiumMat = new THREE.MeshLambertMaterial({ color: 0x9c6b3c });
    const windowMat = new THREE.MeshBasicMaterial({ map: this.makeWindowTexture(THREE) });

    for (const rm of rooms) {
      const cx = (rm.rx1 + rm.rx2 + 1) * 0.5 * cs;
      const cz = (rm.rz1 + rm.rz2 + 1) * 0.5 * cs;

      if (rm.type === 'classroom') {
        const board = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.9), blackboardMat);
        const podium = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 1.0), podiumMat);
        if (rm.doorSide === 'S') {
          board.position.set(cx, 2.05, (rm.rz1 + 1) * cs - 0.06);
          board.rotation.y = 0;
          podium.position.set(cx, 0.45, (rm.rz1 + 2.0) * cs);
        } else if (rm.doorSide === 'N') {
          board.position.set(cx, 2.05, rm.rz2 * cs + 0.06);
          board.rotation.y = Math.PI;
          podium.position.set(cx, 0.45, (rm.rz2 - 1.0) * cs);
        } else if (rm.doorSide === 'E') {
          board.position.set((rm.rx1 + 1) * cs - 0.06, 2.05, cz);
          board.rotation.y = Math.PI / 2;
          podium.position.set((rm.rx1 + 2.0) * cs, 0.45, cz);
        } else {
          board.position.set(rm.rx2 * cs + 0.06, 2.05, cz);
          board.rotation.y = -Math.PI / 2;
          podium.position.set((rm.rx2 - 1.0) * cs, 0.45, cz);
        }
        this.decorGroup.add(board, podium);

        if (rm.doorSide === 'S' || rm.doorSide === 'N') {
          const zStart = rm.rz1 + 2, zEnd = rm.rz2 - 2;
          for (let z = zStart; z <= zEnd; z += 3) {
            const winL = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.7), windowMat);
            winL.position.set((rm.rx1 + 1) * cs - 0.06, 2.0, z * cs);
            winL.rotation.y = Math.PI / 2;
            this.decorGroup.add(winL);

            const winR = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.7), windowMat);
            winR.position.set(rm.rx2 * cs + 0.06, 2.0, z * cs);
            winR.rotation.y = -Math.PI / 2;
            this.decorGroup.add(winR);
          }
        } else {
          const xStart = rm.rx1 + 2, xEnd = rm.rx2 - 2;
          for (let x = xStart; x <= xEnd; x += 3) {
            const winN = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.7), windowMat);
            winN.position.set(x * cs, 2.0, (rm.rz1 + 1) * cs - 0.06);
            winN.rotation.y = 0;
            this.decorGroup.add(winN);

            const winS = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.7), windowMat);
            winS.position.set(x * cs, 2.0, rm.rz2 * cs + 0.06);
            winS.rotation.y = Math.PI;
            this.decorGroup.add(winS);
          }
        }
      }
    }

    const tubePos = [];
    for (let i = 0; i < corridorCells.length; i += 5) {
      const c = corridorCells[i];
      tubePos.push([c.x * cs + cs / 2, wallH - 0.08, c.z * cs + cs / 2]);
    }
    if (tubePos.length > 0) {
      const tubeGeo = new THREE.BoxGeometry(1.4, 0.08, 0.24);
      const tubeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const inst = new THREE.InstancedMesh(tubeGeo, tubeMat, tubePos.length);
      for (let i = 0; i < tubePos.length; i++) {
        const [tx, ty, tz] = tubePos[i];
        dummy.position.set(tx, ty, tz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.decorGroup.add(inst);
    }

    const posterDefs = [
      ['光荣榜', '流动红旗评比', '#f5c542'],
      ['校园守则', '禁止走廊奔跑', '#f07b5a'],
      ['数学竞赛', '杨承谕同学加油', '#65c4e8']
    ];
    const posterMats = posterDefs.map(([t, s, c]) => new THREE.MeshBasicMaterial({ map: this.makePosterTexture(THREE, t, s, c) }));
    let posterIdx = 0;
    for (let i = 12; i < corridorCells.length && posterIdx < 8; i += 22) {
      const c = corridorCells[i];
      if (c.z > 1 && this.grid[c.z - 1][c.x] === 1) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.1), posterMats[posterIdx % posterMats.length]);
        p.position.set(c.x * cs + cs / 2, 1.95, c.z * cs - 0.06);
        p.rotation.y = 0;
        this.decorGroup.add(p);
        posterIdx++;
      } else if (c.z < rows - 2 && this.grid[c.z + 1][c.x] === 1) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.1), posterMats[posterIdx % posterMats.length]);
        p.position.set(c.x * cs + cs / 2, 1.95, (c.z + 1) * cs + 0.06);
        p.rotation.y = Math.PI;
        this.decorGroup.add(p);
        posterIdx++;
      }
    }

    this.pathfinder = new Pathfinder(this.grid, cs);

    const pickCorridor = () => {
      const c = corridorCells[Math.floor(rng() * corridorCells.length)];
      return { x: c.x * cs + cs / 2, z: c.z * cs + cs / 2 };
    };

    this.chaserSpawn = pickCorridor();
    let bestPos = this.chaserSpawn, bestDist = -1;
    for (let i = 0; i < 25; i++) {
      const p = pickCorridor();
      const d = Math.hypot(p.x - this.chaserSpawn.x, p.z - this.chaserSpawn.z);
      if (d > bestDist) { bestDist = d; bestPos = p; }
    }
    this.playerSpawn = bestPos;

    const classRooms = rooms.filter((r) => r.type === 'classroom');
    if (classRooms.length > 0) {
      const rm = classRooms[Math.floor(rng() * classRooms.length)];
      const sx = Math.floor((rm.rx1 + rm.rx2) / 2);
      const sz = Math.floor((rm.rz1 + rm.rz2) / 2);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = sx + dx, nz = sz + dz;
          if (this.grid[nz] && this.grid[nz][nx] === 2) this.grid[nz][nx] = 0;
        }
      }
      if (this.grid[sz][sx] !== 0) this.grid[sz][sx] = 0;
      this.seatPos = { x: sx * cs + cs / 2, z: sz * cs + cs / 2 };
    } else {
      this.seatPos = pickCorridor();
    }

    if (this.goalMesh) this.scene.remove(this.goalMesh);
    this.goalMesh = new THREE.Mesh(
      new THREE.RingGeometry(1.3, 2.0, 24),
      new THREE.MeshBasicMaterial({ color: 0x1fbf7a, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    this.goalMesh.rotation.x = -Math.PI / 2;
    this.goalMesh.position.set(this.seatPos.x, 0.08, this.seatPos.z);
    this.goalMesh.visible = false;
    this.scene.add(this.goalMesh);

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

  // ========== 巴迪老师资源加载与逻辑 ==========
  initBaldiAssets() {
    if (this.baldiFrames.length > 0) return;
    const THREE = window.THREE;
    const loader = new THREE.TextureLoader();
    const urls = [
      './assets/bal0.webp',
      './assets/bal1.webp',
      './assets/bal2.webp',
      './assets/bal3.webp',
      './assets/bal4.webp',
      './assets/bal5.webp'
    ];

    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#2ecc71';
    ctx.fillRect(80, 80, 96, 120);
    const fallbackTex = new THREE.CanvasTexture(canvas);

    this.baldiFrames = urls.map((u) => ({
      tex: fallbackTex,
      sx: 1.25,
      sy: 2.35,
      loaded: false,
      url: u
    }));

    urls.forEach((url, idx) => {
      loader.load(
        url,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace || tex.colorSpace;
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          this.baldiFrames[idx].tex = tex;
          this.baldiFrames[idx].loaded = true;

          const img = tex.image;
          if (img && img.width && img.height) {
            if (idx === 0) {
              this.baldiUnit = 2.3 / img.height;
            }
            const unit = this.baldiUnit || (2.3 / 240);
            this.baldiFrames[idx].sx = img.width * unit;
            this.baldiFrames[idx].sy = img.height * unit;
          }

          if (idx === 0 && this.baldi && !this.baldiAngry && !this.baldiAnimPlaying) {
            this.applyBaldiFrame(0);
          }
        },
        undefined,
        () => {}
      );
    });
  }

  applyBaldiFrame(idx) {
    if (!this.baldi) return;
    const f = this.baldiFrames[idx];
    if (!f) return;
    this.baldi.sprite.material.map = f.tex;
    this.baldi.sprite.material.needsUpdate = true;
    this.baldi.sprite.center.set(0.5, 0);
    this.baldi.sprite.scale.set(f.sx, f.sy, 1);
    this.baldi.sprite.position.y = 0;
  }

  spawnBaldi() {
    const THREE = window.THREE;
    this.initBaldiAssets();

    if (this.baldi) {
      this.scene.remove(this.baldi.group);
      this.baldi = null;
    }

    const group = new THREE.Group();
    const mat = new THREE.SpriteMaterial({
      map: this.baldiFrames[0].tex,
      transparent: true,
      alphaTest: 0.08
    });
    const sprite = new THREE.Sprite(mat);
    sprite.center.set(0.5, 0);
    sprite.scale.set(this.baldiFrames[0].sx, this.baldiFrames[0].sy, 1);
    group.add(sprite);
    this.scene.add(group);

    this.baldi = { group, sprite };
    this.applyBaldiFrame(0);

    const cols = this.cols, rows = this.rows, cs = this.cellSize;
    let bx = this.playerSpawn.x, bz = this.playerSpawn.z;
    for (let tries = 0; tries < 80; tries++) {
      const tx = (6 + Math.floor(Math.random() * (cols - 12))) * cs + cs / 2;
      const tz = (6 + Math.floor(Math.random() * (rows - 12))) * cs + cs / 2;
      const gx = Math.floor(tx / cs), gz = Math.floor(tz / cs);
      if (this.grid[gz] && this.grid[gz][gx] === 0) {
        const d1 = Math.hypot(tx - this.playerSpawn.x, tz - this.playerSpawn.z);
        const d2 = Math.hypot(tx - this.chaserSpawn.x, tz - this.chaserSpawn.z);
        if (d1 > 16 && d2 > 10) { bx = tx; bz = tz; break; }
      }
    }

    group.position.set(bx, 0, bz);
    this.baldiAngry = false;
    this.baldiChasing = false;
    this.baldiChaseTimer = 0;
    this.baldiQuizActive = false;
    this.baldiCooldown = 3.0;
    this.baldiPatrolPath = [];
    this.baldiStepTimer = 0;
    this.baldiAnimPlaying = false;
  }

  showBaldiQuiz() {
    this.baldiQuizActive = true;
    this.baldiQuizStep = 0;
    this.baldiQuizProblems = [];
    for (let i = 0; i < 3; i++) {
      const a = 2 + Math.floor(Math.random() * 18);
      const b = 2 + Math.floor(Math.random() * 18);
      const isAdd = Math.random() < 0.55;
      if (isAdd) {
        this.baldiQuizProblems.push({ text: `${a} + ${b} = ?`, ans: a + b });
      } else {
        const hi = Math.max(a, b), lo = Math.min(a, b);
        this.baldiQuizProblems.push({ text: `${hi} - ${lo} = ?`, ans: hi - lo });
      }
    }

    if (!this.quizOverlay) {
      const div = document.createElement('div');
      div.id = 'baldi-quiz';
      div.style.cssText = 'position:absolute;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.72);padding:16px;';
      div.innerHTML = `
        <div style="background:#1e2538;border:2px solid #2ecc71;border-radius:14px;padding:20px;max-width:340px;width:100%;text-align:center;color:#fff;">
          <h2 style="color:#2ecc71;margin-bottom:8px;">巴迪老师提问！</h2>
          <p id="baldi-progress" style="font-size:13px;color:#b5c0d8;margin-bottom:12px;">第 1 / 3 题</p>
          <div id="baldi-question" style="font-size:28px;font-weight:900;margin-bottom:14px;color:#ffe74a;">1 + 1 = ?</div>
          <input id="baldi-answer" type="number" inputmode="numeric" style="width:100%;padding:10px;border-radius:8px;border:1px solid #555;background:#0e1320;color:#fff;font-size:20px;text-align:center;outline:none;margin-bottom:12px;" placeholder="输入答案">
          <button id="baldi-submit" type="button" style="padding:10px 28px;border-radius:10px;border:none;background:#2ecc71;color:#08140c;font-size:16px;font-weight:800;cursor:pointer;">提交答案</button>
          <p style="font-size:11px;color:#ff8b95;margin-top:10px;">答错即红温，巴迪老师会直接追杀你！</p>
        </div>
      `;
      document.body.appendChild(div);
      this.quizOverlay = div;

      const submit = () => {
        const inp = div.querySelector('#baldi-answer');
        const val = inp.value.trim();
        if (val === '') return;
        this.submitBaldiAnswer(Number(val));
      };
      div.querySelector('#baldi-submit').addEventListener('click', submit);
      div.querySelector('#baldi-answer').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
      });
    }

    this.quizOverlay.style.display = 'flex';
    this.renderBaldiQuestion();
    if (document.pointerLockElement) document.exitPointerLock();
    setTimeout(() => {
      const inp = this.quizOverlay.querySelector('#baldi-answer');
      if (inp) { inp.value = ''; inp.focus(); }
    }, 60);
  }

  renderBaldiQuestion() {
    if (!this.quizOverlay) return;
    const q = this.baldiQuizProblems[this.baldiQuizStep];
    if (!q) return;
    this.quizOverlay.querySelector('#baldi-progress').textContent = `第 ${this.baldiQuizStep + 1} / 3 题`;
    this.quizOverlay.querySelector('#baldi-question').textContent = q.text;
    const inp = this.quizOverlay.querySelector('#baldi-answer');
    if (inp) inp.value = '';
  }

  submitBaldiAnswer(val) {
    const q = this.baldiQuizProblems[this.baldiQuizStep];
    if (!q) return;
    if (val === q.ans) {
      this.baldiQuizStep++;
      if (this.baldiQuizStep >= 3) {
        this.closeBaldiQuiz();
        this.baldiCooldown = 14.0;
        this.toast('✅ 3题全对！巴迪老师暂时放过你了');
      } else {
        this.renderBaldiQuestion();
        if (this.quizOverlay) {
          const inp = this.quizOverlay.querySelector('#baldi-answer');
          if (inp) inp.focus();
        }
      }
    } else {
      this.closeBaldiQuiz();
      this.baldiAngry = true;
      this.baldiChasing = false;
      this.baldiPatrolPath = [];
      this.toast('❌ 答错了！巴迪老师红温加入追杀！');
      $('shout-box').textContent = '答错了！接受惩罚吧！';
      $('shout-box').classList.add('show');
      setTimeout(() => $('shout-box').classList.remove('show'), 1600);
    }
  }

  closeBaldiQuiz() {
    this.baldiQuizActive = false;
    if (this.quizOverlay) this.quizOverlay.style.display = 'none';
  }

  clearEntities() {
    this.closeBaldiQuiz();
    if (this.baldi) {
      this.scene.remove(this.baldi.group);
      this.baldi = null;
    }
    this.baldiAngry = false;
    this.baldiChasing = false;
    this.baldiChaseTimer = 0;
    this.baldiCooldown = 0;
    this.baldiPatrolPath = [];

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
    this.timeLeft = this.specialMode === 'pro' ? 80 : 90;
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

    this.spawnBaldi();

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

    this.toast('校园已生成！');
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
    const THREE = window.THREE;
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
    this.projectiles.push({ mesh, type, vx: fx * 26, vz: fz * 26, life: 0.55 });
  }

  hideChaserFor5s() {
    if (this.aiChaser) this.aiChaser.group.visible = false;
    if (this.humanYCY) this.humanYCY.group.visible = false;
    this.chaserRespawnTimer = 5.0;
    this.toast('🔫 真理(枪)命中！杨承谕消失5秒');
  }

  doAttack() {
    if (!this.isPlaying || this.attackCooldown > 0 || this.baldiQuizActive) return;
    this.attackCooldown = 0.45;

    if (!this.isYCY && !this.chaseStarted) {
      const target = this.humanYCY || this.aiChaser;
      if (!target) return;
      const d = Math.hypot(this.player.group.position.x - target.group.position.x, this.player.group.position.z - target.group.position.z);
      if (d < 3.2) {
        this.chaseStarted = true;
        this.timeLeft = this.specialMode === 'pro' ? 80 : 90;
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
            if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'caught', targetId: id });
          }
        }
      }
    }
  }

  tryPickup() {
    if (!this.isPlaying || this.isYCY || this.baldiQuizActive) return;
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
    if (!this.isPlaying || this.isYCY || this.baldiQuizActive) return;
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
    if (!t) return;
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
      if (this.baldiQuizActive) return;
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
      if (this.isPlaying && !this.baldiQuizActive && !isMobile && !this.pointerLocked) $('game').requestPointerLock();
    });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === $('game');
    });
    addEventListener('mousemove', (e) => {
      if (this.pointerLocked && this.isPlaying && !this.baldiQuizActive) {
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
      if (!this.isPlaying || this.baldiQuizActive) return;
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
      if (!this.isPlaying || this.baldiQuizActive) return;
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

    const bindBtn = (id, fn) => {
      const btn = $(id);
      if (!btn) return;
      btn.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); fn(); }, { passive: false });
      btn.addEventListener('click', (e) => { e.preventDefault(); fn(); });
    };
    bindBtn('btn-attack', () => this.doAttack());
    bindBtn('btn-pick', () => this.tryPickup());
    bindBtn('btn-use', () => this.useItem());

    const mBtn = $('btn-mirror');
    if (mBtn) {
      mBtn.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); this.isMirror = true; }, { passive: false });
      mBtn.addEventListener('touchend', (e) => { e.preventDefault(); this.isMirror = false; }, { passive: false });
      mBtn.addEventListener('touchcancel', () => { this.isMirror = false; });
    }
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
      this.timeoutCooldown = 0.25;
      this.network.checkTimeout();
    }

    const nowT = performance.now() * 0.001;
    this.worldItems.forEach((it) => it.update(nowT));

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

    if (!this.isYCY && this.chaseStarted && !this.baldiQuizActive) {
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
    if (this.baldiQuizActive) spd = 0;

    let ix = (this.keys.d - this.keys.a) + this.moveInput.x;
    let iy = (this.keys.w - this.keys.s) + this.moveInput.y;
    const len = Math.hypot(ix, iy);
    if (len > 0.01 && !this.baldiQuizActive) {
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
      this.netCooldown = 0.1;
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
        }
      } else if (this.chaseStarted) {
        const ds = Math.hypot(this.player.group.position.x - this.seatPos.x, this.player.group.position.z - this.seatPos.z);
        $('target-tip').textContent = `🏃 距教室座位 ${ds.toFixed(1)}m | ⏱ ${Math.max(0, this.timeLeft).toFixed(1)}s`;
        if (ds < 2.2 && !this.baldiQuizActive) {
          this.win(`你在上课铃响前回到了教室座位！剩余时间 ${this.timeLeft.toFixed(1)}s`);
          return;
        }
      }

      const chaserTarget = this.humanYCY || this.aiChaser;
      if (this.chaseStarted && chaserTarget && chaserTarget.group.visible && this.buffStun <= 0 && this.chaserRespawnTimer <= 0 && !this.baldiQuizActive) {
        const dx = this.player.group.position.x - chaserTarget.group.position.x;
        const dz = this.player.group.position.z - chaserTarget.group.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 1.15) {
          this.die(this.humanYCY ? '被本尊杨承谕抓住了，直接大亖！' : '杨承谕抓到了你，直接大亖！');
          return;
        }

        if (!this.humanYCY && this.aiChaser) {
          const aiSpd = (this.specialMode === 'pro' ? 5.7 : 4.9) * (this.buffSlow > 0 ? 0.45 : 1.0);
          const clearDirect = this.pathfinder && this.pathfinder.lineClear(
            this.aiChaser.group.position.x, this.aiChaser.group.position.z,
            this.player.group.position.x, this.player.group.position.z
          );
          if (clearDirect) {
            this.aiChaser.path = [];
            if (dist > 0.1) {
              this.moveWithCollision(this.aiChaser.group.position, (dx / dist) * aiSpd * dt, (dz / dist) * aiSpd * dt);
              this.aiChaser.group.rotation.y = Math.atan2(dx, dz);
            }
          } else {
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
      }

      const tAnim = this.humanYCY || this.aiChaser;
      if (tAnim) {
        tAnim.updateAnim(dt, this.chaseStarted, this.chaseStarted, this.buffStun > 0, this.buffSlow > 0);
      }
    } else {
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

    // ========== 巴迪老师更新 ==========
    if (this.baldi && !this.isYCY) {
      const bPos = this.baldi.group.position;
      const pPos = this.player.group.position;
      const dxP = pPos.x - bPos.x;
      const dzP = pPos.z - bPos.z;
      const distP = Math.hypot(dxP, dzP);
      const canSee = this.pathfinder && this.pathfinder.lineClear(bPos.x, bPos.z, pPos.x, pPos.z);

      if (!this.baldiQuizActive) {
        if (this.baldiCooldown > 0) this.baldiCooldown -= dt;

        // 1. 看见玩家：开始5秒追踪
        if (!this.baldiAngry && !this.baldiChasing && this.baldiCooldown <= 0 && distP < 16 && canSee && this.isPlaying) {
          this.baldiChasing = true;
          this.baldiChaseTimer = 5.0;
          this.baldiPatrolPath = [];
          this.baldiStepTimer = 0;
          this.toast('⚠️ 巴迪老师发现你了！快跑（5秒未追上会放弃）');
        }

        // 2. 5秒内追上则出题，没追上取消追踪
        if (this.baldiChasing) {
          this.baldiChaseTimer -= dt;
          if (distP < 2.2 && canSee && this.isPlaying) {
            this.baldiChasing = false;
            this.baldiChaseTimer = 0;
            this.showBaldiQuiz();
          } else if (this.baldiChaseTimer <= 0) {
            this.baldiChasing = false;
            this.baldiCooldown = 2.5;
            this.baldiPatrolPath = [];
            this.toast('巴迪老师没追上，返回巡逻了');
          }
        }

        // 3. 答错红温抓到大亖
        if (this.baldiAngry && distP < 1.25 && this.isPlaying) {
          this.die('被巴迪老师抓住了，直接大亖！');
          return;
        }

        // 4. 敲尺步进
        this.baldiStepTimer -= dt;
        let stepInterval = 0.62, stepDist = 1.15;
        if (this.baldiAngry) { stepInterval = 0.34; stepDist = 2.15; }
        else if (this.baldiChasing) { stepInterval = 0.42; stepDist = 1.55; }

        if (this.baldiStepTimer <= 0) {
          let targetX = bPos.x, targetZ = bPos.z;
          let hasTarget = false;

          if (this.baldiAngry || this.baldiChasing) {
            targetX = pPos.x;
            targetZ = pPos.z;
            hasTarget = true;
          } else {
            if (!this.baldiPatrolPath || this.baldiPatrolPath.length === 0) {
              const cs = this.cellSize;
              for (let tries = 0; tries < 40; tries++) {
                const rx = (4 + Math.floor(Math.random() * (this.cols - 8))) * cs + cs / 2;
                const rz = (4 + Math.floor(Math.random() * (this.rows - 8))) * cs + cs / 2;
                const gx = Math.floor(rx / cs), gz = Math.floor(rz / cs);
                if (this.grid[gz] && this.grid[gz][gx] === 0) {
                  const path = this.pathfinder.findPath(bPos.x, bPos.z, rx, rz);
                  if (path && path.length > 1) {
                    this.baldiPatrolPath = path;
                    break;
                  }
                }
              }
            }
            if (this.baldiPatrolPath && this.baldiPatrolPath.length > 0) {
              targetX = this.baldiPatrolPath[0].x;
              targetZ = this.baldiPatrolPath[0].z;
              hasTarget = true;
            }
          }

          if (hasTarget) {
            let mx = targetX - bPos.x;
            let mz = targetZ - bPos.z;
            const md = Math.hypot(mx, mz);
            if (md > 0.05) {
              mx /= md; mz /= md;
              const moveLen = Math.min(stepDist, md);
              const nx = bPos.x + mx * moveLen;
              const nz = bPos.z + mz * moveLen;
              if (this.canStand(nx, bPos.z)) bPos.x = nx;
              if (this.canStand(bPos.x, nz)) bPos.z = nz;
            }
            if (!this.baldiChasing && !this.baldiAngry && this.baldiPatrolPath && this.baldiPatrolPath.length > 0) {
              const p0 = this.baldiPatrolPath[0];
              if (Math.hypot(p0.x - bPos.x, p0.z - bPos.z) < 0.7) {
                this.baldiPatrolPath.shift();
              }
            }
          }

          this.baldiAnimPlaying = true;
          this.baldiFrameIdx = 1;
          this.applyBaldiFrame(1);
          this.baldiStepTimer = stepInterval;
        }

        if (this.baldiAnimPlaying) {
          this.baldiFrameTimer -= dt;
          if (this.baldiFrameTimer <= 0) {
            this.baldiFrameTimer = 0.09;
            this.baldiFrameIdx++;
            if (this.baldiFrameIdx >= 6) {
              this.baldiAnimPlaying = false;
              this.applyBaldiFrame(0);
            } else {
              this.applyBaldiFrame(this.baldiFrameIdx);
            }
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
    this.closeBaldiQuiz();
    this.isPlaying = false;
    if (this.gameMode === 'mp') this.network.disconnect();
    if (document.pointerLockElement) document.exitPointerLock();
    $('death-reason').textContent = reason;
    $('death-card').classList.remove('hidden');
  }

  win(reason) {
    this.closeBaldiQuiz();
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

let gameInstance = null;

window.__startThreeGame = function (name, mode, forceYCY, special) {
  try {
    if (!window.THREE || !window.THREE.Scene) {
      alert('three.js 尚未加载完成，请稍候或刷新页面');
      return;
    }
    if (!gameInstance) gameInstance = new Game();
    gameInstance.userName = name || '学生';
    gameInstance.gameMode = mode || 'sp';
    gameInstance.specialMode = special || 'normal';
    gameInstance.startGame(!!forceYCY, mode || 'sp');
  } catch (err) {
    const el = $('error-log');
    if (el) {
      el.classList.remove('hidden');
      el.textContent = '⚠️ 启动 3D 场景失败: ' + err.message;
    }
    alert('启动 3D 场景失败: ' + err.message);
  }
};