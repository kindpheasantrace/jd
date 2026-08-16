"""知识库持久化（SQLite，唯一需要持久化的服务端数据）。

首次建表时把系统内置的真实编辑规范播种为 5 个知识库，
使知识库一上线即为"真"内容，且所有登录用户一致。
"""
import json
import os
import re
import sqlite3
import time
import uuid

from .config import DB_PATH

_SCHEMA = """
CREATE TABLE IF NOT EXISTS knowledge_bases (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    type        TEXT,
    desc        TEXT,
    workstation  TEXT,
    entries_json TEXT,
    version     INTEGER DEFAULT 1,
    created_at  TEXT,
    updated_at  TEXT
);
CREATE TABLE IF NOT EXISTS kb_meta (
    key   TEXT PRIMARY KEY,
    value TEXT
);
"""

# ---- 真实编辑规范（移植自前端 api.js 的 _buildSnippetsMap，作为知识库初始内容）----
_SEED = {
    "校对规范库": {
        "type": "规范库", "desc": "学术论文校对规范（语言文字/语法句法/术语/格式/学术/数据表达）", "workstation": "校对",
        "snippets": [
            "语言文字 #L-0001: 不得出现错别字、多字、漏字。常见易错词：\"的/地/得\"、\"做/作\"、\"即/既\"、\"在/再\"。",
            "语言文字 #L-0002: 标点符号使用须规范——中文使用全角标点（，。；：！？），英文使用半角标点（,.;:!?）。",
            "语言文字 #L-0003: 引号嵌套：外层用双引号\u201C\u201D，内层用单引号\u2018\u2019。书名号《》不得用于非书名场景。",
            "语言文字 #L-0004: 并列项之间使用顿号（、），最后两项用\"和\"或\"及\"连接，不用顿号。",
            "语法句法 #G-0001: 主语残缺检查——\"通过……使……\"、\"由于……因此……\"等句式常导致主语缺失。",
            "语法句法 #G-0002: 动宾搭配——检查\"进行+动词\"冗余结构，如\"进行了分析\"→\"分析了\"或\"进行了……分析\"→去除冗余量词。",
            "语法句法 #G-0003: 句式杂糅——避免\"其原因是由于\"→\"其原因是\"或\"这是由于\"，\"据……显示\"→\"据……报道\"或\"……显示\"。",
            "语法句法 #G-0004: 句式完整性——每个句子必须有明确主谓结构，避免长句中谓语缺失或逻辑跳跃。",
            "术语规范 #T-0001: 术语全称首次出现必须标注英文全称，格式：中文全称（English Full Name, 简称）。后续可使用简称。",
            "术语规范 #T-0002: 同一术语全文统一——同一概念不得使用多个不同中文译名，如不能同时用\"深度学习\"和\"深度神经网络\"指同一事物。",
            "术语规范 #T-0003: 专业术语须使用学科标准译名，不使用生造词或非主流译法。",
            "格式规范 #F-0001: 标题层级——一级标题用\"1\"，二级用\"1.1\"，三级用\"1.1.1\"，不使用\"一、\"或\"(一)\"。",
            "格式规范 #F-0002: 图号与文字间不应有空格——\"如图1所示\"而非\"如图 1 所示\"。表序号同理。",
            "格式规范 #F-0003: 图题位于图下方以\"图X\"开头，表题位于表上方以\"表X\"开头。",
            "格式规范 #F-0004: 数值范围使用\"~\"连接，如\"35%~92%\"，不使用\"到\"或\"—\"。单位与数值之间空半角空格，如\"35 km\"。",
            "格式规范 #F-0005: 参考文献编号格式：[序号] 作者. 题名[J]. 刊名, 年, 卷(期): 起止页码。英文参考文献作者姓在前名在后缩写。",
            "学术规范 #A-0001: 摘要中避免使用\"了\"、\"的\"等口语化助词，保持客观陈述语气。摘要不超过300字。",
            "学术规范 #A-0002: 引言须包含：研究背景→研究现状与不足→本文贡献→论文结构。缺一不可。",
            "学术规范 #A-0003: 结论须与摘要和研究目标呼应，不得引入新概念或新数据。",
            "学术规范 #A-0004: 引用他人工作必须标注参考文献，直接引用需加引号并注明页码。",
            "数据表达 #D-0001: 百分数保留1位小数，如\"35.2%\"；p值精确到3位小数，如\"p=0.023\"。",
            "数据表达 #D-0002: 表格数据须注明单位，统计检验须报告检验统计量和p值。",
            "数据表达 #D-0003: 数据呈现要有明确的测量精度和有效数字位数，不随意增减小数位数。",
        ],
    },
    "录用案例库": {
        "type": "案例库", "desc": "已录用论文的正面特征与评审意见参考", "workstation": "审稿",
        "snippets": [
            "录用案例 #AC-0156: 创新点突出的文章，评审关注方法的原创性和实验充分性。正面意见：方法设计合理，对比实验全面。",
            "录用案例 #AC-0189: 写作规范、逻辑清晰是录用的重要加分项。文献综述全面，讨论深入透彻。",
            "录用案例 #AC-0203: 数据集验证充分（≥3个公开数据集）的文章录取率高出平均35%。",
            "录用案例 #AC-0231: 计算复杂度分析和可解释性讨论是高分区论文的常见特征。",
        ],
    },
    "拒稿缺陷库": {
        "type": "缺陷库", "desc": "常见拒稿原因与缺陷模式参考", "workstation": "审稿",
        "snippets": [
            "缺陷条目 #KD-0089: 创新点不突出——引言未充分分析现有方法的局限性，未与最新SOTA方法对比。",
            "缺陷条目 #KD-0124: 数据集验证不充分——仅在1-2个数据集上验证，缺少实际应用场景测试。",
            "缺陷条目 #KD-0067: 可解释性分析缺失——未使用Grad-CAM等可视化方法进行特征分析。",
            "缺陷条目 #KD-0145: 实验对比不公平——对比方法参数未调优，导致结果偏差。",
            "缺陷条目 #KD-0078: 文献综述陈旧——近2年相关文献引用不足（<5篇），研究现状分析不够。",
        ],
    },
    "期刊规则库": {
        "type": "规则库", "desc": "期刊收稿范围、字数/图表/文献要求", "workstation": "审稿",
        "snippets": [
            "规则 #R-0001: 收稿范围——城市科学、地理学、环境科学、水利工程、城乡规划等相关领域。",
            "规则 #R-0005: 正文字数——研究论文8000-12000字，综述论文10000-15000字。",
            "规则 #R-0012: 图表数量——研究论文不超过12幅图表，综述不超过15幅。",
            "规则 #R-0018: 参考文献——研究论文30-50篇，近5年文献占比≥50%。",
            "规则 #R-0022: 重复率——全文总重复率<15%，单篇重复率<3%。",
        ],
    },
    "英文润色库": {
        "type": "规范库", "desc": "英文学术写作术语对照与表达规范", "workstation": "润色",
        "snippets": [
            "术语对照 #E-0101: \"城市洪涝\"→\"urban flood\" (非\"urban waterlogging\")",
            "术语对照 #E-0155: \"韧性理论\"→\"resilience theory\"",
            "术语对照 #E-0203: \"适应性治理\"→\"adaptive governance\"",
            "表达规范 #E-0052: 避免\"which pose a serious threat to\"→使用\"posing threats to\"更简洁。",
            "表达规范 #E-0088: \"Under the dual background\"→\"Against the backdrop\"更地道。",
            "体例规范 #E-0030: 英文摘要300词以内，使用过去时描述方法，现在时描述结论。",
        ],
    },
}

_CODE_RE = re.compile(r"(#\w+)")


def _snippet_to_entry(snippet: str) -> dict:
    """把一条规范文本拆成 title/content。"""
    if ":" in snippet:
        head, content = snippet.split(":", 1)
        title = head.strip()
        content = content.strip()
    else:
        title = snippet[:24]
        content = snippet
    code = ""
    m = _CODE_RE.search(title)
    if m:
        code = m.group(1)
    return {"id": "e_" + uuid.uuid4().hex[:10], "title": title, "content": content, "code": code}


def _conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    os.makedirs(os.path.dirname(DB_PATH) or ".", exist_ok=True)
    conn = _conn()
    try:
        conn.executescript(_SCHEMA)
        # 全局版本号
        conn.execute(
            "INSERT OR IGNORE INTO kb_meta(key, value) VALUES('version', '1')"
        )
        # 首次播种
        cur = conn.execute("SELECT COUNT(*) AS c FROM knowledge_bases")
        if cur.fetchone()["c"] == 0:
            now = time.strftime("%Y-%m-%d %H:%M:%S")
            for name, meta in _SEED.items():
                entries = [_snippet_to_entry(s) for s in meta["snippets"]]
                conn.execute(
                    """INSERT INTO knowledge_bases(id, name, type, desc, workstation, entries_json, version, created_at, updated_at)
                       VALUES(?,?,?,?,?,?,1,?,?)""",
                    (
                        "kb_" + uuid.uuid4().hex[:8],
                        name,
                        meta["type"],
                        meta["desc"],
                        meta["workstation"],
                        json.dumps(entries, ensure_ascii=False),
                        now,
                        now,
                    ),
                )
        conn.commit()
    finally:
        conn.close()


def _row_to_dict(row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "type": row["type"],
        "desc": row["desc"],
        "workstation": row["workstation"],
        "entries": json.loads(row["entries_json"] or "[]"),
        "version": row["version"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def get_all_kbs():
    conn = _conn()
    try:
        rows = conn.execute("SELECT * FROM knowledge_bases ORDER BY created_at ASC").fetchall()
        return [_row_to_dict(r) for r in rows]
    finally:
        conn.close()


def get_version() -> int:
    conn = _conn()
    try:
        row = conn.execute("SELECT value FROM kb_meta WHERE key='version'").fetchone()
        return int(row["value"]) if row else 1
    finally:
        conn.close()


def _bump_version(conn):
    conn.execute("UPDATE kb_meta SET value = CAST(value AS INTEGER) + 1 WHERE key='version'")


def get_kb(kb_id: str):
    conn = _conn()
    try:
        row = conn.execute("SELECT * FROM knowledge_bases WHERE id=?", (kb_id,)).fetchone()
        return _row_to_dict(row) if row else None
    finally:
        conn.close()


def create_kb(data: dict):
    conn = _conn()
    try:
        now = time.strftime("%Y-%m-%d %H:%M:%S")
        kb_id = "kb_" + uuid.uuid4().hex[:8]
        entries = data.get("entries") or []
        conn.execute(
            """INSERT INTO knowledge_bases(id, name, type, desc, workstation, entries_json, version, created_at, updated_at)
               VALUES(?,?,?,?,?,?,1,?,?)""",
            (
                kb_id,
                data.get("name", "未命名知识库"),
                data.get("type", "规范库"),
                data.get("desc", ""),
                data.get("workstation", ""),
                json.dumps(entries, ensure_ascii=False),
                now,
                now,
            ),
        )
        _bump_version(conn)
        conn.commit()
        return get_kb(kb_id)
    finally:
        conn.close()


def update_kb(kb_id: str, data: dict):
    conn = _conn()
    try:
        row = conn.execute("SELECT * FROM knowledge_bases WHERE id=?", (kb_id,)).fetchone()
        if not row:
            return None
        now = time.strftime("%Y-%m-%d %H:%M:%S")
        name = data.get("name", row["name"])
        kb_type = data.get("type", row["type"])
        desc = data.get("desc", row["desc"])
        workstation = data.get("workstation", row["workstation"])
        entries = data.get("entries", json.loads(row["entries_json"] or "[]"))
        conn.execute(
            """UPDATE knowledge_bases SET name=?, type=?, desc=?, workstation=?, entries_json=?, updated_at=?, version=version+1
               WHERE id=?""",
            (name, kb_type, desc, workstation, json.dumps(entries, ensure_ascii=False), now, kb_id),
        )
        _bump_version(conn)
        conn.commit()
        return get_kb(kb_id)
    finally:
        conn.close()


def delete_kb(kb_id: str) -> bool:
    conn = _conn()
    try:
        cur = conn.execute("DELETE FROM knowledge_bases WHERE id=?", (kb_id,))
        if cur.rowcount > 0:
            _bump_version(conn)
            conn.commit()
            return True
        return False
    finally:
        conn.close()


def add_entry(kb_id: str, entry: dict):
    conn = _conn()
    try:
        row = conn.execute("SELECT * FROM knowledge_bases WHERE id=?", (kb_id,)).fetchone()
        if not row:
            return None
        entries = json.loads(row["entries_json"] or "[]")
        new_entry = {
            "id": "e_" + uuid.uuid4().hex[:10],
            "title": entry.get("title", "") or (entry.get("content", "")[:24]),
            "content": entry.get("content", ""),
            "code": entry.get("code", ""),
        }
        entries.append(new_entry)
        now = time.strftime("%Y-%m-%d %H:%M:%S")
        conn.execute(
            "UPDATE knowledge_bases SET entries_json=?, updated_at=?, version=version+1 WHERE id=?",
            (json.dumps(entries, ensure_ascii=False), now, kb_id),
        )
        _bump_version(conn)
        conn.commit()
        return new_entry
    finally:
        conn.close()


def bulk_add_entries(kb_id: str, entries: list, replace: bool = False):
    """批量写入条目。replace=True 时先清空再写入；否则追加。返回写入后的总条目数。"""
    conn = _conn()
    try:
        row = conn.execute("SELECT * FROM knowledge_bases WHERE id=?", (kb_id,)).fetchone()
        if not row:
            return None
        existing = [] if replace else json.loads(row["entries_json"] or "[]")
        new_entries = []
        for e in entries:
            new_entries.append({
                "id": "e_" + uuid.uuid4().hex[:10],
                "title": e.get("title", "") or "",
                "content": e.get("content", "") or "",
                "code": e.get("code", "") or "",
            })
        all_entries = existing + new_entries
        now = time.strftime("%Y-%m-%d %H:%M:%S")
        conn.execute(
            "UPDATE knowledge_bases SET entries_json=?, updated_at=?, version=version+1 WHERE id=?",
            (json.dumps(all_entries, ensure_ascii=False), now, kb_id),
        )
        _bump_version(conn)
        conn.commit()
        return len(all_entries)
    finally:
        conn.close()


def delete_entry(kb_id: str, entry_id: str) -> bool:
    conn = _conn()
    try:
        row = conn.execute("SELECT * FROM knowledge_bases WHERE id=?", (kb_id,)).fetchone()
        if not row:
            return False
        entries = json.loads(row["entries_json"] or "[]")
        new_entries = [e for e in entries if e.get("id") != entry_id]
        if len(new_entries) == len(entries):
            return False
        now = time.strftime("%Y-%m-%d %H:%M:%S")
        conn.execute(
            "UPDATE knowledge_bases SET entries_json=?, updated_at=?, version=version+1 WHERE id=?",
            (json.dumps(new_entries, ensure_ascii=False), now, kb_id),
        )
        _bump_version(conn)
        conn.commit()
        return True
    finally:
        conn.close()


# ---------- AI 服务端配置（Key / BaseURL / 模型，仅服务端持久化）----------
def get_ai_config() -> dict:
    """读取服务端 AI 配置。api_key 仅用于后端代理，绝不回传前端。"""
    conn = _conn()
    try:
        rows = conn.execute(
            "SELECT key, value FROM kb_meta WHERE key IN ('ai_api_key','ai_base_url','ai_model')"
        ).fetchall()
        d = {r["key"]: r["value"] for r in rows}
        return {
            "api_key": d.get("ai_api_key", ""),
            "base_url": d.get("ai_base_url", ""),
            "model": d.get("ai_model", ""),
        }
    finally:
        conn.close()


def set_ai_config(api_key: str | None = None, base_url: str | None = None, model: str | None = None):
    """写入服务端 AI 配置。仅传入非 None 的字段会被更新；
    api_key 传空字符串表示清除（回退到环境变量）。"""
    conn = _conn()
    try:
        if api_key is not None:
            conn.execute("INSERT OR REPLACE INTO kb_meta(key, value) VALUES('ai_api_key', ?)", (api_key,))
        if base_url is not None:
            conn.execute("INSERT OR REPLACE INTO kb_meta(key, value) VALUES('ai_base_url', ?)", (base_url,))
        if model is not None:
            conn.execute("INSERT OR REPLACE INTO kb_meta(key, value) VALUES('ai_model', ?)", (model,))
        conn.commit()
    finally:
        conn.close()
