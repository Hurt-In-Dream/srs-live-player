# SRS 直播播放器

一个基于 SRS 的 FLV 直播流播放器，支持实时状态监控、在线人数统计和多节点切换。

## 功能特性

- **FLV 直播播放** - 基于 mpegts.js，支持低延迟直播
- **实时状态检测** - 自动检测推流状态，显示在线/离线
- **在线人数统计** - 实时显示观众人数
- **多节点切换** - 支持 CDN 加速节点和源站直连
- **自动故障转移** - 节点连接失败自动切换到备用节点
- **网页全屏** - 支持网页全屏和原生全屏模式
- **深色/浅色主题** - 一键切换主题，自动记住选择
- **流信息展示** - 显示推流码率、播放码率、推流时长、推流端 IP

## 技术栈

- HTML5 / CSS3 / JavaScript (原生)
- [mpegts.js](https://github.com/xqq/mpegts.js) - FLV 播放器
- [霞鹜文楷](https://github.com/lxgw/LxgwWenKai) - 字体

## 快速开始

### 1. 克隆项目

```bash
git clone https://github.com/YOUR_USERNAME/srs-live-player.git
cd srs-live-player
```

### 2. 配置

编辑 `js/main.js`，修改节点配置：

```javascript
const NODES = [
    {
        id: 'edgeone',
        name: 'EdgeOne 加速',
        streamUrl: 'https://your-cdn-domain.com/live/livestream.flv'
    },
    {
        id: 'origin',
        name: '源站直连',
        streamUrl: 'https://your-origin-domain.com:8088/live/livestream.flv'
    }
];

const CONFIG = {
    apiUrl: 'https://your-api-domain.com/api/v1/clients/',
    // ...
};
```

### 3. 运行

使用任意 HTTP 服务器运行：

```bash
# 使用 Node.js http-server
npx http-server -p 8080

# 或使用 Python
python -m http.server 8080
```

访问 http://localhost:8080

## 快捷键

| 快捷键 | 功能 |
|--------|------|
| `T` | 网页全屏 |
| `F` | 原生全屏 |
| `Esc` | 退出网页全屏 |

## 目录结构

```
.
├── index.html          # 入口文件
├── css/
│   └── style.css       # 样式表
├── js/
│   └── main.js         # 业务逻辑
└── README.md
```

## 部署

### EdgeOne Pages

1. Fork 本项目
2. 在 EdgeOne Pages 控制台创建项目
3. 连接 GitHub 仓库
4. 自动部署完成

### Cloudflare Pages

1. Fork 本项目
2. 在 Cloudflare Pages 创建项目
3. 连接 GitHub 仓库
4. 构建命令留空，输出目录设为 `/`

### Vercel / Netlify

直接导入 GitHub 仓库即可，无需构建配置。

## SRS 服务端配置

需要配置 SRS 的 HTTP-FLV 和 API：

```nginx
# Nginx 反向代理配置示例
server {
    listen 8088 ssl;
    server_name live.example.com;

    # FLV 流代理
    location /live/ {
        proxy_pass http://127.0.0.1:8080/live/;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
    }

    # API 代理
    location /api/ {
        proxy_pass http://127.0.0.1:1985/api/;
        
        # 处理 CORS 预检请求
        if ($request_method = 'OPTIONS') {
            add_header 'Access-Control-Allow-Origin' '*';
            add_header 'Access-Control-Allow-Methods' 'GET, POST, OPTIONS';
            add_header 'Access-Control-Allow-Headers' 'Content-Type';
            return 204;
        }
        
        add_header 'Access-Control-Allow-Origin' '*';
    }
}
```

## 许可证

MIT License
