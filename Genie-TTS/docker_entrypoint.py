"""容器入口：下载 GenieData → 启动 WebUI 服务器。"""
import os
import sys
import time

GENIE_DATA_DIR = os.environ.get("GENIE_DATA_DIR", "/app/GenieData")
_REQUIRED_FILES = [
    os.path.join(GENIE_DATA_DIR, "chinese-hubert-base", "chinese-hubert-base.onnx"),
    os.path.join(GENIE_DATA_DIR, "speaker_encoder.onnx"),
    os.path.join(GENIE_DATA_DIR, "G2P", "ChineseG2P"),
    os.path.join(GENIE_DATA_DIR, "G2P", "EnglishG2P"),
]


def _is_genie_data_complete() -> bool:
    for path in _REQUIRED_FILES:
        if not os.path.exists(path):
            return False
    return True


def _download_genie_data():
    from huggingface_hub import snapshot_download
    print("Downloading GenieData (~391MB) from HuggingFace...")
    snapshot_download(
        repo_id="High-Logic/Genie",
        repo_type="model",
        allow_patterns="GenieData/*",
        local_dir="/app",
    )
    assert _is_genie_data_complete(), "GenieData download incomplete - missing files"


def main():
    os.makedirs(GENIE_DATA_DIR, exist_ok=True)

    max_retries = 3
    for attempt in range(1, max_retries + 1):
        if _is_genie_data_complete():
            print("GenieData already exists, skipping download.")
            break
        try:
            _download_genie_data()
            break
        except Exception as e:
            print(f"Download failed (attempt {attempt}/{max_retries}): {e}")
            if attempt < max_retries:
                wait = attempt * 5
                print(f"Retrying in {wait}s...")
                time.sleep(wait)
            else:
                print("All download attempts failed. Exiting.")
                sys.exit(1)

    # 启动扩展服务器（包含 WebUI）
    import uvicorn
    uvicorn.run("server_with_webui:app", host="0.0.0.0", port=8000, workers=1)


if __name__ == "__main__":
    main()
