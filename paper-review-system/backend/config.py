"""后端配置：从环境变量读取运行参数。"""
import os

# DeepSeek（编辑部统一 API，Key 仅存在于服务端，绝不下发前端）
DEEPSEEK_API_KEY = os.environ.get("DEEPSEEK_API_KEY", "")
DEEPSEEK_BASE_URL = os.environ.get("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/")
DEEPSEEK_MODEL = os.environ.get("DEEPSEEK_MODEL", "deepseek-chat")

# 统一登录账号（编辑部共用，所有人同一账密）
APP_USERNAME = os.environ.get("APP_USERNAME", "editor")
APP_PASSWORD = os.environ.get("APP_PASSWORD", "123456")

# 知识库编辑管理员口令（与登录账密独立）
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "admin123")

# token 签名密钥
JWT_SECRET = os.environ.get("JWT_SECRET", "change-me-in-production-please")

# token 有效期（秒），默认 12 小时
TOKEN_TTL = int(os.environ.get("TOKEN_TTL", "43200"))

# SQLite 数据库文件路径（位于 backend 目录）
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("KB_DB_PATH", os.path.join(BASE_DIR, "kb.db"))

# 前端静态目录（paper-review-system 根目录）
STATIC_DIR = os.environ.get(
    "STATIC_DIR",
    os.path.abspath(os.path.join(BASE_DIR, ".."))
)
