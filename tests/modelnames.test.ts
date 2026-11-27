import { describe, it, expect } from 'vitest';
import { DEFAULT_MODELS, RC_KEYS, pickModel } from '../src/ai/modelnames';

describe('the cloud model names from Remote Config', () => {
  it('takes a Gemini model name from Remote Config', () => {
    expect(pickModel('gemini-3.9-flash', DEFAULT_MODELS.read)).toBe('gemini-3.9-flash');
    expect(pickModel('  gemini-4-flash-lite  ', DEFAULT_MODELS.fallback)).toBe('gemini-4-flash-lite');
  });

  it('keeps the default when the value is missing or empty', () => {
    expect(pickModel(undefined, DEFAULT_MODELS.read)).toBe('gemini-3.8-flash');
    expect(pickModel(null, DEFAULT_MODELS.fallback)).toBe('gemini-3.5-flash-lite');
    expect(pickModel('', DEFAULT_MODELS.read)).toBe('gemini-3.8-flash');
  });

  it('never lets a typo in the console take the cloud down', () => {
    for (const bad of ['Gemini 3.8 Flash', 'gpt-5', 'gemini-', 'gemini-3.8-flash; drop', 'models/gemini-3.8-flash', 'gemini-3.8-flash\nx'])
      expect(pickModel(bad, DEFAULT_MODELS.read)).toBe(DEFAULT_MODELS.read);
  });

  it('has one parameter per job, named as in the Remote Config template', () => {
    expect(RC_KEYS).toEqual({ read: 'read_model_name', fallback: 'fallback_model_name' });
  });
});
