/**
 * SRS 直播播放器 - WebSocket 在线人数统计服务
 * 功能：实时统计在线人数，毫秒级延迟
 */

const WebSocket = require('ws');
const http = require('http');

// 配置
const PORT = 3000;
const HEARTBEAT_INTERVAL = 30000; // 30秒心跳检测

// 创建 HTTP 服务（用于健康检查或简单的 HTTP API）
const server = http.createServer((req, res) => {
    if (req.url === '/count') {
        res.writeHead(200, {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*'
        });
        res.end(JSON.stringify({ count: wss.clients.size }));
    } else {
        res.writeHead(200);
        res.end('WebSocket Server is running');
    }
});

// 创建 WebSocket 服务
const wss = new WebSocket.Server({ server });

// 广播在线人数
function broadcastCount() {
    const count = wss.clients.size;
    const message = JSON.stringify({ type: 'count', count });

    wss.clients.forEach(client => {
        if (client.readyState === WebSocket.OPEN) {
            client.send(message);
        }
    });
}

wss.on('connection', (ws, req) => {
    // 获取客户端 IP（可选，用于日志）
    const ip = req.socket.remoteAddress;
    console.log(`Client connected: ${ip}, Total: ${wss.clients.size}`);

    // 立即发送当前人数
    ws.send(JSON.stringify({ type: 'count', count: wss.clients.size }));

    // 广播给其他人
    broadcastCount();

    // 心跳检测
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });

    ws.on('close', () => {
        console.log(`Client disconnected, Total: ${wss.clients.size - 1}`); // size 还没减
        // 稍微延迟一下广播，确保 size 更新
        setTimeout(broadcastCount, 100);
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
});
