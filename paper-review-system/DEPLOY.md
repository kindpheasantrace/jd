# 论文智能校对审稿系统 V2.0 —— 部署指南

V2.0 引入了一个**轻量后端**（FastAPI + SQLite），把登录鉴权、AI 调用、知识库集中到服务端，
浏览器只负责交互与显示。本指南说明如何把整套服务跑起来。

---

## 架构与边界（先读这段）

| 项 | V2.0 现状 |
|---|---|
| 登录 | **真登录**：编辑部统一账号（默认 `editor` / `123456`），服务端签发 HMAC token；无用户表、不区分个人 |
| AI 调用 | 浏览器**不再直连** DeepSeek，由后端 `/api/ai/chat` 代理转发；**Key 仅存于服务端环境变量，浏览器永远拿不到** |
| 知识库 | **集中存储于服务端 SQLite**，人人一致；每次写入全局 `version +1`，前端登录后自动检测并同步最新库 |
| 稿件 / 校对结果 | **仅存浏览器本地**（localStorage + IndexedDB），不落服务端、换设备不带走；登出或使用后导出即丢弃 |
| 数据安全 | Key 服务端隔离、知识库脱敏集中管控；稿件不出浏览器（仅送 AI 时经代理，建议配合脱敏流程） |

> 适用：编辑部内网/单机集中部署、统一 API、知识库集中同步。
> 不适用：细粒度多用户权限、稿件长期集中留存（如需请后续接入独立稿件库）。

---

## 一、环境变量（必看）

复制 `.env.example` 为 `.env` 并填写：

```bash
cp .env.example .env
```

| 变量 | 必填 | 说明 |
|---|---|---|
| `DEEPSEEK_API_KEY` | ✅ | 编辑部**统一** DeepSeek Key，仅服务端使用 |
| `DEEPSEEK_BASE_URL` | 否 | 默认 `https://api.deepseek.com` |
| `DEEPSEEK_MODEL` | 否 | 默认 `deepseek-chat` |
| `APP_USERNAME` / `APP_PASSWORD` | 否 | 统一登录账密，默认 `editor` / `123456` |
| `ADMIN_PASSWORD` | 否 | 知识库编辑管理员口令，默认 `admin123` |
| `JWT_SECRET` | 否 | token 签名密钥，**生产务必改成随机长串** |
| `TOKEN_TTL` | 否 | token 有效期（秒），默认 `43200`（12 小时） |
| `KB_DB_PATH` | 否 | 知识库 SQLite 路径，默认 `backend/kb.db`；容器部署建议 `/data/kb.db` |
| `STATIC_DIR` | 否 | 前端静态目录，默认 `backend` 的父目录 |

> **方式零（最省事，无需改环境变量 / 重启）：界面内配置 Key**
> 部署启动后，任何账号登录 → 进入「后台管理」→ 点击「🔑 管理员验证」输入管理员口令（默认 `admin123`）→ 在「🤖 AI 接口配置（服务端）」卡片填入 DeepSeek API Key 并保存。**Key 仅存于服务端数据库，浏览器永不回传明文**（界面仅显示如 `sk-abcd...wxyz` 的脱敏掩码），保存后立即生效，无需重启。
> 该界面配置优先级高于环境变量：有界面配置则用界面配置，否则回退到 `DEEPSEEK_API_KEY` 环境变量。

---

## 二、方式 A：Docker（推荐，最省事）

项目自带 `Dockerfile`（基于 `python:3.11-slim`，启动 `uvicorn`）：

```bash
cd paper-review-system
docker build -t paper-review .

# 挂载 /data 持久化知识库；通过 .env 注入 Key
docker run -d --name paper-review \
  -p 8000:8000 \
  --env-file .env \
  -v paper-kb:/data \
  paper-review
```

浏览器访问 `http://服务器IP:8000`。升级时重新 `docker build` 并重启容器，
只要 `/data` 卷保留，知识库内容不丢。

---

## 三、方式 B：直接跑 Python（无需 Docker）

```bash
cd paper-review-system
pip install -r requirements.txt
export $(grep -v '^#' .env | xargs)   # 或直接 source .env / 手动 export
uvicorn backend.main:app --host 0.0.0.0 --port 8000
```

服务启动后访问 `http://localhost:8000`。首次启动会自动建库并写入 5 类默认知识库。

> 反向代理（Nginx）建议：把 `/` 反代到 `127.0.0.1:8000`，并开启对 `.js/.css` 的
> `Cache-Control: no-cache`，避免前端缓存旧版本。

---

## 四、登录与使用

1. 打开站点 → 输入统一账号 `editor` / `123456` 登录；
2. 登录后系统自动拉取最新知识库（5 类：校对规范库 / 录用案例库 / 拒稿缺陷库 / 期刊规则库 / 英文润色库）；
3. 上传 `.docx` 原稿 → 开始校对 / 审稿 / 英文润色（AI 调用经服务端代理）；
4. 完成后导出结果（Word / 报告），结果仅存本地、不回传服务端；
5. 登出会清空浏览器内的稿件与本地数据，知识库保留在服务端。

### 知识库编辑（仅管理员）

普通成员只读。要改动知识库，在「知识库」页点击「管理员验证」，输入 `ADMIN_PASSWORD`
（默认 `admin123`）即可新增/编辑/删除条目。任意改动后全局 `version` 自增，其他已登录成员下次刷新会自动同步。

### 知识库文件导入（Markdown / Word / PDF / TXT）

除逐条手工录入外，管理员可在某知识库的「编辑」弹窗中点「📁 上传文件导入」，直接把规范文档批量导入为条目。支持格式与拆分规则：

| 格式 | 扩展名 | 拆分规则（每条=一个知识条目） |
|---|---|---|
| 纯文本 | `.txt` | 按行拆分，每行一条 |
| Markdown | `.md` | 按标题（`#`/`##`/`###`…）分段，标题作条目标题、正文作内容；无标题时按空行分段 |
| Word | `.docx` | 按"标题"样式分段（标题作条目标题）；无标题时每个非空段落一条 |
| PDF | `.pdf` | 按页拆分，每页全文作内容、首行作标题 |

- 勾选「导入前清空本库」即 `replace` 模式（整库替换为新内容）；不勾选为 `append`（追加）。
- 导入走 `POST /api/kb/{id}/import`（multipart，仅管理员），服务端解析、写入并 `version+1`，全员自动同步。
- 不支持的格式返回 400；`.doc`（旧版 Word）需先另存为 `.docx`。

---

## 五、健康检查与排错

- 健康检查：`GET /api/health` 返回 `{"status":"ok","kbVersion":N}`。
- AI 状态：`GET /api/ai/status`（需登录）返回 `{"configured":true,"model":"..."}`；
  若 `configured=false`，说明 `DEEPSEEK_API_KEY` 未正确注入。
- 知识库版本：`GET /api/kb/version`（需登录）。
- 日志：uvicorn 控制台会打印登录、知识库读写、AI 代理请求状态，便于排查。

---

## 六、升级 / 回滚

- 升级：重新 `docker build` 或重新拉代码后重启；前端无迁移脚本，旧版本字段向后兼容。
- 知识库迁移：把 `KB_DB_PATH` 指向的 `.db` 文件整体备份/恢复即可。
- 重置知识库：删除 `.db` 文件后重启，系统会重新写入 5 类默认库（**原有自定义内容将丢失**）。
