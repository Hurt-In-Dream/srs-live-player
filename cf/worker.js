/**
 * SRS 直播播放器 - 在线人数统计 Worker
 * 使用 Cloudflare Workers + KV 实现心跳统计
 */

// 配置
const CONFIG = {
    // 心跳过期时间（秒）- Cloudflare KV 要求至少 60 秒
    HEARTBEAT_EXPIRE: 60,
    // 允许的来源域名（CORS）
    ALLOWED_ORIGINS: ['*'], // 生产环境建议改为你的域名
};

export default {
    async fetch(request, env, ctx) {
        // 处理 CORS 预检请求
        if (request.method === 'OPTIONS') {
            return handleCORS();
        }

        const url = new URL(request.url);
        const path = url.pathname;

        try {
            // 路由
            if (path === '/heartbeat' && request.method === 'POST') {
                return await handleHeartbeat(request, env);
            } else if (path === '/count' && request.method === 'GET') {
                return await handleGetCount(env);
            } else if (path === '/leave' && request.method === 'POST') {
                return await handleLeave(request, env);
            } else {
                return jsonResponse({ error: 'Not Found' }, 404);
            }
        } catch (error) {
            return jsonResponse({ error: error.message }, 500);
        }
    },

    // 定时清理过期心跳（可选，配合 Cron Trigger 使用）
    async scheduled(event, env, ctx) {
        await cleanupExpiredHeartbeats(env);
    }
};

/**
 * 处理心跳请求
 * POST /heartbeat
 * Body: { "clientId": "xxx", "room": "livestream" }
 */
async function handleHeartbeat(request, env) {
    const body = await request.json();
    const { clientId, room = 'default' } = body;

    if (!clientId) {
        return jsonResponse({ error: 'clientId is required' }, 400);
    }

    const now = Math.floor(Date.now() / 1000);
    const key = `heartbeat:${room}:${clientId}`;

    // 存储心跳，设置过期时间
    await env.VIEWER_KV.put(key, JSON.stringify({
        clientId,
        room,
        lastSeen: now
    }), {
        expirationTtl: CONFIG.HEARTBEAT_EXPIRE
    });

    // 获取当前在线人数
    const count = await getOnlineCount(env, room);

    return jsonResponse({
        success: true,
        count,
        clientId
    });
}

/**
 * 获取在线人数
 * GET /count?room=xxx
 */
async function handleGetCount(env) {
    const count = await getOnlineCount(env, 'default');
    return jsonResponse({ count });
}

/**
 * 处理离开请求
 * POST /leave
 * Body: { "clientId": "xxx", "room": "livestream" }
 */
async function handleLeave(request, env) {
    const body = await request.json();
    const { clientId, room = 'default' } = body;

    if (!clientId) {
        return jsonResponse({ error: 'clientId is required' }, 400);
    }

    const key = `heartbeat:${room}:${clientId}`;
    await env.VIEWER_KV.delete(key);

    const count = await getOnlineCount(env, room);
    return jsonResponse({ success: true, count });
}

/**
 * 获取指定房间的在线人数
 */
async function getOnlineCount(env, room) {
    const prefix = `heartbeat:${room}:`;
    const list = await env.VIEWER_KV.list({ prefix });
    return list.keys.length;
}

/**
 * 清理过期心跳（由 Cron Trigger 调用）
 */
async function cleanupExpiredHeartbeats(env) {
    const list = await env.VIEWER_KV.list({ prefix: 'heartbeat:' });
    const now = Math.floor(Date.now() / 1000);

    for (const key of list.keys) {
        const value = await env.VIEWER_KV.get(key.name, 'json');
        if (value && now - value.lastSeen > CONFIG.HEARTBEAT_EXPIRE) {
            await env.VIEWER_KV.delete(key.name);
        }
    }
}

/**
 * JSON 响应
 */
function jsonResponse(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
        }
    });
}

/**
 * 处理 CORS 预检请求
 */
function handleCORS() {
    return new Response(null, {
        status: 204,
        headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '86400',
        }
    });
}
