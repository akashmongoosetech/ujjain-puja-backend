import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ChatMessage } from '../../src/models/ChatMessage.js';

vi.mock('../../src/models/ChatMessage.js', () => ({
  ChatMessage: {
    find: vi.fn(),
    countDocuments: vi.fn(),
    deleteMany: vi.fn(),
    create: vi.fn(),
  }
}));

import {
  estimateTokenCount,
  estimateMessagesTokenCount,
  createConversationSummary,
  formatHistoryForPrompt,
  buildOptimizedHistory,
  getContextForRag
} from '../../src/services/chatbot/conversationMemory.js';

describe('Conversation Memory Utilities', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('estimateTokenCount', () => {
    it('should return 0 for empty text', () => {
      expect(estimateTokenCount('')).toBe(0);
      expect(estimateTokenCount(null)).toBe(0);
      expect(estimateTokenCount(undefined)).toBe(0);
    });

    it('should estimate tokens based on character count', () => {
      const text = 'Hello world';
      const expected = Math.ceil(text.length / 3.5);
      expect(estimateTokenCount(text)).toBe(expected);
    });

    it('should handle longer text', () => {
      const text = 'This is a longer piece of text that should result in more tokens';
      const expected = Math.ceil(text.length / 3.5);
      expect(estimateTokenCount(text)).toBe(expected);
    });
  });

  describe('estimateMessagesTokenCount', () => {
    it('should return 0 for empty array', () => {
      expect(estimateMessagesTokenCount([])).toBe(0);
    });

    it('should sum token counts for all messages', () => {
      const messages = [
        { content: 'Hello' },
        { content: 'World' },
      ];
      const expected = messages.reduce((sum, m) => sum + Math.ceil(m.content.length / 3.5), 0);
      expect(estimateMessagesTokenCount(messages)).toBe(expected);
    });

    it('should handle messages without content', () => {
      const messages = [
        { content: 'Hello' },
        { content: '' },
        { sender: 'USER' },
      ];
      const expected = Math.ceil('Hello'.length / 3.5);
      expect(estimateMessagesTokenCount(messages)).toBe(expected);
    });
  });

  describe('createConversationSummary', () => {
    it('should return default message for empty array', () => {
      expect(createConversationSummary([])).toBe('No previous conversation.');
    });

    it('should extract topics from messages', () => {
      const messages = [
        { sender: 'USER', content: 'What is the price of Mangal Dosh Puja?' },
        { sender: 'ASSISTANT', content: 'The price starts at ₹5000' },
      ];
      const summary = createConversationSummary(messages);
      expect(summary).toContain('Pricing');
      expect(summary).toContain('Puja booking');
    });

    it('should detect Hindi content', () => {
      const messages = [
        { sender: 'USER', content: 'पंडित जी कौन सी भाषा बोलते हैं?' },
      ];
      const summary = createConversationSummary(messages);
      expect(summary).toContain('Pandit inquiry');
    });

    it('should include recent user questions', () => {
      const messages = Array(10).fill().map((_, i) => ({
        sender: i % 2 === 0 ? 'USER' : 'ASSISTANT',
        content: `Message ${i}`
      }));
      const summary = createConversationSummary(messages);
      expect(summary).toContain('Recent user questions');
    });
  });

  describe('formatHistoryForPrompt', () => {
    it('should return empty string for empty history', () => {
      expect(formatHistoryForPrompt([])).toBe('');
      expect(formatHistoryForPrompt(null)).toBe('');
    });

    it('should format history correctly', () => {
      const history = [
        { sender: 'USER', content: 'Hello' },
        { sender: 'ASSISTANT', content: 'Hi there' },
      ];
      const result = formatHistoryForPrompt(history);
      expect(result).toBe('User: Hello\nAssistant: Hi there');
    });

    it('should truncate long messages', () => {
      const longContent = 'a'.repeat(600);
      const history = [
        { sender: 'USER', content: longContent },
      ];
      const result = formatHistoryForPrompt(history);
      expect(result).toContain('a'.repeat(500));
      expect(result.length).toBeLessThan(600);
    });
  });
});

describe('buildOptimizedHistory (integration)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return messages as-is when under token limit', async () => {
    const mockMessages = [
      { _id: '1', sessionId: 'test', sender: 'USER', content: 'Hello', createdAt: new Date() },
      { _id: '2', sessionId: 'test', sender: 'ASSISTANT', content: 'Hi', createdAt: new Date() },
    ];

    ChatMessage.find.mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue(mockMessages),
    });

    const result = await buildOptimizedHistory('test-session', {
      maxHistoryMessages: 20,
      maxHistoryTokens: 4000,
    });

    expect(result.messages).toHaveLength(2);
    expect(result.wasSummarized).toBe(false);
  });

  it('should trim messages when over message limit', async () => {
    const mockMessages = Array(25).fill().map((_, i) => ({
      _id: String(i),
      sessionId: 'test',
      sender: i % 2 === 0 ? 'USER' : 'ASSISTANT',
      content: `Message ${i}`,
      createdAt: new Date(),
    }));

    ChatMessage.find.mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue(mockMessages),
    });

    const result = await buildOptimizedHistory('test-session', {
      maxHistoryMessages: 10,
      maxHistoryTokens: 4000,
    });

    expect(result.messages.length).toBeLessThanOrEqual(10);
  });
});