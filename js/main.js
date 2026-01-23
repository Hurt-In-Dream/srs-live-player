/**
 * SRS 直播播放器 - 业务逻辑
 * 功能：FLV 视频播放、推流状态检测、在线人数统计、多节点切换
 */

// ==========================================
// 节点配置（仅视频流，API 固定使用 EdgeOne）
// ==========================================
const NODES = [
    {
        id: 'edgeone',
        name: 'EdgeOne 加速',
        streamUrl: 'https://livecdn.277891.xyz/live/livestream.flv',
        hlsUrl: 'https://livecdn.277891.xyz/live/livestream.m3u8'
    },
    {
        id: 'origin',
        name: '源站直连',
        streamUrl: 'https://live.277891.xyz:8088/live/livestream.flv',
        hlsUrl: 'https://live.277891.xyz:8088/live/livestream.m3u8'
    }
];

// ==========================================
// 配置项
// ==========================================
const CONFIG = {
    // API 固定使用 EdgeOne
    apiUrl: 'https://livecdn.277891.xyz/api/v1/clients/',
    // 当前节点索引
    currentNodeIndex: 0,
    // 目标流名称
    streamName: 'livestream',
    // API 轮询间隔 (ms)
    pollInterval: 3000,
    // 自动重连间隔 (ms)
    reconnectInterval: 5000,
    // 最大日志条数
    maxLogEntries: 100,
    // 节点切换阈值（连续失败次数）
    nodeSwitchThreshold: 3,
    // 当前节点连续失败次数
    nodeFailCount: 0,

    getCurrentNode() {
        return NODES[this.currentNodeIndex];
    },

    getStreamUrl() {
        return this.getCurrentNode().streamUrl;
    },

    getApiUrl() {
        return this.apiUrl;
    }
};

// ==========================================
// DOM 元素缓存
// ==========================================
const DOM = {
    videoPlayer: document.getElementById('videoPlayer'),
    videoContainer: document.getElementById('videoContainer'),
    videoOverlay: document.getElementById('videoOverlay'),
    overlayText: document.getElementById('overlayText'),
    statusIndicator: document.getElementById('statusIndicator'),
    statusText: document.getElementById('statusText'),
    viewerCount: document.getElementById('viewerCount'),
    pushStatus: document.getElementById('pushStatus'),
    onlineViewers: document.getElementById('onlineViewers'),
    pushBitrate: document.getElementById('pushBitrate'),
    playBitrate: document.getElementById('playBitrate'),
    streamDuration: document.getElementById('streamDuration'),
    publisherIP: document.getElementById('publisherIP'),
    logContent: document.getElementById('logContent'),
    logContainer: document.getElementById('logContainer'),
    nodeSelector: document.getElementById('nodeSelector'),
    currentNodeName: document.getElementById('currentNodeName')
};

// ==========================================
// 状态管理
// ==========================================
let state = {
    player: null,
    isStreaming: false,
    pollTimer: null,
    reconnectTimer: null,
    lastApiData: null,
    hasLoggedWaiting: false,
    isManualSwitch: false
};

// ==========================================
// 日志模块
// ==========================================
const Logger = {
    log(message, type = 'info') {
        const time = new Date().toLocaleTimeString('zh-CN', { hour12: false });
        const entry = document.createElement('div');
        entry.className = 'log-entry';
        entry.innerHTML = `<span class="log-time">[${time}]</span><span class="log-msg ${type}">${message}</span>`;

        DOM.logContent.appendChild(entry);

        while (DOM.logContent.children.length > CONFIG.maxLogEntries) {
            DOM.logContent.removeChild(DOM.logContent.firstChild);
        }

        DOM.logContainer.scrollTop = DOM.logContainer.scrollHeight;
    },

    info(msg) { this.log(msg, 'info'); },
    success(msg) { this.log(msg, 'success'); },
    error(msg) { this.log(msg, 'error'); },
    warn(msg) { this.log(msg, 'warn'); }
};

// ==========================================
// 工具函数
// ==========================================
const Utils = {
    formatBitrate(bps) {
        if (!bps || bps <= 0) return '-';
        const kbps = bps / 1000;
        if (kbps < 1000) return `${kbps.toFixed(0)} Kbps`;
        return `${(kbps / 1000).toFixed(2)} Mbps`;
    },

    formatDuration(seconds) {
        if (!seconds || seconds <= 0) return '-';
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);
        if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        return `${m}:${String(s).padStart(2, '0')}`;
    }
};

// ==========================================
// UI 更新模块
// ==========================================
const UI = {
    setOverlay(show, text = '') {
        if (show) {
            DOM.videoOverlay.classList.remove('hidden');
            if (text) DOM.overlayText.textContent = text;
        } else {
            DOM.videoOverlay.classList.add('hidden');
        }
    },

    updateStreamStatus(isStreaming) {
        const indicator = DOM.statusIndicator;
        const text = DOM.statusText;
        const pushStatus = DOM.pushStatus;

        indicator.classList.remove('online', 'offline');
        pushStatus.classList.remove('online', 'offline');

        if (isStreaming) {
            indicator.classList.add('online');
            text.textContent = '直播中';
            pushStatus.textContent = '在线';
            pushStatus.classList.add('online');
        } else {
            indicator.classList.add('offline');
            text.textContent = '未开播';
            pushStatus.textContent = '离线';
            pushStatus.classList.add('offline');
        }
    },

    updateViewerCount(count) {
        DOM.viewerCount.textContent = count >= 0 ? count : '-';
        DOM.onlineViewers.textContent = count >= 0 ? count : '-';
    },

    updateStreamInfo(info) {
        DOM.pushBitrate.textContent = Utils.formatBitrate(info.pushBitrate);
        DOM.playBitrate.textContent = Utils.formatBitrate(info.playBitrate);
        DOM.streamDuration.textContent = Utils.formatDuration(info.duration);
        DOM.publisherIP.textContent = info.publisherIP || '-';
    },

    resetStreamInfo() {
        DOM.pushBitrate.textContent = '-';
        DOM.playBitrate.textContent = '-';
        DOM.streamDuration.textContent = '-';
        DOM.publisherIP.textContent = '-';
    },

    updateNodeDisplay() {
        const node = CONFIG.getCurrentNode();
        if (DOM.currentNodeName) {
            DOM.currentNodeName.textContent = node.name;
        }
        // 更新选择器选中状态
        if (DOM.nodeSelector) {
            const items = DOM.nodeSelector.querySelectorAll('.node-item');
            items.forEach((item, index) => {
                item.classList.toggle('active', index === CONFIG.currentNodeIndex);
            });
        }
    },

    initNodeSelector() {
        if (!DOM.nodeSelector) return;

        // 生成节点列表
        const list = DOM.nodeSelector.querySelector('.node-list');
        if (list) {
            list.innerHTML = NODES.map((node, index) => `
                <div class="node-item ${index === 0 ? 'active' : ''}" data-index="${index}">
                    <span class="node-name">${node.name}</span>
                </div>
            `).join('');

            // 绑定点击事件
            list.querySelectorAll('.node-item').forEach(item => {
                item.addEventListener('click', (e) => {
                    const index = parseInt(item.dataset.index);
                    NodeManager.switchTo(index, true);
                    DOM.nodeSelector.classList.remove('open');
                });
            });
        }

        // 点击当前节点显示/隐藏列表
        const current = DOM.nodeSelector.querySelector('.node-current');
        if (current) {
            current.addEventListener('click', () => {
                DOM.nodeSelector.classList.toggle('open');
            });
        }

        // 点击外部关闭列表
        document.addEventListener('click', (e) => {
            if (!DOM.nodeSelector.contains(e.target)) {
                DOM.nodeSelector.classList.remove('open');
            }
        });

        this.updateNodeDisplay();
    }
};

// ==========================================
// 节点管理模块
// ==========================================
const NodeManager = {
    switchTo(index, isManual = false) {
        if (index < 0 || index >= NODES.length) return;
        if (index === CONFIG.currentNodeIndex && !isManual) return;

        const oldNode = CONFIG.getCurrentNode();
        CONFIG.currentNodeIndex = index;
        CONFIG.nodeFailCount = 0;
        const newNode = CONFIG.getCurrentNode();

        state.isManualSwitch = isManual;

        Logger.info(`切换节点: ${oldNode.name} → ${newNode.name}`);
        UI.updateNodeDisplay();

        // 保存用户选择
        localStorage.setItem('srs-player-node', index.toString());

        // 如果正在直播，显示切换提示并重新连接
        if (state.isStreaming && state.player) {
            UI.setOverlay(true, `正在切换到 ${newNode.name}...`);
            Player.start();
        }
    },

    switchToNext() {
        const nextIndex = (CONFIG.currentNodeIndex + 1) % NODES.length;
        Logger.warn(`当前节点连接失败，尝试切换到: ${NODES[nextIndex].name}`);
        this.switchTo(nextIndex, false);
    },

    onConnectionFail() {
        CONFIG.nodeFailCount++;
        if (CONFIG.nodeFailCount >= CONFIG.nodeSwitchThreshold) {
            CONFIG.nodeFailCount = 0;
            this.switchToNext();
        }
    },

    onConnectionSuccess() {
        CONFIG.nodeFailCount = 0;
    },

    loadSavedNode() {
        const saved = localStorage.getItem('srs-player-node');
        if (saved !== null) {
            const index = parseInt(saved);
            if (index >= 0 && index < NODES.length) {
                CONFIG.currentNodeIndex = index;
            }
        }
    }
};

// ==========================================
// API 模块
// ==========================================
const API = {
    async fetchClients() {
        try {
            const response = await fetch(CONFIG.getApiUrl());
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return await response.json();
        } catch (error) {
            throw error;
        }
    },

    parseStreamInfo(data) {
        if (!data || !data.clients) {
            return { isStreaming: false, viewerCount: 0, streamInfo: {} };
        }

        const clients = data.clients;
        let publisher = null;
        let players = [];

        for (const client of clients) {
            const url = client.url || '';
            if (url.includes(CONFIG.streamName)) {
                if (client.publish) {
                    publisher = client;
                } else {
                    players.push(client);
                }
            }
        }

        const isStreaming = publisher !== null;
        const viewerCount = players.length;

        let streamInfo = {};
        if (publisher) {
            streamInfo = {
                pushBitrate: publisher.send_bytes_rate ? publisher.send_bytes_rate * 8 : 0,
                duration: publisher.alive,
                publisherIP: publisher.ip
            };
        }

        if (players.length > 0) {
            const totalRecvRate = players.reduce((sum, p) => sum + (p.recv_bytes_rate || 0), 0);
            streamInfo.playBitrate = totalRecvRate * 8 / players.length;
        }

        return { isStreaming, viewerCount, streamInfo };
    }
};

// ==========================================
// 播放器模块
// ==========================================
const Player = {
    start() {
        this.destroy();
        const node = CONFIG.getCurrentNode();

        // 1. 优先尝试使用 mpegts.js 播放 FLV (低延迟)
        if (mpegts.isSupported()) {
            const streamUrl = node.streamUrl;
            Logger.info(`正在连接 [${node.name}]: ${streamUrl}`);

            state.player = mpegts.createPlayer({
                type: 'flv',
                url: streamUrl,
                isLive: true,
                hasAudio: true,
                hasVideo: true
            }, {
                enableWorker: true,
                enableStashBuffer: false,
                stashInitialSize: 128,
                liveBufferLatencyChasing: true,
                liveBufferLatencyMaxLatency: 1.5,
                liveBufferLatencyMinRemain: 0.3
            });

            state.player.attachMediaElement(DOM.videoPlayer);
            state.player.load();

            state.player.on(mpegts.Events.ERROR, (type, detail, info) => {
                this.onError(type, detail, info);
            });

            state.player.on(mpegts.Events.LOADING_COMPLETE, () => {
                Logger.warn('流加载完成（可能已断开）');
            });

            state.player.play().catch(e => {
                Logger.warn('自动播放被阻止，请手动点击播放');
                UI.setOverlay(true, '点击播放');

                const playHandler = () => {
                    state.player.play();
                    DOM.videoPlayer.removeEventListener('click', playHandler);
                    const overlay = document.getElementById('videoOverlay');
                    if (overlay) overlay.onclick = null;
                };

                DOM.videoPlayer.addEventListener('click', playHandler);
                const overlay = document.getElementById('videoOverlay');
                if (overlay) {
                    overlay.onclick = playHandler;
                }
            });

            // 2. 如果不支持 mpegts.js (如 iOS Safari)，尝试原生播放 HLS
        } else if (DOM.videoPlayer.canPlayType('application/vnd.apple.mpegurl')) {
            const hlsUrl = node.hlsUrl;
            Logger.info(`检测到 iOS/Safari，使用 HLS 播放: ${hlsUrl}`);

            DOM.videoPlayer.src = hlsUrl;
            DOM.videoPlayer.load();

            // HLS 错误处理
            DOM.videoPlayer.onerror = () => {
                Logger.error('HLS 播放失败');
                if (state.isStreaming) {
                    NodeManager.onConnectionFail();
                    this.scheduleReconnect();
                }
            };

            DOM.videoPlayer.play().catch(e => {
                Logger.warn('自动播放被阻止，请手动点击播放');
                UI.setOverlay(true, '点击播放');
                // 修复：添加点击事件以触发播放
                const playHandler = () => {
                    DOM.videoPlayer.play();
                    DOM.videoPlayer.removeEventListener('click', playHandler);
                    // 同时移除遮罩层的点击事件
                    const overlay = document.getElementById('videoOverlay');
                    if (overlay) overlay.onclick = null;
                };

                DOM.videoPlayer.addEventListener('click', playHandler);
                // 也要给遮罩层绑定点击事件，因为遮罩层挡住了 video
                const overlay = document.getElementById('videoOverlay');
                if (overlay) {
                    overlay.onclick = playHandler;
                }
            });

        } else {
            Logger.error('您的浏览器不支持 FLV 或 HLS 播放');
            UI.setOverlay(true, '浏览器不支持此播放器');
            return;
        }

        // 通用事件监听
        DOM.videoPlayer.onplaying = () => {
            UI.setOverlay(false);
            NodeManager.onConnectionSuccess();
            state.hasLoggedWaiting = false;
        };

        DOM.videoPlayer.onwaiting = () => {
            if (!state.hasLoggedWaiting) {
                Logger.info('视频缓冲中...');
                state.hasLoggedWaiting = true;
            }
        };
    },

    onError(type, detail, info) {
        Logger.error(`播放错误: ${type} - ${detail}`);

        // 如果正在直播，尝试切换节点
        if (state.isStreaming) {
            NodeManager.onConnectionFail();
            this.scheduleReconnect();
        }
    },

    scheduleReconnect() {
        if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
        state.reconnectTimer = setTimeout(() => {
            if (state.isStreaming) {
                Logger.info('尝试重新连接...');
                this.start();
            }
        }, CONFIG.reconnectInterval);
    },

    destroy() {
        if (state.player) {
            state.player.pause();
            state.player.unload();
            state.player.detachMediaElement();
            state.player.destroy();
            state.player = null;
        }
        if (state.reconnectTimer) {
            clearTimeout(state.reconnectTimer);
            state.reconnectTimer = null;
        }
    }
};

// ==========================================
// 心跳管理模块 (Cloudflare Worker)
// ==========================================
const HeartbeatManager = {
    // 【重要】部署 Worker 后，将此 URL 替换为你自己的 Worker URL
    // 例如: 'https://srs-viewer-counter.your-name.workers.dev'
    WORKER_URL: 'https://count.277891.xyz',

    HEARTBEAT_INTERVAL: 10000, // 10秒发送一次
    clientId: null,
    timer: null,
    onlineCount: -1, // -1 表示未启用或获取失败

    init() {
        // 生成或读取唯一 Client ID
        let id = localStorage.getItem('srs-client-id');
        if (!id) {
            id = 'client-' + Math.random().toString(36).substr(2, 9) + '-' + Date.now();
            localStorage.setItem('srs-client-id', id);
        }
        this.clientId = id;

        // 如果配置了 URL，立即启动
        if (this.isValidUrl()) {
            this.start();
        }
    },

    isValidUrl() {
        return this.WORKER_URL && this.WORKER_URL.startsWith('http');
    },

    start() {
        this.stop();
        this.sendHeartbeat();
        this.timer = setInterval(() => this.sendHeartbeat(), this.HEARTBEAT_INTERVAL);

        // 页面关闭时发送离开请求
        window.addEventListener('beforeunload', () => this.leave());
    },

    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
        this.leave();
    },

    async sendHeartbeat() {
        if (!this.isValidUrl()) return;

        try {
            const response = await fetch(`${this.WORKER_URL}/heartbeat`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    clientId: this.clientId,
                    room: CONFIG.streamName
                })
            });
            const data = await response.json();
            if (data.success) {
                this.onlineCount = data.count;
                // 立即更新 UI
                UI.updateViewerCount(this.onlineCount);
            }
        } catch (e) {
            console.warn('Heartbeat failed:', e);
        }
    },

    leave() {
        if (!this.isValidUrl()) return;

        const data = JSON.stringify({
            clientId: this.clientId,
            room: CONFIG.streamName
        });
        // 使用 sendBeacon 保证页面卸载时能发出请求
        const blob = new Blob([data], { type: 'application/json' });
        navigator.sendBeacon(`${this.WORKER_URL}/leave`, blob);
    }
};

// ==========================================
// 应用主模块
// ==========================================
const App = {
    init() {
        // 加载保存的节点选择
        NodeManager.loadSavedNode();

        // 初始化心跳管理
        HeartbeatManager.init();

        Logger.success('SRS 直播播放器启动');
        const node = CONFIG.getCurrentNode();
        Logger.info(`当前节点: ${node.name}`);
        Logger.info(`视频源: ${node.streamUrl}`);

        UI.setOverlay(true, '等待直播开始...');
        UI.updateStreamStatus(false);
        UI.updateViewerCount(0);
        UI.resetStreamInfo();
        UI.initNodeSelector();

        this.startPolling();
    },

    startPolling() {
        this.poll();
        state.pollTimer = setInterval(() => this.poll(), CONFIG.pollInterval);
    },

    async poll() {
        try {
            const data = await API.fetchClients();
            this.handleStreamInfo(API.parseStreamInfo(data));
        } catch (error) {
            Logger.warn(`API 请求失败: ${error.message}`);
        }
    },

    handleStreamInfo(info) {
        const wasStreaming = state.isStreaming;
        state.isStreaming = info.isStreaming;

        UI.updateStreamStatus(info.isStreaming);

        // 如果心跳服务可用，使用心跳服务的统计；否则使用 SRS 的统计
        if (HeartbeatManager.onlineCount >= 0) {
            UI.updateViewerCount(HeartbeatManager.onlineCount);
        } else {
            UI.updateViewerCount(info.viewerCount);
        }

        if (info.isStreaming) {
            UI.updateStreamInfo(info.streamInfo);
        } else {
            UI.resetStreamInfo();
        }

        if (info.isStreaming && !wasStreaming) {
            Logger.success('检测到推流开始');
            Player.start();
        } else if (!info.isStreaming && wasStreaming) {
            Logger.warn('推流已停止');
            Player.destroy();
            UI.setOverlay(true, '直播已结束');
        }
    }
};

// ==========================================
// 启动
// ==========================================
document.addEventListener('DOMContentLoaded', () => {
    App.init();
    ScreenMode.init();
    ThemeManager.init();
});

// ==========================================
// 屏幕模式控制
// ==========================================
const ScreenMode = {
    isTheaterMode: false,

    init() {
        const theaterBtn = document.getElementById('theaterModeBtn');
        const fullscreenBtn = document.getElementById('fullscreenBtn');

        if (theaterBtn) {
            theaterBtn.addEventListener('click', () => this.toggleTheaterMode());
        }

        if (fullscreenBtn) {
            fullscreenBtn.addEventListener('click', () => this.toggleFullscreen());
        }

        document.addEventListener('keydown', (e) => {
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

            switch (e.key.toLowerCase()) {
                case 't':
                    this.toggleTheaterMode();
                    break;
                case 'f':
                    this.toggleFullscreen();
                    break;
                case 'escape':
                    if (this.isTheaterMode) {
                        this.toggleTheaterMode();
                    }
                    break;
            }
        });

        document.addEventListener('fullscreenchange', () => this.onFullscreenChange());
    },

    toggleTheaterMode() {
        this.isTheaterMode = !this.isTheaterMode;
        document.body.classList.toggle('theater-mode', this.isTheaterMode);

        const theaterBtn = document.getElementById('theaterModeBtn');
        const theaterBtnText = document.getElementById('theaterBtnText');

        if (theaterBtn && theaterBtnText) {
            theaterBtn.classList.toggle('active', this.isTheaterMode);
            theaterBtnText.textContent = this.isTheaterMode ? '✕ 退出' : '⛶ 网页全屏';
        }

        Logger.info(this.isTheaterMode ? '进入网页全屏' : '退出网页全屏');
    },

    toggleFullscreen() {
        const container = document.getElementById('videoContainer');

        if (!document.fullscreenElement) {
            container.requestFullscreen().catch(err => {
                Logger.error(`全屏失败: ${err.message}`);
            });
        } else {
            document.exitFullscreen();
        }
    },

    onFullscreenChange() {
        if (document.fullscreenElement) {
            Logger.info('进入全屏模式');
        } else {
            Logger.info('退出全屏模式');
        }
    }
};

// ==========================================
// 主题管理
// ==========================================
const ThemeManager = {
    currentTheme: 'dark',

    init() {
        const savedTheme = localStorage.getItem('srs-player-theme');
        if (savedTheme) {
            this.currentTheme = savedTheme;
        }

        this.applyTheme();

        const toggleBtn = document.getElementById('themeToggle');
        if (toggleBtn) {
            toggleBtn.addEventListener('click', () => this.toggle());
        }
    },

    applyTheme() {
        if (this.currentTheme === 'light') {
            document.body.setAttribute('data-theme', 'light');
        } else {
            document.body.removeAttribute('data-theme');
        }
        this.updateIcon();
    },

    updateIcon() {
        const icon = document.getElementById('themeIcon');
        if (icon) {
            icon.textContent = this.currentTheme === 'dark' ? '🌙' : '☀️';
        }
    },

    toggle() {
        this.currentTheme = this.currentTheme === 'dark' ? 'light' : 'dark';
        localStorage.setItem('srs-player-theme', this.currentTheme);
        this.applyTheme();
        Logger.info(`切换到${this.currentTheme === 'dark' ? '深色' : '浅色'}主题`);
    }
};
