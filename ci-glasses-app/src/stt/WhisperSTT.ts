/**
 * WhisperSTT.ts
 *
 * OpenAI Whisper speech-to-text via the /v1/audio/transcriptions REST endpoint.
 * Works with any Whisper-compatible backend (OpenAI, Ollama, LocalAI, etc.).
 */

import type { STTEngine } from './STTEngine.ts';
import type { AuthMode } from '../config/Settings.ts';
import { authedFetch, bearerHeaders, type TokenProvider } from '../auth/TokenProvider.ts';

export class SpeechHttpError extends Error {
  constructor(readonly status: number) {
    super(`Whisper STT error ${status}`);
  }
}

export class WhisperSTT implements STTEngine {
  private configGeneration = 0;

  constructor(
    private baseUrl: string,
    private apiKey: string,
    private model = 'whisper-1',
    private tokenProvider?: TokenProvider,
    private authMode: AuthMode = 'apiKey',
    private isCurrent: () => boolean = () => true
  ) {}

  isAvailable(): boolean {
    return this.baseUrl.length > 0;
  }

  updateConfig(baseUrl: string, apiKey: string, model?: string, authMode?: AuthMode): void {
    this.configGeneration++;
    this.baseUrl = baseUrl;
    this.apiKey = apiKey;
    if (model) this.model = model;
    if (authMode) this.authMode = authMode;
  }

  async transcribe(audio: ArrayBuffer, format = 'wav'): Promise<string> {
    const formData = new FormData();
    formData.append(
      'file',
      new Blob([audio], { type: `audio/${format}` }),
      `audio.${format}`
    );
    formData.append('model', this.model);
    formData.append('response_format', 'json');

    const generation = this.configGeneration;
    const provider = this.tokenProvider;
    const url = `${this.baseUrl.replace(/\/+$/, '')}/v1/audio/transcriptions`;
    const response = await authedFetch(
      provider,
      this.apiKey,
      url,
      this.authMode,
      (bearer) => ({
        method: 'POST',
        headers: bearerHeaders(bearer),
        body: formData,
      }),
      () => this.configGeneration === generation && this.isCurrent()
    );

    if (!response.ok) {
      throw new SpeechHttpError(response.status);
    }

    const result = await response.json() as { text?: string };
    return result.text?.trim() ?? '';
  }
}
