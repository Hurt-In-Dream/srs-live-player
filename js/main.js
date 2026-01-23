/**
 * SRS 直播播放器 - 业务逻辑
 * 功能：FLV/HLS 视频播放、WebSocket 实时状态同步、多节点切换
 */

// ==========================================
// 节点配置（仅视频流，API 固定使用 EdgeOne）
// ==========================================
const NODES = [
    {
        id: 'esa',
        name: 'ESA 加速 (默认)',
        streamUrl: 'https://liveesa.277891.xyz/live/livestream.flv',
        hlsUrl: 'https://liveesa.277891.xyz/live/livestream.m3u8'
    },
    {
        id: 'edgeone',
        name: 'EdgeOne 加速',
        streamUrl: 'https://livecdn.277891.xyz/live/livestream.flv',
        hlsUrl: 'https://livecdn.277891.xyz/live/livestream.m3u8'
    }
];

// ==========================================
// 配置项
// ==========================================
const CONFIG = {
    // 直播流名称
    streamName: 'livestream',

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
    }
};

// ==========================================
// DOM 元素引用
// ==========================================
const DOM = {
    get videoPlayer() { return document.getElementById('videoPlayer'); },
    get statusIndicator() { return document.getElementById('statusIndicator'); },
    get statusText() { return document.getElementById('statusText'); },
    get viewerCount() { return document.getElementById('viewerCount'); },
    get pushStatus() { return document.getElementById('pushStatus'); },
    get onlineViewers() { return document.getElementById('onlineViewers'); },
    get streamDuration() { return document.getElementById('streamDuration'); },
    get logContent() { return document.getElementById('logContent'); },
    get videoOverlay() { return document.getElementById('videoOverlay'); },
    get overlayText() { return document.getElementById('overlayText'); },
    get nodeSelector() { return document.getElementById('nodeSelector'); },
    get currentNodeName() { return document.getElementById('currentNodeName'); },
    get theaterModeBtn() { return document.getElementById('theaterModeBtn'); },
    get fullscreenBtn() { return document.getElementById('fullscreenBtn'); },
    get appContainer() { return document.getElementById('appContainer'); },
    get videoSection() { return document.getElementById('videoSection'); },
    get videoContainer() { return document.getElementById('videoContainer'); },
    get videoWrapper() { return document.querySelector('.video-wrapper'); },
    get dataPanel() { return document.getElementById('dataPanel'); },
    get statusBar() { return document.getElementById('statusBar'); }
};

// ==========================================
// 状态管理
// ==========================================
const state = {
    isStreaming: false,
    player: null,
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
        DOM.streamDuration.textContent = Utils.formatDuration(info.duration);
    },

    resetStreamInfo() {
        DOM.streamDuration.textContent = '-';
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
// WebSocket 管理模块 (实时在线人数 + 流状态)
// ==========================================
const WebSocketManager = {
    // WebSocket 地址 (生产环境请改为 wss://livecdn.277891.xyz/ws)
    WS_URL: 'wss://livecdn.277891.xyz/ws',

    ws: null,
    reconnectTimer: null,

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
                    const msg = JSON.parse(event.data);

                    // 处理服务端广播的数据
                    if (msg.type === 'update' && msg.data) {
                        this.handleUpdate(msg.data);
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

    handleUpdate(data) {
        // 1. 更新在线人数
        UI.updateViewerCount(data.onlineCount);

        // 2. 更新流状态
        const wasStreaming = state.isStreaming;
        state.isStreaming = data.isStreaming;

        UI.updateStreamStatus(data.isStreaming);

        if (data.isStreaming) {
            UI.updateStreamInfo(data.streamInfo);
        } else {
            UI.resetStreamInfo();
        }

        // 3. 处理推流开始/停止事件
        if (data.isStreaming && !wasStreaming) {
            Logger.success('检测到推流开始');
            Player.start();
        } else if (!data.isStreaming && wasStreaming) {
            Logger.warn('推流已停止');
            Player.destroy();
            UI.setOverlay(true, '直播已结束');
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

// ==========================================
// 应用主模块
// ==========================================
const APP_VERSION = '1.0.3';

const App = {
    init() {
        // 版本检查与缓存清理
        this.checkVersion();

        // 加载保存的节点选择
        NodeManager.loadSavedNode();

        // 初始化 WebSocket
        WebSocketManager.init();

        Logger.success(`SRS 直播播放器启动 v${APP_VERSION}`);
        const node = CONFIG.getCurrentNode();
        Logger.info(`当前节点: ${node.name}`);
        Logger.info(`视频源: ${node.streamUrl}`);

        UI.setOverlay(true, '等待直播开始...');
        UI.updateStreamStatus(false);
        UI.updateViewerCount(0);
        UI.resetStreamInfo();
        UI.initNodeSelector();
    },

    checkVersion() {
        const savedVersion = localStorage.getItem('app_version');
        if (savedVersion !== APP_VERSION) {
            console.log(`Version mismatch: ${savedVersion} -> ${APP_VERSION}. Clearing cache...`);
            // 清除所有本地存储
            localStorage.clear();
            // 保存新版本号
            localStorage.setItem('app_version', APP_VERSION);
            // 强制刷新页面以确保所有资源都是最新的
            // 注意：reload(true) 在某些现代浏览器中可能已被废弃，但仍值得一试
            // 或者依靠 index.html 中的 meta 标签和 query param
            // 这里我们只做一次刷新，避免死循环（因为已经写入了新版本号）
            window.location.reload(true);
        }
    }
};

// 启动应用
document.addEventListener('DOMContentLoaded', () => {
    ScreenMode.init();
    ThemeManager.init();
    App.init();
});
