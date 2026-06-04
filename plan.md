# Genie-TTS Docker 部署计划（v3 — 含 WebUI）[已实现]

## 1. 项目分析总结

| 项目 | 说明 |
|---|---|
| **GENIE** | GPT-SoVITS 的 ONNX 推理引擎（CPU 优化） |
| **核心依赖** | ONNX Runtime, FastAPI/Uvicorn, HuggingFace Hub, `soundfile`, `soxr` |
| **已捆绑模型** | 6 个 ONNX 文件 (`src/genie_tts/Data/`) |
| **首次下载** | GenieData ~391MB (HuBERT + G2P + SV encoder) + 可选 RoBERTa |
| **支持语言** | 日语/英语/中文（不含韩语） |
| **音频降级** | `sounddevice` 在无音频设备时 try-except 自动降级，不阻塞 |
| **PyTorch** | 仅用于模型转换（`convert_to_onnx`），安装 CPU-only 版 ~800MB |
| **Browser UI** | 通过 `server_with_webui.py` 提供 Web 管理界面 |

---

## 2. 总体架构

```
                                    +--------------+
                                    |   Browser    |
                                    | (WebUI SPA)  |
                                    +------+-------+
                                           |
                                    HTTP :8000
                                           |
+------------------------------------------v---------------------------+
| FastAPI (同一 app 对象，server_with_webui.py 导入并扩展)              |
|                                                                      |
|  /load_character          → 原生端点 (genie_tts.Server)              |
|  /set_reference_audio     → 原生端点                                  |
|  /tts                     → 原生端点                                  |
|  /stop                    → 原生端点                                  |
|  /api/webui/*             → 新增 WebUI 端点                          |
|  /  (fallback)            → 静态文件 (webui/index.html SPA)           |
+----------------------------------+-----------------------------------+
                                   |
         +-------------------------+--------------------------+
         |                         |                          |
    genie_tts API             /api/webui 路由             文件目录
    (ONNX 推理)               /models/convert              /app/uploads/
    (原生 Server.py)           /characters/load            /app/character_models/
                               /tts/light                  /app/CharacterModels/
                               /status                     /app/data/
```

### 2.1 关键设计原则

- **不修改源码**：`server_with_webui.py` 通过 `from genie_tts.Server import app` 导入原生 app，直接在  其上添加路由和静态文件挂载，完全不动 `src/`
- **状态一致性**：直接引用 `Server.py` 的 `_reference_audios` 字典（`_server_refs`），避免与 `Internal.py` 的副本不一致
- **PyTorch 按需加载**：只在调用转换 API 时 `import torch`，不影响 TTS 推理性能
- **WebUI 无构建步骤**：纯 HTML + Tailwind CDN + Vanilla JS，零编译
- **路由优先级**：API 路由 (`/api/*`) 在静态文件挂载 (`/`) 之前注册，确保 API 请求不会被静态文件处理器捕获

---

## 3. 文件结构

```
# ======== Windows 源码（编辑用）========
C:\Users\19584\Desktop\workspace\GENIE@GPT-SoVITS-TTS\
├── Genie-TTS\                        # 全球版
│   ├── Dockerfile                    # 构建镜像
│   ├── docker-compose.yml            # 容器编排（6 个 named volumes）
│   ├── docker-requirements.txt       # Python 依赖（不含韩语）
│   ├── .dockerignore                 # 构建上下文忽略规则
│   ├── docker_entrypoint.py          # 容器入口（下载 GenieData + 启动服务）
│   ├── server_with_webui.py          # FastAPI 扩展 + WebUI 路由
│   ├── webui/
│   │   ├── index.html                # SPA 前端（Tailwind CSS）
│   │   ├── app.js                    # 所有前端逻辑
│   │   └── style.css                 # 自定义样式
│   ├── README.md                     # 项目文档
│   ├── LICENSE                       # MIT 许可
│   ├── src/                          # genie-tts 上游源码
│   └── pyproject.toml                # 上游项目配置
│
├── Genie-TTS_zh\                     # 大陆用户版（替换使用）
│   ├── Dockerfile                    # 清华 PyPI / PyTorch 镜像 + hf-mirror.com
│   └── docker-compose.yml            # DNS: 114.114.114.114 + HF_ENDPOINT
│
└── plan.md                           # 本设计文档（已同步实现状态）
```

---

## 4. 关键问题与解决方案

### 4.1 `Resources.py` 交互式阻塞

```python
# Resources.py:106-110 — 模块顶层代码
if not os.path.exists(GENIE_DATA_DIR):
    choice = input("Would you like to download it automatically...? (y/N): ")
```

**方案**：`docker_entrypoint.py` 先在 `import genie_tts` 之前用 `huggingface_hub.snapshot_download` 下载 `GenieData`，绕过交互式提示。支持 3 次重试。

### 4.2 韩语依赖

`ko_pron` / `eunjeon` / `g2pk2` 需要系统级 `mecab-ko` → 从 `docker-requirements.txt` 移除，以 `--no-deps` 安装 genie-tts。

### 4.3 PyTorch 体积

CPU-only `torch` 约 800MB。包含后总镜像约 1.8GB。仅在调用转换 API 时 `import torch`，不影响推理内存。

### 4.4 模型导入即角色（一体化设计）

```
用户上传:  .ckpt ──┐
           .pth  ──┤──→ 清空旧目录 → 转换 ONNX → character_models/xxx/
                    │
           .wav  ──┤
           文本  ──┘──→ 保存参考音频 → uploads/xxx_ref.wav
                                    → 写入 characters.json
                                    → 预定义角色列表可见
```

角色配置的 `source` 字段区分来源：

| source | 含义 | model_dir | 参考音频 |
|---|---|---|---|
| `converted` | WebUI 上传 PyTorch 转换 | `character_models/<name>/` | 内置 |
| `imported` | docker cp 已有 ONNX 目录 | `character_models/<name>/` | 需指定 |
| `hf` | HuggingFace 预定义角色 | `/app/CharacterModels/` | 内置 |

### 4.5 Server.py vs Internal.py 状态分离

**发现**：`_reference_audios` 字典在 `Server.py` 和 `Internal.py` 各有一份独立副本。`load_predefined_character()` 只设置 `Internal.py` 的副本，而 TTS 端点读取的是 `Server.py` 的副本。

**方案**：
- `server_with_webui.py` 直接 `from genie_tts.Server import _reference_audios as _server_refs`
- HF 角色加载后，从 `Internal._reference_audios` 复制到 `_server_refs`
- 在 `api_load_predefined` 和 `_auto_load_characters` 中实现同步

---

## 5. 文件详解

### 5.1 `Dockerfile`

```dockerfile
FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential libsndfile1 libportaudio2 git \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY docker-requirements.txt .
RUN pip install --no-cache-dir -r docker-requirements.txt
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
COPY pyproject.toml . && COPY src/ ./src/
RUN pip install --no-cache-dir -e . --no-deps
COPY server_with_webui.py webui/ ./webui/ docker_entrypoint.py .
ENV GENIE_DATA_DIR=/app/GenieData
ENV HF_HUB_ENABLE_PROGRESS_BAR=1
ENV Max_Cached_Character_Models=3
ENV Max_Cached_Reference_Audio=10
EXPOSE 8000
CMD ["python", "/app/docker_entrypoint.py"]
```

### 5.2 `docker-requirements.txt`

从 `requirements.txt` 移除 `ko_pron`, `g2pk2`, `eunjeon`。新增 `python-multipart`（FastAPI Form 所需）。

### 5.3 `docker_entrypoint.py`

- `_is_genie_data_complete()` 检查多个必需文件，避免误判部分下载
- 内建 3 次重试，每次等待 `attempt * 5` 秒
- 移除了已废弃的 `local_dir_use_symlinks` 参数

### 5.4 `server_with_webui.py`

关键实现细节：

**导入策略**：
- `from genie_tts.Server import app, _reference_audios as _server_refs`
- `load_character as _load_char`, `unload_character as _unload_char`
- `load_predefined_character` 保持原名

**API 路由（按注册顺序）：**

| 端点 | 方法 | 说明 |
|---|---|---|
| `/api/webui/status` | GET | 服务状态 + 角色列表（含 loaded 状态） |
| `/api/webui/characters/config` | POST | 保存角色配置（source=imported）并加载 |
| `/api/webui/characters/config` | DELETE | 删除角色配置并卸载 |
| `/api/webui/characters/load` | POST | 从配置加载角色到内存 |
| `/api/webui/characters/unload` | POST | 从内存卸载角色 |
| `/api/webui/models/convert` | POST | 上传 .ckpt+.pth → ONNX 转换 → 自动注册 |
| `/api/webui/reference-audio/upload` | POST | 上传参考音频文件 |
| `/api/webui/predefined-character/load` | POST | HF 预定义角色加载 |
| `/api/webui/tts/oneshot` | POST | 一键 TTS（全参数） |
| `/api/webui/tts/light` | POST | 轻量 TTS（角色名+文本） |

**模型转换端点关键逻辑**：
- 转换前 `shutil.rmtree` 清空旧目录，避免遗留文件导致 ONNX 权重错位
- `convert_to_onnx` 通过 `run_in_executor` 在后台线程执行，不阻塞事件循环
- 转换失败时清理临时 `.ckpt`/`.pth` 文件
- 转换成功后自动写入 `characters.json`

**TTS 输出修复**：
- `_generate_tts_wav()` 收集所有裸 PCM 音频块
- 使用 Python `wave` 模块封装为完整 WAV（RIFF + fmt + data）
- 返回 `Response(content=wav_bytes, media_type="audio/wav")`
- 修复了原来返回裸 PCM 数据导致浏览器无法播放的问题

**轻量 TTS 自动加载**：
- 检查 `model_manager.character_to_language` 确认模型是否在内存
- 未加载时自动调用 `load_predefined_character` 或 `_load_char`
- **验证加载结果**：若加载后仍不在 `character_to_language` 中，返回 500
- HF 角色加载后同步 `_server_refs` 引用音频

**自动加载（启动时）**：
- `_auto_load_characters()` 在模块导入时执行
- HF 角色：调用 `load_predefined_character` + 复制 `_server_refs`
- 本地角色：调用 `_load_char` + 从配置读取参考音频

### 5.5 `webui/index.html`

单页应用，5 个底部 Tab：

| Tab | 功能 |
|---|---|
| **角色** | 角色列表 + 加载/卸载/TTS/删除按钮 |
| **导入** | 上传 .ckpt+.pth+.wav → 转换并注册 |
| **TTS** | 选择角色 + 输入文本 → 生成/播放/下载 |
| **管理** | 手动配置角色、HF 预定义角色加载 |
| **设置** | 环境变量、缓存管理、存储路径 |

角色卡片操作：**加载/卸载** | **TTS** | **删除**

### 5.6 `webui/app.js`

核心功能：
- Tab 切换和内容渲染
- `fetchStatus()` 每 30s 轮询状态
- `populateTTSCharacters()` 重建 TTS 下拉框时保存/恢复用户选择
- `loadCharacter()` / `unloadCharacter()` / `deleteCharacter()` / `switchToTTS()`

### 5.7 `docker-compose.yml`

6 个 named volumes（含 `character_models_hf`），DNS 配置。

### 5.8 大陆用户版（`Genie-TTS_zh/`）

| 文件 | 与全球版的区别 |
|---|---|
| `Dockerfile` | pip 使用 `-i https://pypi.tuna.tsinghua.edu.cn/simple`；PyTorch 使用 `--index-url` CPU 官方源 + `--extra-index-url` 清华 PyPI |
| `docker-compose.yml` | 增加 `HF_ENDPOINT=https://hf-mirror.com`；DNS: `114.114.114.114`, `223.5.5.5` |

---

## 6. 使用场景与 API 调用方式

### 6.1 WebUI 日常使用

浏览器打开 `http://localhost:8000` → 导入模型 → TTS 测试

### 6.2 Astrbot Agent 轻量版

```python
import httpx
resp = httpx.post("http://<server>:8000/api/webui/tts/light", json={
    "character_name": "thirtyseven",
    "text": "Hello, world!",
})
# resp.content 为完整 WAV 音频 bytes
```

### 6.3 Astrbot Agent 一键版

```python
resp = httpx.post("http://<server>:8000/api/webui/tts/oneshot", json={
    "character_name": "my_voice",
    "text": "你好世界",
    "language": "zh",
    "onnx_model_dir": "/app/character_models/my_voice",
    "audio_path": "/app/uploads/my_voice_ref.wav",
    "audio_text": "参考音频文本",
})
```

---

## 7. 部署步骤

```bash
# 全球版
cd Genie-TTS
docker compose build
docker compose up -d

# 大陆版（替换文件后相同流程）
# cp Genie-TTS_zh/Dockerfile Genie-TTS/Dockerfile
# cp Genie-TTS_zh/docker-compose.yml Genie-TTS/docker-compose.yml
```

---

## 8. 已知问题与风险

| 问题 | 等级 | 应对 |
|---|---|---|
| GenieData 下载超时 | 🟡 中等 | `docker_entrypoint.py` 内置 3 次重试；Docker volume 持久化后不重复下载 |
| Feibi V2ProPlus 模型 ONNX 接口不兼容 | 🔴 严重 | 上游 bug（`ge`/`ge_advanced` 输入缺失），建议使用 Thirtyseven 或 Mika |
| 模型转换后 `.bin` 权重文件截断 | 🟡 中等 | 上游 V2 转换器 bug（`external data size mismatch`），需更换源模型重试 |
| sounddevice 无音频设备 | 🟢 轻微 | 已有 try-except 降级 |
| HF 预定义角色重启重下载 | 🔴 已修复 | `character_models_hf` volume 持久化 `/app/CharacterModels` |
| TTS 原始数据非 WAV 格式 | 🔴 已修复 | `_generate_tts_wav()` 封装完整 WAV 头 |
| Internal.py vs Server.py 状态分离 | 🔴 已修复 | 同步 `_server_refs` + `_internal_refs` |
| 转换端点阻塞事件循环 | 🟡 已修复 | `run_in_executor` |

---

## 9. 后续优化

- **异步转换**：模型转换改为后台任务 + 轮询状态
- **自定义角色镜像**：预装常用角色模型的基础镜像
- **健康检查**：Docker HEALTHCHECK
- **资源限制**：`deploy.resources.limits.memory: 4g`
- **HTTPS / 反向代理**：生产环境添加 nginx
- **Feibi 模型兼容性**：跟进上游修复
