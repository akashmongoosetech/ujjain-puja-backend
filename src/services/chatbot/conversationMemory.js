import { env } from '../../config/env.js';
import { ChatMessage } from '../../models/ChatMessage.js';
import { getActiveAiInfo } from '../ai/aiProvider.js';

const DEFAULT_MAX_TOKENS = 4000;
const SUMMARY_TRIGGER_RATIO = 0.75;
const MIN_HISTORY_FOR_SUMMARY = 10;
const SUMMARY_MAX_TOKENS = 800;

export function estimateTokenCount(text) {
  if (!text) return 0;
  const charCount = String(text).length;
  return Math.ceil(charCount / 3.5);
}

export function estimateMessagesTokenCount(messages) {
  return messages.reduce((sum, m) => sum + estimateTokenCount(m.content), 0);
}

export async function getConversationTokenBudget(sessionId) {
  const aiInfo = getActiveAiInfo();
  const maxContextTokens = aiInfo.provider === 'openai' ? 
    (env.openaiMaxContextTokens || 8000) : 
    (env.geminiMaxContextTokens || 32000);
  
  const reservedForResponse = 1500;
  const reservedForRag = 2000;
  const availableForHistory = Math.max(1000, maxContextTokens - reservedForResponse - reservedForRag);
  
  return {
    maxContextTokens,
    reservedForResponse,
    reservedForRag,
    availableForHistory,
    currentUsage: 0,
  };
}

export async function calculateHistoryTokens(sessionId, limit = 50) {
  const messages = await ChatMessage.find({ sessionId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .select('content sender createdAt')
    .lean();
  
  const reversed = messages.reverse();
  const totalTokens = estimateMessagesTokenCount(reversed);
  
  return {
    messages: reversed,
    totalTokens,
    messageCount: reversed.length,
  };
}

export async function buildOptimizedHistory(sessionId, options = {}) {
  const {
    maxHistoryMessages = 20,
    maxHistoryTokens = 4000,
    includeSystemPrompt = true,
    ragContextTokens = 0,
  } = options;
  
  const budget = await getConversationTokenBudget(sessionId);
  const effectiveMaxTokens = Math.min(maxHistoryTokens, budget.availableForHistory - ragContextTokens);
  
  const { messages, totalTokens } = await calculateHistoryTokens(sessionId, maxHistoryMessages * 2);
  
  if (totalTokens <= effectiveMaxTokens && messages.length <= maxHistoryMessages) {
    return {
      messages,
      totalTokens,
      wasSummarized: false,
      summary: null,
    };
  }
  
  if (messages.length < MIN_HISTORY_FOR_SUMMARY) {
    const trimmed = messages.slice(-maxHistoryMessages);
    return {
      messages: trimmed,
      totalTokens: estimateMessagesTokenCount(trimmed),
      wasSummarized: false,
      summary: null,
    };
  }
  
  const summaryResult = await summarizeOldHistory(messages, effectiveMaxTokens, maxHistoryMessages);
  return summaryResult;
}

async function summarizeOldHistory(messages, maxTokens, maxRecentMessages) {
  const recentMessages = messages.slice(-maxRecentMessages);
  const olderMessages = messages.slice(0, -maxRecentMessages);
  
  if (olderMessages.length === 0) {
    return {
      messages: recentMessages,
      totalTokens: estimateMessagesTokenCount(recentMessages),
      wasSummarized: false,
      summary: null,
    };
  }
  
  const summaryText = createConversationSummary(olderMessages);
  const summaryTokens = estimateTokenCount(summaryText);
  
  const availableForRecent = maxTokens - summaryTokens - 200;
  let finalRecent = recentMessages;
  let recentTokens = estimateMessagesTokenCount(recentMessages);
  
  while (recentTokens > availableForRecent && finalRecent.length > 2) {
    finalRecent = finalRecent.slice(1);
    recentTokens = estimateMessagesTokenCount(finalRecent);
  }
  
  const summaryMessage = {
    _id: 'summary',
    sessionId: messages[0]?.sessionId || '',
    sender: 'SYSTEM',
    content: `<conversation_summary>${summaryText}</conversation_summary>`,
    createdAt: olderMessages[olderMessages.length - 1]?.createdAt || new Date(),
    isSummary: true,
  };
  
  const allMessages = [summaryMessage, ...finalRecent];
  
  return {
    messages: allMessages,
    totalTokens: summaryTokens + recentTokens,
    wasSummarized: true,
    summary: summaryText,
  };
}

export function createConversationSummary(messages) {
  if (!messages.length) return 'No previous conversation.';
  
  const topics = new Set();
  const userQuestions = [];
  const keyDetails = [];
  
  for (const msg of messages) {
    if (msg.sender === 'USER') {
      const content = String(msg.content || '').trim();
      if (content.length > 5) {
        userQuestions.push(content.slice(0, 120));
      }
    }
    
    const content = String(msg.content || '').toLowerCase();
    if (content.includes('puja') || content.includes('पूजा')) topics.add('Puja booking');
    if (content.includes('pandit') || content.includes('पंडित')) topics.add('Pandit inquiry');
    if (content.includes('price') || content.includes('cost') || content.includes('कीमत') || content.includes('फीस') || content.includes('दक्षिणा')) topics.add('Pricing');
    if (content.includes('booking') || content.includes('बुक') || content.includes('बुकिंग')) topics.add('Booking process');
    if (content.includes('category') || content.includes('श्रेणी')) topics.add('Categories');
    if (content.includes('contact') || content.includes('phone') || content.includes('email') || content.includes('whatsapp') || content.includes('संपर्क') || content.includes('नंबर')) topics.add('Contact info');
    if (content.includes('online') || content.includes('offline')) topics.add('Online/Offline mode');
  }
  
  const topicList = Array.from(topics).slice(0, 8);
  const recentQuestions = userQuestions.slice(-5);
  
  let summary = `Previous conversation covered: ${topicList.join(', ')}. `;
  
  if (recentQuestions.length > 0) {
    summary += `Recent user questions: ${recentQuestions.join('; ')}. `;
  }
  
  summary += `Total messages: ${messages.length}.`;
  
  return summary;
}

export async function getLanguageHint(sessionId) {
  const messages = await ChatMessage.find({ sessionId, sender: 'USER' })
    .sort({ createdAt: -1 })
    .limit(5)
    .select('content')
    .lean();
  
  if (!messages.length) return 'auto';
  
  let hiCount = 0, enCount = 0, hinglishCount = 0;
  
  for (const msg of messages) {
    const text = String(msg.content || '');
    const devanagari = (text.match(/[\u0900-\u097F]/g) || []).length;
    const latin = (text.match(/[a-zA-Z]/g) || []).length;
    
    if (devanagari > latin * 2) hiCount++;
    else if (latin > devanagari * 2) enCount++;
    else hinglishCount++;
  }
  
  if (hiCount >= enCount && hiCount >= hinglishCount) return 'hi';
  if (enCount >= hiCount && enCount >= hinglishCount) return 'en';
  return 'hinglish';
}

export async function updateSessionLanguageHint(sessionId, languageHint) {
  const { ChatSession } = await import('../../models/ChatSession.js');
  await ChatSession.findOneAndUpdate(
    { sessionId },
    { languageHint },
    { new: true }
  );
}

export async function getContextForRag(sessionId, userQuery, options = {}) {
  const {
    maxHistoryMessages = 15,
    maxHistoryTokens = 3000,
  } = options;
  
  const { messages, totalTokens, wasSummarized, summary } = await buildOptimizedHistory(sessionId, {
    maxHistoryMessages,
    maxHistoryTokens,
  });
  
  const formattedHistory = messages
    .filter(m => !m.isSummary)
    .slice(-8)
    .map(m => ({
      sender: m.sender,
      content: String(m.content || '').slice(0, 500),
    }));
  
  return {
    recentHistory: formattedHistory,
    historyTokens: totalTokens,
    wasSummarized,
    summary: wasSummarized ? summary : null,
    messageCount: messages.filter(m => !m.isSummary).length,
  };
}

export function formatHistoryForPrompt(history) {
  if (!history || !history.length) return '';
  
  return history
    .map(m => `${m.sender === 'USER' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');
}

export async function pruneOldMessages(sessionId, keepLast = 100) {
  const count = await ChatMessage.countDocuments({ sessionId });
  if (count <= keepLast) return { deleted: 0, remaining: count };
  
  const toDelete = count - keepLast;
  const oldestMessages = await ChatMessage.find({ sessionId })
    .sort({ createdAt: 1 })
    .limit(toDelete)
    .select('_id')
    .lean();
  
  const ids = oldestMessages.map(m => m._id);
  await ChatMessage.deleteMany({ _id: { $in: ids } });
  
  return { deleted: ids.length, remaining: count - ids.length };
}