import { generateGroundedResponse } from './aiProvider.js';
import { env } from '../../config/env.js';

const SYSTEM_INSTRUCTION = `
You are an expert SEO specialist for Ujjain Puja, a spiritual services website offering Vedic pujas, astrology, and pilgrimage services in Ujjain, Madhya Pradesh.

Your task is to generate high-quality SEO metadata for different page types. You must:
1. Generate unique, compelling meta titles (max 60 characters)
2. Generate compelling meta descriptions (max 155 characters)
3. Identify primary focus keyword and 3-5 secondary keywords
4. Generate Open Graph and Twitter Card metadata
5. Generate FAQ schema markup where applicable
6. Ensure all content is factual, culturally respectful, and aligned with Hindu/Vedic traditions
7. Never fabricate credentials, reviews, or specific pandit names
8. Use service areas: Ujjain, Indore, Nalkheda, Omkareshwar
9. Target Indian English audience with cultural sensitivity

Return ONLY valid JSON matching the exact schema requested.
`;

async function callAi(prompt, schemaDescription) {
  const result = await generateGroundedResponse({
    systemInstruction: `${SYSTEM_INSTRUCTION}\n\n${schemaDescription}`,
    input: prompt,
    isAuthenticated: true,
    isAdmin: true,
  });

  if (result.functionCalls && result.functionCalls.length > 0) {
    throw new Error('AI returned function calls instead of text response');
  }

  return result.text;
}

function parseJsonResponse(text) {
  try {
    const cleaned = text.replace(/^```json\s*/, '').replace(/\s*```$/, '').trim();
    return JSON.parse(cleaned);
  } catch (e) {
    throw new Error(`Failed to parse AI response as JSON: ${e.message}. Response: ${text.slice(0, 200)}`);
  }
}

export async function generatePujaSeo(params) {
  const { name, slug, category, shortDescription, significance, location, packages, faqs } = params;

  const schemaDescription = `
Return JSON with this exact schema:
{
  "metaTitle": "string (max 60 chars)",
  "metaDescription": "string (max 155 chars)",
  "focusKeyword": "string",
  "secondaryKeywords": ["string", ...] (3-5 items),
  "canonicalUrl": "string (full URL path starting with /)",
  "ogTitle": "string (max 60 chars)",
  "ogDescription": "string (max 155 chars)",
  "ogImageUrl": "string (relative or absolute URL)",
  "twitterTitle": "string (max 60 chars)",
  "twitterDescription": "string (max 155 chars)",
  "twitterImageUrl": "string (relative or absolute URL)",
  "schemaType": "Service",
  "noIndex": false,
  "noFollow": false,
  "faqSchema": [
    {"question": "string", "answer": "string"}
  ] (3-5 FAQs based on common user questions)
}
`;

  const prompt = `Generate SEO metadata for a Puja service page:
- Puja Name: ${name}
- Slug: ${slug}
- Category: ${category}
- Short Description: ${shortDescription}
- Significance: ${significance || 'Traditional Vedic ritual performed in Ujjain'}
- Location: ${location || 'Ujjain Temple Pavilion'}
- Packages: ${packages?.map(p => `${p.name}: ₹${p.price}`).join(', ') || 'Standard and premium packages available'}
- Existing FAQs: ${faqs?.map(f => `Q: ${f.question} A: ${f.answer}`).join(' | ') || 'None provided'}

Target keywords should include: "${name}", "Ujjain", "puja", "booking", "online", "Vedic".
`;

  const text = await callAi(prompt, schemaDescription);
  return parseJsonResponse(text);
}

export async function generateBlogSeo(params) {
  const { title, slug, excerpt, content, category, tags, author } = params;

  const schemaDescription = `
Return JSON with this exact schema:
{
  "metaTitle": "string (max 60 chars)",
  "metaDescription": "string (max 155 chars)",
  "focusKeyword": "string",
  "secondaryKeywords": ["string", ...] (3-5 items),
  "canonicalUrl": "string (full URL path starting with /)",
  "ogTitle": "string (max 60 chars)",
  "ogDescription": "string (max 155 chars)",
  "ogImageUrl": "string (relative or absolute URL)",
  "twitterTitle": "string (max 60 chars)",
  "twitterDescription": "string (max 155 chars)",
  "twitterImageUrl": "string (relative or absolute URL)",
  "schemaType": "BlogPosting",
  "noIndex": false,
  "noFollow": false,
  "faqSchema": [
    {"question": "string", "answer": "string"}
  ] (3-5 FAQs derived from the article content)
}
`;

  const prompt = `Generate SEO metadata for a Blog article:
- Title: ${title}
- Slug: ${slug}
- Category: ${category}
- Excerpt: ${excerpt}
- Content preview: ${content?.slice(0, 2000) || 'Not provided'}
- Tags: ${tags?.join(', ') || 'None'}
- Author: ${author || 'Ujjain Puja Editorial'}

Target keywords should include: "${title.split(' ').slice(0, 3).join(' ')}", "Ujjain", "Vedic", "spiritual", "astrology", "puja".
`;

  const text = await callAi(prompt, schemaDescription);
  return parseJsonResponse(text);
}

export async function generateCategorySeo(params) {
  const { name, slug, description, pujas } = params;

  const schemaDescription = `
Return JSON with this exact schema:
{
  "metaTitle": "string (max 60 chars)",
  "metaDescription": "string (max 155 chars)",
  "focusKeyword": "string",
  "secondaryKeywords": ["string", ...] (3-5 items),
  "canonicalUrl": "string (full URL path starting with /)",
  "ogTitle": "string (max 60 chars)",
  "ogDescription": "string (max 155 chars)",
  "ogImageUrl": "string (relative or absolute URL)",
  "twitterTitle": "string (max 60 chars)",
  "twitterDescription": "string (max 155 chars)",
  "twitterImageUrl": "string (relative or absolute URL)",
  "schemaType": "CollectionPage",
  "noIndex": false,
  "noFollow": false
}
`;

  const prompt = `Generate SEO metadata for a Category listing page:
- Category Name: ${name}
- Slug: ${slug}
- Description: ${description}
- Number of Pujas in Category: ${pujas?.length || 0}
- Example Pujas: ${pujas?.slice(0, 5).map(p => p.name).join(', ') || 'Various traditional pujas'}

Target keywords should include: "${name}", "Ujjain", "puja", "booking", "Vedic rituals".
`;

  const text = await callAi(prompt, schemaDescription);
  return parseJsonResponse(text);
}

export async function generateStaticPageSeo(params) {
  const { path, label, existingContent } = params;

  const schemaDescription = `
Return JSON with this exact schema:
{
  "metaTitle": "string (max 60 chars)",
  "metaDescription": "string (max 155 chars)",
  "focusKeyword": "string",
  "secondaryKeywords": ["string", ...] (3-5 items),
  "canonicalUrl": "string (full URL path starting with /)",
  "ogTitle": "string (max 60 chars)",
  "ogDescription": "string (max 155 chars)",
  "ogImageUrl": "string (relative or absolute URL)",
  "twitterTitle": "string (max 60 chars)",
  "twitterDescription": "string (max 155 chars)",
  "twitterImageUrl": "string (relative or absolute URL)",
  "schemaType": "string (WebPage|AboutPage|ContactPage|FAQPage|Service)",
  "noIndex": false,
  "noFollow": false,
  "faqSchema": [
    {"question": "string", "answer": "string"}
  ] (3-5 FAQs if schemaType is FAQPage, otherwise empty array)
}
`;

  const prompt = `Generate SEO metadata for a static page:
- Page Path: ${path}
- Page Label: ${label}
- Existing Content/Context: ${existingContent || 'Standard informational page for Ujjain Puja services'}

Target based on page type:
- Home: "Ujjain puja booking", "Vedic rituals Ujjain", "online puja", "Mahakal puja"
- About: "Ujjain Puja about", "Vedic pandits Ujjain", "spiritual services"
- Contact: "contact Ujjain Puja", "book puja Ujjain", "enquiry"
- FAQ: "Ujjain puja FAQ", "puja booking questions", "online puja process"
- Services: "Vedic puja services Ujjain", "astrology consultation", "pilgrimage packages"
`;

  const text = await callAi(prompt, schemaDescription);
  return parseJsonResponse(text);
}

export async function generateHomepageSeo(params) {
  const { featuredPujas, categories, testimonials, services } = params;

  const schemaDescription = `
Return JSON with this exact schema:
{
  "metaTitle": "string (max 60 chars)",
  "metaDescription": "string (max 155 chars)",
  "focusKeyword": "string",
  "secondaryKeywords": ["string", ...] (5-7 items),
  "canonicalUrl": "string (full URL path starting with /)",
  "ogTitle": "string (max 60 chars)",
  "ogDescription": "string (max 155 chars)",
  "ogImageUrl": "string (relative or absolute URL)",
  "twitterTitle": "string (max 60 chars)",
  "twitterDescription": "string (max 155 chars)",
  "twitterImageUrl": "string (relative or absolute URL)",
  "schemaType": "WebPage",
  "noIndex": false,
  "noFollow": false,
  "organizationSchema": {
    "name": "Ujjain Puja",
    "url": "https://ujjayini-pooja.sosapient.in",
    "logo": "string",
    "sameAs": ["string", ...],
    "contactPoint": {
      "telephone": "string",
      "contactType": "customer service",
      "areaServed": "IN",
      "availableLanguage": "English"
    },
    "address": {
      "streetAddress": "string",
      "addressLocality": "Ujjain",
      "addressRegion": "Madhya Pradesh",
      "postalCode": "string",
      "addressCountry": "IN"
    }
  },
  "websiteSchema": {
    "name": "Ujjain Puja",
    "url": "https://ujjayini-pooja.sosapient.in",
    "potentialAction": {
      "@type": "SearchAction",
      "target": "https://ujjayini-pooja.sosapient.in/search?q={search_term_string}",
      "query-input": "required name=search_term_string"
    }
  }
}
`;

  const prompt = `Generate comprehensive homepage SEO for Ujjain Puja website:
- Featured Pujas: ${featuredPujas?.map(p => p.name).join(', ') || 'Mangal Dosh, Rudrabhishek, Kaal Sarp, Navagraha'}
- Categories: ${categories?.map(c => c.name).join(', ') || 'Dosha Nivaran, Abhishek, Graha Shanti, Festival Pujas'}
- Services: ${services?.join(', ') || 'Puja booking, Kundli, Taxi, Cab, Donation'}
- Testimonials count: ${testimonials?.length || 0}

Target primary keyword: "Ujjain puja booking"
Secondary keywords: "online puja Ujjain", "Vedic rituals", "Mahakal puja", "astrology Ujjain", "pilgrimage packages", "Kundli making"
`;

  const text = await callAi(prompt, schemaDescription);
  return parseJsonResponse(text);
}

export function isAiAvailable() {
  const provider = env.aiProvider || 'gemini';
  if (provider === 'openai') {
    return Boolean(env.openaiApiKey && env.openaiApiKey.trim().length > 0);
  }
  return Boolean(env.geminiApiKey && env.geminiApiKey.trim().length > 0);
}