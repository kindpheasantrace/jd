# 论文智能校对审稿系统 V2.0 —— 后端部署镜像
# FastAPI + SQLite，单进程同时托管 API 与前端静态文件（同源，免 CORS）
FROM python:3.11-slim

WORKDIR /app

# 先装依赖（利用层缓存）
COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt

# 拷贝完整项目：后端 + 前端静态文件
COPY backend/ /app/backend/
COPY index.html /app/index.html
COPY css/ /app/css/
COPY js/ /app/js/
COPY vendor/ /app/vendor/

# 知识库 SQLite 持久化目录（建议挂载卷，确保重启/升级不丢库）
ENV KB_DB_PATH=/data/kb.db
RUN mkdir -p /data

# 前端静态目录：backend 的父目录即 /app
ENV STATIC_DIR=/app
ENV PYTHONUNBUFFERED=1

EXPOSE 8000

# 以模块方式启动（backend 是包，含 __init__.py）
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000"]
