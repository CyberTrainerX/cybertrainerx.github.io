// js/main.js
import * as THREE from 'three';
import { NetworkManager } from './network.js';
import { Pathfinder } from './pathfinding.js';
import { Entity } from './entity.js';

class Game {
    constructor() {
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x0a0a0f);
        this.scene.fog = new THREE.FogExp2(0x0a0a0f, 0.025); // 稍微加点雾，有走廊纵深感

        this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 150);
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setSize(innerWidth, innerHeight);
        this.renderer.shadowMap.enabled = true;
        document.body.appendChild(this.renderer.domElement);

        this.scene.add(new THREE.AmbientLight(0xffffff, 0.6));
        const dir = new THREE.DirectionalLight(0xffffff, 0.8);
        dir.position.set(20, 40, 20); 
        dir.castShadow = true;
        this.scene.add(dir);

        this.network = new NetworkManager();
        
        // 学校尺寸参数
        this.mapSize = 60; 
        this.cellSize = 1;
        this.grid = []; 
        this.walls = [];
        
        this.isPlaying = false; 
        this.timeLeft = 60;
        
        // 第一人称视角变量
        this.yaw = 0; this.pitch = 0;
        this.moveInput = { x: 0, y: 0 };
        this.keys = { w: 0, a: 0, s: 0, d: 0 };
        this.clock = new THREE.Clock();

        this.bindEvents();
        this.networkInit();
        this.animate();
    }

    // ★ 核心重写：生成真正的学校地图 ★
    generateMap() {
        this.walls.forEach(w => this.scene.remove(w));
        this.walls = [];
        this.grid = Array(this.mapSize).fill(0).map(() => Array(this.mapSize).fill(0));

        // 1. 生成四周外墙
        for (let i = 0; i < this.mapSize; i++) {
            this.grid[0][i] = 1; this.grid[this.mapSize-1][i] = 1;
            this.grid[i][0] = 1; this.grid[i][this.mapSize-1] = 1;
        }

        // 2. 定义走廊（每隔12格留出宽3格的十字走廊）
        const corridorWidth = 3;
        const blockSize = 12;
        const isCorridorX = (x) => (x % blockSize) < corridorWidth;
        const isCorridorZ = (z) => (z % blockSize) < corridorWidth;

        // 3. 在非走廊区域生成教室隔断墙
        for (let x = 2; x < this.mapSize - 2; x++) {
            for (let z = 2; z < this.mapSize - 2; z++) {
                if (isCorridorX(x) || isCorridorZ(z)) continue;

                // 教室的墙（用长条形的概率更大，显得规整）
                let wallChance = 0;
                if ((x % blockSize === corridorWidth) || (z % blockSize === corridorWidth)) wallChance = 0.6; // 教室边缘
                
                if (Math.random() < wallChance) {
                    this.grid[x][z] = 1; // 1 = 墙壁
                } else if (Math.random() < 0.15) {
                    this.grid[x][z] = 2; // 2 = 课桌
                }
            }
        }

        // 4. 将二维数组转为 3D 物体
        const wallGeo = new THREE.BoxGeometry(this.cellSize, 4, this.cellSize);
        const wallMat = new THREE.MeshStandardMaterial({ color: 0x444455 });
        const deskGeo = new THREE.BoxGeometry(this.cellSize * 0.8, 1.1, this.cellSize * 0.8);
        const deskMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b }); // 木质课桌

        for (let x = 0; x < this.mapSize; x++) {
            for (let z = 0; z < this.mapSize; z++) {
                if (this.grid[x][z] === 1 || this.grid[x][z] === 2) {
                    const isWall = this.grid[x][z] === 1;
                    const mesh = new THREE.Mesh(isWall ? wallGeo : deskGeo, isWall ? wallMat : deskMat);
                    // 坐标映射
                    mesh.position.set(x * this.cellSize + 0.5, isWall ? 2 : 0.55, z * this.cellSize + 0.5);
                    mesh.castShadow = true; mesh.receiveShadow = true;
                    this.scene.add(mesh);
                    this.walls.push(mesh);
                }
            }
        }

        // 5. BFS 连通性检测，确保出生点、终点、杨承谕不在死胡同
        this.pathfinder = new Pathfinder(this.grid, this.cellSize);
        
        const getReachablePositions = (startX, startZ) => {
            const queue = [{x: startX, z: startZ}];
            const visited = new Set();
            visited.add(`${startX},${startZ}`);
            const reachable = [];
            while(queue.length > 0) {
                const cur = queue.shift();
                reachable.push({x: cur.x, z: cur.z});
                const dirs = [[1,0],[-1,0],[0,1],[0,-1]];
                for(let d of dirs) {
                    const nx = cur.x + d[0], nz = cur.z + d[1];
                    if(nx >= 0 && nx < this.mapSize && nz >= 0 && nz < this.mapSize && 
                       this.grid[nx][nz] === 0 && !visited.has(`${nx},${nz}`)) {
                        visited.add(`${nx},${nz}`);
                        queue.push({x: nx, z: nz});
                    }
                }
            }
            return reachable;
        };

        // 随便找个空地作为基准点
        let baseX = 1, baseZ = 1;
        while(this.grid[baseX][baseZ] !== 0) { baseX++; baseZ++; }
        
        // 获取该基准点能连通的所有格子
        const reachable = getReachablePositions(baseX, baseZ);
        reachable.sort(() => Math.random() - 0.5); // 打乱

        // 从中挑三个相距较远的点
        this.startPos = { x: reachable[0].x * this.cellSize + 0.5, z: reachable[0].z * this.cellSize + 0.5 };
        this.endPos = { x: reachable[Math.floor(reachable.length/2)].x * this.cellSize + 0.5, z: reachable[Math.floor(reachable.length/2)].z * this.cellSize + 0.5 };
        this.chaserPos = { x: reachable[reachable.length-1].x * this.cellSize + 0.5, z: reachable[reachable.length-1].z * this.cellSize + 0.5 };

        // 6. 绘制终点座位（绿圈）
        if (this.goalMesh) this.scene.remove(this.goalMesh);
        this.goalMesh = new THREE.Mesh(
            new THREE.RingGeometry(1.2, 1.8, 32),
            new THREE.MeshBasicMaterial({ color: 0x4af0b0, side: THREE.DoubleSide, transparent: true, opacity: 0.8 })
        );
        this.goalMesh.rotation.x = -Math.PI / 2;
        this.goalMesh.position.set(this.endPos.x, 0.1, this.endPos.z);
        this.scene.add(this.goalMesh);

        // 7. 随机掉落道具（时间胶囊）
        if (this.itemMesh) this.scene.remove(this.itemMesh);
        const itemSpot = reachable[Math.floor(reachable.length * 0.75)];
        this.itemMesh = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.4),
            new THREE.MeshStandardMaterial({ color: 0xffe74a, emissive: 0xffe74a, emissiveIntensity: 0.8 })
        );
        this.itemMesh.position.set(itemSpot.x * this.cellSize + 0.5, 1, itemSpot.z * this.cellSize + 0.5);
        this.scene.add(this.itemMesh);
        this.itemPos = this.itemMesh.position;
    }

    start(name, isYCY, avatarUrl = "") {
        if (isYCY && this.network.hasYCY) {
            alert("当前房间已有杨承谕本人，你已自动转为逃生者！");
            isYCY = false; name = "冒牌" + name;
        }

        document.getElementById('menu').classList.add('hidden');
        document.getElementById('hud').classList.remove('hidden');
        if (innerWidth <= 1024 || /Mobi|Android|iPhone/i.test(navigator.userAgent)) {
            document.getElementById('mobile-ui').classList.remove('hidden');
        }
        
        this.isYCY = isYCY;
        document.getElementById('role').innerText = isYCY ? "杨承谕 (本尊)" : "逃生者";

        this.generateMap();
        
        this.player = new Entity(this.scene, isYCY, name, avatarUrl);
        this.player.setPos(isYCY ? this.chaserPos.x : this.startPos.x, isYCY ? this.chaserPos.z : this.startPos.z);

        // 隐藏自己的身体（第一人称）
        this.player.group.visible = false; 

        this.isPlaying = true;
        this.timeLeft = 60;
        this.yaw = 0; this.pitch = 0;
        
        this.network.connect(name, isYCY);
    }

    networkInit() {
        this.network.onJoin = (id, data) => {
            if (data.isYCY) {
                if (this.humanYCY) this.scene.remove(this.humanYCY.group);
                this.humanYCY = new Entity(this.scene, true, data.name);
                this.network.others[id].entity = this.humanYCY;
                if (this.aiChaser) { this.scene.remove(this.aiChaser.group); this.aiChaser = null; }
                this.showToast("⚠️ 本尊降临！");
            } else {
                this.network.others[id].entity = new Entity(this.scene, false, data.name);
            }
        };
        this.network.onMove = (id, data) => {
            if (this.network.others[id] && this.network.others[id].entity) {
                this.network.others[id].entity.setPos(data.x, data.z);
                if (data.rot !== undefined) this.network.others[id].entity.group.rotation.y = data.rot;
            }
        };
        this.network.onLeave = (id) => {
            if (this.network.others[id] && this.network.others[id].entity) {
                this.scene.remove(this.network.others[id].entity.group);
                if (this.network.others[id].isYCY) this.humanYCY = null;
            }
        };
    }

    showToast(msg) {
        const t = document.getElementById('toast');
        t.innerText = msg; t.classList.remove('hidden'); t.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => t.classList.remove('show'), 2000);
    }

    bindEvents() {
        addEventListener('resize', () => {
            this.camera.aspect = innerWidth / innerHeight;
            this.camera.updateProjectionMatrix();
            this.renderer.setSize(innerWidth, innerHeight);
        });

        addEventListener('keydown', e => { if(this.keys.hasOwnProperty(e.key.toLowerCase())) this.keys[e.key.toLowerCase()] = 1; });
        addEventListener('keyup', e => { if(this.keys.hasOwnProperty(e.key.toLowerCase())) this.keys[e.key.toLowerCase()] = 0; });

        // PC 鼠标锁定
        this.renderer.domElement.addEventListener('click', () => {
            if(this.isPlaying) this.renderer.domElement.requestPointerLock();
        });
        addEventListener('mousemove', e => {
            if (document.pointerLockElement === this.renderer.domElement) {
                this.yaw -= e.movementX * 0.002;
                this.pitch -= e.movementY * 0.002;
                this.pitch = Math.max(-Math.PI/2 + 0.1, Math.min(Math.PI/2 - 0.1, this.pitch));
            }
        });

        // ★ 移动端：左摇杆移动 + 右半屏滑动视角 ★
        const joy = document.getElementById('joystick'), knob = document.getElementById('knob');
        let jid = null, lookId = null, lastX = 0, lastY = 0;

        document.body.addEventListener('touchstart', e => {
            if (!this.isPlaying) return;
            for (let t of e.changedTouches) {
                if (t.target === joy || joy.contains(t.target)) {
                    jid = t.identifier; // 摇杆
                } else if (t.clientX > innerWidth / 2) {
                    lookId = t.identifier; // 右半屏滑动
                    lastX = t.clientX; lastY = t.clientY;
                }
            }
        }, { passive: false });

        document.body.addEventListener('touchmove', e => {
            if (!this.isPlaying) return;
            for (let t of e.changedTouches) {
                if (t.identifier === jid) {
                    e.preventDefault();
                    const r = joy.getBoundingClientRect();
                    let dx = t.clientX - (r.left + r.width/2);
                    let dy = t.clientY - (r.top + r.height/2);
                    const d = Math.hypot(dx, dy), max = r.width/2;
                    if (d > max) { dx = dx/d*max; dy = dy/d*max; }
                    knob.style.transform = `translate(${dx}px,${dy}px)`;
                    this.moveInput.x = dx/max; this.moveInput.y = -dy/max;
                } else if (t.identifier === lookId) {
                    e.preventDefault();
                    const dx = t.clientX - lastX, dy = t.clientY - lastY;
                    lastX = t.clientX; lastY = t.clientY;
                    this.yaw -= dx * 0.005;
                    this.pitch -= dy * 0.005;
                    this.pitch = Math.max(-Math.PI/2 + 0.1, Math.min(Math.PI/2 - 0.1, this.pitch));
                }
            }
        }, { passive: false });

        const resetTouch = e => {
            for (let t of e.changedTouches) {
                if (t.identifier === jid) {
                    jid = null; knob.style.transform = 'translate(0,0)'; this.moveInput = {x:0, y:0};
                }
                if (t.identifier === lookId) lookId = null;
            }
        };
        document.body.addEventListener('touchend', resetTouch);
        document.body.addEventListener('touchcancel', resetTouch);
    }

    die(reason) {
        this.isPlaying = false;
        this.network.disconnect();
        document.exitPointerLock();
        document.getElementById('death-msg').innerText = reason + " 连接已断开。";
        document.getElementById('death').classList.remove('hidden');
    }

    checkCollision(newX, newZ) {
        const gx = Math.floor(newX / this.cellSize);
        const gz = Math.floor(newZ / this.cellSize);
        // 直接检查目标格子是否是墙(1)或课桌(2)
        if (gx >= 0 && gx < this.mapSize && gz >= 0 && gz < this.mapSize) {
            if (this.grid[gx][gz] > 0) return true;
        }
        return false;
    }

    update(dt) {
        if (!this.isPlaying) return;

        if (!this.isYCY) {
            this.timeLeft -= dt;
            document.getElementById('timer').innerText = Math.max(0, this.timeLeft).toFixed(1);
            if (this.timeLeft <= 0) return this.die("上课铃响了！");
        } else {
            document.getElementById('timer').innerText = "捕猎中";
            document.getElementById('timer').style.color = "#ff2b3d";
        }

        // 移动计算
        let forward = (this.keys.w - this.keys.s) + this.moveInput.y;
        let strafe = (this.keys.d - this.keys.a) + this.moveInput.x;
        
        if (forward !== 0 || strafe !== 0) {
            const len = Math.hypot(forward, strafe);
            forward /= len; strafe /= len;
            
            const moveX = (Math.sin(this.yaw) * forward + Math.cos(this.yaw) * strafe) * this.player.speed * dt;
            const moveZ = (Math.cos(this.yaw) * forward - Math.sin(this.yaw) * strafe) * this.player.speed * dt;
            
            const nextX = this.player.group.position.x - moveX;
            const nextZ = this.player.group.position.z - moveZ;

            // 简单的滑动碰撞（X和Z分开检测，防止卡墙）
            if (!this.checkCollision(nextX, this.player.group.position.z)) this.player.group.position.x = nextX;
            if (!this.checkCollision(this.player.group.position.x, nextZ)) this.player.group.position.z = nextZ;
            
            this.network.send({ type: 'move', x: this.player.group.position.x, z: this.player.group.position.z, rot: this.yaw });
        }

        // 相机同步（第一人称）
        this.camera.position.copy(this.player.group.position).add(new THREE.Vector3(0, 1.5, 0));
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = this.yaw;
        this.camera.rotation.x = this.pitch;

        // 道具拾取
        if (!this.isYCY && this.itemMesh) {
            const d = Math.hypot(this.player.group.position.x - this.itemPos.x, this.player.group.position.z - this.itemPos.z);
            if (d < 1.2) {
                this.scene.remove(this.itemMesh); this.itemMesh = null;
                this.timeLeft += 15; this.showToast("⏳ 找到了时间胶囊！时间 +15s");
            }
        }

        // 追捕
        if (!this.isYCY) {
            if (this.humanYCY) {
                if (this.humanYCY.group.position.distanceTo(this.player.group.position) < 1.2) return this.die("被本尊抓住了！");
            } else {
                if (!this.aiChaser) {
                    this.aiChaser = new Entity(this.scene, true, "杨承谕");
                    this.aiChaser.setPos(this.chaserPos.x, this.chaserPos.z);
                }
                const dist = this.aiChaser.group.position.distanceTo(this.player.group.position);
                if (dist < 1.2) return this.die("被杨承谕AI抓住了！");

                if (dist < 15) {
                    let dx = this.player.group.position.x - this.aiChaser.group.position.x;
                    let dz = this.player.group.position.z - this.aiChaser.group.position.z;
                    const nextX = this.aiChaser.group.position.x + (dx/dist)*this.aiChaser.speed*dt;
                    const nextZ = this.aiChaser.group.position.z + (dz/dist)*this.aiChaser.speed*dt;
                    if(!this.checkCollision(nextX, nextZ)) this.aiChaser.setPos(nextX, nextZ);
                } else {
                    if (!this.aiChaser.path || this.aiChaser.path.length === 0 || Math.random() < 0.02) {
                        this.aiChaser.path = this.pathfinder.findPath(
                            this.aiChaser.group.position.x, this.aiChaser.group.position.z,
                            this.player.group.position.x, this.player.group.position.z
                        );
                    }
                    if (this.aiChaser.path && this.aiChaser.path.length > 0) {
                        const target = this.aiChaser.path[0];
                        let dx = target.x - this.aiChaser.group.position.x;
                        let dz = target.z - this.aiChaser.group.position.z;
                        if (Math.hypot(dx, dz) > 0.5) {
                            const nextX = this.aiChaser.group.position.x + (dx/Math.hypot(dx,dz))*this.aiChaser.speed*dt;
                            const nextZ = this.aiChaser.group.position.z + (dz/Math.hypot(dx,dz))*this.aiChaser.speed*dt;
                            if(!this.checkCollision(nextX, nextZ)) this.aiChaser.setPos(nextX, nextZ);
                        } else { this.aiChaser.path.shift(); }
                    }
                }
            }
        } else {
            // 杨承谕本尊抓人
            for (let id in this.network.others) {
                const p = this.network.others[id];
                if (p.entity && !p.isYCY && p.entity.group.position.distanceTo(this.player.group.position) < 1.5) {
                    this.showToast("抓到 " + p.name + " !");
                }
            }
        }

        // 胜利
        if (!this.isYCY && Math.hypot(this.player.group.position.x - this.endPos.x, this.player.group.position.z - this.endPos.z) < 1.5) {
            this.isPlaying = false; this.network.disconnect();
            alert("成功坐回座位！逃课成功！"); location.reload();
        }
    }

    animate() {
        requestAnimationFrame(() => this.animate());
        this.update(this.clock.getDelta());
        this.renderer.render(this.scene, this.camera);
    }
}

const game = new Game();

document.getElementById('btn-start').onclick = () => {
    const name = document.getElementById('username').value || "路人" + Math.floor(Math.random()*100);
    const avatar = document.getElementById('avatar-url') ? document.getElementById('avatar-url').value : "";
    game.start(name, false, avatar);
};

document.getElementById('btn-ycy').onclick = () => {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('ycymode') === '1') {
        const pwd = prompt("请输入本人模式密码 (默认: 123456)");
        if (pwd === '123456') {
            const name = document.getElementById('username').value || "杨承谕本尊";
            const avatar = document.getElementById('avatar-url') ? document.getElementById('avatar-url').value : "";
            game.start(name, true, avatar);
        } else alert("密码错误");
    } else {
        alert("请在网址后加 ?ycymode=1");
    }
};