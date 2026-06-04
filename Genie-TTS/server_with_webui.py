"""
扩展 FastAPI 服务器：直接对 genie_tts.Server.app 添加 WebUI 路由。
不动 src/ 任何文件。
"""

import os
import asyncio
from pathlib import Path
from fastapi import UploadFile, File, Form, HTTPException
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

# ---------------------------
# 1) 导入 genie_app，在其上直接添加路由
# ---------------------------
from genie_tts.Server import app, _reference_audios as _server_refs
from genie_tts.ModelManager import model_manager
from genie_tts import (
    load_character as _load_char,
    unload_character as _unload_char,
    load_predefined_character,
)
from genie_tts.Utils.Language import normalize_language

# ---------------------------
# 2) 目录常量
# ---------------------------
UPLOAD_DIR = Path("/app/uploads")
CHARACTER_MODELS_DIR = Path("/app/character_models")
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
CHARACTER_MODELS_DIR.mkdir(parents=True, exist_ok=True)

# ============================================================
# 3) 角色配置持久化 — 保存到 /app/data/characters.json
#    容器启动时自动恢复角色加载 + 参考音频
# ============================================================
DATA_DIR = Path("/app/data")
CHARACTERS_CONFIG = DATA_DIR / "characters.json"
DATA_DIR.mkdir(parents=True, exist_ok=True)


def _load_characters_config() -> dict:
    import json
    if CHARACTERS_CONFIG.exists():
        return json.loads(CHARACTERS_CONFIG.read_text(encoding="utf-8"))
    return {"characters": {}}


def _save_characters_config(config: dict):
    import json
    CHARACTERS_CONFIG.write_text(
        json.dumps(config, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def _auto_load_characters():
    """
    启动时自动恢复角色：
      · source=converted/imported → ModelManager 加载 ONNX 模型
      · source=hf → 调用 load_predefined_character 重新下载
      · 直接写入 Server.py 的 _reference_audios
    """
    config = _load_characters_config().get("characters", {})
    for name, info in config.items():
        try:
            source = info.get("source", "imported")
            lang = info.get("language", "jp")
            audio_path = info.get("audio_path", "")
            audio_text = info.get("audio_text", "")

            if source == "hf":
                # HF 预定义角色：重新下载并加载
                load_predefined_character(name)
                # 将 Internal.py 中的引用音频复制到 Server.py 的 _server_refs
                from genie_tts.Internal import _reference_audios as _internal_refs
                if name in _internal_refs:
                    _server_refs[name] = _internal_refs[name].copy()
            else:
                # 本地转换/导入的角色
                model_dir = info.get("onnx_model_dir", "")
                if model_dir and Path(model_dir).exists():
                    _load_char(name, model_dir, lang)

            # 恢复参考音频（从配置文件）
            if audio_path and audio_text and Path(audio_path).exists():
                _server_refs[name] = {
                    "audio_path": audio_path,
                    "audio_text": audio_text,
                    "language": normalize_language(lang),
                }
        except Exception as e:
            print(f"[auto-load] Character '{name}' failed: {e}")


# ============================================================
# 4) WebUI 管理 API — 在 genie_app 上直接注册
#    注意：API 路由在静态文件之前注册，确保优先级
# ============================================================

@app.get("/api/webui/status")
def webui_status():
    """服务状态 + 预定义角色列表（含 source 来源信息）"""
    loaded = list(model_manager.character_to_language.keys())
    config = _load_characters_config()
    characters = config.get("characters", {})

    # 合并已配置角色 + ONNX 目录中未配置的角色
    configured = [
        {
            "name": name,
            "source": info.get("source", "imported"),
            "language": info.get("language", ""),
            "loaded": name.lower() in loaded,
        }
        for name, info in characters.items()
    ]

    # 扫描 character_models 中未配置的 ONNX 目录
    unconfigured = sorted(
        d.name for d in CHARACTER_MODELS_DIR.iterdir()
        if d.is_dir()
        and (d / "t2s_encoder_fp32.onnx").exists()
        and d.name not in characters
    )

    return {
        "status": "running",
        "characters": configured,
        "unconfigured_models": unconfigured,
    }


# --- 角色配置管理 ---

@app.post("/api/webui/characters/config")
def api_save_character_config(
    character_name: str = Form(...),
    onnx_model_dir: str = Form(...),
    language: str = Form(...),
    audio_path: str = Form(...),
    audio_text: str = Form(...),
):
    """保存角色配置 + 立即加载到内存"""
    config = _load_characters_config()
    config.setdefault("characters", {})
    config["characters"][character_name] = {
        "source": "imported",
        "onnx_model_dir": onnx_model_dir,
        "language": language,
        "audio_path": audio_path,
        "audio_text": audio_text,
    }
    _save_characters_config(config)

    _load_char(character_name, onnx_model_dir, language)
    _server_refs[character_name] = {
        "audio_path": audio_path,
        "audio_text": audio_text,
        "language": normalize_language(language),
    }
    return {"status": "success", "character_name": character_name}


@app.delete("/api/webui/characters/config")
def api_delete_character_config(character_name: str = Form(...)):
    """删除角色配置 + 卸载"""
    config = _load_characters_config()
    config.setdefault("characters", {}).pop(character_name, None)
    _save_characters_config(config)
    _unload_char(character_name)
    _server_refs.pop(character_name, None)
    return {"status": "success"}


@app.post("/api/webui/characters/load")
def api_load_character_from_config(character_name: str = Form(...)):
    """从配置文件加载角色到内存"""
    config = _load_characters_config().get("characters", {})
    if character_name not in config:
        raise HTTPException(404, detail=f"Character '{character_name}' not configured.")
    char = config[character_name]
    source = char.get("source", "imported")
    if source == "hf":
        # 重新调用 HF 加载（会检测本地缓存）
        load_predefined_character(character_name)
        from genie_tts.Internal import _reference_audios as _internal_refs
        if character_name in _internal_refs:
            _server_refs[character_name] = _internal_refs[character_name].copy()
    else:
        model_dir = char.get("onnx_model_dir", "")
        lang = char.get("language", "jp")
        if not model_dir or not Path(model_dir).exists():
            raise HTTPException(500, detail=f"Model directory not found: {model_dir}")
        _load_char(character_name, model_dir, lang)
        audio_path = char.get("audio_path", "")
        audio_text = char.get("audio_text", "")
        if audio_path and audio_text and Path(audio_path).exists():
            _server_refs[character_name] = {
                "audio_path": audio_path,
                "audio_text": audio_text,
                "language": normalize_language(lang),
            }
    if character_name.lower() not in model_manager.character_to_language:
        raise HTTPException(500, detail=f"Failed to load character '{character_name}'.")
    return {"status": "success", "character_name": character_name}


@app.post("/api/webui/characters/unload")
def api_unload_character(character_name: str = Form(...)):
    """从内存卸载角色"""
    _unload_char(character_name)
    _server_refs.pop(character_name, None)
    return {"status": "success"}


# --- 模型转换（PyTorch → ONNX + 参考音频一体化） ---

@app.post("/api/webui/models/convert")
async def api_convert_model(
    ckpt: UploadFile = File(...),
    pth: UploadFile = File(...),
    character_name: str = Form(...),
    language: str = Form(...),
    reference_audio: UploadFile = File(None),
    audio_text: str = Form(""),
):
    """
    一键转换：上传 .ckpt + .pth + (可选) 参考音频 .wav + 文本。
    转换完成后自动注册为预定义角色（source=converted）。
    """
    char_dir = CHARACTER_MODELS_DIR / character_name
    # 清空旧目录，避免遗留文件干扰转换
    if char_dir.exists():
        import shutil
        shutil.rmtree(str(char_dir))
    char_dir.mkdir(parents=True, exist_ok=True)

    # 保存上传文件
    ckpt_path = char_dir / "model.ckpt"
    pth_path = char_dir / "model.pth"
    async def _write(upload, dest):
        content = await upload.read()
        dest.write_bytes(content)
    await _write(ckpt, ckpt_path)
    await _write(pth, pth_path)

    # 执行 ONNX 转换（耗时 1-3 分钟，在后台线程执行避免阻塞事件循环）
    try:
        from genie_tts import convert_to_onnx
        loop = asyncio.get_running_loop()
        await loop.run_in_executor(
            None, convert_to_onnx,
            str(ckpt_path), str(pth_path), str(char_dir),
        )
    except Exception as e:
        # 清理临时 PyTorch 文件和部分转换产物
        ckpt_path.unlink(missing_ok=True)
        pth_path.unlink(missing_ok=True)
        raise HTTPException(500, detail=f"Conversion failed: {e}")

    # 清理临时 PyTorch 文件
    ckpt_path.unlink(missing_ok=True)
    pth_path.unlink(missing_ok=True)

    # 处理参考音频（如果一起上传了）
    audio_path = ""
    if reference_audio and reference_audio.filename:
        audio_path = str(UPLOAD_DIR / f"{character_name}_ref{Path(reference_audio.filename).suffix}")
        content = await reference_audio.read()
        Path(audio_path).write_bytes(content)

    # 自动注册为预定义角色
    config = _load_characters_config()
    config.setdefault("characters", {})
    config["characters"][character_name] = {
        "source": "converted",
        "onnx_model_dir": str(char_dir),
        "language": language,
        "audio_path": audio_path,
        "audio_text": audio_text,
    }
    _save_characters_config(config)

    # 立即加载到内存
    _load_char(character_name, str(char_dir), language)
    if audio_path and audio_text:
        _server_refs[character_name] = {
            "audio_path": audio_path,
            "audio_text": audio_text,
            "language": normalize_language(language),
        }

    return {
        "status": "success",
        "character_name": character_name,
        "configured": True,
    }


@app.post("/api/webui/reference-audio/upload")
async def api_upload_reference_audio(file: UploadFile = File(...)):
    """上传参考音频，返回容器内路径"""
    dest = UPLOAD_DIR / file.filename
    content = await file.read()
    dest.write_bytes(content)
    return {"status": "success", "path": str(dest)}


@app.post("/api/webui/predefined-character/load")
def api_load_predefined(character_name: str = Form(...)):
    """
    从 HF 加载预定义角色。
    加载后自动保存到 characters.json（source=hf），
    后续重启可自动恢复。
    """
    load_predefined_character(character_name)

    # 将 Internal.py 中的引用音频复制到 Server.py（load_predefined_character
    # 只设置了 Internal.py 的 _reference_audios）
    from genie_tts.Internal import _reference_audios as _internal_refs
    if character_name in _internal_refs:
        _server_refs[character_name] = _internal_refs[character_name].copy()

    # 记录到配置文件（HF 角色的模型路径由 genie_tts 内部管理）
    config = _load_characters_config()
    config.setdefault("characters", {})
    if character_name not in config["characters"]:
        # 从 genie_tts.PredefinedCharacter 获取信息
        from genie_tts.PredefinedCharacter import CHARA_LANG
        lang = CHARA_LANG.get(character_name, "Japanese")
        config["characters"][character_name] = {
            "source": "hf",
            "language": lang,
            "audio_path": "",
            "audio_text": "",
        }
        _save_characters_config(config)

    return {"status": "success", "character_name": character_name}


# --- 共享 TTS 流式生成逻辑（避免重复代码和 HTTP 回环） ---

from fastapi.responses import Response
from pydantic import BaseModel
import io
import wave


async def _generate_tts_wav(character_name: str, text: str, split_sentence: bool) -> bytes:
    """
    收集 TTS 音频原始 PCM 数据，封装为完整 WAV 文件返回。
    """
    from genie_tts.Audio.ReferenceAudio import ReferenceAudio
    from genie_tts.Core.TTSPlayer import tts_player
    from genie_tts.Utils.Shared import context

    if character_name not in _server_refs:
        raise HTTPException(
            status_code=404,
            detail=f"Reference audio not set for '{character_name}'. "
                   f"Use /api/webui/characters/config first.",
        )

    loop = asyncio.get_running_loop()
    stream_queue: asyncio.Queue = asyncio.Queue()
    all_chunks = []

    def chunk_callback(chunk):
        loop.call_soon_threadsafe(stream_queue.put_nowait, chunk)

    def _run():
        context.current_speaker = character_name
        context.current_prompt_audio = ReferenceAudio(
            prompt_wav=_server_refs[character_name]["audio_path"],
            prompt_text=_server_refs[character_name]["audio_text"],
            language=_server_refs[character_name]["language"],
        )
        tts_player.start_session(
            play=False, split=split_sentence, save_path=None, chunk_callback=chunk_callback,
        )
        tts_player.feed(text)
        tts_player.end_session()
        tts_player.wait_for_tts_completion()

    await loop.run_in_executor(None, _run)

    while True:
        chunk = await stream_queue.get()
        if chunk is None:
            break
        all_chunks.append(chunk)

    # 将裸 PCM 数据封装为 WAV 格式
    audio_data = b''.join(all_chunks)
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(32000)
        wf.writeframes(audio_data)
    return buf.getvalue()


# --- 一键 TTS（供 Astrbot / 远程调用） ---

class OneShotTTSPayload(BaseModel):
    character_name: str
    text: str
    language: str
    onnx_model_dir: str
    audio_path: str
    audio_text: str
    split_sentence: bool = False


@app.post("/api/webui/tts/oneshot")
async def tts_oneshot(payload: OneShotTTSPayload):
    """
    一键 TTS：加载角色 → 设置参考音频 → 生成语音（流式 WAV）。
    每次调用都会重新加载角色和参考音频，适合 Astrbot 等 Agent 使用。
    """
    _load_char(payload.character_name, payload.onnx_model_dir, payload.language)
    _server_refs[payload.character_name] = {
        "audio_path": payload.audio_path,
        "audio_text": payload.audio_text,
        "language": normalize_language(payload.language),
    }
    wav_bytes = await _generate_tts_wav(payload.character_name, payload.text, payload.split_sentence)
    return Response(content=wav_bytes, media_type="audio/wav")


# --- 轻量 TTS（适用于已预配置的角色） ---

class LightTTSPayload(BaseModel):
    character_name: str
    text: str
    split_sentence: bool = False


@app.post("/api/webui/tts/light")
async def tts_light(payload: LightTTSPayload):
    """
    轻量 TTS：仅需角色名 + 文本。
    · 如果角色已加载 → 直接 TTS
    · 如果角色已配置但未加载 → 自动加载 + 设置参考音频
    · 未配置 → 404
    适合 Astrbot 的日常调用。
    """
    config = _load_characters_config().get("characters", {})
    if payload.character_name not in config:
        raise HTTPException(
            status_code=404,
            detail=f"Character '{payload.character_name}' not configured. "
                   f"Use WebUI → 模型管理 → 导入并配置角色.",
        )

    char = config[payload.character_name]
    name_lower = payload.character_name.lower()

    # 自动加载（如果尚未加载）
    if name_lower not in model_manager.character_to_language:
        source = char.get("source", "imported")
        if source == "hf":
            load_predefined_character(payload.character_name)
        else:
            model_dir = char.get("onnx_model_dir", "")
            lang = char.get("language", "jp")
            if not model_dir or not Path(model_dir).exists():
                raise HTTPException(500, detail=f"Model directory not found: {model_dir}")
            _load_char(payload.character_name, model_dir, lang)

    # 检查加载是否成功
    if name_lower not in model_manager.character_to_language:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to load character '{payload.character_name}'. "
                   f"Model files may be missing or corrupted. "
                   f"Try re-importing from WebUI → 管理.",
        )

    # 自动设置参考音频（如果尚未设置）
    if payload.character_name not in _server_refs:
        audio_path = char.get("audio_path", "")
        audio_text = char.get("audio_text", "")
        lang = char.get("language", "jp")
        if audio_path and audio_text and Path(audio_path).exists():
            _server_refs[payload.character_name] = {
                "audio_path": audio_path,
                "audio_text": audio_text,
                "language": normalize_language(lang),
            }

    wav_bytes = await _generate_tts_wav(payload.character_name, payload.text, payload.split_sentence)
    return Response(content=wav_bytes, media_type="audio/wav")


# ============================================================
# 5) 容器启动时自动加载已配置的角色
# ============================================================
_auto_load_characters()

# ============================================================
# 6) 静态文件挂载（最后注册，确保 API 路由优先）
# ============================================================
HERE = Path(__file__).parent
app.mount("/", StaticFiles(directory=str(HERE / "webui"), html=True), name="webui")
