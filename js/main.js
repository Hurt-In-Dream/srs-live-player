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
    // API 地址固定使用 EdgeOne CDN
    apiUrl: 'https://livecdn.277891.xyz/api/v1/clients/',

    // 直播流名称
    streamName: 'livestream',

    // 轮询间隔 (ms)
    pollInterval: 3000,

    // 重连间隔 (ms)
    reconnectInterval: 5000,

    // 当前选中的节点索引
    currentNodeIndex: 0,

    // 节点故障计数
    nodeFailCount: 0,

    // 自动切换阈值（连续失败次数）
    nodeSwitchThreshold: 3,

    getStreamUrl() {
        return NODES[this.currentNodeIndex].streamUrl;
    },

    getCurrentNode() {
        return NODES[this.currentNodeIndex];
    },

    getApiUrl() {
        // 添加时间戳防止缓存
        return `${this.apiUrl}?t=${Date.now()}`;
    }
};

// ==========================================
// DOM 元素引用
// ==========================================
const DOM = {
    videoPlayer: document.getElementById('videoPlayer'),
    statusIndicator: document.getElementById('statusIndicator'),
    statusText: document.getElementById('statusText'),
    viewerCount: document.getElementById('viewerCount'),
    pushStatus: document.getElementById('pushStatus'),
    onlineViewers: document.getElementById('onlineViewers'),
    pushBitrate: document.getElementById('pushBitrate'),
    playBitrate: document.getElementById('playBitrate'),
    streamDuration: document.getElementById('streamDuration'),
    logContent: document.getElementById('logContent'),
    videoOverlay: document.getElementById('videoOverlay'),
    overlayText: document.getElementById('overlayText'),
    nodeSelector: document.getElementById('nodeSelector'),
    currentNodeName: document.getElementById('currentNodeName'),
    theaterModeBtn: document.getElementById('theaterModeBtn'),
    fullscreenBtn: document.getElementById('fullscreenBtn'),
    appContainer: document.getElementById('appContainer'),
    videoSection: document.getElementById('videoSection'),
    videoContainer: document.getElementById('videoContainer'),
    videoWrapper: document.querySelector('.video-wrapper'),
    dataPanel: document.getElementById('dataPanel'),
    statusBar: document.getElementById('statusBar')
};

// ==========================================
// 状态管理
// ==========================================
const state = {
    isStreaming: false,
    player: null,
    pollTimer: null,
    reconnectTimer: null,
    hasLoggedWaiting: false,
    isManualSwitch: false
};

// ==========================================
// 日志模块
// ==========================================
const Logger = {
    log(message, type = 'info') {
        const now = new Date().toLocaleTimeString();
        const el = document.createElement('div');
        el.className = `log-entry log-${type}`;
        el.innerHTML = `<span class="log-time">[${now}]</span> ${message}`;

        DOM.logContent.appendChild(el);
        DOM.logContent.scrollTop = DOM.logContent.scrollHeight;

        // 限制日志数量
        if (DOM.logContent.children.length > 100) {
            DOM.logContent.removeChild(DOM.logContent.firstChild);
        }
    },
    info(msg) { this.log(msg, 'info'); },
    success(msg) { this.log(msg, 'success'); },
    warn(msg) { this.log(msg, 'warn'); },
    error(msg) { this.log(msg, 'error'); }
};

// ==========================================
// 工具函数
// ==========================================
const Utils = {
    formatBitrate(bitrate) {
        if (!bitrate) return '0 Kbps';
        return (bitrate / 1000).toFixed(0) + ' Kbps';
    },

    formatDuration(seconds) {
        if (!seconds) return '00:00:00';
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        const s = Math.floor(seconds % 60);
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
};

// ==========================================
// UI 更新模块
// ==========================================
const UI = {
    setOverlay(show, text = '') {
        DOM.videoOverlay.style.display = show ? 'flex' : 'none';
        if (text) DOM.overlayText.textContent = text;
    },

    updateStreamStatus(isOnline) {
        const indicator = DOM.statusIndicator;
        const text = DOM.statusText;
        const pushStatus = DOM.pushStatus;

        if (isOnline) {
            indicator.classList.remove('offline');
            indicator.classList.add('online');

            text.textContent = '直播中';

            pushStatus.textContent = '在线';
            pushStatus.classList.remove('offline');
            pushStatus.classList.add('online');
        } else {
            indicator.classList.remove('online');
            indicator.classList.add('offline');

            text.textContent = '未开播';

            pushStatus.textContent = '离线';
            pushStatus.classList.remove('online');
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
        // 已移除推流端 IP 更新
    },

    resetStreamInfo() {
        DOM.pushBitrate.textContent = '-';
        DOM.playBitrate.textContent = '-';
        DOM.streamDuration.textContent = '-';
        // 已移除推流端 IP 重置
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
                duration: publisher.alive
                // publisherIP 已移除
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

        // 1. 优先尝试原生播放 HLS (兼容性最好，支持 CDN 缓存)
        if (DOM.videoPlayer.canPlayType('application/vnd.apple.mpegurl')) {
            const hlsUrl = node.hlsUrl;
            Logger.info(`使用 HLS 播放: ${hlsUrl}`);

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
                // 添加点击事件以触发播放
                const playHandler = () => {
                    DOM.videoPlayer.play();
                    DOM.videoPlayer.removeEventListener('click', playHandler);
                    const overlay = document.getElementById('videoOverlay');
                    if (overlay) overlay.onclick = null;
                };

                DOM.videoPlayer.addEventListener('click', playHandler);
                const overlay = document.getElementById('videoOverlay');
                if (overlay) overlay.onclick = playHandler;
            });

            // 2. 如果不支持 HLS (如 PC Chrome)，使用 mpegts.js 播放 FLV
        } else if (mpegts.isSupported()) {
            const streamUrl = node.streamUrl;
            Logger.info(`浏览器不支持原生 HLS，降级使用 FLV: ${streamUrl}`);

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
                if (overlay) overlay.onclick = playHandler;
            });

        } else {
            Logger.error('您的浏览器不支持 HLS 或 FLV 播放');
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
// WebSocket 管理模块 (实时在线人数)
// ==========================================
const WebSocketManager = {
    // WebSocket 地址 (生产环境请改为 wss://livecdn.277891.xyz/ws)
    WS_URL: 'wss://livecdn.277891.xyz/ws',

    ws: null,
    reconnectTimer: null,
    onlineCount: -1,

    init() {
        this.connect();

        // 页面可见性变化时检查连接
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                this.checkConnection();
            }
        });
    },

    connect() {
        if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
            return;
        }

        try {
            this.ws = new WebSocket(this.WS_URL);

            this.ws.onopen = () => {
                Logger.info('WebSocket 已连接');
                this.stopReconnect();
            };

            this.ws.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data);
                    if (data.type === 'count') {
                        this.onlineCount = data.count;
                        UI.updateViewerCount(this.onlineCount);
                    }
                } catch (e) {
                    console.warn('WebSocket message error:', e);
                }
            };

            this.ws.onclose = () => {
                // Logger.warn('WebSocket 已断开');
                this.scheduleReconnect();
            };

            this.ws.onerror = (error) => {
                // Logger.error('WebSocket 错误');
            };

        } catch (e) {
            console.error('WebSocket init failed:', e);
            this.scheduleReconnect();
        }
    },

    checkConnection() {
        if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
            this.connect();
        }
    },

    scheduleReconnect() {
        if (this.reconnectTimer) return;
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
        }, 5000);
    },

    stopReconnect() {
        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }
    }
};

// ==========================================
// 应用主模块
// ==========================================
const App = {
    init() {
        // 加载保存的节点选择
        NodeManager.loadSavedNode();

        // 初始化 WebSocket
        WebSocketManager.init();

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

        // 如果 WebSocket 可用，使用 WebSocket 的统计；否则使用 SRS 的统计
        if (WebSocketManager.onlineCount >= 0) {
            UI.updateViewerCount(WebSocketManager.onlineCount);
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
// 屏幕模式模块 (网页全屏/真全屏)
// ==========================================
const ScreenMode = {
    init() {
        if (DOM.theaterModeBtn) {
            DOM.theaterModeBtn.addEventListener('click', () => this.toggleTheaterMode());
        }
        if (DOM.fullscreenBtn) {
            DOM.fullscreenBtn.addEventListener('click', () => this.toggleFullscreen());
        }

        // 监听全屏变化
        document.addEventListener('fullscreenchange', () => {
            if (!document.fullscreenElement) {
                // 退出全屏时，恢复之前的状态
            }
        });

        // 键盘快捷键
        document.addEventListener('keydown', (e) => {
            if (e.key.toLowerCase() === 't') {
                this.toggleTheaterMode();
            } else if (e.key.toLowerCase() === 'f') {
                this.toggleFullscreen();
            } else if (e.key === 'Escape') {
                if (document.body.classList.contains('theater-mode')) {
                    this.toggleTheaterMode();
                }
            }
        });
    },

    toggleTheaterMode() {
        document.body.classList.toggle('theater-mode');
        const isTheater = document.body.classList.contains('theater-mode');
        const btnText = document.getElementById('theaterBtnText');
        if (btnText) {
            btnText.textContent = isTheater ? '⛶ 退出网页全屏' : '⛶ 网页全屏';
        }
    },

    toggleFullscreen() {
        if (!document.fullscreenElement) {
            DOM.videoWrapper.requestFullscreen().catch(err => {
                Logger.error(`无法进入全屏: ${err.message}`);
            });
        } else {
            document.exitFullscreen();
        }
    }
};

// ==========================================
// 主题管理模块
// ==========================================
const ThemeManager = {
    init() {
        const toggleBtn = document.getElementById('themeToggle');
        const themeIcon = document.getElementById('themeIcon');

        // 读取保存的主题
        const savedTheme = localStorage.getItem('srs-player-theme') || 'dark';
        this.setTheme(savedTheme);

        toggleBtn.addEventListener('click', () => {
            const currentTheme = document.documentElement.getAttribute('data-theme');
            const newTheme = currentTheme === 'light' ? 'dark' : 'light';
            this.setTheme(newTheme);
        });
    },

    setTheme(theme) {
        document.documentElement.setAttribute('data-theme', theme);
        localStorage.setItem('srs-player-theme', theme);

        const themeIcon = document.getElementById('themeIcon');
        if (themeIcon) {
            themeIcon.textContent = theme === 'light' ? '☀️' : '🌙';
        }
    }
};

// 启动应用
document.addEventListener('DOMContentLoaded', () => {
    ScreenMode.init();
    ThemeManager.init();
    App.init();
});
