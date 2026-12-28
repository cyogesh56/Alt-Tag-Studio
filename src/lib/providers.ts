import { AIProviderId } from './ai';

export interface ProviderInfo {
  id: AIProviderId;
  name: string;
  company: string;
  iconSrc: string;
  apiLink: string;
  /** Where the key page lives, shown so people know the link is genuine. */
  apiHost: string;
  keyHint: string;
}

export const PROVIDERS: Record<AIProviderId, ProviderInfo> = {
  gemini: { id: 'gemini', name: 'Gemini', company: 'Google', iconSrc: './icons/gemini.svg?v=2', apiLink: 'https://aistudio.google.com/app/apikey', apiHost: 'aistudio.google.com', keyHint: 'AIza…' },
  openai: { id: 'openai', name: 'ChatGPT', company: 'OpenAI', iconSrc: './icons/openai.svg?v=2', apiLink: 'https://platform.openai.com/api-keys', apiHost: 'platform.openai.com', keyHint: 'sk-…' },
  anthropic: { id: 'anthropic', name: 'Claude', company: 'Anthropic', iconSrc: './icons/anthropic.svg?v=2', apiLink: 'https://console.anthropic.com/settings/keys', apiHost: 'console.anthropic.com', keyHint: 'sk-ant-…' },
};
