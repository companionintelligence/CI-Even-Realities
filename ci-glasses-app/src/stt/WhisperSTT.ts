/**
 * WhisperSTT.ts
 *
 * OpenAI Whisper speech-to-text via the /v1/audio/transcriptions REST endpoint.
 * Works with any Whisper-compatible backend (OpenAI, Ollama, LocalAI, etc.).
 */

import type { STTEngine } from './STTEngine.ts';
import type { AuthMode } from '../config/Settings.ts';
import { authedFetch, bearerHeaders, type TokenProvider } from '../auth/TokenProvider.ts';

export class WhisperSTT implements STTEngine {
  constructor(
    private baseUrl: string,
    private apiKey: string,
    private model = 'whisper-1',
    private tokenProvider?: TokenProvider,
    private authMode: AuthMode = 'apiKey'
  ) {}

  isAvailable(): boolean {
    return this.baseUrl.length > 0;
  }

  updateConfig(baseUrl: string, apiKey: string, model?: string, authMode?: AuthMode): void {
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

    const url = `${this.baseUrl}/v1/audio/transcriptions`;
    const response = await authedFetch(
      this.tokenProvider,
      this.apiKey,
      url,
      this.authMode,
      (bearer) => ({
        method: 'POST',
        headers: bearerHeaders(bearer),
        body: formData,
      })
    );

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Whisper STT error ${response.status}: ${errText}`);
    }

    const result = await response.json() as { text?: string };
    return result.text?.trim() ?? '';
  }
}
