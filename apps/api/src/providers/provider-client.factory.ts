import { Injectable, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AiProviderId, PROVIDER_DESCRIPTORS } from '@modelforge/shared';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ProviderChatRequest {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  responseJson?: boolean;
}

export interface ProviderChatResponse {
  content: string;
  model: string;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
}

export interface ProviderListModelsResult {
  models: string[];
}

/** Public contract implemented by every provider client. */
export interface ProviderClient {
  chat(req: ProviderChatRequest): Promise<ProviderChatResponse>;
  listModels(): Promise<ProviderListModelsResult>;
  healthCheck(): Promise<{ healthy: boolean; detail: string }>;
}

/**
 * A provider-agnostic AI integration layer. Each provider implements a common
 * interface so the rest of the system (model planning, code generation) can call
 * any AI API without knowing the protocol details.
 *
 * OpenAI-compatible providers (OpenAI, Gemini, Azure OpenAI, custom endpoints)
 * share one implementation; Anthropic and Hugging Face have their own.
 */
@Injectable()
export class ProviderClientFactory {
  constructor(private readonly config: ConfigService) {}

  /**
   * Builds a client for the given provider using the supplied (already-decrypted)
   * API key and optional base URL.
   */
  build(provider: AiProviderId, apiKey: string, baseUrl: string | null = null, defaultModel: string | null = null): ProviderClient {
    const descriptor = PROVIDER_DESCRIPTORS[provider];
    if (!descriptor) {
      throw new BadRequestException(`Unknown AI provider: ${provider}`);
    }
    if (descriptor.openaiCompatible) {
      return new OpenAiCompatibleClient(provider, apiKey, baseUrl, defaultModel, this.config);
    }
    if (provider === 'anthropic') {
      return new AnthropicClient(apiKey, baseUrl, defaultModel, this.config);
    }
    if (provider === 'huggingface') {
      return new HuggingFaceClient(apiKey, baseUrl, defaultModel, this.config);
    }
    throw new BadRequestException(`Provider ${provider} is not supported`);
  }
}

abstract class BaseProviderClient implements ProviderClient {
  protected model: string;
  protected constructor(
    protected readonly apiKey: string,
    protected readonly baseUrl: string | null,
    defaultModel: string | null,
    protected readonly config: ConfigService,
  ) {
    this.model = defaultModel || '';
  }

  abstract chat(req: ProviderChatRequest): Promise<ProviderChatResponse>;
  abstract listModels(): Promise<ProviderListModelsResult>;
  abstract healthCheck(): Promise<{ healthy: boolean; detail: string }>;
}

class OpenAiCompatibleClient extends BaseProviderClient {
  constructor(
    private readonly providerId: AiProviderId,
    apiKey: string,
    baseUrl: string | null,
    defaultModel: string | null,
    config: ConfigService,
  ) {
    super(apiKey, baseUrl, defaultModel, config);
  }

  private get endpoint(): string {
    if (this.baseUrl) return this.baseUrl.replace(/\/+$/, '');
    // Default base URLs per OpenAI-compatible provider.
    const defaults: Record<string, string> = {
      openai: 'https://api.openai.com/v1',
      gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
      azure_openai: 'https://api.openai.com/v1',
      custom_openai: 'https://api.openai.com/v1',
    };
    return defaults[this.providerId] || 'https://api.openai.com/v1';
  }

  async chat(req: ProviderChatRequest): Promise<ProviderChatResponse> {
    const model = req.model || this.model;
    if (!model) throw new BadRequestException('No model specified for provider call');
    const url = `${this.endpoint}/chat/completions`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: req.messages,
        temperature: req.temperature ?? 0.2,
        max_tokens: req.maxTokens,
        ...(req.responseJson ? { response_format: { type: 'json_object' } } : {}),
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new BadRequestException(`Provider API error (${res.status}): ${text}`);
    }
    const json = await res.json();
    const choice = json.choices?.[0];
    const content = choice?.message?.content ?? '';
    return {
      content,
      model,
      usage: {
        promptTokens: json.usage?.prompt_tokens ?? 0,
        completionTokens: json.usage?.completion_tokens ?? 0,
        totalTokens: json.usage?.total_tokens ?? 0,
      },
    };
  }

  async listModels(): Promise<ProviderListModelsResult> {
    const res = await fetch(`${this.endpoint}/models`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
    });
    if (!res.ok) throw new BadRequestException(`Failed to list models (${res.status})`);
    const json = await res.json();
    return { models: (json.data || json.models || []).map((m: { id: string }) => m.id) };
  }

  async healthCheck(): Promise<{ healthy: boolean; detail: string }> {
    try {
      const res = await fetch(`${this.endpoint}/models`, {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      });
      return {
        healthy: res.ok,
        detail: res.ok ? 'OK' : `HTTP ${res.status}`,
      };
    } catch (e) {
      return { healthy: false, detail: (e as Error).message };
    }
  }
}

class AnthropicClient extends BaseProviderClient {
  constructor(
    apiKey: string,
    baseUrl: string | null,
    defaultModel: string | null,
    config: ConfigService,
  ) {
    super(apiKey, baseUrl, defaultModel, config);
  }

  private get endpoint(): string {
    return this.baseUrl ? this.baseUrl.replace(/\/+$/, '') : 'https://api.anthropic.com/v1';
  }

  async chat(req: ProviderChatRequest): Promise<ProviderChatResponse> {
    const model = req.model || this.model || 'claude-3-5-sonnet-latest';
    const res = await fetch(`${this.endpoint}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: req.maxTokens ?? 1024,
        system: req.messages.find((m) => m.role === 'system')?.content ?? undefined,
        messages: req.messages.filter((m) => m.role !== 'system'),
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new BadRequestException(`Anthropic API error (${res.status}): ${text}`);
    }
    const json = await res.json();
    const content = (json.content || []).map((c: { text: string }) => c.text).join('');
    return {
      content,
      model,
      usage: {
        promptTokens: json.usage?.input_tokens ?? 0,
        completionTokens: json.usage?.output_tokens ?? 0,
        totalTokens: (json.usage?.input_tokens ?? 0) + (json.usage?.output_tokens ?? 0),
      },
    };
  }

  async listModels(): Promise<ProviderListModelsResult> {
    return { models: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-opus-latest'] };
  }

  async healthCheck(): Promise<{ healthy: boolean; detail: string }> {
    try {
      const res = await fetch(`${this.endpoint}/models`, {
        headers: { 'x-api-key': this.apiKey, 'anthropic-version': '2023-06-01' },
      });
      return { healthy: res.ok, detail: res.ok ? 'OK' : `HTTP ${res.status}` };
    } catch (e) {
      return { healthy: false, detail: (e as Error).message };
    }
  }
}

class HuggingFaceClient extends BaseProviderClient {
  constructor(
    apiKey: string,
    baseUrl: string | null,
    defaultModel: string | null,
    config: ConfigService,
  ) {
    super(apiKey, baseUrl, defaultModel, config);
  }

  private get endpoint(): string {
    return this.baseUrl ? this.baseUrl.replace(/\/+$/, '') : 'https://api-inference.huggingface.co';
  }

  async chat(req: ProviderChatRequest): Promise<ProviderChatResponse> {
    const model = req.model || this.model || 'facebook/bart-large-cnn';
    const res = await fetch(`${this.endpoint}/models/${model}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({ inputs: req.messages.map((m) => m.content).join(' ') }),
    });
    if (!res.ok) {
      const text = await res.text();
      throw new BadRequestException(`Hugging Face API error (${res.status}): ${text}`);
    }
    const json = await res.json();
    const content = typeof json === 'string' ? json : JSON.stringify(json);
    return { content, model, usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 } };
  }

  async listModels(): Promise<ProviderListModelsResult> {
    const res = await fetch('https://huggingface.co/api/models', {
      headers: { Authorization: `Bearer ${this.apiKey}` },
    });
    if (!res.ok) throw new BadRequestException('Failed to list HF models');
    const json = await res.json();
    return { models: (json as Array<{ id: string }>).slice(0, 50).map((m) => m.id) };
  }

  async healthCheck(): Promise<{ healthy: boolean; detail: string }> {
    try {
      const res = await fetch('https://huggingface.co/api/whoami-v2', {
        headers: { Authorization: `Bearer ${this.apiKey}` },
      });
      return { healthy: res.ok, detail: res.ok ? 'OK' : `HTTP ${res.status}` };
    } catch (e) {
      return { healthy: false, detail: (e as Error).message };
    }
  }
}
