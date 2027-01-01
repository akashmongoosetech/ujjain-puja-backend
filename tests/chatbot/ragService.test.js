import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../src/models/Puja.js', () => ({
  Puja: { find: vi.fn() },
}));

vi.mock('../../src/models/Category.js', () => ({
  Category: { find: vi.fn() },
}));

vi.mock('../../src/models/Pandit.js', () => ({
  Pandit: { find: vi.fn() },
}));

import {
  buildContextualSearchQuery,
  hydrateFreshDocuments,
  buildGroundedSystemInstruction,
  buildUserPromptWithHistory
} from '../../src/services/rag/ragService.js';

describe('RAG Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('buildContextualSearchQuery', () => {
    it('should return original query when no history', () => {
      const result = buildContextualSearchQuery('What is the price?', []);
      expect(result).toBe('What is the price?');
    });

    it('should return original query when query is long', () => {
      const longQuery = 'a'.repeat(100);
      const result = buildContextualSearchQuery(longQuery, [{ content: 'history' }]);
      expect(result).toBe(longQuery);
    });

    it('should not modify query without follow-up patterns', () => {
      const result = buildContextualSearchQuery('Tell me about Ujjain', [{ content: 'history' }]);
      expect(result).toBe('Tell me about Ujjain');
    });

    it('should add context for follow-up queries', () => {
      const history = [
        { content: 'Mangal Dosh Puja costs ₹5000' },
        { content: 'It is performed at Mahakaleshwar temple' },
      ];
      const result = buildContextualSearchQuery('What about online booking?', history);
      expect(result).toContain('What about online booking?');
      expect(result).toContain('context:');
      expect(result).toContain('Mangal Dosh Puja');
    });

    it('should handle Hindi follow-up patterns', () => {
      const history = [{ content: 'Mangal Dosh Puja details' }];
      const result = buildContextualSearchQuery('इसकी कीमत क्या है?', history);
      expect(result).toContain('context:');
    });
  });

  describe('hydrateFreshDocuments', () => {
    it('should filter out deleted pujas', async () => {
      const { Puja } = await import('../../src/models/Puja.js');
      Puja.find.mockResolvedValue([]); // No live pujas found

      const rawResults = [
        { sourceType: 'PUJA', sourceId: 'deleted-id', score: 0.9 },
      ];

      const result = await hydrateFreshDocuments(rawResults);
      expect(result).toHaveLength(0);
    });

    it('should keep non-PUJA documents', async () => {
      const rawResults = [
        { sourceType: 'FAQ', sourceId: 'faq-1', score: 0.8, title: 'Test FAQ' },
      ];

      const result = await hydrateFreshDocuments(rawResults);
      expect(result).toHaveLength(1);
      expect(result[0].sourceType).toBe('FAQ');
    });
  });

  describe('buildGroundedSystemInstruction', () => {
    it('should include assistant name', () => {
      const instruction = buildGroundedSystemInstruction({
        assistantName: 'Test Assistant',
        fallbackMessage: 'Sorry',
        allowGeneralKnowledge: false,
      });
      expect(instruction).toContain('Test Assistant');
    });

    it('should include grounding rules', () => {
      const instruction = buildGroundedSystemInstruction({
        assistantName: 'Test',
        fallbackMessage: 'Sorry',
        allowGeneralKnowledge: false,
      });
      expect(instruction).toContain('Strict grounding rules');
      expect(instruction).toContain('NEVER invent');
      expect(instruction).toContain('exact INR prices');
    });

    it('should allow general knowledge when enabled', () => {
      const instruction = buildGroundedSystemInstruction({
        assistantName: 'Test',
        fallbackMessage: 'Sorry',
        allowGeneralKnowledge: true,
      });
      expect(instruction).toContain('general spiritual questions');
    });

    it('should forbid general knowledge when disabled', () => {
      const instruction = buildGroundedSystemInstruction({
        assistantName: 'Test',
        fallbackMessage: 'Sorry',
        allowGeneralKnowledge: false,
      });
      expect(instruction).toContain('Do not promise outcomes');
    });
  });

  describe('buildUserPromptWithHistory', () => {
    it('should include context text', () => {
      const result = buildUserPromptWithHistory({
        userQuery: 'Test query',
        recentHistory: [],
        contextText: '<context>Test context</context>',
      });
      expect(result).toContain('<context>Test context</context>');
      expect(result).toContain('<user_question>');
      expect(result).toContain('Test query');
    });

    it('should include recent conversation when available', () => {
      const history = [
        { sender: 'USER', content: 'Hello' },
        { sender: 'ASSISTANT', content: 'Hi there' },
      ];
      const result = buildUserPromptWithHistory({
        userQuery: 'Test query',
        recentHistory: history,
        contextText: '<context>Test</context>',
      });
      expect(result).toContain('<recent_conversation>');
      expect(result).toContain('User: Hello');
      expect(result).toContain('Assistant: Hi there');
    });

    it('should truncate long history messages', () => {
      const history = [
        { sender: 'USER', content: 'a'.repeat(700) },
      ];
      const result = buildUserPromptWithHistory({
        userQuery: 'Test query',
        recentHistory: history,
        contextText: '<context>Test</context>',
      });
      expect(result).toContain('a'.repeat(600));
    });

    it('should limit history to last 8 messages', () => {
      const history = Array(10).fill().map((_, i) => ({
        sender: i % 2 === 0 ? 'USER' : 'ASSISTANT',
        content: `Message ${i}`,
      }));
      const result = buildUserPromptWithHistory({
        userQuery: 'Test query',
        recentHistory: history,
        contextText: '<context>Test</context>',
      });
      // Should only include last 8 messages (4 pairs)
      const userMatches = result.match(/User:/g) || [];
      const assistantMatches = result.match(/Assistant:/g) || [];
      expect(userMatches.length + assistantMatches.length).toBeLessThanOrEqual(8);
    });
  });
});