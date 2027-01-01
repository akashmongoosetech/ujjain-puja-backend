/**
 * Intent Classification Service
 * Classifies user messages into intent categories BEFORE RAG retrieval.
 * Handles greetings, farewells, thanks, and general conversation naturally.
 */

// Intent types supported
export const INTENT_TYPES = {
  GREETING: 'greeting',
  FAREWELL: 'farewell',
  THANKS: 'thanks',
  GENERAL_CONVERSATION: 'general_conversation',
  PUJA_INFORMATION: 'puja_information',
  PUJA_PRICING: 'puja_pricing',
  PUJA_CATEGORIES: 'puja_categories',
  BOOKING_INFORMATION: 'booking_information',
  ONLINE_OFFLINE_BOOKING: 'online_offline_booking',
  PANDIT_INFORMATION: 'pandit_information',
  PAYMENT_INFORMATION: 'payment_information',
  DONATION_INFORMATION: 'donation_information',
  BOOKING_STATUS: 'booking_status',
  PAYMENT_STATUS: 'payment_status',
  WEBSITE_NAVIGATION: 'website_navigation',
  CONTACT_REQUEST: 'contact_request',
  UNKNOWN: 'unknown',
};

// Greeting patterns (Hindi, English, Hinglish)
const GREETING_PATTERNS = [
  // English
  /^\s*(hi|hello|hey|hii|hiii|hiya|howdy)\s*\.?\s*$/i,
  /^\s*(good\s+(morning|afternoon|evening|night))\s*\.?\s*$/i,
  // Hindi/Devanagari
  /^\s*(नमस्ते|नमस्कार|प्रणाम|जय\s*श्री\s*महाकाल|जय\s*महाकाल|जय\s*श्री\s*राम|राधे\s*राधे|हर\s*हर\s*महादेव)\s*\.?\s*$/i,
  // Hinglish
  /^\s*(namaste|namaskar|pranam|jai\s*shri\s*mahakal|jai\s*mahakal|jai\s*shri\s*ram|radhe\s*radhe|har\s*har\s*mahadev)\s*\.?\s*$/i,
  // Common variations
  /^\s*(hey\s+there|hi\s+there|hello\s+there)\s*\.?\s*$/i,
];

// Farewell patterns
const FAREWELL_PATTERNS = [
  /^\s*(bye|goodbye|good\s*bye|see\s*you|see\s*ya|take\s*care|ttyl|gtg|gn)\s*\.?\s*$/i,
  /^\s*(अलविदा|फिर\s*मिलेंगे|चलता\s*हूँ|नमस्ते|प्रणाम)\s*\.?\s*$/i,
  /^\s*(alvida|phir\s*milenge|chalta\s*hu|namaste|pranam)\s*\.?\s*$/i,
];

// Thanks patterns
const THANKS_PATTERNS = [
  /^\s*(thanks|thank\s*you|thx|ty|tyvm|thanks\s*a\s*lot|thank\s*you\s*so\s*much)\s*\.?\s*$/i,
  /^\s*(धन्यवाद|शुक्रिया|आभार|बहुत\s*धन्यवाद)\s*\.?\s*$/i,
  /^\s*(dhanyawad|shukriya|aabhar|bahut\s*dhanyawad)\s*\.?\s*$/i,
];

// General conversation patterns (how are you, what's up, etc.)
const GENERAL_CONVERSATION_PATTERNS = [
  /^\s*(how\s+are\s+you|how\s+ru|how\s+are\s+u|how\s+r\s+u|what'?s\s+up|whats\s+up|sup|kaise\s+ho|kaisa\s+hai|kya\s+haal|kaisi\s+hai|kya\s+chal\s+raha|कैसे\s+हो|कैसा\s+है|क्या\s+हाल|क्या\s+हाल\s+है|क्या\s+चल\s+रहा)\s*[?.!]*\s*$/i,
  /^\s*(who\s+are\s+you|what\s+are\s+you|what\s+can\s+you\s+do|tum\s+kaun\s+ho|aap\s+kaun\s+ho|tum\s+kya\s+kar\s+sakte\s+ho|तुम\s+कौन\s+हो|आप\s+कौन\s+हो)\s*[?.!]*\s*$/i,
  /^\s*(nice|good|great|awesome|cool|ok|okay|ठीक\s+है|अच्छा|बढ़िया|सही\s+है)\s*[?.!]*\s*$/i,
];

// Contact request patterns (explicit human assistance requests)
const CONTACT_REQUEST_PATTERNS = [
  /(contact\s+(team|support|human|person|agent|representative)|talk\s+to\s+(human|person|someone|agent)|speak\s+to\s+(human|person|someone|agent)|human\s+(help|assistance|support)|call\s+me|callback|call\s+back|want\s+to\s+talk\s+to|need\s+human|need\s+assistance|need\s+support)/i,
  /(टीम\s+से\s+(बात|संपर्क)|मानव\s+(सहायता|संपर्क)|कॉल\s+(करो|करें|बैक)|इंसान\s+से\s+(बात|संपर्क))/i,
];

/**
 * Normalizes text for pattern matching
 */
function normalizeText(text) {
  return String(text || '').trim().toLowerCase();
}

/**
 * Checks if text matches any pattern in the array
 */
function matchesAny(text, patterns) {
  const normalized = normalizeText(text);
  return patterns.some((pattern) => pattern.test(normalized));
}

/**
 * Classifies the intent of a user message
 * @param {string} message - User's message
 * @param {Array} recentHistory - Recent conversation history
 * @returns {Object} Intent classification result
 */
export function classifyIntent(message, recentHistory = []) {
  const text = String(message || '').trim();
  
  if (!text) {
    return {
      intent: INTENT_TYPES.UNKNOWN,
      confidence: 0,
      shouldUseRag: true,
      requiresHumanSupport: false,
      showContactForm: false,
    };
  }

  // Check for explicit contact requests first (highest priority for form display)
  if (matchesAny(text, CONTACT_REQUEST_PATTERNS)) {
    return {
      intent: INTENT_TYPES.CONTACT_REQUEST,
      confidence: 0.95,
      shouldUseRag: false,
      requiresHumanSupport: true,
      showContactForm: true,
    };
  }

  // Check greetings
  if (matchesAny(text, GREETING_PATTERNS)) {
    return {
      intent: INTENT_TYPES.GREETING,
      confidence: 0.98,
      shouldUseRag: false,
      requiresHumanSupport: false,
      showContactForm: false,
    };
  }

  // Check farewells
  if (matchesAny(text, FAREWELL_PATTERNS)) {
    return {
      intent: INTENT_TYPES.FAREWELL,
      confidence: 0.98,
      shouldUseRag: false,
      requiresHumanSupport: false,
      showContactForm: false,
    };
  }

  // Check thanks
  if (matchesAny(text, THANKS_PATTERNS)) {
    return {
      intent: INTENT_TYPES.THANKS,
      confidence: 0.98,
      shouldUseRag: false,
      requiresHumanSupport: false,
      showContactForm: false,
    };
  }

  // Check general conversation
  if (matchesAny(text, GENERAL_CONVERSATION_PATTERNS)) {
    return {
      intent: INTENT_TYPES.GENERAL_CONVERSATION,
      confidence: 0.9,
      shouldUseRag: false,
      requiresHumanSupport: false,
      showContactForm: false,
    };
  }

  // For longer messages, check if they contain greeting/farewell/thanks keywords
  // but also have additional content (e.g., "Hi, I want to book a puja")
  const words = text.split(/\s+/);
  if (words.length > 3) {
    const firstFewWords = words.slice(0, 3).join(' ');
    if (matchesAny(firstFewWords, GREETING_PATTERNS) || 
        matchesAny(firstFewWords, FAREWELL_PATTERNS) ||
        matchesAny(firstFewWords, THANKS_PATTERNS)) {
      // Message starts with greeting/farewell/thanks but has more content
      // Let it go through RAG for the actual query part
      return {
        intent: INTENT_TYPES.UNKNOWN,
        confidence: 0.5,
        shouldUseRag: true,
        requiresHumanSupport: false,
        showContactForm: false,
      };
    }
  }

  // Default: unknown intent, use RAG
  return {
    intent: INTENT_TYPES.UNKNOWN,
    confidence: 0.5,
    shouldUseRag: true,
    requiresHumanSupport: false,
    showContactForm: false,
  };
}

/**
 * Generates a natural response for non-RAG intents
 * @param {string} intent - The classified intent
 * @param {string} languageHint - Language hint ('hi', 'hinglish', 'en', 'auto')
 * @returns {string} Natural language response
 */
export function generateIntentResponse(intent, languageHint = 'auto') {
  const isHindi = languageHint === 'hi';
  const isHinglish = languageHint === 'hinglish';
  
  switch (intent) {
    case INTENT_TYPES.GREETING:
      if (isHindi) {
        return 'नमस्ते! जय श्री महाकाल! 🙏 मैं Ujjayini Puja का AI Assistant हूँ। बताइए, मैं आपकी किस पूजा, बुकिंग या धार्मिक जानकारी में सहायता कर सकता हूँ?';
      }
      if (isHinglish) {
        return 'नमस्ते! जय श्री महाकाल! 🙏 Main Ujjayini Puja ka AI Assistant hoon. Bataiye, main aapki kis puja, booking ya dharmik jaankari mein sahayata kar sakta hoon?';
      }
      return 'Namaste! Jai Shri Mahakal! 🙏 I\'m the Ujjayini Puja AI Assistant. How can I help you with puja information, bookings, or spiritual queries today?';

    case INTENT_TYPES.FAREWELL:
      if (isHindi) {
        return 'जय श्री महाकाल! 🙏 आपका दिन शुभ हो। जब भी जरूरत हो, वापस आइएगा।';
      }
      if (isHinglish) {
        return 'जय श्री महाकाल! 🙏 Aapka din shubh ho. Jab bhi zaroorat ho, wapas aaiyega.';
      }
      return 'Jai Shri Mahakal! 🙏 Have a blessed day. Come back anytime you need assistance.';

    case INTENT_TYPES.THANKS:
      if (isHindi) {
        return 'आपका स्वागत है! जय श्री महाकाल! 🙏 और कुछ पूछना हो तो बेझिझक बताइए।';
      }
      if (isHinglish) {
        return 'Aapka swagat hai! जय श्री महाकाल! 🙏 Aur kuch poochna ho to bezijhak bataiye.';
      }
      return 'You\'re welcome! Jai Shri Mahakal! 🙏 Feel free to ask if you need anything else.';

    case INTENT_TYPES.GENERAL_CONVERSATION:
      if (isHindi) {
        return 'मैं आपकी सहायता के लिए तैयार हूँ! बताइए, आपको उज्जैन की किस पूजा के बारे में जानकारी चाहिए?';
      }
      if (isHinglish) {
        return 'Main aapki sahayata ke liye taiyaar hoon! Bataiye, aapko Ujjain ki kis puja ke baare mein jaankari chahiye?';
      }
      return 'I\'m here to help! What would you like to know about Ujjain pujas, bookings, or our services?';

    default:
      return '';
  }
}

/**
 * Detects language from text
 * @param {string} text - Input text
 * @returns {'hi' | 'hinglish' | 'en'} Language code
 */
export function detectLanguage(text) {
  const normalized = String(text || '').trim();
  if (!normalized) return 'auto';
  
  // Check for Devanagari script
  if (/[\u0900-\u097F]/.test(normalized)) {
    // Check if it's mixed with English (Hinglish)
    if (/\b(kya|hai|hain|kaise|kitni|kitna|keemat|kimat|puja\s+batao|mujhe|aapki|chahiye|karna|karni|hota|hoti|kaun|bhasha|panditji|aur|mein|se|ke|ki)\b/i.test(normalized)) {
      return 'hinglish';
    }
    return 'hi';
  }
  
  // Check for Hinglish patterns
  if (/\b(kya|hai|hain|kaise|kitni|kitna|keemat|kimat|puja\s+batao|mujhe|aapki|chahiye|karna|karni|hota|hoti|kaun|bhasha|panditji|aur|mein|se|ke|ki)\b/i.test(normalized)) {
    return 'hinglish';
  }
  
  return 'en';
}