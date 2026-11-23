FROM python:3.11-slim-bookworm
ENV PIP_NO_CACHE_DIR=1 OMP_NUM_THREADS=2 NUMBA_CACHE_DIR=/tmp/numba HF_HUB_DISABLE_XET=1
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core espeak-ng git curl unzip ca-certificates && rm -rf /var/lib/apt/lists/*
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch==2.5.1 torchaudio==2.5.1
RUN pip install "numpy>=2.0.2,<2.3" librosa==0.10.2.post1 kokoro-onnx==0.6.1 faster-whisper==1.2.1 soundfile eng_to_ipa inflect unidecode pypinyin cn2an jieba matplotlib && pip install --no-deps git+https://github.com/myshell-ai/OpenVoice.git
WORKDIR /opt/voice
RUN python -c "from huggingface_hub import snapshot_download; snapshot_download('myshell-ai/OpenVoiceV2',local_dir='checkpoints_v2',allow_patterns=['converter/*'])"
RUN curl --fail --location --retry 3 https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/kokoro-v1.0.onnx -o kokoro.onnx && curl --fail --location --retry 3 https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/voices-v1.0.bin -o voices.bin
RUN python -c "from huggingface_hub import snapshot_download; snapshot_download('Systran/faster-whisper-small',local_dir='whisper',allow_patterns=['*.json','*.txt','*.bin'])"
ENV HF_HOME=/opt/voice/hf
RUN pip install wavmark==0.0.3 && python -c "import wavmark; wavmark.load_model()" && chmod -R a+rX /opt/voice/hf
COPY voice.py /usr/local/bin/studio-voice
RUN chmod 755 /usr/local/bin/studio-voice && python -c "from openvoice.api import ToneColorConverter; from kokoro_onnx import Kokoro; from faster_whisper import WhisperModel"
ENV HF_HUB_OFFLINE=1
