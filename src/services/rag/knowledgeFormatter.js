/**
 * Formats ONLY strictly public MongoDB records into clean RAG knowledge documents.
 * Private fields (passwords, OTPs, emails, pandit mobile/address, bookings, payments,
 * admin remarks, customer PII) are NEVER included.
 */

export function formatPujaKnowledge(pujaDoc) {
  const puja = typeof pujaDoc.toObject === 'function' ? pujaDoc.toObject() : pujaDoc;
  if (!puja || puja.isActive === false) return null;

  const modes = [];
  if (puja.modeConfig?.onlineEnabled) {
    modes.push(`Online Puja (INR ${puja.modeConfig.onlinePrice})`);
  }
  if (puja.modeConfig?.offlineEnabled) {
    modes.push(`Offline Puja at ${puja.modeConfig.offlineLocation || puja.location || 'Ujjain'} (INR ${puja.modeConfig.offlinePrice})`);
  }

  const packagesText = (puja.packages || [])
    .map((pkg) => `${pkg.name}: INR ${pkg.price} (${pkg.duration || puja.duration}, ${pkg.pandits || 'Vedic Pandit'}, samagri ${pkg.samagriIncluded ? 'included' : 'optional'})`)
    .join('; ');

  const faqsText = (puja.faqs || [])
    .slice(0, 6)
    .map((f) => `Q: ${f.question} A: ${f.answer}`)
    .join(' | ');

  const lines = [
    `Type: Puja`,
    `Name: ${puja.name}${puja.sanskritName ? ` (${puja.sanskritName})` : ''}`,
    `Category: ${puja.category}`,
    `Starting Price: INR ${puja.startingPrice}`,
    `Duration: ${puja.duration || '2–3 Hours'}`,
    `Location: ${puja.location || 'Ujjain Temple Pavilion'}`,
    `Recommended Days: ${puja.recommendedDays || 'All auspicious days'}`,
    modes.length > 0 ? `Available Modes: ${modes.join(', ')}` : 'Available Modes: Currently unavailable',
    puja.shortDescription ? `Summary: ${puja.shortDescription}` : '',
    puja.intro ? `Introduction: ${puja.intro}` : '',
    puja.significance ? `Significance: ${puja.significance}` : '',
    Array.isArray(puja.traditionalBenefits) && puja.traditionalBenefits.length > 0
      ? `Traditional Benefits: ${puja.traditionalBenefits.join('; ')}`
      : '',
    Array.isArray(puja.whoShouldConsider) && puja.whoShouldConsider.length > 0
      ? `Who Should Consider: ${puja.whoShouldConsider.join('; ')}`
      : '',
    Array.isArray(puja.samagri) && puja.samagri.length > 0 ? `Samagri: ${puja.samagri.join(', ')}` : '',
    packagesText ? `Packages: ${packagesText}` : '',
    puja.modeConfig?.onlineInstructions ? `Online Instructions: ${puja.modeConfig.onlineInstructions}` : '',
    faqsText ? `FAQs: ${faqsText}` : '',
  ].filter(Boolean);

  return {
    sourceType: 'PUJA',
    sourceId: String(puja._id || puja.id),
    sourceUpdatedAt: puja.updatedAt ? new Date(puja.updatedAt) : new Date(),
    title: puja.name,
    slug: puja.slug || '',
    href: puja.slug ? `/pujas/${puja.slug}` : '/pujas',
    content: lines.join('\n'),
    metadata: {
      category: puja.category,
      startingPrice: puja.startingPrice,
      onlineEnabled: Boolean(puja.modeConfig?.onlineEnabled),
      offlineEnabled: Boolean(puja.modeConfig?.offlineEnabled),
      onlinePrice: puja.modeConfig?.onlinePrice ?? puja.startingPrice,
      offlinePrice: puja.modeConfig?.offlinePrice ?? puja.startingPrice,
    },
  };
}

export function formatCategoryKnowledge(categoryDoc) {
  const cat = typeof categoryDoc.toObject === 'function' ? categoryDoc.toObject() : categoryDoc;
  if (!cat || cat.isActive === false) return null;

  const lines = [
    `Type: Puja Category`,
    `Name: ${cat.name}${cat.sanskritName ? ` (${cat.sanskritName})` : ''}`,
    cat.keyDeities ? `Key Deities: ${cat.keyDeities}` : '',
    cat.shortDescription ? `Description: ${cat.shortDescription}` : '',
    cat.overview && cat.overview !== cat.shortDescription ? `Overview: ${cat.overview}` : '',
  ].filter(Boolean);

  return {
    sourceType: 'CATEGORY',
    sourceId: String(cat._id || cat.id),
    sourceUpdatedAt: cat.updatedAt ? new Date(cat.updatedAt) : new Date(),
    title: cat.name,
    slug: cat.slug || '',
    href: cat.slug ? `/puja-categories/${cat.slug}` : '/puja-categories',
    content: lines.join('\n'),
    metadata: {
      keyDeities: cat.keyDeities || '',
    },
  };
}

export function formatPanditKnowledge(panditDoc) {
  const pandit = typeof panditDoc.toObject === 'function' ? panditDoc.toObject() : panditDoc;
  if (!pandit || pandit.status !== 'ACTIVE') return null;

  // STRICT PRIVACY: Never index pandit.mobile or pandit.address into public RAG!
  const lines = [
    `Type: Vedic Pandit`,
    `Name: ${pandit.name}`,
    `Experience: ${pandit.experienceYears} years`,
    Array.isArray(pandit.specialization) && pandit.specialization.length > 0
      ? `Specializations: ${pandit.specialization.join(', ')}`
      : '',
    Array.isArray(pandit.languages) && pandit.languages.length > 0
      ? `Languages Spoken: ${pandit.languages.join(', ')}`
      : '',
    `Availability Status: ${pandit.availability}`,
    pandit.bio ? `Profile: ${pandit.bio}` : '',
  ].filter(Boolean);

  return {
    sourceType: 'PANDIT',
    sourceId: String(pandit._id || pandit.id),
    sourceUpdatedAt: pandit.updatedAt ? new Date(pandit.updatedAt) : new Date(),
    title: pandit.name,
    slug: '',
    href: '/pujas',
    content: lines.join('\n'),
    metadata: {
      languages: pandit.languages || [],
      specialization: pandit.specialization || [],
      availability: pandit.availability,
      experienceYears: pandit.experienceYears,
    },
  };
}

export function formatSettingKnowledge(settingDoc, chatbotSettingsDoc) {
  const s = settingDoc && (typeof settingDoc.toObject === 'function' ? settingDoc.toObject() : settingDoc);
  const c =
    chatbotSettingsDoc &&
    (typeof chatbotSettingsDoc.toObject === 'function' ? chatbotSettingsDoc.toObject() : chatbotSettingsDoc);

  const phone = c?.contactNumber || s?.supportPhone || '';
  const whatsapp = c?.whatsappNumber || '';
  const email = c?.supportEmail || s?.supportEmail || '';

  const lines = [
    `Type: Business & Booking Information`,
    `Platform Name: ${s?.platformName || 'Ujjain Puja'}`,
    phone ? `Official Contact Number: ${phone}` : '',
    whatsapp ? `WhatsApp Number: ${whatsapp}` : '',
    email ? `Support Email: ${email}` : '',
    s?.announcementBanner ? `Announcement: ${s.announcementBanner}` : '',
    c?.businessInfo ? `Services & Booking Guide: ${c.businessInfo}` : '',
  ].filter(Boolean);

  const latestDate = [s?.updatedAt, c?.updatedAt]
    .filter(Boolean)
    .map((d) => new Date(d).getTime())
    .sort((a, b) => b - a)[0];

  return {
    sourceType: 'SETTING',
    sourceId: 'platform-public-info',
    sourceUpdatedAt: latestDate ? new Date(latestDate) : new Date(),
    title: `${s?.platformName || 'Ujjain Puja'} — Contact & Booking Guide`,
    slug: 'contact-and-booking-guide',
    href: '/contact',
    content: lines.join('\n'),
    metadata: {
      hasPhone: Boolean(phone),
      hasWhatsapp: Boolean(whatsapp),
      hasEmail: Boolean(email),
    },
  };
}

export function formatFaqKnowledge(faq, index, updatedAt) {
  if (!faq || !faq.question || !faq.answer) return null;
  const faqKey = `${faq.category || 'general'}-${index}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  return {
    sourceType: 'FAQ',
    sourceId: `faq-${faqKey}`,
    sourceUpdatedAt: updatedAt ? new Date(updatedAt) : new Date(),
    title: faq.question,
    slug: faqKey,
    href: '/faqs',
    content: `Type: FAQ\nCategory: ${faq.category || 'General'}\nQuestion: ${faq.question}\nAnswer: ${faq.answer}`,
    metadata: {
      category: faq.category || 'General',
    },
  };
}
