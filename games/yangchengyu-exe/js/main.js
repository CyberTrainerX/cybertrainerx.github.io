import * as THREE from 'three';
import { NetworkManager } from './network.js';
import { Pathfinder } from './pathfinding.js';
import { Entity } from './entity.js';

class Game {
    constructor() {
        this.scene = new THREE.Scene();
        this.scene.background = new THREE.Color(0x0a0a0f);
        this.scene.fog = new THREE.FogExp2(0x0a0a0f, 0.03);

        this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.1, 100);
        this.renderer = new THREE.WebGLRenderer({ antialias: true });
        this.renderer.setSize(innerWidth, innerHeight);
        this.renderer.shadowMap.enabled = true;
        document.body.appendChild(this.renderer.domElement);

        this.scene.add(new THREE.AmbientLight(0xffffff, 0.6));
        const dir = new THREE.DirectionalLight(0xffffff, 0.8);
        dir.position.set(10, 20, 10);
        dir.castShadow = true;
        this.scene.add(dir);

        this.network = new NetworkManager();
        this.mapSize = 30; this.cellSize = 2;
        this.grid = [];
        this.walls = [];
        this.isPlaying = false;
        this.timeLeft = 60;
        this.input = { x: 0, y: 0 };
        this.keys = { w: 0, a: 0, s: 0, d: 0 };
        this.clock = new THREE.Clock();
        this.player = null;
        this.aiChaser = null;
        this.humanYCY = null; // 联机进来的本人

        this.bindEvents();
        this.networkInit();
        this.animate();
    }

    // 随机生成地图 (保证有路可走)
    generateMap() {
        this.walls.forEach(w => this.scene.remove(w));
        this.walls = [];
        this.grid = Array(this.mapSize).fill(0).map(() => Array(this.mapSize).fill(0));

        // 边界
        for (let i = 0; i < this.mapSize; i++) {
            this.grid[0][i] = 1; this.grid[this.mapSize-1][i] = 1;
            this.grid[i][0] = 1; this.grid[i][this.mapSize-1] = 1;
        }
        // 内部随机墙体 (为了确保不堵死，只放稀疏障碍)
        for (let i = 2; i < this.mapSize - 2; i += 2) {
            for (let j = 2; j < this.mapSize - 2; j += 2) {
                if (Math.random() < 0.25) {
                    this.grid[i][j] = 1;
                    const wall = new THREE.Mesh(
                        new THREE.BoxGeometry(this.cellSize, 4, this.cellSize),
                        new THREE.MeshStandardMaterial({ color: 0x333344 })
                    );
                    wall.position.set(i * this.cellSize + 1, 2, j * this.cellSize + 1);
                    wall.castShadow = true; wall.receiveShadow = true;
                    this.scene.add(wall);
                    this.walls.push(wall);
                }
            }
        }
        this.pathfinder = new Pathfinder(this.grid, this.cellSize);

        const getEmpty = () => {
            let x, z;
            do {
                x = Math.floor(Math.random() * (this.mapSize - 2) + 1) * this.cellSize;
                z = Math.floor(Math.random() * (this.mapSize - 2) + 1) * this.cellSize;
            } while (this.grid[Math.floor(x/this.cellSize)][Math.floor(z/this.cellSize)] === 1);
            return { x, z };
        };

        this.startPos = getEmpty();
        this.endPos = getEmpty();
        this.chaserPos = getEmpty();

        // 终点绿圈
        if (this.goalMesh) this.scene.remove(this.goalMesh);
        this.goalMesh = new THREE.Mesh(
            new THREE.RingGeometry(1.5, 2, 32),
            new THREE.MeshBasicMaterial({ color: 0x4af0b0, side: THREE.DoubleSide, transparent: true, opacity: 0.7 })
        );
        this.goalMesh.rotation.x = -Math.PI / 2;
        this.goalMesh.position.set(this.endPos.x, 0.1, this.endPos.z);
        this.scene.add(this.goalMesh);

        // 生成少量稀有道具
        if (this.itemMesh) this.scene.remove(this.itemMesh);
        const itemPos = getEmpty();
        this.itemMesh = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.5),
            new THREE.MeshStandardMaterial({ color: 0xffe74a, emissive: 0xffe74a, emissiveIntensity: 0.5 })
        );
        this.itemMesh.position.set(itemPos.x, 1, itemPos.z);
        this.scene.add(this.itemMesh);
        this.itemPos = itemPos;
    }

    start(name, isYCY) {
        document.getElementById('menu').classList.add('hidden');
        document.getElementById('hud').classList.remove('hidden');
        if (innerWidth <= 800) document.getElementById('mobile-ui').classList.remove('hidden');
        
        this.isYCY = isYCY;
        document.getElementById('role').innerText = isYCY ? "杨承谕 (本尊)" : "逃生者";

        this.generateMap();
        
        // 初始化自己
        this.player = new Entity(this.scene, isYCY, name);
        this.player.setPos(isYCY ? this.chaserPos.x : this.startPos.x, isYCY ? this.chaserPos.z : this.startPos.z);

        this.isPlaying = true;
        this.timeLeft = 60;
        
        // 连接 MQTT 服务器
        this.network.connect(name, isYCY);
    }

    networkInit() {
        // 其他玩家加入
        this.network.onJoin = (id, data) => {
            if (data.isYCY) {
                // 有人以本人模式加入，接管追捕者
                if (this.humanYCY) this.scene.remove(this.humanYCY.group);
                this.humanYCY = new Entity(this.scene, true, data.name);
                this.network.others[id].entity = this.humanYCY;
                if (this.aiChaser) {
                    this.scene.remove(this.aiChaser.group);
                    this.aiChaser = null;
                }
                this.showToast("⚠️ 本尊降临！");
            } else {
                const e = new Entity(this.scene, false, data.name);
                this.network.others[id].entity = e;
            }
        };

        // 位置同步
        this.network.onMove = (id, data) => {
            if (this.network.others[id] && this.network.others[id].entity) {
                this.network.others[id].entity.setPos(data.x, data.z);
                if (data.rot !== undefined) {
                    this.network.others[id].entity.group.rotation.y = data.rot;
                }
            }
        };

        // 玩家离开
        this.network.onLeave = (id) => {
            if (this.network.others[id] && this.network.others[id].entity) {
                this.scene.remove(this.network.others[id].entity.group);
                if (this.network.others[id].isYCY) {
                    this.humanYCY = null; // 本人退了，恢复AI
                }
            }
        };
    }

    showToast(msg) {
        const t = document.getElementById('toast');
        t.innerText = msg;
        t.classList.remove('hidden');
        t.classList.add('show');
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

        // 摇杆
        const joy = document.getElementById('joystick'), knob = document.getElementById('knob');
        let jid = null;
        joy.addEventListener('touchstart', e => jid = e.changedTouches[0].identifier);
        joy.addEventListener('touchmove', e => {
            for (let t of e.changedTouches) {
                if (t.identifier === jid) {
                    const r = joy.getBoundingClientRect();
                    let dx = t.clientX - (r.left + r.width/2);
                    let dy = t.clientY - (r.top + r.height/2);
                    const d = Math.hypot(dx, dy), max = r.width/2;
                    if (d > max) { dx = dx/d*max; dy = dy/d*max; }
                    knob.style.transform = `translate(${dx}px,${dy}px)`;
                    this.input.x = dx/max; this.input.y = -dy/max;
                }
            }
        });
        joy.addEventListener('touchend', () => { jid = null; knob.style.transform = 'translate(0,0)'; this.input = {x:0,y:0}; });
    }

    die(reason) {
        this.isPlaying = false;
        this.network.disconnect(); // 大亖即退连
        document.getElementById('death-msg').innerText = reason + " 连接已断开。";
        document.getElementById('death').classList.remove('hidden');
    }

    checkCollision(newX, newZ) {
        // 简单的圆形与网格碰撞检测
        const margin = 0.5;
        const gridX = Math.floor(newX / this.cellSize);
        const gridZ = Math.floor(newZ / this.cellSize);
        
        // 检测周围4个格子
        for(let i=-1; i<=1; i++) {
            for(let j=-1; j<=1; j++) {
                if(this.grid[gridZ+j] && this.grid[gridZ+j][gridX+i] === 1) {
                    const wx = (gridX+i) * this.cellSize + 1;
                    const wz = (gridZ+j) * this.cellSize + 1;
                    if(Math.hypot(newX - wx, newZ - wz) < 1.5) return true;
                }
            }
        }
        return false;
    }

    update(dt) {
        if (!this.isPlaying) return;

        // 时间
        if (!this.isYCY) {
            this.timeLeft -= dt;
            document.getElementById('timer').innerText = Math.max(0, this.timeLeft).toFixed(1);
            if (this.timeLeft <= 0) return this.die("上课铃响了！");
        } else {
            document.getElementById('timer').innerText = "捕猎中";
            document.getElementById('timer').style.color = "#ff2b3d";
        }

        // 玩家移动
        let mx = this.input.x + (this.keys.d - this.keys.a);
        let mz = this.input.y + (this.keys.s - this.keys.w);
        
        if (mx !== 0 || mz !== 0) {
            const len = Math.hypot(mx, mz);
            const speed = this.player.speed * dt;
            const nextX = this.player.group.position.x + (mx/len) * speed;
            const nextZ = this.player.group.position.z + (mz/len) * speed;

            if (!this.checkCollision(nextX, nextZ)) {
                this.player.setPos(nextX, nextZ);
                thi
