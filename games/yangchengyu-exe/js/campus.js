import { mulberry32 } from './constants.js';
import { Pathfinder } from './pathfinding.js';

export { mulberry32 };

export class Campus {
  constructor(scene) {
    this.scene = scene;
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
    this.pathfinder = null;
    this.chaserSpawn = { x: 0, z: 0 };
    this.playerSpawn = { x: 0, z: 0 };
    this.seatPos = { x: 0, z: 0 };
    this.corridorCells = [];
    this.itemSpots = [];
  }

  makeFloorTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#d9e2dc'; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#eef3ef'; ctx.fillRect(0, 0, 128, 128); ctx.fillRect(128, 128, 128, 128);
    ctx.strokeStyle = '#b7c4bd'; ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, 128, 128); ctx.strokeRect(128, 0, 128, 128);
    ctx.strokeRect(0, 128, 128, 128); ctx.strokeRect(128, 128, 128, 128);
    ctx.strokeRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(this.cols, this.rows);
    return tex;
  }

  makeCarpetTexture(THREE, w, d) {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 64;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#2f5fa8'; ctx.fillRect(0, 0, 64, 64);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.strokeRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(w, d);
    return tex;
  }

  makeBlackboardTexture(THREE) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1c5c38'; ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#9c6b3c'; ctx.lineWidth = 14; ctx.strokeRect(7, 7, 498, 242);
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
    grad.addColorStop(0, '#66c2ff'); grad.addColorStop(0.75, '#c2e7ff'); grad.addColorStop(1, '#eef9ff');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, 128, 192);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(36, 62, 18, 0, Math.PI * 2); ctx.arc(60, 56, 22, 0, Math.PI * 2); ctx.arc(84, 64, 16, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#f5f7fa'; ctx.lineWidth = 10; ctx.strokeRect(5, 5, 118, 182);
    ctx.beginPath(); ctx.moveTo(64, 5); ctx.lineTo(64, 187); ctx.moveTo(5, 96); ctx.lineTo(123, 96); ctx.stroke();
    return new THREE.CanvasTexture(c);
  }

  makePosterTexture(THREE, title, sub, bg) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 160;
    const ctx = c.getContext('2d');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#1e2430'; ctx.fillRect(8, 8, 240, 144);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 32px "PingFang SC",sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(title, 128, 72);
    ctx.fillStyle = '#ffd24a'; ctx.font = 'bold 20px sans-serif'; ctx.fillText(sub, 128, 118);
    return new THREE.CanvasTexture(c);
  }

  generate(seed) {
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
    this.corridorCells = [];

    const inBounds = (x, z) => x >= 2 && x < cols - 2 && z >= 2 && z < rows - 2;
    const carveCell = (x, z) => {
      if (!inBounds(x, z)) return;
      this.grid[z][x] = 0;
      const key = `${x},${z}`;
      if (!corridorSet.has(key)) { corridorSet.add(key); this.corridorCells.push({ x, z }); }
    };
    const carveLine = (x1, z1, x2, z2, width = 3) => {
      const half = Math.floor(width / 2);
      if (z1 === z2) {
        for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++)
          for (let dz = -half; dz <= half; dz++) carveCell(x, z1 + dz);
      } else {
        for (let z = Math.min(z1, z2); z <= Math.max(z1, z2); z++)
          for (let dx = -half; dx <= half; dx++) carveCell(x1 + dx, z);
      }
    };

    // 规整校园走廊骨架：主走廊 + 垂直副走廊 + 连接环路
    const zMain = 22 + Math.floor((rng() - 0.5) * 4);
    const zTop = 10 + Math.floor(rng() * 2);
    const zBot = 36 + Math.floor(rng() * 2);
    const xCols = [14, 32, 50].map((v) => v + Math.floor((rng() - 0.5) * 2));

    carveLine(4, zMain, cols - 5, zMain, 3);
    for (const xc of xCols) {
      carveLine(xc, 4, xc, rows - 5, 3);
    }
    carveLine(xCols[0], zTop, xCols[2], zTop, 3);
    carveLine(xCols[0], zBot, xCols[2], zBot, 3);

    // 按区域规则附着教室/办公室，避免杂乱重叠
    const roomUsed = Array.from({ length: rows }, () => Array(cols).fill(false));
    const rooms = [];

    const tryAttach = (cx, cz, dir) => {
      const iw = 5;
      const id = 5;
      let rx1, rx2, rz1, rz2, doorSide;
      if (dir === 0) {
        rx1 = cx - 2; rx2 = rx1 + iw + 1;
        rz2 = cz - 2; rz1 = rz2 - (id + 1); doorSide = 'S';
      } else if (dir === 1) {
        rx1 = cx - 2; rx2 = rx1 + iw + 1;
        rz1 = cz + 2; rz2 = rz1 + (id + 1); doorSide = 'N';
      } else if (dir === 2) {
        rz1 = cz - 2; rz2 = rz1 + id + 1;
        rx2 = cx - 2; rx1 = rx2 - (iw + 1); doorSide = 'E';
      } else {
        rz1 = cz - 2; rz2 = rz1 + id + 1;
        rx1 = cx + 2; rx2 = rx1 + (iw + 1); doorSide = 'W';
      }
      if (rx1 < 2 || rx2 >= cols - 2 || rz1 < 2 || rz2 >= rows - 2) return false;
      for (let z = rz1 - 1; z <= rz2 + 1; z++) {
        for (let x = rx1 - 1; x <= rx2 + 1; x++) {
          if (x < 0 || x >= cols || z < 0 || z >= rows) continue;
          if (roomUsed[z][x]) return false;
          if (this.grid[z][x] === 0 && x >= rx1 && x <= rx2 && z >= rz1 && z <= rz2) return false;
        }
      }
      const isClass = rng() < 0.78;
      rooms.push({ rx1, rz1, rx2, rz2, type: isClass ? 'classroom' : 'office', doorSide });

      const carpetTex = this.makeCarpetTexture(THREE, rx2 - rx1, rz2 - rz1);
      const carpet = new THREE.Mesh(
        new THREE.PlaneGeometry((rx2 - rx1) * cs, (rz2 - rz1) * cs),
        new THREE.MeshLambertMaterial({ map: carpetTex, color: isClass ? 0xffffff : 0xf3e6b8 })
      );
      carpet.rotation.x = -Math.PI / 2;
      carpet.position.set(((rx1 + rx2) / 2 + 0.5) * cs, 0.02, ((rz1 + rz2) / 2 + 0.5) * cs);
      this.decorGroup.add(carpet);

      for (let z = rz1; z <= rz2; z++) {
        for (let x = rx1; x <= rx2; x++) {
          roomUsed[z][x] = true;
          this.grid[z][x] = (x === rx1 || x === rx2 || z === rz1 || z === rz2) ? 1 : 0;
        }
      }
      const mx = Math.floor((rx1 + rx2) / 2), mz = Math.floor((rz1 + rz2) / 2);
      if (doorSide === 'S') { this.grid[rz2][mx] = 0; this.grid[rz2][mx + 1] = 0; carveCell(mx, rz2 + 1); carveCell(mx + 1, rz2 + 1); }
      if (doorSide === 'N') { this.grid[rz1][mx] = 0; this.grid[rz1][mx + 1] = 0; carveCell(mx, rz1 - 1); carveCell(mx + 1, rz1 - 1); }
      if (doorSide === 'E') { this.grid[mz][rx2] = 0; this.grid[mz + 1][rx2] = 0; carveCell(rx2 + 1, mz); carveCell(rx2 + 1, mz + 1); }
      if (doorSide === 'W') { this.grid[mz][rx1] = 0; this.grid[mz + 1][rx1] = 0; carveCell(rx1 - 1, mz); carveCell(rx1 - 1, mz + 1); }

      if (isClass) {
        for (let z = rz1 + 2; z <= rz2 - 2; z += 2) {
          for (let x = rx1 + 2; x <= rx2 - 2; x += 2) {
            if (Math.abs(x - mx) <= 1) continue;
            this.grid[z][x] = 2;
          }
        }
      } else {
        for (let z = rz1 + 2; z <= rz2 - 2; z += 3) {
          for (let x = rx1 + 2; x <= rx2 - 2; x += 3) {
            if (Math.abs(x - mx) <= 1) continue;
            this.grid[z][x] = 2;
          }
        }
      }
      return true;
    };

    const shuffled = this.corridorCells.slice().sort(() => rng() - 0.5);
    for (const c of shuffled) {
      if (rng() < 0.35) continue;
      for (const dir of [0, 1, 2, 3]) {
        if (tryAttach(c.x, c.z, dir)) break;
      }
    }

    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < cols; x++) {
        if (this.grid[z][x] === 3) {
          let near = false;
          for (let dz = -1; dz <= 1 && !near; dz++)
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx, nz = z + dz;
              if (nx >= 0 && nx < cols && nz >= 0 && nz < rows && (this.grid[nz][nx] === 0 || this.grid[nz][nx] === 2)) near = true;
            }
          if (near) this.grid[z][x] = 1;
        }
      }
    }

    if (!this.floorMesh) {
      this.floorMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(cols * cs, rows * cs),
        new THREE.MeshLambertMaterial({ map: this.makeFloorTexture(THREE) })
      );
      this.floorMesh.rotation.x = -Math.PI / 2;
      this.floorMesh.position.set(cols * cs / 2, 0, rows * cs / 2);
      this.scene.add(this.floorMesh);
    }
    if (!this.ceilingMesh) {
      this.ceilingMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(cols * cs, rows * cs),
        new THREE.MeshLambertMaterial({ color: 0xf5f8fc, side: THREE.DoubleSide })
      );
      this.ceilingMesh.rotation.x = Math.PI / 2;
      this.ceilingMesh.position.set(cols * cs / 2, wallH, rows * cs / 2);
      this.scene.add(this.ceilingMesh);
    }

    const wallCells = [], deskCells = [], lockerCells = [];
    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < cols; x++) {
        const v = this.grid[z][x];
        if (v === 1) wallCells.push([x, z]);
        else if (v === 2) deskCells.push([x, z]);
        else if (v === 0 && corridorSet.has(`${x},${z}`)) {
          const hasN = z > 1 && this.grid[z - 1][x] === 1;
          const hasS = z < rows - 2 && this.grid[z + 1][x] === 1;
          if ((hasN || hasS) && rng() < 0.42) lockerCells.push([x, z, hasN ? 'N' : 'S']);
        }
      }
    }

    const dummy = new THREE.Object3D();
    if (wallCells.length > 0) {
      const wallInst = new THREE.InstancedMesh(new THREE.BoxGeometry(cs, wallH, cs), new THREE.MeshLambertMaterial({ color: 0xf2f5f8 }), wallCells.length);
      const dadoInst = new THREE.InstancedMesh(new THREE.BoxGeometry(cs + 0.04, 1.2, cs + 0.04), new THREE.MeshLambertMaterial({ color: 0x5da4c9 }), wallCells.length);
      wallCells.forEach(([x, z], i) => {
        dummy.position.set(x * cs + cs / 2, wallH / 2, z * cs + cs / 2);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        wallInst.setMatrixAt(i, dummy.matrix);
        dummy.position.set(x * cs + cs / 2, 0.6, z * cs + cs / 2);
        dummy.updateMatrix();
        dadoInst.setMatrixAt(i, dummy.matrix);
      });
      wallInst.instanceMatrix.needsUpdate = true;
      dadoInst.instanceMatrix.needsUpdate = true;
      this.scene.add(wallInst);
      this.decorGroup.add(dadoInst);
      this.wallInst = wallInst;
    }

    if (deskCells.length > 0) {
      const deskInst = new THREE.InstancedMesh(new THREE.BoxGeometry(cs * 0.72, 0.88, cs * 0.58), new THREE.MeshLambertMaterial({ color: 0xd09a62 }), deskCells.length);
      deskCells.forEach(([x, z], i) => {
        dummy.position.set(x * cs + cs / 2, 0.48, z * cs + cs / 2);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        deskInst.setMatrixAt(i, dummy.matrix);
      });
      deskInst.instanceMatrix.needsUpdate = true;
      this.scene.add(deskInst);
      this.deskInst = deskInst;
    }

    if (lockerCells.length > 0) {
      const lockerInst = new THREE.InstancedMesh(new THREE.BoxGeometry(cs * 0.45, 1.8, cs * 0.35), new THREE.MeshLambertMaterial({ color: 0x49aab8 }), lockerCells.length);
      lockerCells.forEach(([x, z, side], i) => {
        dummy.position.set(x * cs + cs / 2, 0.95, side === 'N' ? z * cs + 0.45 : z * cs + cs - 0.45);
        dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        lockerInst.setMatrixAt(i, dummy.matrix);
      });
      lockerInst.instanceMatrix.needsUpdate = true;
      this.scene.add(lockerInst);
      this.lockerInst = lockerInst;
    }

    const blackboardMat = new THREE.MeshBasicMaterial({ map: this.makeBlackboardTexture(THREE) });
    const podiumMat = new THREE.MeshLambertMaterial({ color: 0x9c6b3c });
    const windowMat = new THREE.MeshBasicMaterial({ map: this.makeWindowTexture(THREE) });

    for (const rm of rooms) {
      if (rm.type !== 'classroom') continue;
      const cx = (rm.rx1 + rm.rx2 + 1) * 0.5 * cs;
      const cz = (rm.rz1 + rm.rz2 + 1) * 0.5 * cs;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.9), blackboardMat);
      const podium = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 1.0), podiumMat);
      if (rm.doorSide === 'S') {
        board.position.set(cx, 2.05, (rm.rz1 + 1) * cs - 0.06);
        podium.position.set(cx, 0.45, (rm.rz1 + 2.0) * cs);
      } else if (rm.doorSide === 'N') {
        board.position.set(cx, 2.05, rm.rz2 * cs + 0.06); board.rotation.y = Math.PI;
        podium.position.set(cx, 0.45, (rm.rz2 - 1.0) * cs);
      } else if (rm.doorSide === 'E') {
        board.position.set((rm.rx1 + 1) * cs - 0.06, 2.05, cz); board.rotation.y = Math.PI / 2;
        podium.position.set((rm.rx1 + 2.0) * cs, 0.45, cz);
      } else {
        board.position.set(rm.rx2 * cs + 0.06, 2.05, cz); board.rotation.y = -Math.PI / 2;
        podium.position.set((rm.rx2 - 1.0) * cs, 0.45, cz);
      }
      this.decorGroup.add(board, podium);
    }

    const tubeGeo = new THREE.BoxGeometry(1.4, 0.08, 0.24);
    const tubeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const tubePos = [];
    for (let i = 0; i < this.corridorCells.length; i += 6) {
      const c = this.corridorCells[i];
      tubePos.push([c.x * cs + cs / 2, wallH - 0.08, c.z * cs + cs / 2]);
    }
    if (tubePos.length > 0) {
      const inst = new THREE.InstancedMesh(tubeGeo, tubeMat, tubePos.length);
      tubePos.forEach(([tx, ty, tz], i) => {
        dummy.position.set(tx, ty, tz); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      });
      inst.instanceMatrix.needsUpdate = true;
      this.decorGroup.add(inst);
    }

    const posterDefs = [
      ['光荣榜', '流动红旗评比', '#f5c542'],
      ['校园守则', '禁止走廊奔跑', '#f07b5a'],
      ['数学竞赛', '杨承谕同学加油', '#65c4e8']
    ];
    const posterMats = posterDefs.map(([t, s, c]) => new THREE.MeshBasicMaterial({ map: this.makePosterTexture(THREE, t, s, c) }));
    let pIdx = 0;
    for (let i = 12; i < this.corridorCells.length && pIdx < 8; i += 24) {
      const c = this.corridorCells[i];
      if (c.z > 1 && this.grid[c.z - 1][c.x] === 1) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.1), posterMats[pIdx % posterMats.length]);
        p.position.set(c.x * cs + cs / 2, 1.95, c.z * cs - 0.06);
        this.decorGroup.add(p); pIdx++;
      } else if (c.z < rows - 2 && this.grid[c.z + 1][c.x] === 1) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.1), posterMats[pIdx % posterMats.length]);
        p.position.set(c.x * cs + cs / 2, 1.95, (c.z + 1) * cs + 0.06); p.rotation.y = Math.PI;
        this.decorGroup.add(p); pIdx++;
      }
    }

    this.pathfinder = new Pathfinder(this.grid, cs);

    const pickCorridor = () => {
      const c = this.corridorCells[Math.floor(rng() * this.corridorCells.length)];
      return { x: c.x * cs + cs / 2, z: c.z * cs + cs / 2 };
    };

    this.chaserSpawn = pickCorridor();
    let best = this.chaserSpawn, bestD = -1;
    for (let i = 0; i < 30; i++) {
      const p = pickCorridor();
      const d = Math.hypot(p.x - this.chaserSpawn.x, p.z - this.chaserSpawn.z);
      if (d > bestD) { bestD = d; best = p; }
    }
    this.playerSpawn = best;

    const classRooms = rooms.filter((r) => r.type === 'classroom');
    if (classRooms.length > 0) {
      const rm = classRooms[Math.floor(rng() * classRooms.length)];
      const sx = Math.floor((rm.rx1 + rm.rx2) / 2);
      const sz = Math.floor((rm.rz1 + rm.rz2) / 2);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (this.grid[sz + dz] && this.grid[sz + dz][sx + dx] === 2) this.grid[sz + dz][sx + dx] = 0;
      }
      if (this.grid[sz][sx] !== 0) this.grid[sz][sx] = 0;
      this.seatPos = { x: sx * cs + cs / 2, z: sz * cs + cs / 2 };
    } else {
      this.seatPos = pickCorridor();
    }

    if (!this.goalMesh) {
      this.goalMesh = new THREE.Mesh(
        new THREE.RingGeometry(1.3, 2.0, 24),
        new THREE.MeshBasicMaterial({ color: 0x1fbf7a, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
      );
      this.goalMesh.rotation.x = -Math.PI / 2;
      this.scene.add(this.goalMesh);
    }
    this.goalMesh.position.set(this.seatPos.x, 0.08, this.seatPos.z);
    this.goalMesh.visible = false;

    this.itemSpots = [];
    for (let i = 0; i < 3; i++) this.itemSpots.push(pickCorridor());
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
}