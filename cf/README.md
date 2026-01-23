# Cloudflare Worker 在线人数统计

基于 Cloudflare Workers + KV 的直播在线人数统计服务。

## 部署步骤

### 1. 安装 Wrangler CLI

```bash
npm install -g wrangler
```

### 2. 登录 Cloudflare

```bash
wrangler login
```

### 3. 创建 KV 命名空间

```bash
cd cf
wrangler kv:namespace create "VIEWER_KV"
```

执行后会输出类似：
```
{ binding = "VIEWER_KV", id = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" }
```

**复制这个 id**，然后编辑 `wrangler.toml`，替换 `id = "你的KV命名空间ID"`。

### 4. 部署 Worker

```bash
wrangler deploy
```

部署成功后会输出 Worker URL，类似：
```
https://srs-viewer-counter.你的用户名.workers.dev
```

### 5. 配置播放器

编辑 `js/main.js`，找到 `HeartbeatManager` 部分，修改 `WORKER_URL`：

```javascript
const HeartbeatManager = {
    WORKER_URL: 'https://srs-viewer-counter.你的用户名.workers.dev',
    // ...
};
```

## API 接口

### POST /heartbeat

发送心跳，表示用户正在观看。

**请求体：**
```json
{
    "clientId": "唯一用户标识",
    "room": "直播间ID（可选，默认 default）"
}
```

**响应：**
```json
{
    "success": true,
    "count": 5,
    "clientId": "xxx"
}
```

### GET /count

获取当前在线人数。

**响应：**
```json
{
    "count": 5
}
```

### POST /leave

用户离开时调用（可选）。

**请求体：**
```json
{
    "clientId": "唯一用户标识",
    "room": "直播间ID"
}
```

## 配置说明

在 `worker.js` 中可以修改：

```javascript
const CONFIG = {
    HEARTBEAT_EXPIRE: 30,  // 心跳过期时间（秒）
    ALLOWED_ORIGINS: ['*'], // CORS 允许的域名
};
```

## 费用

- **Workers 免费版**：每天 10 万次请求
- **KV 免费版**：每天 10 万次读取，1000 次写入

对于小型直播完全够用。
