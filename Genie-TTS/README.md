# Genie-TTS Docker

[Genie-TTS](https://github.com/High-Logic/Genie) 的 Docker 一键部署方案，附带 WebUI 管理界面。

前排提醒：本项目几乎完全由AI生成，仅为个人自用部署方案分享，项目的维护可能会非常差，还请您谨慎选择部署本项目。不过目前作者用着感觉还可以（心虚）

- **一键启动**，无需手动配置 Python 环境
- **WebUI 角色管理**（转换/加载/卸载/TTS 测试）
- **预定义角色**（Mika / Feibi / 37）开箱即用
- **Agent API 调用**（`/api/webui/tts/light`）
- **模型导入即角色** — 上传 .ckpt+.pth → ONNX 转换 → 自动注册
- **手机端适配**，底部 Tab Bar，触屏友好
- **大陆用户替换文件**（`Genie-TTS_zh/`）

## 目录结构

```
Genie-TTS/                         # 默认网络环境
├── Dockerfile                     # 构建镜像
├── docker-compose.yml             # 容器编排
├── docker-requirements.txt        # Python 依赖（不含韩语）
├── docker_entrypoint.py           # 容器入口（下载 GenieData + 启动服务）
├── server_with_webui.py           # FastAPI 服务器 + WebUI 路由
├── webui/
│   ├── index.html                 # SPA 前端（Tailwind CSS）
│   └── app.js                     # 前端逻辑
├── src/                           # genie-tts 源码（上游）
└── pyproject.toml                 # 上游项目配置

Genie-TTS_zh/                      # 大陆用户版（替换上面对应文件使用）
├── Dockerfile                     # 使用清华 PyPI / PyTorch 镜像 + hf-mirror.com
└── docker-compose.yml             # 增加 HF_ENDPOINT + 国内 DNS

```

## 快速开始

### 默认方案

```bash
# 构建并启动
docker compose build
docker compose up -d

# 查看日志
docker compose logs -f

# 访问 WebUI
# http://localhost:8000
```

### 中国大陆用户方案

```bash
# 将 Genie-TTS_zh/ 下的两个文件覆盖到 Genie-TTS/
cp Genie-TTS_zh/Dockerfile Genie-TTS/Dockerfile
cp Genie-TTS_zh/docker-compose.yml Genie-TTS/docker-compose.yml

# 构建并启动
cd Genie-TTS
docker compose build
docker compose up -d
```

首次启动会自动下载 GenieData（~391MB），之后缓存在 Docker volume 中。

## WebUI 使用

### 角色管理

浏览器打开 `http://localhost:8000`，底部五个 Tab：

| Tab | 功能 |
|---|---|
| **角色** | 查看所有角色状态，加载/卸载/TTS/删除 |
| **导入** | 上传 .ckpt + .pth + 可选参考音频 → 一键转换并注册 |
| **TTS** | 选择角色 + 输入文本 → 生成语音（播放/下载） |
| **管理** | 手动配置角色、删除角色、加载 HF 预定义角色 |
| **设置** | 环境变量、缓存管理、存储路径 |

### 预定义角色来源

| 来源 | 触发方式 | 角色列表图标 |
|---|---|---|
| `converted` | WebUI 上传 PyTorch 转换 | 🧊 本地转换 |
| `imported` | 手动配置已有的 ONNX 目录 | 📦 本地导入 |
| `hf` | 从 HuggingFace 加载 | ☁️ HuggingFace |

### HF 预定义角色

在「管理」Tab 点击按钮即可下载加载：

- **Mika** (圣园未花) — 日语
- **Feibi** (菲比) — 中文
- **Thirtyseven** (37) — 英语

> 

## API 参考

### 轻量 TTS（以 Astrbot 为使用例）

```python
import httpx

resp = httpx.post("http://<server>:8000/api/webui/tts/light", json={
    "character_name": "thirtyseven",
    "text": "Hello, world!",
    "split_sentence": True,
})
# resp.content 为 WAV 音频 bytes
```

角色需先通过 WebUI 配置。端点会**自动加载**未加载的角色和参考音频。

### 一键 TTS（不依赖预配置）

```python
resp = httpx.post("http://<server>:8000/api/webui/tts/oneshot", json={
    "character_name": "my_voice",
    "text": "你好世界",
    "language": "zh",
    "onnx_model_dir": "/app/character_models/my_voice",
    "audio_path": "/app/uploads/my_voice_ref.wav",
    "audio_text": "参考音频的文本",
    "split_sentence": True,
})
```

### 完整 API 路由

| 端点 | 方法 | 说明 |
|---|---|---|
| `/api/webui/status` | GET | 服务状态 + 角色列表 |
| `/api/webui/models/convert` | POST | 上传 .ckpt+.pth → ONNX 转换并注册 |
| `/api/webui/reference-audio/upload` | POST | 上传参考音频 |
| `/api/webui/characters/config` | POST/DELETE | 保存/删除角色配置 |
| `/api/webui/characters/load` | POST | 从配置加载角色到内存 |
| `/api/webui/characters/unload` | POST | 从内存卸载角色 |
| `/api/webui/predefined-character/load` | POST | 加载 HF 预定义角色 |
| `/api/webui/tts/light` | POST | 轻量 TTS（角色名+文本） |
| `/api/webui/tts/oneshot` | POST | 一键 TTS（全参数） |
| `/load_character` | POST | 原生加载角色 |
| `/unload_character` | POST | 原生卸载角色 |
| `/set_reference_audio` | POST | 原生设置参考音频 |
| `/tts` | POST | 原生 TTS |
| `/stop` | POST | 停止 TTS |

## 配置

### 环境变量

在 `docker-compose.yml` 的 `environment:` 中修改：

```yaml
environment:
  - GENIE_DATA_DIR=/app/GenieData
  - Max_Cached_Character_Models=3    # 内存缓存角色数（低配设备可设为 1）
  - Max_Cached_Reference_Audio=10
  - HF_HUB_ENABLE_PROGRESS_BAR=1
  - HF_ENDPOINT=https://hf-mirror.com  # 大陆用户专用
```

> `Max_Cached_Character_Models` 控制 ONNX 模型的内存缓存数量。设为 `1` 最省内存，每次切换角色都会重新加载模型文件。可根据设备性能调整。

### 数据持久化

| Docker volume | 容器内路径 | 用途 |
|---|---|---|
| `genie_data` | `/app/GenieData` | HuBERT + G2P 资源 ~391MB |
| `character_models` | `/app/character_models` | 用户转换的 ONNX 模型 |
| `character_models_hf` | `/app/CharacterModels` | HF 预定义角色 |
| `data` | `/app/data` | `characters.json` 角色配置 |
| `uploads` | `/app/uploads` | 上传的参考音频 |
| `output` | `/app/output` | TTS 输出文件 |

## 自行导入已有 ONNX 模型

```bash
# 将 ONNX 目录复制到容器
docker cp ./my_voice_model genie-tts-server:/app/character_models/my_voice

# 然后在 WebUI 「管理」Tab 中填写配置并保存
```

## 常用命令

```bash
docker compose up -d          # 启动
docker compose down           # 停止
docker compose logs -f        # 查看日志
docker compose build          # 重新构建
docker compose down -v        # 停止并删除所有 volume（会丢失数据）
docker exec -it genie-tts-server bash  # 进入容器
```

## 已知问题

- **模型转换大小写相关** — 角色名称区分大小写，TTS 调用时需使用注册时的原始名称
- **workers 必须为 1** — 全局 mutable state 不支持多 worker

## 上游项目

- [High-Logic/Genie](https://github.com/High-Logic/Genie) — GPT-SoVITS ONNX 推理引擎

## License

- 上游 [High-Logic/Genie](https://github.com/High-Logic/Genie) 使用 MIT 许可，Copyright (c) 2025 High_Logic
- 本仓库的 Docker 部署文件（Dockerfile、docker-compose.yml、server_with_webui.py、webui/ 等）同样以 MIT 许可发布，不保留版权

> 本项目由 AI 辅助生成（Kilo + DeepSeek-V4-flash）。（其实是基本由AI生成）
