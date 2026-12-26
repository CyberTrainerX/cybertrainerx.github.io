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
    this.scene.background = new THREE.Color(0xcfe4f7);
    this.scene.fog = new THREE.Fog(0xcfe4f7, 55, 130);

    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 150);
    this.renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.setSize(innerWidth, innerHeight);

    this.scene.add(new THREE.AmbientLight(0xffffff, 1.05));
    const dir = new THREE.DirectionalLight(0xfff8e7, 0.85);
    dir.position.set(20, 45, 25);
    this.scene.add(dir);

    this.network = new NetworkManager();
    this.clock = new THREE.Clock();

    this.cols = 60;
    this.rows = 44;
    this.cellSize = 2.0;
    this.wallH = 4.0;

    this.grid = [];
    this.wallInst = null;
    this.deskInst = null;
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

    this.bindInput();
    this.animate();
  }

  makeFloorTexture(THREE, cols, rows) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#dfe3df';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#ecefec';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillRect(128, 128, 128, 128);
    ctx.strokeStyle = '#b8c0b8';
    ctx.lineWidth = 3;
    ctx.strokeRect(0, 0, 128, 128);
    ctx.strokeRect(128, 0, 128, 128);
    ctx.strokeRect(0, 128, 128, 128);
    ctx.strokeRect(128, 128, 128, 128);
    ctx.strokeRect(0, 0, 256, 256);
    for (let i = 0; i < 160; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(120,130,120,0.12)' : 'rgba(255,255,255,0.35)';
      ctx.fillRect((i * 53) % 256, (i * 97) % 256, 2, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(cols, rows);
    return tex;
  }

  makeBlackboardTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1e5c3a';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#8b5a2b';
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 498, 242);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.font = 'bold 44px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillText('好好学习  天天向上', 56, 95);
    ctx.font = 'bold 30px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.fillStyle = 'rgba(255,230,120,0.92)';
    ctx.fillText('今日值日：杨承谕', 120, 165);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '22px sans-serif';
    ctx.fillText('距下课还有 50 分钟', 155, 215);
    return new THREE.CanvasTexture(c);
  }

  makeWindowTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 192;
    const ctx = c.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 192);
    grad.addColorStop(0, '#6ec6ff');
    grad.addColorStop(0.7, '#bfe6ff');
    grad.addColorStop(1, '#e8f6ff');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 192);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(38, 60, 18, 0, Math.PI * 2); ctx.arc(60, 55, 22, 0, Math.PI * 2); ctx.arc(82, 62, 16, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#f2f4f7';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 118, 182);
    ctx.beginPath();
    ctx.moveTo(64, 5); ctx.lineTo(64, 187);
    ctx.moveTo(5, 96); ctx.lineTo(123, 96);
    ctx.stroke();
    return new THREE.CanvasTexture(c);
  }

  makeBulletinTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#2c6e49';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#fffbe6';
    ctx.fillRect(14, 18, 90, 92);
    ctx.fillRect(120, 18, 54, 92);
    ctx.fillRect(186, 18, 56, 92);
    ctx.fillStyle = '#d62828';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('光荣榜', 80, 18);
    ctx.fillStyle = '#333';
    ctx.font = '14px sans-serif';
    ctx.fillText('流动红旗', 24, 45);
    ctx.fillText('成绩单', 128, 45);
    ctx.fillText('通知', 198, 45);
    return new THREE.CanvasTexture(c);
  }

  // ============ 非网格学校生成：走廊骨架 + 附着式教室/办公室 ============
  generateCampus(seed) {
    const THREE = window.THREE;
    const rng = mulberry32(seed);
    const cols = this.cols, rows = this.rows, cs = this.cellSize, wallH = this.wallH;

    if (this.wallInst) { this.scene.remove(this.wallInst); this.wallInst.geometry.dispose(); this.wallInst.material.dispose(); this.wallInst = null; }
    if (this.deskInst) { this.scene.remove(this.deskInst); this.deskInst.geometry.dispose(); this.deskInst.material.dispose(); this.deskInst = null; }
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

    // 3=未开发实心, 0=可行走, 1=墙, 2=课桌/障碍
    this.grid = Array.from({ length: rows }, () => Array(cols).fill(3));

    const corridorSet = new Set();
    const corridorCells = [];
    const inBounds = (x, z) => x >= 2 && x < cols - 2 && z >= 2 && z < rows - 2;

    const carveCell = (x, z) => {
      if (!inBounds(x, z)) return;
      if (this.grid[z][x] === 3 || this.grid[z][x] === 1) {
        this.grid[z][x] = 0;
        const key = `${x},${z}`;
        if (!corridorSet.has(key)) {
          corridorSet.add(key);
          corridorCells.push({ x, z });
        }
      }
    };

    const carveLine = (x1, z1, x2, z2, width = 3) => {
      const half = Math.floor(width / 2);
      if (z1 === z2) {
        const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
        for (let x = minX; x <= maxX; x++) {
          for (let dz = -half; dz <= half; dz++) carveCell(x, z1 + dz);
        }
      } else if (x1 === x2) {
        const minZ = Math.min(z1, z2), maxZ = Math.max(z1, z2);
        for (let z = minZ; z <= maxZ; z++) {
          for (let dx = -half; dx <= half; dx++) carveCell(x1 + dx, z);
        }
      }
    };

    const clampZ = (z) => Math.max(6, Math.min(rows - 7, z));
    const clampX = (x) => Math.max(6, Math.min(cols - 7, x));

    // 1. 折线主走廊（带转弯）
    let z0 = clampZ(Math.floor(rows * (0.35 + rng() * 0.25)));
    const x1 = Math.floor(cols * (0.24 + rng() * 0.14));
    const x2 = Math.floor(cols * (0.56 + rng() * 0.14));
    const z1 = clampZ(z0 + (rng() < 0.5 ? -1 : 1) * (4 + Math.floor(rng() * 4)));
    const z2 = clampZ(z1 + (rng() < 0.5 ? -1 : 1) * (4 + Math.floor(rng() * 4)));

    const mainPts = [
      [4, z0],
      [x1, z0],
      [x1, z1],
      [x2, z1],
      [x2, z2],
      [cols - 5, z2]
    ];
    for (let i = 0; i < mainPts.length - 1; i++) {
      carveLine(mainPts[i][0], mainPts[i][1], mainPts[i + 1][0], mainPts[i + 1][1], 3);
    }

    // 2. T形分支 + L形拐角支路
    for (let i = 0; i < mainPts.length - 1; i++) {
      const [ax, az] = mainPts[i];
      const [bx, bz] = mainPts[i + 1];
      if (az === bz) {
        const segLen = Math.abs(bx - ax);
        const cnt = Math.max(1, Math.round(segLen / 12));
        for (let c = 0; c < cnt; c++) {
          const t = (c + 0.5 + (rng() - 0.5) * 0.4) / cnt;
          const cx = Math.round(ax + (bx - ax) * t);
          const dirZ = rng() < 0.5 ? -1 : 1;
          const lenZ = 8 + Math.floor(rng() * 10);
          const ez = clampZ(az + dirZ * lenZ);
          carveLine(cx, az, cx, ez, 3);
          if (rng() < 0.7) {
            const dirX = rng() < 0.5 ? -1 : 1;
            const lenX = 6 + Math.floor(rng() * 9);
            const ex = clampX(cx + dirX * lenX);
            carveLine(cx, ez, ex, ez, 3);
            if (rng() < 0.45) {
              const dirZ2 = rng() < 0.5 ? -1 : 1;
              const ez2 = clampZ(ez + dirZ2 * (5 + Math.floor(rng() * 5)));
              carveLine(ex, ez, ex, ez2, 3);
            }
          }
        }
      } else {
        const segLen = Math.abs(bz - az);
        const cnt = Math.max(1, Math.round(segLen / 10));
        for (let c = 0; c < cnt; c++) {
          const t = (c + 0.5 + (rng() - 0.5) * 0.4) / cnt;
          const cz = Math.round(az + (bz - az) * t);
          const dirX = rng() < 0.5 ? -1 : 1;
          const lenX = 8 + Math.floor(rng() * 10);
          const ex = clampX(ax + dirX * lenX);
          carveLine(ax, cz, ex, cz, 3);
          if (rng() < 0.6) {
            const dirZ = rng() < 0.5 ? -1 : 1;
            const ez = clampZ(cz + dirZ * (5 + Math.floor(rng() * 7)));
            carveLine(ex, cz, ex, ez, 3);
          }
        }
      }
    }

    // 3. 额外错位副走廊
    if (rng() < 0.85) {
      const az = clampZ(Math.floor(rows * (rng() < 0.5 ? 0.72 : 0.2)));
      const ax1 = clampX(Math.floor(cols * (0.15 + rng() * 0.15)));
      const ax2 = clampX(Math.floor(cols * (0.65 + rng() * 0.2)));
      carveLine(ax1, az, ax2, az, 3);
      const connX = Math.round((ax1 + ax2) / 2);
      const targetZ = connX < x1 ? z0 : (connX < x2 ? z1 : z2);
      carveLine(connX, az, connX, targetZ, 3);
    }

    // 4. 沿走廊两侧附着教室/办公室
    const roomUsed = Array.from({ length: rows }, () => Array(cols).fill(false));
    const rooms = [];

    const tryPlaceRoom = (cx, cz, dir) => {
      const iw = 4 + Math.floor(rng() * 3);
      const id = 4 + Math.floor(rng() * 3);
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

      let doorX, doorZ;
      if (doorSide === 'S') {
        doorX = Math.floor((rx1 + rx2) / 2);
        doorZ = rz2;
        if (this.grid[doorZ + 1]?.[doorX] !== 0) return false;
      } else if (doorSide === 'N') {
        doorX = Math.floor((rx1 + rx2) / 2);
        doorZ = rz1;
        if (this.grid[doorZ - 1]?.[doorX] !== 0) return false;
      } else if (doorSide === 'E') {
        doorX = rx2;
        doorZ = Math.floor((rz1 + rz2) / 2);
        if (this.grid[doorZ]?.[doorX + 1] !== 0) return false;
      } else {
        doorX = rx1;
        doorZ = Math.floor((rz1 + rz2) / 2);
        if (this.grid[doorZ]?.[doorX - 1] !== 0) return false;
      }

      const isOffice = rng() < 0.22;
      const roomType = isOffice ? 'office' : 'classroom';
      rooms.push({ rx1, rz1, rx2, rz2, type: roomType, doorX, doorZ, doorSide });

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

      this.grid[doorZ][doorX] = 0;
      if (doorSide === 'S' || doorSide === 'N') {
        if (doorX + 1 < rx2) this.grid[doorZ][doorX + 1] = 0;
      } else {
        if (doorZ + 1 < rz2) this.grid[doorZ + 1][doorX] = 0;
      }

      const ix1 = rx1 + 1, ix2 = rx2 - 1, iz1 = rz1 + 1, iz2 = rz2 - 1;
      const midIx = Math.floor((ix1 + ix2) / 2);
      const midIz = Math.floor((iz1 + iz2) / 2);
      for (let z = iz1; z <= iz2; z++) {
        for (let x = ix1; x <= ix2; x++) {
          const nearDoor = (Math.abs(x - doorX) <= 1 && Math.abs(z - doorZ) <= 2);
          let nearBoard = false;
          if (doorSide === 'S') nearBoard = (z <= iz1 + 1 && Math.abs(x - midIx) <= 2);
          if (doorSide === 'N') nearBoard = (z >= iz2 - 1 && Math.abs(x - midIx) <= 2);
          if (doorSide === 'E') nearBoard = (x <= ix1 + 1 && Math.abs(z - midIz) <= 2);
          if (doorSide === 'W') nearBoard = (x >= ix2 - 1 && Math.abs(z - midIz) <= 2);
          if (nearDoor || nearBoard) continue;
          if (doorSide === 'S' || doorSide === 'N') {
            if (Math.abs(x - doorX) <= 1) continue;
          } else {
            if (Math.abs(z - doorZ) <= 1) continue;
          }
          if (isOffice) {
            if ((x - ix1) % 3 === 1 && (z - iz1) % 3 === 1) this.grid[z][x] = 2;
          } else {
            if ((x - ix1) % 2 === 0 && (z - iz1) % 2 === 0) this.grid[z][x] = 2;
          }
        }
      }
      return true;
    };

    const shuffledCorridor = corridorCells.slice().sort(() => rng() - 0.5);
    for (const c of shuffledCorridor) {
      if (rng() < 0.18) continue;
      const dirs = [0, 1, 2, 3].sort(() => rng() - 0.5);
      for (const dir of dirs) {
        if (tryPlaceRoom(c.x, c.z, dir)) break;
      }
    }

    // 5. 与0/2相邻的未开发3封成墙1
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

    // 6. 3D 校园场景对象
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
        new THREE.MeshLambertMaterial({ color: 0xf7f9fc, side: THREE.DoubleSide })
      );
      ceil.rotation.x = Math.PI / 2;
      ceil.position.set(cols * cs / 2, wallH, rows * cs / 2);
      this.scene.add(ceil);
      this.ceilingMesh = ceil;
    }

    const wallCells = [];
    const deskCells = [];
    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < cols; x++) {
        if (this.grid[z][x] === 1) wallCells.push([x, z]);
        else if (this.grid[z][x] === 2) deskCells.push([x, z]);
      }
    }

    const dummy = new THREE.Object3D();

    if (wallCells.length > 0) {
      const wallGeo = new THREE.BoxGeometry(cs, wallH, cs);
      const wallMat = new THREE.MeshLambertMaterial({ color: 0xf2f1ec });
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

      const dadoGeo = new THREE.BoxGeometry(cs + 0.04, 1.15, cs + 0.04);
      const dadoMat = new THREE.MeshLambertMaterial({ color: 0x7fbf9a });
      const dadoInst = new THREE.InstancedMesh(dadoGeo, dadoMat, wallCells.length);
      for (let i = 0; i < wallCells.length; i++) {
        const [x, z] = wallCells[i];
        dummy.position.set(x * cs + cs / 2, 0.575, z * cs + cs / 2);
        dummy.updateMatrix();
        dadoInst.setMatrixAt(i, dummy.matrix);
      }
      dadoInst.instanceMatrix.needsUpdate = true;
      this.decorGroup.add(dadoInst);
    }

    if (deskCells.length > 0) {
      const deskGeo = new THREE.BoxGeometry(cs * 0.7, 0.9, cs * 0.55);
      const deskMat = new THREE.MeshLambertMaterial({ color: 0xc28e56 });
      const inst = new THREE.InstancedMesh(deskGeo, deskMat, deskCells.length);
      for (let i = 0; i < deskCells.length; i++) {
        const [x, z] = deskCells[i];
        dummy.position.set(x * cs + cs / 2, 0.5, z * cs + cs / 2);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }
      inst.instanceMatrix.needsUpdate = true;
      this.scene.add(inst);
      this.deskInst = inst;
    }

    // 教室黑板、讲台、窗户
    const blackboardTex = this.makeBlackboardTexture(THREE);
    const blackboardMat = new THREE.MeshBasicMaterial({ map: blackboardTex });
    const podiumMat = new THREE.MeshLambertMaterial({ color: 0x9c6b3c });
    const windowTex = this.makeWindowTexture(THREE);
    const windowMat = new THREE.MeshBasicMaterial({ map: windowTex });

    for (const rm of rooms) {
      if (rm.type !== 'classroom') continue;
      const cx = (rm.rx1 + rm.rx2 + 1) * 0.5 * cs;
      const cz = (rm.rz1 + rm.rz2 + 1) * 0.5 * cs;

      const board = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.9), blackboardMat);
      const podium = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 0.9), podiumMat);

      if (rm.doorSide === 'S') {
        board.position.set(cx, 2.1, (rm.rz1 + 1) * cs - 0.06);
        board.rotation.y = 0;
        podium.position.set(cx, 0.45, (rm.rz1 + 2.0) * cs);
      } else if (rm.doorSide === 'N') {
        board.position.set(cx, 2.1, rm.rz2 * cs + 0.06);
        board.rotation.y = Math.PI;
        podium.position.set(cx, 0.45, (rm.rz2 - 1.0) * cs);
      } else if (rm.doorSide === 'E') {
        board.position.set((rm.rx1 + 1) * cs - 0.06, 2.1, cz);
        board.rotation.y = Math.PI / 2;
        podium.position.set((rm.rx1 + 2.0) * cs, 0.45, cz);
      } else {
        board.position.set(rm.rx2 * cs + 0.06, 2.1, cz);
        board.rotation.y = -Math.PI / 2;
        podium.position.set((rm.rx2 - 1.0) * cs, 0.45, cz);
      }
      this.decorGroup.add(board, podium);

      if (rm.doorSide === 'S' || rm.doorSide === 'N') {
        for (let z = rm.rz1 + 2; z <= rm.rz2 - 2; z += 3) {
          const winL = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.6), windowMat);
          winL.position.set((rm.rx1 + 1) * cs - 0.06, 2.0, z * cs);
          winL.rotation.y = Math.PI / 2;
          this.decorGroup.add(winL);

          const winR = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.6), windowMat);
          winR.position.set(rm.rx2 * cs + 0.06, 2.0, z * cs);
          winR.rotation.y = -Math.PI / 2;
          this.decorGroup.add(winR);
        }
      } else {
        for (let x = rm.rx1 + 2; x <= rm.rx2 - 2; x += 3) {
          const winN = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.6), windowMat);
          winN.position.set(x * cs, 2.0, (rm.rz1 + 1) * cs - 0.06);
          winN.rotation.y = 0;
          this.decorGroup.add(winN);

          const winS = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.6), windowMat);
          winS.position.set(x * cs, 2.0, rm.rz2 * cs + 0.06);
          winS.rotation.y = Math.PI;
          this.decorGroup.add(winS);
        }
      }
    }

    // 走廊日光灯管
    const tubePos = [];
    for (let i = 0; i < corridorCells.length; i += 5) {
      const c = corridorCells[i];
      tubePos.push([c.x * cs + cs / 2, wallH - 0.08, c.z * cs + cs / 2]);
    }
    if (tubePos.length > 0) {
      const tubeGeo = new THREE.BoxGeometry(1.5, 0.08, 0.25);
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

    // 走廊宣传栏
    const bulletinMat = new THREE.MeshBasicMaterial({ map: this.makeBulletinTexture(THREE) });
    let bulletinCount = 0;
    for (let i = 10; i < corridorCells.length && bulletinCount < 6; i += 25) {
      const c = corridorCells[i];
      if (c.z > 1 && this.grid[c.z - 1][c.x] === 1) {
        const b = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), bulletinMat);
        b.position.set(c.x * cs + cs / 2, 1.9, c.z * cs - 0.06);
        b.rotation.y = 0;
        this.decorGroup.add(b);
        bulletinCount++;
      } else if (c.z < rows - 2 && this.grid[c.z + 1][c.x] === 1) {
        const b = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), bulletinMat);
        b.position.set(c.x * cs + cs / 2, 1.9, (c.z + 1) * cs + 0.06);
        b.rotation.y = Math.PI;
        this.decorGroup.add(b);
        bulletinCount++;
      }
    }

    this.pathfinder = new Pathfinder(this.grid, cs);

    // 出生点、座位、道具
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
            if (this.gameMode === 'mp') this.network.send({ type: 'event', action: 'caught', targetId: id });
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