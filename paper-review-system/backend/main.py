"""论文智能校对审稿系统 —— 轻量后端。

职责（刻意保持最小）：
1. 统一账号登录 / 管理员口令登录（签发 token）
2. 知识库集中存储（SQLite），人人一致、可同步
3. AI 代理：转发到 DeepSeek，Key 仅在服务端，支持流式
4. 托管前端静态文件（同源，免 CORS）
"""
import json
import os

import httpx
from fastapi import FastAPI, Depends, Header, HTTPException, Request, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import auth, db
from .config import (
    DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, DEEPSEEK_MODEL,
    APP_USERNAME, APP_PASSWORD, ADMIN_PASSWORD, STATIC_DIR,
)

db.init_db()

app = FastAPI(title="论文智能校对审稿系统 后端", version="2.0")

# 允许跨域（本地开发/分端口调试时前端仍可访问；生产同源亦无害）
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- 认证依赖 ----------
def _extract_token(authorization: str | None = Header(None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="未登录或 token 缺失")
    return authorization[len("Bearer "):]


def require_user(authorization: str | None = Header(None)) -> dict:
    token = _extract_token(authorization)
    payload = auth.verify_token(token)
    if not payload:
        raise HTTPException(status_code=401, detail="token 无效或已过期，请重新登录")
    return payload


def require_admin(authorization: str | None = Header(None)) -> dict:
    payload = require_user(authorization)
    if payload.get("role") != "admin":
        raise HTTPException(status_code=403, detail="需要管理员权限")
    return payload


# ---------- 请求模型 ----------
class LoginRequest(BaseModel):
    username: str = ""
    password: str = ""


class AdminLoginRequest(BaseModel):
    password: str = ""


class ChatRequest(BaseModel):
    messages: list
    model: str | None = None
    temperature: float | None = None
    max_tokens: int | None = None
    stream: bool = False


class KBCreate(BaseModel):
    name: str
    type: str = "规范库"
    desc: str = ""
    workstation: str = ""
    entries: list = []


class KBUpdate(BaseModel):
    name: str | None = None
    type: str | None = None
    desc: str | None = None
    workstation: str | None = None
    entries: list | None = None


class EntryCreate(BaseModel):
    title: str = ""
    content: str = ""
    code: str = ""


class AIConfigRequest(BaseModel):
    # 仅传入非 None 的字段才会被更新；apiKey 传 "" 表示清除（回退环境变量）
    apiKey: str | None = None
    baseUrl: str | None = None
    model: str | None = None


# ---------- 登录 ----------
@app.post("/api/login")
def login(body: LoginRequest):
    if not auth.check_password(body.username, APP_USERNAME) or not auth.check_password(body.password, APP_PASSWORD):
        raise HTTPException(status_code=401, detail="账号或密码错误")
    return {"token": auth.create_token("user"), "role": "user"}


@app.post("/api/admin/login")
def admin_login(body: AdminLoginRequest):
    if not auth.check_password(body.password, ADMIN_PASSWORD):
        raise HTTPException(status_code=401, detail="管理员口令错误")
    return {"token": auth.create_token("admin"), "role": "admin"}


# ---------- 知识库（读：任意登录用户；写：仅管理员） ----------
@app.get("/api/kb")
def list_kb(_: dict = Depends(require_user)):
    return {"version": db.get_version(), "knowledgeBases": db.get_all_kbs()}


@app.get("/api/kb/version")
def kb_version(_: dict = Depends(require_user)):
    return {"version": db.get_version()}


@app.post("/api/kb")
def create_kb(body: KBCreate, _: dict = Depends(require_admin)):
    return db.create_kb(body.model_dump())


@app.put("/api/kb/{kb_id}")
def update_kb(kb_id: str, body: KBUpdate, _: dict = Depends(require_admin)):
    kb = db.update_kb(kb_id, body.model_dump(exclude_unset=True))
    if not kb:
        raise HTTPException(status_code=404, detail="知识库不存在")
    return kb


@app.delete("/api/kb/{kb_id}")
def delete_kb(kb_id: str, _: dict = Depends(require_admin)):
    if not db.delete_kb(kb_id):
        raise HTTPException(status_code=404, detail="知识库不存在")
    return {"success": True}


@app.post("/api/kb/{kb_id}/entries")
def add_kb_entry(kb_id: str, body: EntryCreate, _: dict = Depends(require_admin)):
    entry = db.add_entry(kb_id, body.dict())
    if not entry:
        raise HTTPException(status_code=404, detail="知识库不存在")
    return entry


@app.delete("/api/kb/{kb_id}/entries/{entry_id}")
def delete_kb_entry(kb_id: str, entry_id: str, _: dict = Depends(require_admin)):
    if not db.delete_entry(kb_id, entry_id):
        raise HTTPException(status_code=404, detail="条目不存在")
    return {"success": True}


# ---------- 知识库文件导入（txt / md / docx / pdf）----------
def _parse_entries_txt(text: str):
    lines = [l.strip() for l in text.splitlines() if l.strip()]
    return [{"title": "", "content": l} for l in lines]


def _parse_entries_md(text: str):
    import re
    lines = text.splitlines()
    sections = []
    cur_title = ""
    cur_body = []
    heading_re = re.compile(r"^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$")
    for ln in lines:
        m = heading_re.match(ln)
        if m:
            if cur_title or cur_body:
                body = "\n".join([b for b in cur_body if b.strip()]).strip()
                if body:
                    sections.append({"title": cur_title, "content": body})
            cur_title = m.group(2).strip()
            cur_body = []
        else:
            cur_body.append(ln)
    if cur_title or any(b.strip() for b in cur_body):
        body = "\n".join([b for b in cur_body if b.strip()]).strip()
        if body:
            sections.append({"title": cur_title, "content": body})
    if not sections:  # 没有标题时退化为按空行分段
        paras = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
        sections = [{"title": "", "content": p} for p in paras]
    return sections


def _parse_entries_docx(raw: bytes):
    try:
        from docx import Document
    except ImportError:
        raise HTTPException(status_code=500, detail="服务端未安装 python-docx，无法解析 .docx")
    doc = Document(__import__("io").BytesIO(raw))
    sections = []
    cur_title = ""
    cur_body = []
    for p in doc.paragraphs:
        text = (p.text or "").strip()
        style = (p.style.name or "") if p.style else ""
        is_heading = style.startswith("Heading") or style.startswith("标题")
        if is_heading and text:
            if cur_title or cur_body:
                body = "\n".join([b for b in cur_body if b.strip()]).strip()
                if body:
                    sections.append({"title": cur_title, "content": body})
            cur_title = text
            cur_body = []
        else:
            if text:
                cur_body.append(text)
    if cur_title or cur_body:
        body = "\n".join([b for b in cur_body if b.strip()]).strip()
        if body:
            sections.append({"title": cur_title, "content": body})
    if not sections:  # 无标题时每个非空段落作为一条
        sections = [{"title": "", "content": p} for p in
                    [p.text.strip() for p in doc.paragraphs if p.text and p.text.strip()]]
    return sections


def _parse_entries_pdf(raw: bytes):
    try:
        from pypdf import PdfReader
    except ImportError:
        raise HTTPException(status_code=500, detail="服务端未安装 pypdf，无法解析 .pdf")
    reader = PdfReader(__import__("io").BytesIO(raw))
    sections = []
    for i, page in enumerate(reader.pages, 1):
        text = (page.extract_text() or "").strip()
        if not text:
            continue
        lines = [l.strip() for l in text.splitlines() if l.strip()]
        if len(lines) == 1:
            sections.append({"title": "", "content": lines[0]})
        else:
            first = lines[0][:50]
            sections.append({"title": first, "content": text})
    return sections


@app.post("/api/kb/{kb_id}/import")
def import_kb_file(
    kb_id: str,
    file: UploadFile = File(...),
    mode: str = Form("append"),
    _: dict = Depends(require_admin),
):
    if mode not in ("append", "replace"):
        raise HTTPException(status_code=400, detail="mode 仅支持 append / replace")
    ext = (file.filename or "").lower().rsplit(".", 1)[-1]
    raw = file.file.read()
    try:
        if ext in ("txt",):
            entries = _parse_entries_txt(raw.decode("utf-8", "ignore"))
        elif ext in ("md", "markdown"):
            entries = _parse_entries_md(raw.decode("utf-8", "ignore"))
        elif ext in ("docx",):
            entries = _parse_entries_docx(raw)
        elif ext in ("pdf",):
            entries = _parse_entries_pdf(raw)
        else:
            raise HTTPException(
                status_code=400,
                detail=f"不支持的文件格式：.{ext}（支持 .txt / .md / .docx / .pdf）",
            )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"解析失败：{e}")

    if not entries:
        return {"imported": 0, "total": 0, "note": "未解析出任何条目"}

    result = db.bulk_add_entries(kb_id, entries, replace=(mode == "replace"))
    if result is None:
        raise HTTPException(status_code=404, detail="知识库不存在")
    return {"imported": len(entries), "total": result, "mode": mode}


# ---------- AI 代理 ----------
def _resolve_ai():
    """实时聚合服务端 AI 配置：优先数据库持久化配置，回退到环境变量。"""
    cfg = db.get_ai_config()
    api_key = (cfg.get("api_key") or "").strip() or DEEPSEEK_API_KEY
    base_url = (cfg.get("base_url") or "").strip() or DEEPSEEK_BASE_URL
    model = (cfg.get("model") or "").strip() or DEEPSEEK_MODEL
    return api_key, base_url, model


def _mask_key(k: str) -> str:
    """脱敏显示 Key，仅给管理员确认用（绝不回传明文）。"""
    if not k or len(k) < 10:
        return ""
    return k[:6] + "..." + k[-4:]


@app.get("/api/ai/status")
def ai_status(_: dict = Depends(require_user)):
    api_key, base_url, model = _resolve_ai()
    return {
        "configured": bool(api_key and len(api_key) > 10),
        "model": model,
        "baseUrl": base_url,
    }


@app.post("/api/ai/chat")
async def ai_chat(body: ChatRequest, _: dict = Depends(require_user)):
    api_key, base_url, model = _resolve_ai()
    if not api_key or len(api_key) < 10:
        raise HTTPException(status_code=503, detail="服务端未配置 DeepSeek API Key，请在后台管理配置")

    payload = {
        "model": body.model or model,
        "messages": body.messages,
        "stream": body.stream,
        "temperature": body.temperature if body.temperature is not None else 0.7,
        "max_tokens": body.max_tokens or 4096,
    }

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
    }

    if body.stream:
        return StreamingResponse(
            _stream_deepseek(payload, headers, base_url),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    # 非流式
    async with httpx.AsyncClient(timeout=120) as client:
        try:
            resp = await client.post(
                f"{base_url}/v1/chat/completions",
                headers=headers,
                json=payload,
            )
        except httpx.HTTPError as e:
            raise HTTPException(status_code=502, detail=f"上游 API 请求失败：{e}")
        if resp.status_code != 200:
            return JSONResponse(status_code=resp.status_code, content=_safe_json(resp))
        try:
            data = resp.json()
        except Exception:
            text = resp.text
            return JSONResponse(status_code=502, content={"error": f"上游返回非 JSON：{text[:500]}"})
        choice = data.get("choices", [{}])[0]
        return {
            "content": (choice.get("message") or {}).get("content", ""),
            "finishReason": choice.get("finish_reason"),
            "usage": data.get("usage", {}),
            "model": data.get("model", payload["model"]),
        }


async def _stream_deepseek(payload: dict, headers: dict, base_url: str):
    async with httpx.AsyncClient(timeout=300) as client:
        async with client.stream(
            "POST",
            f"{base_url}/v1/chat/completions",
            headers=headers,
            json=payload,
        ) as resp:
            if resp.status_code != 200:
                text = await resp.aread()
                err_msg = text.decode("utf-8", "ignore")
                payload_err = json.dumps(
                    {"error": f"上游错误 {resp.status_code}: {err_msg}"}, ensure_ascii=False
                )
                yield f"data: {payload_err}\n\n"
                yield "data: [DONE]\n\n"
                return
            async for line in resp.aiter_lines():
                if not line:
                    continue
                yield line + "\n"
                if line.strip() == "data: [DONE]":
                    return


# ---------- 管理员：AI 接口配置（仅管理员可读 Masked Key / 可写）----------
@app.get("/api/admin/ai-config")
def admin_ai_config_get(_: dict = Depends(require_admin)):
    cfg = db.get_ai_config()
    db_key = (cfg.get("api_key") or "").strip()
    api_key = db_key or DEEPSEEK_API_KEY
    return {
        "configured": bool(api_key and len(api_key) > 10),
        "model": (cfg.get("model") or "").strip() or DEEPSEEK_MODEL,
        "baseUrl": (cfg.get("base_url") or "").strip() or DEEPSEEK_BASE_URL,
        "maskedKey": _mask_key(db_key),
        "dbConfigured": bool(db_key),
    }


@app.post("/api/admin/ai-config")
def admin_ai_config_set(body: AIConfigRequest, _: dict = Depends(require_admin)):
    api_key = (body.apiKey or "").strip() if body.apiKey is not None else None
    base_url = (body.baseUrl or "").strip() if body.baseUrl is not None else None
    model = (body.model or "").strip() if body.model is not None else None
    if api_key is not None and 0 < len(api_key) < 10:
        raise HTTPException(status_code=400, detail="API Key 格式疑似不正确（长度过短），请勿随意填写")
    db.set_ai_config(api_key=api_key, base_url=base_url, model=model)
    saved = db.get_ai_config()
    saved_key = (saved.get("api_key") or "").strip()
    active_key = saved_key or DEEPSEEK_API_KEY
    return {
        "success": True,
        "configured": bool(active_key and len(active_key) > 10),
        "maskedKey": _mask_key(saved_key),
    }


def _safe_json(resp):
    try:
        return resp.json()
    except Exception:
        return {"error": resp.text}


@app.get("/api/health")
def health():
    return {"status": "ok", "kbVersion": db.get_version()}


# ---------- 托管前端静态文件 ----------
if os.path.isdir(STATIC_DIR):
    app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")

if __name__ == "__main__":
    import uvicorn

    _port = int(os.environ.get("PORT", "8000"))
    uvicorn.run(app, host="0.0.0.0", port=_port, reload=False)
