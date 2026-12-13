import * as THREE from 'three';
import { NetworkManager } from './network.js';
import { Pathfinder } from './pathfinding.js';
import { Entity, ItemMesh } from './entity.js';

window.addEventListener('error', function(e) {
    const errDiv = document.getElementById('error-log');
    if(errDiv) { errDiv.style.display = 'block'; errDiv.innerText = "⚠️ 报错: " + e.message; }
});

function mulberry32(a) {
    return function() {
      var t = a += 0x6D2B79F5;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    }
}

class Game {
    constructor() {
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0xd2cbb8); 
        this.scene.fog = new THREE.Fog(0xd2cbb8, 20, 60);

        this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 100);
        this.renderer = new THREE.WebGLRenderer({ antialias: false });
        this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
        this.renderer.setSize(innerWidth, innerHeight);
        this.renderer.shadowMap.enabled = false; 
        document.body.appendChild(this.renderer.domElement);

        this.scene.add(new THREE.AmbientLight(0xffffff, 1.0));
        const dir = new THREE.DirectionalLight(0xffffff, 0.8);
        dir.position.set(10, 20, 10);
        this.scene.add(dir);

        this.network = new NetworkManager();
        this.mapSize = 40; this.cellSize = 2; 
        this.grid = []; this.walls = [];
        
        this.isPlaying = false; 
        this.gameState = 'WAITING'; 
        this.timeLeft = 50;
        
        this.yaw = 0; this.pitch = 0;
        this.moveInput = { x: 0, y: 0 };
        this.keys = { w: 0, a: 0, s: 0, d: 0 };
        this.isMirror = false; 
        this.clock = new THREE.Clock();

        this.pathCooldown = 0;
        this.netCooldown = 0;

        this.inventory = [];
        this.worldItems = [];
        this.buffSpeed = 0; this.buffStun = 0; this.buffSlow = 0;

        this.bindEvents();
        this.networkInit();
        this.animate();
    }

    generateMap(rng) {
        this.walls.forEach(w => this.scene.remove(w));
        this.walls = [];
        this.grid = Array(this.mapSize).fill(0).map(() => Array(this.mapSize).fill(0));

        if (!this.floorMesh) {
            const floor = new THREE.Mesh(new THREE.PlaneGeometry(this.mapSize * this.cellSize, this.mapSize * this.cellSize), new THREE.MeshLambertMaterial({ color: 0x9a9080 }));
            floor.rotation.x = -Math.PI / 2;
            floor.position.set(this.mapSize * this.cellSize / 2, 0, this.mapSize * this.cellSize / 2);
            this.scene.add(floor);
            this.floorMesh = floor;
        }

        for (let i = 0; i < this.mapSize; i++) { this.grid[0][i] = 1; this.grid[this.mapSize-1][i] = 1; this.grid[i][0] = 1; this.grid[i][this.mapSize-1] = 1; }
        for (let x = 2; x < this.mapSize - 2; x++) {
            for (let z = 2; z < this.mapSize - 2; z++) {
                if (x % 8 < 2 || z % 8 < 2) continue;
                if (rng() < 0.3) this.grid[x][z] = 1;
                else if (rng() < 0.1) this.grid[x][z] = 2;
            }
        }

        const wallGeo = new THREE.BoxGeometry(this.cellSize, 4, this.cellSize);
        const deskGeo = new THREE.BoxGeometry(this.cellSize * 0.7, 1.2, this.cellSize * 0.7);
        const wallMat = new THREE.MeshLambertMaterial({ color: 0xd6cdb6 });
        const deskMat = new THREE.MeshLambertMaterial({ color: 0xb08050 });

        for (let x = 0; x < this.mapSize; x++) {
            for (let z = 0; z < this.mapSize; z++) {
                if (this.grid[x][z] > 0) {
                    const isWall = this.grid[x][z] === 1;
                    const mesh = new THREE.Mesh(isWall ? wallGeo : deskGeo, isWall ? wallMat : deskMat);
                    mesh.position.set(x * this.cellSize + 1, isWall ? 2 : 0.6, z * this.cellSize + 1);
                    this.scene.add(mesh); this.walls.push(mesh);
                }
            }
        }

        this.pathfinder = new Pathfinder(this.grid, this.cellSize);
        const getEmpty = () => {
            let x, z;
            do { x = Math.floor(rng() * (this.mapSize - 2) + 1); z = Math.floor(rng() * (this.mapSize - 2) + 1); } while (this.grid[x][z] !== 0);
            return { x: x * this.cellSize + 1, z: z * this.cellSize + 1 };
        };

        this.startPos = getEmpty(); this.endPos = getEmpty(); this.chaserPos = getEmpty();

        if (this.goalMesh) this.scene.remove(this.goalMesh);
        this.goalMesh = new THREE.Mesh(new THREE.RingGeometry(1.5, 2.5, 16), new THREE.MeshBasicMaterial({ color: 0x1fbf7a, side: THREE.DoubleSide, transparent: true, opacity: 0.7 }));
        this.goalMesh.rotation.x = -Math.PI / 2;
        this.goalMesh.position.set(this.endPos.x, 0.1, this.endPos.z);
        this.scene.add(this.goalMesh);

        // 清理并生成新的精美道具
        this.worldItems.forEach(i => this.scene.remove(i.mesh));
        this.worldItems = [];
        const types = ['shoes', 'flash', 'trap'];
        for(let i=0; i<3; i++) {
            const pos = getEmpty(); 
            const type = types[i];
            const id = `item_${i}`; // 唯一ID用于同步
            const mesh = ItemMesh.create(type, this.scene, pos.x, pos.z);
            this.worldItems.push({ id, mesh, type, pos: mesh.position });
        }
    }

    start(name, isYCY) {
        document.getElementById('menu').classList.add('hidden');
        document.getElementById('hud').classList.remove('hidden');
        document.getElementById('crosshair').classList.remove('hidden');
        if (innerWidth <= 1024 || /Mobi|Android|iPhone/i.test(navigator.userAgent)) {
            document.getElementById('mobile-ui').classList.remove('hidden');
        }
        
        this.isYCY = isYCY;
        this.playerName = name;
        document.getElementById('role').innerText = isYCY ? "本尊" : "逃生者";
        this.showToast("正在同步地图...");

        this.network.connect(name, isYCY);

        let seedReceived = false;
        this.network.onSeed = (seed) => {
            if (seedReceived) return;
            seedReceived = true;
            this.initGame(seed);
        };

        setTimeout(() => {
            if (!seedReceived) {
                seedReceived = true;
                const newSeed = Math.floor(Math.random() * 1000000);
                this.network.broadcastSeed(newSeed);
                this.initGame(newSeed);
            }
        }, 1500);
    }

    initGame(seed) {
        const rng = mulberry32(seed);
        this.generateMap(rng);
        
        this.player = new Entity(this.scene, this.isYCY, this.playerName);
        
        if (this.isYCY) {
            this.player.setPos(this.chaserPos.x, this.chaserPos.z);
            this.player.group.visible = true; 
        } else {
            this.player.setPos(this.startPos.x, this.startPos.z);
            this.player.group.visible = false; 
            this.aiChaser = new Entity(this.scene, true, "杨承谕");
            this.aiChaser.setPos(this.chaserPos.x, this.chaserPos.z);
        }

        this.camera.position.copy(this.player.group.position).add(new THREE.Vector3(0, 2, 0));
        this.isPlaying = true;
        this.gameState = this.isYCY ? 'PLAYING' : 'WAITING'; 
        this.showToast("地图已生成！");
    }

    networkInit() {
        this.network.onJoin = (id, data) => {
            if (data.isYCY) {
                if (this.humanYCY) this.scene.remove(this.humanYCY.group);
                this.humanYCY = new Entity(this.scene, true, data.name);
                this.network.others[id].entity = this.humanYCY;
                // ★ 如果本尊来了，普通玩家的 AI 消失，目标换成本尊
                if (this.aiChaser) { 
                    this.scene.remove(this.aiChaser.group); 
                    this.aiChaser = null; 
                }
                this.showToast("⚠️ 本尊降临，AI 已下班！");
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
        // ★ 同步道具被拾取
        this.network.onItemTaken = (itemId) => {
            const idx = this.worldItems.findIndex(i => i.id === itemId);
            if (idx !== -1) {
                this.scene.remove(this.worldItems[idx].mesh);
                this.worldItems.splice(idx, 1);
            }
        };
    }

    doAttack() {
        if(this.gameState !== 'WAITING' || this.isYCY) return;
        const target = this.humanYCY || this.aiChaser; // 优先打本尊
        if(!target) return;
        
        const dist = this.player.group.position.distanceTo(target.group.position);
        if (dist < 3.0) {
            this.gameState = 'PLAYING'; this.timeLeft = 50;
            this.showToast("你揍了杨承谕一拳！快跑！！！"); this.buffStun = 3.0;
        } else { this.showToast("太远了，靠近点再打！"); }
    }

    tryPickup() {
        if (!this.isPlaying) return;
        if (this.inventory.length >= 3) return this.showToast("背包满了");
        for (let i = 0; i < this.worldItems.length; i++) {
            const item = this.worldItems[i];
            if (this.player.group.position.distanceTo(item.pos) < 2.0) {
                this.inventory.push(item.type);
                this.network.send({ type: 'item_taken', itemId: item.id }); // 广播
                this.network.onItemTaken(item.id); // 本地删除
                this.updateInventoryUI();
                this.showToast("拾取了 " + item.type);
                return;
            }
        }
        this.showToast("附近没有物品");
    }

    useItem() {
        if (!this.isPlaying) return;
        if (this.inventory.length === 0) return this.showToast("背包为空");
        const type = this.inventory.shift(); this.updateInventoryUI();
        if (type === 'shoes') { this.buffSpeed = 5.0; this.showToast("⚡ 加速 5 秒！"); }
        else if (type === 'flash') { this.buffStun = 3.0; this.showToast("💥 闪瞎 3 秒！"); }
        else if (type === 'trap') { this.buffSlow = 4.0; this.showToast("🐌 减速 4 秒！"); }
    }

    updateInventoryUI() {
        for (let i = 0; i < 3; i++) {
            const el = document.getElementById(`slot-${i}`);
            if (this.inventory[i]) {
                el.innerText = this.inventory[i] === 'shoes' ? '⚡' : (this.inventory[i] === 'flash' ? '💥' : '🐌');
                el.classList.add('active');
            } else { el.innerText = ''; el.classList.remove('active'); }
        }
    }

    bindEvents() {
        addEventListener('resize', () => {
            this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
            this.renderer.setSize(innerWidth, innerHeight);
        });
        addEventListener('keydown', e => {
            const k = e.key.toLowerCase();
            if(this.keys.hasOwnProperty(k)) this.keys[k] = 1;
            if(k === 'e') this.tryPickup();
            if(k === 'q') this.useItem();
            if(k === 'r') this.isMirror = true;
            if(k === ' ' || k === 'j') this.doAttack();
        });
        addEventListener('keyup', e => {
            const k = e.key.toLowerCase();
            if(this.keys.hasOwnProperty(k)) this.keys[k] = 0;
            if(k === 'r') this.isMirror = false;
        });

        this.renderer.domElement.addEventListener('click', () => {
            if(this.isPlaying && document.pointerLockElement !== this.renderer.domElement) this.renderer.domElement.requestPointerLock();
        });
        addEventListener('mousemove', e => {
            if (document.pointerLockElement === this.renderer.domElement) {
                this.yaw -= e.movementX * 0.002; this.pitch -= e.movementY * 0.002;
                this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
            }
        });

        const joy = document.getElementById('joystick'), knob = document.getElementById('knob');
        let jid = null, lookId = null, lastX = 0, lastY = 0;

        document.body.addEventListener('touchstart', e => {
            if (!this.isPlaying) return; 
            for (let t of e.changedTouches) {
                if (t.target === joy || joy.contains(t.target)) jid = t.identifier;
                else if (t.clientX > innerWidth / 2 && !t.target.classList.contains('m-btn')) {
                    lookId = t.identifier; lastX = t.clientX; lastY = t.clientY;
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
                    this.yaw -= dx * 0.005; this.pitch -= dy * 0.005;
                    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
                }
            }
        }, { passive: false });

        const resetTouch = e => {
            for (let t of e.changedTouches) {
                if (t.identifier === jid) { jid = null; knob.style.transform = 'translate(0,0)'; this.moveInput = {x:0, y:0}; }
                if (t.identifier === lookId) lookId = null;
            }
        };
        document.body.addEventListener('touchend', resetTouch);
        document.body.addEventListener('touchcancel', resetTouch);

        document.getElementById('btn-attack').addEventListener('touchstart', e => { e.preventDefault(); this.doAttack(); });
        document.getElementById('btn-pick').addEventListener('touchstart', e => { e.preventDefault(); this.tryPickup(); });
        document.getElementById('btn-use').addEventListener('touchstart', e => { e.preventDefault(); this.useItem(); });
        const mBtn = document.getElementById('btn-mirror');
        mBtn.addEventListener('touchstart', e => { e.preventDefault(); this.isMirror = true; });
        mBtn.addEventListener('touchend', e => { e.preventDefault(); this.isMirror = false; });
    }

    showToast(msg) {
        const t = document.getElementById('toast');
        t.innerText = msg; t.classList.remove('hidden'); t.classList.add('show');
        clearTimeout(this.toastTimer); this.toastTimer = setTimeout(() => t.classList.remove('show'), 2000);
    }

    checkCollision(newX, newZ) {
        const gx = Math.floor(newX / this.cellSize);
        const gz = Math.floor(newZ / this.cellSize);
        if (gx >= 0 && gx < this.mapSize && gz >= 0 && gz < this.mapSize) {
            if (this.grid[gx][gz] > 0) return true;
        }
        return false;
    }

    update(dt) {
        if (!this.player) return; 
        if (this.gameState === 'DEAD') return;

        if (this.aiChaser) this.aiChaser.updateAnim(dt, this.gameState === 'PLAYING' ? 1.5 : 0.2);
        if (this.humanYCY) this.humanYCY.updateAnim(dt, 1.5);

        if (this.gameState === 'PLAYING') {
            if (!this.isYCY) {
                this.timeLeft -= dt;
                document.getElementById('timer').innerText = Math.max(0, this.timeLeft).toFixed(1);
                if (this.timeLeft <= 0) this.die("上课铃响了！");
            } else {
                document.getElementById('timer').innerText = "捕猎中";
                document.getElementById('timer').style.color = "#ff2b3d";
            }
        } else {
            if (!this.isYCY) {
                document.getElementById('timer').innerText = "快揍他！";
                document.getElementById('timer').style.color = "#ffe74a";
            }
        }

        if (this.buffSpeed > 0) this.buffSpeed -= dt;
        if (this.buffStun > 0) this.buffStun -= dt;
        if (this.buffSlow > 0) this.buffSlow -= dt;

        this.netCooldown -= dt;
        let shouldSendNet = false;
        if (this.netCooldown <= 0) { this.netCooldown = 0.05; shouldSendNet = true; }

        let forward = (this.keys.w - this.keys.s) + this.moveInput.y;
        let strafe = (this.keys.d - this.keys.a) + this.moveInput.x;
        
        if (forward !== 0 || strafe !== 0) {
            const len = Math.hypot(forward, strafe); forward /= len; strafe /= len;
            const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
            const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
            const spd = this.isYCY ? 7.0 : (this.buffSpeed > 0 ? 9 : 5.5);
            
            const moveX = (fx * forward + rx * strafe) * spd * dt;
            const moveZ = (fz * forward + rz * strafe) * spd * dt;

            if (!this.checkCollision(this.player.group.position.x + moveX, this.player.group.position.z)) this.player.group.position.x += moveX;
            if (!this.checkCollision(this.player.group.position.x, this.player.group.position.z + moveZ)) this.player.group.position.z += moveZ;
            
            if (shouldSendNet) this.network.send({ type: 'move', x: this.player.group.position.x, z: this.player.group.position.z, rot: this.yaw });
        }

        if (this.isYCY) {
            const camOffset = new THREE.Vector3(Math.sin(this.yaw) * -7, 5, Math.cos(this.yaw) * -7);
            this.camera.position.copy(this.player.group.position).add(camOffset);
            this.camera.lookAt(this.player.group.position.clone().add(new THREE.Vector3(0, 1.5, 0)));
            this.player.group.rotation.y = this.yaw;
        } else {
            this.camera.position.copy(this.player.group.position).add(new THREE.Vector3(0, 1.5, 0));
            this.camera.rotation.order = 'YXZ';
            this.camera.rotation.y = this.yaw + (this.isMirror ? Math.PI : 0); 
            this.camera.rotation.x = this.pitch;
        }

        if (!this.isYCY) {
            // 如果有真人本尊，就追真人
            const target = this.humanYCY || this.aiChaser;
            if (target && this.gameState === 'PLAYING') {
                const dist = target.group.position.distanceTo(this.player.group.position);
                if (dist < 1.5 && this.buffStun <= 0) return this.die("被杨承谕抓住了！");

                if (this.aiChaser && !this.humanYCY) {
                    const aiSpd = this.buffStun > 0 ? 0 : (this.buffSlow > 0 ? 2.5 : 5.5);
                    if (aiSpd > 0) {
                        if (dist < 15) {
                            let dx = this.player.group.position.x - this.aiChaser.group.position.x;
                            let dz = this.player.group.position.z - this.aiChaser.group.position.z;
                            this.aiChaser.group.position.x += (dx/dist)*aiSpd*dt;
                            this.aiChaser.group.position.z += (dz/dist)*aiSpd*dt;
                        } else {
                            this.pathCooldown -= dt;
                            if (this.pathCooldown <= 0) {
                                this.pathCooldown = 0.5;
                                const newPath = this.pathfinder.findPath(this.aiChaser.group.position.x, this.aiChaser.group.position.z, this.player.group.position.x, this.player.group.position.z);
                                this.aiChaser.path = (newPath && newPath.length > 0) ? newPath : [];
                            }
                            if (this.aiChaser.path && this.aiChaser.path.length > 0) {
                                const t = this.aiChaser.path[0];
                                let dx = t.x - this.aiChaser.group.position.x, dz = t.z - this.aiChaser.group.position.z;
                                if (Math.hypot(dx, dz) > 0.5) {
                                    this.aiChaser.group.position.x += (dx/Math.hypot(dx,dz))*aiSpd*dt;
                                    this.aiChaser.group.position.z += (dz/Math.hypot(dx,dz))*aiSpd*dt;
                                } else { this.aiChaser.path.shift(); }
                            }
                        }
                    }
                }
            }

            if (this.gameState === 'PLAYING' && Math.hypot(this.player.group.position.x - this.endPos.x, this.player.group.position.z - this.endPos.z) < 2) {
                this.win();
            }
        } else {
            for (let id in this.network.others) {
                const p = this.network.others[id];
                if (p.entity && !p.isYCY && p.entity.group.position.distanceTo(this.player.group.position) < 2.0) {
                    this.showToast("抓到 " + p.name + " !");
                }
            }
        }
    }

    die(reason) {
        this.gameState = 'DEAD'; this.network.disconnect();
        document.exitPointerLock();
        document.getElementById('death-msg').innerText = reason + " 连接已断开。";
        document.getElementById('death').classList.remove('hidden');
    }

    win() {
        this.gameState = 'DEAD'; this.network.disconnect();
        document.exitPointerLock();
        document.getElementById('win').classList.remove('hidden');
    }

    animate() {
        requestAnimationFrame(() => this.animate());
        this.update(this.clock.getDelta());
        this.renderer.render(this.scene, this.camera);
    }
}

window.addEventListener('DOMContentLoaded', () => {
    try {
        const game = new Game();
        document.getElementById('btn-start').onclick = () => {
            try { game.start(document.getElementById('username').value.trim() || "路人", false); } catch (e) { alert("启动失败：" + e.message); }
        };
        document.getElementById('btn-ycy').onclick = () => {
            if (new URLSearchParams(location.search).get('ycymode') === '1') {
                if (prompt("密码:") === '123456') game.start("杨承谕本尊", true);
                else alert("密码错误");
            } else alert("请在网址后加 ?ycymode=1");
        };
    } catch(e) {
        alert("初始化失败：" + e.message);
    }
});