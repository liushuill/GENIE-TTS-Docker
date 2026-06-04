FROM python:3.11-slim

# ---------- 系统依赖 ----------
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libsndfile1 \
    libportaudio2 \
    git \
    && rm -rf /var/lib/apt/lists/*

# ---------- Python 依赖（使用清华 PyPI 镜像） ----------
WORKDIR /app
COPY docker-requirements.txt .
RUN pip install --no-cache-dir -i https://pypi.tuna.tsinghua.edu.cn/simple -r docker-requirements.txt

# ---------- PyTorch (CPU-only) 用于模型转换 ----------
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu --extra-index-url https://pypi.tuna.tsinghua.edu.cn/simple

# ---------- 安装 genie-tts 包本身 ----------
COPY pyproject.toml .
COPY src/ ./src/
RUN pip install --no-cache-dir -i https://pypi.tuna.tsinghua.edu.cn/simple -e . --no-deps

# ---------- 复制扩展服务器和 WebUI ----------
COPY server_with_webui.py .
COPY webui/ ./webui/
COPY docker_entrypoint.py .

# ---------- 运行时配置 ----------
ENV GENIE_DATA_DIR=/app/GenieData
ENV HF_ENDPOINT=https://hf-mirror.com
ENV HF_HUB_ENABLE_PROGRESS_BAR=1
ENV Max_Cached_Character_Models=3
ENV Max_Cached_Reference_Audio=10

EXPOSE 8000
CMD ["python", "/app/docker_entrypoint.py"]
