/**
 * SRS 直播播放器 - WebSocket 服务端
 * 功能：
 * 1. 实时统计在线人数 (WebSocket 连接数)
 * 2. 轮询 SRS API 获取流状态 (代替前端轮询，减轻服务器压力)
 * 3. 广播数据给所有客户端
 */

const WebSocket = require('ws');
const http = require('http');
const axios = require('axios');

// 配置
const PORT = 3000;
const SRS_API_URL = 'http://127.0.0.1:1985/api/v1/clients/'; // SRS 内部 API 地址
const STREAM_NAME = 'livestream'; // 流名称
const POLL_INTERVAL = 3000; // SRS API 轮询间隔 (3秒)
const HEARTBEAT_INTERVAL = 30000; // WebSocket 心跳间隔

// 缓存最新的流信息
let currentStreamInfo = {
    isStreaming: false,
    viewerCount: 0, // SRS 统计的观众数 (仅作参考)
    streamInfo: {
        pushBitrate: 0,
        playBitrate: 0,
        duration: 0
    }
};

// 创建 HTTP 服务
const server = http.createServer((req, res) => {
    if (req.url === '/count') {
        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
        });
        res.end(JSON.stringify({
            wsCount: wss.clients.size,
            srsInfo: currentStreamInfo
        }));
    } else {
        res.writeHead(200);
        res.end('WebSocket Server is running');
    }
});

// 创建 WebSocket 服务
const wss = new WebSocket.Server({ server });

// 广播数据给所有客户端
function broadcast() {
    const data = JSON.stringify({
        type: 'update',
        data: {
            onlineCount: wss.clients.size, // 实时在线人数 (WebSocket 连接数)
            ...currentStreamInfo // 合并流信息
        }
    });

    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(data);
        }
    });
}

// 轮询 SRS API
async function pollSRS() {
    try {
        const response = await axios.get(SRS_API_URL, { timeout: 2000 });
        const data = response.data;

        if (!data || !data.clients) {
            currentStreamInfo.isStreaming = false;
        } else {
            const clients = data.clients;
            let publisher = null;
            let players = [];

            for (const client of clients) {
                const url = client.url || '';
                if (url.includes(STREAM_NAME)) {
                    if (client.publish) {
                        publisher = client;
                    } else {
                        players.push(client);
                    }
                }
            }

            if (publisher) {
                currentStreamInfo.isStreaming = true;

                // 获取推流码率 (优先使用 kbps.recv_30s)
                let pushBitrate = 0;
                if (publisher.kbps && publisher.kbps.recv_30s) {
                    pushBitrate = publisher.kbps.recv_30s * 1000;
                } else if (publisher.recv_bytes_rate) {
                    pushBitrate = publisher.recv_bytes_rate * 8;
                }

                currentStreamInfo.streamInfo = {
                    pushBitrate: pushBitrate,
                    duration: publisher.alive || 0
                };

                // 计算播放码率
                // 优先使用 kbps.send_30s
                if (players.length > 0) {
                    let totalBitrate = 0;
                    let validPlayers = 0;

                    players.forEach(p => {
                        let bitrate = 0;
                        if (p.kbps && p.kbps.send_30s) {
                            bitrate = p.kbps.send_30s * 1000;
                        } else if (p.send_bytes_rate) {
                            bitrate = p.send_bytes_rate * 8;
                        }

                        if (bitrate > 0) {
                            totalBitrate += bitrate;
                            validPlayers++;
                        }
                    });

                    if (validPlayers > 0) {
                        currentStreamInfo.streamInfo.playBitrate = totalBitrate / validPlayers;
                    } else {
                        // 如果所有播放端都没有码率数据 (罕见)，回退到推流码率
                        currentStreamInfo.streamInfo.playBitrate = pushBitrate;
                    }
                } else {
                    // 如果没有播放端 (说明全是 HLS 且 SRS 没统计到)，回退到推流码率
                    currentStreamInfo.streamInfo.playBitrate = pushBitrate;
                }
            } else {
                currentStreamInfo.isStreaming = false;
            }

            currentStreamInfo.viewerCount = players.length;
        }
    } catch (error) {
        console.error('SRS API Poll Error:', error.message);
        // 出错时不更新 isStreaming，防止闪烁
    }

    // 每次轮询后广播一次
    broadcast();
}

// 启动轮询
setInterval(pollSRS, POLL_INTERVAL);

// WebSocket 连接处理
wss.on('connection', (ws, req) => {
    const ip = req.socket.remoteAddress;
    // console.log(`Client connected: ${ip}, Total: ${wss.clients.size}`);

    // 连接成功后立即发送一次当前状态
    ws.send(JSON.stringify({
        type: 'update',
        data: {
            onlineCount: wss.clients.size,
            ...currentStreamInfo
        }
    }));

    // 触发一次广播 (因为人数变了)
    broadcast();

    // 心跳检测
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('close', () => {
        // console.log(`Client disconnected, Total: ${wss.clients.size - 1}`);
        // 稍微延迟一下广播，确保 size 更新
        setTimeout(broadcast, 100);
    });

    ws.on('error', (err) => {
        console.error('WebSocket error:', err);
    });
});

// 定时心跳检测，清理死连接
const interval = setInterval(() => {
    wss.clients.forEach(ws => {
        if (ws.isAlive === false) return ws.terminate();

        ws.isAlive = false;
        ws.ping();
    });
}, HEARTBEAT_INTERVAL);

wss.on('close', () => {
    clearInterval(interval);
});

// 启动服务
server.listen(PORT, () => {
    console.log(`WebSocket Server running on port ${PORT}`);
    console.log(`Polling SRS API at ${SRS_API_URL}`);
});
