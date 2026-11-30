# TradeFlow Custom Fine-Tuned Whisper Model Artifacts

This directory contains the lightweight configuration and specification artifacts extracted from the custom fine-tuned Speech-to-Text (STT) model archives (`adapter.zip` and `merged.zip`, excluded from Git via `.gitignore` due to binary size).

## Model Summary

- **Base Model:** `openai/whisper-small` (`WhisperForConditionalGeneration`)
- **Fine-Tuning Method:** PEFT LoRA (`peft 0.21.2`) merged into standalone weights
- **LoRA Hyperparameters** (from [`adapter_config.json`](adapter_config.json)):
  - **Rank (`r`):** `32`
  - **Alpha (`lora_alpha`):** `64`
  - **Dropout (`lora_dropout`):** `0.05`
  - **Target Modules:** `q_proj`, `k_proj`, `v_proj`, `out_proj`, `fc1`, `fc2`
- **Excluded Binary Archives (`.gitignore`):**
  - `adapter.zip` — LoRA adapter weights (`adapter_model.safetensors`, ~51.9 MB) + tokenizer
  - `merged.zip` — Merged standalone Whisper-Small model (`model.safetensors`, ~967 MB) + tokenizer

## Included Metadata Files

| File | Description |
| :--- | :--- |
| [`adapter_config.json`](adapter_config.json) | PEFT LoRA configuration and target projection layers |
| [`config.json`](config.json) | Merged `WhisperForConditionalGeneration` architecture configuration |
| [`generation_config.json`](generation_config.json) | Decoder generation & multilingual token configuration |
| [`processor_config.json`](processor_config.json) | Feature extractor / audio processor configuration |
| [`tokenizer_config.json`](tokenizer_config.json) | Whisper tokenizer configuration |
| [`MODEL_CARD.md`](MODEL_CARD.md) | Auto-generated PEFT model card |
