// background.js - Service Worker

// ==== Provider Configuration ====
const PROVIDERS = {
  claude: {
    format: 'anthropic',
    endpoint: 'https://api.anthropic.com',
    defaultModel: 'claude-sonnet-4-5-20250929'
  },
  openai: {
    format: 'openai',
    endpoint: 'https://api.openai.com',
    defaultModel: 'gpt-4o'
  },
  deepseek: {
    format: 'openai',
    endpoint: 'https://api.deepseek.com',
    defaultModel: 'deepseek-chat'
  },
  gemini: {
    format: 'openai',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.0-flash'
  },
  custom: {
    format: 'openai',
    endpoint: '',
    defaultModel: ''
  }
};

// Open side panel on extension icon click
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// Context menu for word lookup
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'polyglot-lookup',
    title: '🔬 词法拆解: "%s"',
    contexts: ['selection']
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'polyglot-lookup' && info.selectionText) {
    chrome.sidePanel.open({ tabId: tab.id });
    setTimeout(() => {
      chrome.runtime.sendMessage({
        type: 'ANALYZE_WORD',
        word: info.selectionText.trim()
      });
    }, 500);
  }
});

// Listen for messages from content script and side panel
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'CALL_LLM_API' || msg.type === 'CALL_CLAUDE_API') {
    callLLM(msg.word, msg.context)
      .then(result => sendResponse({ success: true, data: result }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // async
  }

  if (msg.type === 'OPEN_SIDE_PANEL') {
    chrome.sidePanel.open({ tabId: sender.tab.id });
    return false;
  }

  if (msg.type === 'SYNC_TO_OBSIDIAN') {
    syncToObsidian(msg.entry)
      .then(result => sendResponse({ success: true, data: result }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

// ==== Unified LLM Entry Point ====

async function callLLM(word, context = '') {
  const { provider, providers } = await chrome.storage.local.get(['provider', 'providers']);
  const p = provider || 'claude';
  const config = (providers && providers[p]) || {};
  const providerDef = PROVIDERS[p] || PROVIDERS.claude;

  const apiKey = config.apiKey;
  if (!apiKey) throw new Error('NO_API_KEY');

  const model = config.model || providerDef.defaultModel;
  const endpoint = config.endpoint || providerDef.endpoint;

  const systemPrompt = buildSystemPrompt();
  const userPrompt = buildUserPrompt(word, context);

  let text;
  if (providerDef.format === 'anthropic') {
    text = await callAnthropicAPI(systemPrompt, userPrompt, apiKey, model, endpoint);
  } else {
    text = await callOpenAICompatAPI(systemPrompt, userPrompt, apiKey, model, endpoint);
  }

  return parseJSONResponse(text);
}

// ==== Anthropic API (Claude) ====

async function callAnthropicAPI(systemPrompt, userPrompt, apiKey, model, endpoint) {
  const response = await fetch(endpoint + '/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({
      model: model,
      max_tokens: 4000,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }]
    })
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || 'API Error: ' + response.status);
  }

  const data = await response.json();
  return data.content?.[0]?.text || '';
}

// ==== OpenAI-Compatible API (OpenAI, DeepSeek, Gemini, Custom) ====

async function callOpenAICompatAPI(systemPrompt, userPrompt, apiKey, model, endpoint) {
  // Gemini endpoint already includes /v1beta/openai, so append /chat/completions
  // Other endpoints need /v1/chat/completions
  let url;
  if (endpoint.includes('/v1beta/openai') || endpoint.includes('/v1/')) {
    url = endpoint + '/chat/completions';
  } else {
    url = endpoint + '/v1/chat/completions';
  }

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + apiKey
    },
    body: JSON.stringify({
      model: model,
      max_tokens: 4000,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ]
    })
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || 'API Error: ' + response.status);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content || '';
}

// ==== JSON Response Parser (shared, 3-layer fallback) ====

function parseJSONResponse(text) {
  // Strategy 1: direct parse
  try {
    return JSON.parse(text);
  } catch (e1) {
    // continue
  }

  // Strategy 2: extract from code fences
  try {
    const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) {
      return JSON.parse(fenceMatch[1].trim());
    }
  } catch (e2) {
    // continue
  }

  // Strategy 3: find first { to last }
  try {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(text.substring(start, end + 1));
    }
  } catch (e3) {
    // continue
  }

  console.error('Parse failed. Raw response:', text.substring(0, 500));
  throw new Error('PARSE_ERROR');
}

// ==== Prompts (shared across all providers) ====

function buildSystemPrompt() {
  return `You are a multilingual morphological analyzer specializing in Russian, Spanish, Korean, and English.
You MUST respond with ONLY a valid JSON object, no other text before or after.

For Russian words, provide detailed morphological breakdown:
- Split into: prefix (приставка), root (корень), suffix (суффикс), ending (окончание), postfix (постфикс)
- Include grammatical information: part of speech, gender, number, case, tense, aspect, etc.
- Provide the dictionary form (lemma)

For Spanish words, provide:
- Root, suffix, ending
- Verb conjugation details if applicable (tense, mood, person)
- Gender, number for nouns/adjectives

For Korean words, provide:
- Morpheme breakdown (어근, 접두사, 접미사, 어미)
- Particle/ending analysis
- Conjugation base form

For English words, provide:
- Prefix, root, suffix breakdown with Latin/Greek/Germanic origins
- Part of speech, tense/form if verb
- CRITICAL: Include a "nuance" field with detailed discrimination analysis comparing 3-5 similar/synonymous words, explaining the subtle differences in meaning, register, collocations, and usage contexts. This is the most important part for English words.

JSON schema:
{
  "word": "original word",
  "language": "ru|es|ko|en",
  "lemma": "dictionary form",
  "pronunciation": "IPA or romanization",
  "pos": "part of speech in Chinese",
  "definition_zh": "Chinese definition",
  "definition_en": "English definition",
  "morphemes": [
    {
      "text": "morpheme text",
      "type": "prefix|root|suffix|ending|postfix|particle",
      "label_zh": "Chinese label for type",
      "meaning_zh": "meaning in Chinese",
      "meaning_en": "meaning in English",
      "color": "one of: #E74C3C, #3498DB, #2ECC71, #F39C12, #9B59B6, #1ABC9C"
    }
  ],
  "grammar": {
    "details": "formatted grammar info in Chinese (性/数/格/时态 etc.)"
  },
  "nuance": [
    {
      "word": "similar word",
      "difference": "how it differs from the queried word, in Chinese, 2-3 sentences covering meaning, register, and typical collocations"
    }
  ],
  "etymology": "brief etymology or memory aid in Chinese",
  "example": "one example sentence using this word",
  "example_zh": "Chinese translation of the example",
  "related": ["2-3 related words"]
}

The "nuance" field is REQUIRED for English words (3-5 entries comparing synonyms/near-synonyms). For other languages, include "nuance" only if highly relevant synonyms exist (1-2 entries).

Assign colors consistently:
- prefix: #E74C3C (red)
- root: #3498DB (blue)
- suffix: #2ECC71 (green)
- ending: #F39C12 (orange)
- postfix: #9B59B6 (purple)
- particle: #1ABC9C (teal)

CRITICAL: Output ONLY the JSON object. No markdown, no explanation, no code fences.`;
}

function buildUserPrompt(word, context) {
  let prompt = 'Analyze this word: "' + word + '"';
  if (context) {
    prompt += '\nContext sentence: "' + context + '"';
  }
  prompt += '\nDetect the language automatically. Return ONLY the JSON object.';
  return prompt;
}

// ==== Obsidian Local REST API Sync ====

async function syncToObsidian(entry) {
  const { obsidianApiKey, obsidianPort, obsidianPath } = await chrome.storage.local.get([
    'obsidianApiKey', 'obsidianPort', 'obsidianPath'
  ]);

  if (!obsidianApiKey) throw new Error('NO_OBSIDIAN_KEY');

  const port = obsidianPort || '27123';
  const basePath = obsidianPath || 'Languages/Vocabulary';
  const langFolder = { ru: '俄语-Russian', es: '西语-Spanish', ko: '韩语-Korean', en: '英语-English' };
  const folder = langFolder[entry.language] || 'Other';
  const filename = entry.lemma || entry.word;
  const notePath = basePath + '/' + folder + '/' + filename + '.md';
  const noteContent = buildObsidianNote(entry);

  // Try HTTP first (port 27123), then HTTPS (port 27124)
  const protocol = (port === '27123') ? 'http' : 'https';
  const baseUrl = protocol + '://127.0.0.1:' + port;

  // Use PUT to create or update the note
  const response = await fetch(baseUrl + '/vault/' + encodeURIComponent(notePath), {
    method: 'PUT',
    headers: {
      'Content-Type': 'text/markdown',
      'Authorization': 'Bearer ' + obsidianApiKey
    },
    body: noteContent
  });

  if (!response.ok) {
    const text = await response.text().catch(function () { return ''; });
    throw new Error('Obsidian API error: ' + response.status + ' ' + text);
  }

  return { path: notePath };
}

function buildObsidianNote(w) {
  const langNames = { ru: '俄语', es: '西语', ko: '韩语', en: '英语' };
  const now = new Date().toISOString().split('T')[0];

  let md = '---\n';
  md += 'word: "' + w.word + '"\n';
  md += 'lemma: "' + (w.lemma || w.word) + '"\n';
  md += 'language: ' + w.language + '\n';
  md += 'pos: "' + (w.pos || '') + '"\n';
  md += 'date: ' + now + '\n';
  md += 'tags:\n  - vocabulary\n  - ' + (langNames[w.language] || w.language) + '\n';
  md += '---\n\n';

  md += '# ' + w.word + '\n\n';
  if (w.pronunciation) md += '*' + w.pronunciation + '*\n\n';
  md += '**' + (w.pos || '') + '** · ' + (w.definition_zh || '');
  if (w.definition_en) md += ' · ' + w.definition_en;
  md += '\n\n';

  if (w.lemma && w.lemma !== w.word) {
    md += '原形: **' + w.lemma + '**\n\n';
  }

  // Morpheme table
  if (w.morphemes && w.morphemes.length > 0) {
    md += '## 词素拆解\n\n';
    md += '`';
    w.morphemes.forEach(function (m, i) {
      md += '[' + m.text + ']';
      if (i < w.morphemes.length - 1) md += ' + ';
    });
    md += '`\n\n';
    md += '| 词素 | 类型 | 含义 |\n|------|------|------|\n';
    w.morphemes.forEach(function (m) {
      md += '| ' + m.text + ' | ' + (m.label_zh || m.type) + ' | ' + (m.meaning_zh || '') + (m.meaning_en ? ' · ' + m.meaning_en : '') + ' |\n';
    });
    md += '\n';
  }

  // Grammar
  if (w.grammar && w.grammar.details) {
    md += '## 语法\n\n' + w.grammar.details + '\n\n';
  }

  // Memory aid
  if (w.etymology) {
    md += '## 记忆提示\n\n' + w.etymology + '\n\n';
  }

  // Example
  if (w.example) {
    md += '## 例句\n\n> ' + w.example + '\n';
    if (w.example_zh) md += '> *' + w.example_zh + '*\n';
    md += '\n';
  }

  // Related
  if (w.related && w.related.length > 0) {
    md += '## 相关词\n\n';
    w.related.forEach(function (r) {
      md += '- [[' + r + ']]\n';
    });
    md += '\n';
  }

  // Nuance (especially for English)
  if (w.nuance && w.nuance.length > 0) {
    md += '## 近义辨析\n\n';
    w.nuance.forEach(function (n) {
      md += '### ' + n.word + ' vs ' + w.word + '\n\n';
      md += n.difference + '\n\n';
    });
  }

  return md;
}
