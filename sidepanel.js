// sidepanel.js

(function () {
  'use strict';

  // ==== State ====
  let currentResult = null;
  let dictionary = [];

  // ==== Elements ====
  const searchInput = document.getElementById('searchInput');
  const searchBtn = document.getElementById('searchBtn');
  const stateIdle = document.getElementById('stateIdle');
  const stateLoading = document.getElementById('stateLoading');
  const stateError = document.getElementById('stateError');
  const analysisResult = document.getElementById('analysisResult');
  const dictList = document.getElementById('dictList');
  const dictCount = document.getElementById('dictCount');
  const dictFilterLang = document.getElementById('dictFilterLang');
  const dictSearch = document.getElementById('dictSearch');
  const exportArea = document.getElementById('exportArea');
  const exportBtn = document.getElementById('exportBtn');
  const btnSettings = document.getElementById('btnSettings');
  const notification = document.getElementById('notification');
  const savedIndicator = document.getElementById('savedIndicator');

  // ==== Provider Definitions ====
  var PROVIDER_DEFS = {
    claude: {
      label: 'Claude (Anthropic)',
      placeholder: 'sk-ant-...',
      endpoint: 'https://api.anthropic.com',
      models: [
        { value: 'claude-sonnet-4-5-20250929', label: 'Claude Sonnet 4.5 (推荐)' },
        { value: 'claude-haiku-4-5-20251001', label: 'Claude Haiku 4.5 (快速)' }
      ],
      showEndpoint: false
    },
    openai: {
      label: 'OpenAI',
      placeholder: 'sk-...',
      endpoint: 'https://api.openai.com',
      models: [
        { value: 'gpt-4o', label: 'GPT-4o (推荐)' },
        { value: 'gpt-4o-mini', label: 'GPT-4o Mini (快速)' }
      ],
      showEndpoint: true
    },
    deepseek: {
      label: 'DeepSeek',
      placeholder: 'sk-...',
      endpoint: 'https://api.deepseek.com',
      models: [
        { value: 'deepseek-chat', label: 'DeepSeek Chat (推荐)' },
        { value: 'deepseek-reasoner', label: 'DeepSeek Reasoner' }
      ],
      showEndpoint: true
    },
    gemini: {
      label: 'Gemini (Google)',
      placeholder: 'AIza...',
      endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
      models: [
        { value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash (推荐)' },
        { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' }
      ],
      showEndpoint: true
    },
    custom: {
      label: '自定义 (OpenAI 兼容)',
      placeholder: '',
      endpoint: '',
      models: [],
      showEndpoint: true
    }
  };

  // ==== Init ====
  loadDictionary();
  migrateSettings();

  async function migrateSettings() {
    const data = await chrome.storage.local.get(['provider', 'providers', 'apiKey', 'model']);
    // Already migrated
    if (data.provider && data.providers) return;
    // Old format: { apiKey, model } → migrate to new format
    if (data.apiKey) {
      var providers = {
        claude: { apiKey: data.apiKey, model: data.model || 'claude-sonnet-4-5-20250929' }
      };
      await chrome.storage.local.set({ provider: 'claude', providers: providers });
      await chrome.storage.local.remove(['apiKey', 'model']);
      console.log('[Polyglot] Settings migrated to multi-provider format');
    }
  }

  // ==== Event Delegation (no inline handlers) ====
  document.addEventListener('click', function (e) {
    const target = e.target;

    // Collapsible card headers
    const cardHeader = target.closest('.detail-card-header.collapsible');
    if (cardHeader) {
      cardHeader.classList.toggle('collapsed');
      const body = cardHeader.nextElementSibling;
      if (body && body.classList.contains('detail-card-body')) {
        body.style.display = cardHeader.classList.contains('collapsed') ? 'none' : 'block';
      }
      return;
    }

    // Related word
    const relatedWord = target.closest('.related-word');
    if (relatedWord && relatedWord.dataset.word) {
      searchInput.value = relatedWord.dataset.word;
      analyzeWord(relatedWord.dataset.word);
      return;
    }

    // Dict item click (but not delete button)
    const dictItem = target.closest('.dict-item');
    if (dictItem && !target.closest('.dict-delete')) {
      dictItemClick(parseInt(dictItem.dataset.idx, 10));
      return;
    }

    // Dict delete
    const deleteBtn = target.closest('.dict-delete');
    if (deleteBtn) {
      dictDeleteItem(parseInt(deleteBtn.dataset.idx, 10));
      return;
    }
  });

  // ==== Tab Switching ====
  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); });
      document.querySelectorAll('.tab-content').forEach(function (c) { c.classList.remove('active'); });
      tab.classList.add('active');
      document.getElementById('tab-' + tab.dataset.tab).classList.add('active');
      exportArea.style.display = tab.dataset.tab === 'dictionary' ? 'block' : 'none';
      if (tab.dataset.tab === 'dictionary') renderDictionary();
    });
  });

  // ==== Search ====
  searchBtn.addEventListener('click', function () {
    const word = searchInput.value.trim();
    if (word) analyzeWord(word);
  });

  searchInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      const word = searchInput.value.trim();
      if (word) analyzeWord(word);
    }
  });

  // ==== Messages ====
  chrome.runtime.onMessage.addListener(function (msg) {
    if (msg.type === 'ANALYZE_WORD') {
      searchInput.value = msg.word;
      analyzeWord(msg.word, msg.context || '');
    }
  });

  // ==== Settings ====
  btnSettings.addEventListener('click', function () {
    const existing = document.getElementById('settingsPanel');
    if (existing) { existing.remove(); return; }
    showSettings();
  });

  async function showSettings() {
    const data = await chrome.storage.local.get(['provider', 'providers', 'obsidianPath', 'obsidianApiKey', 'obsidianPort', 'obsidianSync']);
    var currentProvider = data.provider || 'claude';
    var allProviders = data.providers || {};
    var obsidianPath = data.obsidianPath || 'Languages/Vocabulary';
    var obsidianApiKey = data.obsidianApiKey || '';
    var obsidianPort = data.obsidianPort || '27123';
    var obsidianSync = data.obsidianSync !== false;

    var panel = document.createElement('div');
    panel.id = 'settingsPanel';
    panel.className = 'analysis-section fade-in';

    var card = document.createElement('div');
    card.className = 'detail-card';
    var body = document.createElement('div');
    body.className = 'detail-card-body';
    body.style.paddingTop = '12px';

    function makeField(labelText, type, id, value, placeholder, hint) {
      var div = document.createElement('div');
      div.style.marginBottom = '14px';
      var label = document.createElement('label');
      label.style.cssText = 'font-size:12px;color:var(--text-dim);font-weight:500;display:block;margin-bottom:4px;';
      label.textContent = labelText;
      div.appendChild(label);
      var input = document.createElement('input');
      input.type = type;
      input.id = id;
      input.value = value;
      input.placeholder = placeholder || '';
      input.style.cssText = 'width:100%;height:34px;border-radius:8px;border:1px solid var(--border);background:var(--surface-2);color:var(--text);padding:0 10px;font-size:13px;outline:none;';
      if (type === 'password') input.style.fontFamily = "'Noto Sans Mono',monospace";
      div.appendChild(input);
      if (hint) {
        var h = document.createElement('div');
        h.style.cssText = 'font-size:11px;color:var(--text-muted);margin-top:4px;';
        h.textContent = hint;
        div.appendChild(h);
      }
      return div;
    }

    function makeSectionTitle(text) {
      var div = document.createElement('div');
      div.style.cssText = 'font-size:13px;font-weight:600;color:var(--accent);margin:16px 0 10px;padding-top:12px;border-top:1px solid var(--border);';
      div.textContent = text;
      return div;
    }

    // === AI Service Section ===
    var sectionAI = document.createElement('div');
    sectionAI.style.cssText = 'font-size:13px;font-weight:600;color:var(--accent);margin-bottom:10px;';
    sectionAI.textContent = '🤖 AI 服务';
    body.appendChild(sectionAI);

    // Provider select
    var providerDiv = document.createElement('div');
    providerDiv.style.marginBottom = '14px';
    var providerLabel = document.createElement('label');
    providerLabel.style.cssText = 'font-size:12px;color:var(--text-dim);font-weight:500;display:block;margin-bottom:4px;';
    providerLabel.textContent = '服务商';
    var providerSelect = document.createElement('select');
    providerSelect.id = 'setProvider';
    providerSelect.style.cssText = 'width:100%;height:34px;border-radius:8px;border:1px solid var(--border);background:var(--surface-2);color:var(--text);padding:0 10px;font-size:13px;outline:none;cursor:pointer;';
    var providerKeys = ['claude', 'openai', 'deepseek', 'gemini', 'custom'];
    providerKeys.forEach(function (key) {
      var opt = document.createElement('option');
      opt.value = key;
      opt.textContent = PROVIDER_DEFS[key].label;
      if (key === currentProvider) opt.selected = true;
      providerSelect.appendChild(opt);
    });
    providerDiv.appendChild(providerLabel);
    providerDiv.appendChild(providerSelect);
    body.appendChild(providerDiv);

    // Dynamic fields container
    var dynamicFields = document.createElement('div');
    dynamicFields.id = 'providerFields';
    body.appendChild(dynamicFields);

    function renderProviderFields(providerKey) {
      var def = PROVIDER_DEFS[providerKey];
      var saved = allProviders[providerKey] || {};
      dynamicFields.innerHTML = '';

      // API Key
      dynamicFields.appendChild(makeField('API Key', 'password', 'setApiKey', saved.apiKey || '', def.placeholder));

      // Model
      if (def.models.length > 0) {
        var modelDiv = document.createElement('div');
        modelDiv.style.marginBottom = '14px';
        var mLabel = document.createElement('label');
        mLabel.style.cssText = 'font-size:12px;color:var(--text-dim);font-weight:500;display:block;margin-bottom:4px;';
        mLabel.textContent = '模型';
        var mSelect = document.createElement('select');
        mSelect.id = 'setModel';
        mSelect.style.cssText = 'width:100%;height:34px;border-radius:8px;border:1px solid var(--border);background:var(--surface-2);color:var(--text);padding:0 10px;font-size:13px;outline:none;cursor:pointer;';
        def.models.forEach(function (m) {
          var opt = document.createElement('option');
          opt.value = m.value;
          opt.textContent = m.label;
          if (saved.model === m.value) opt.selected = true;
          mSelect.appendChild(opt);
        });
        if (saved.model && !def.models.some(function (m) { return m.value === saved.model; })) {
          var customOpt = document.createElement('option');
          customOpt.value = saved.model;
          customOpt.textContent = saved.model;
          customOpt.selected = true;
          mSelect.appendChild(customOpt);
        }
        modelDiv.appendChild(mLabel);
        modelDiv.appendChild(mSelect);
        dynamicFields.appendChild(modelDiv);
      } else {
        // Custom: free text input for model
        dynamicFields.appendChild(makeField('模型名称', 'text', 'setModel', saved.model || '', '例如: llama3-70b'));
      }

      // Endpoint (non-Claude)
      if (def.showEndpoint) {
        dynamicFields.appendChild(makeField('Endpoint', 'text', 'setEndpoint', saved.endpoint || def.endpoint, def.endpoint || 'https://your-api.com', 'API 地址，一般不需要改'));
      }
    }

    // Initial render
    renderProviderFields(currentProvider);

    // Save current provider config before switching
    function collectCurrentConfig() {
      var config = {};
      var keyEl = document.getElementById('setApiKey');
      var modelEl = document.getElementById('setModel');
      var endpointEl = document.getElementById('setEndpoint');
      if (keyEl) config.apiKey = keyEl.value.trim();
      if (modelEl) config.model = modelEl.tagName === 'SELECT' ? modelEl.value : modelEl.value.trim();
      if (endpointEl) config.endpoint = endpointEl.value.trim();
      return config;
    }

    providerSelect.addEventListener('change', function () {
      // Save current before switching
      allProviders[currentProvider] = collectCurrentConfig();
      currentProvider = providerSelect.value;
      renderProviderFields(currentProvider);
    });

    // === Obsidian Section ===
    body.appendChild(makeSectionTitle('📓 Obsidian 自动同步'));

    // Sync toggle
    var toggleDiv = document.createElement('div');
    toggleDiv.style.cssText = 'margin-bottom:14px;display:flex;align-items:center;gap:10px;';
    var toggleLabel = document.createElement('label');
    toggleLabel.style.cssText = 'font-size:12px;color:var(--text-dim);font-weight:500;';
    toggleLabel.textContent = '查词后自动同步';
    var toggleInput = document.createElement('input');
    toggleInput.type = 'checkbox';
    toggleInput.id = 'setObsidianSync';
    toggleInput.checked = obsidianSync;
    toggleInput.style.cssText = 'width:18px;height:18px;cursor:pointer;accent-color:var(--accent);';
    toggleDiv.appendChild(toggleInput);
    toggleDiv.appendChild(toggleLabel);
    body.appendChild(toggleDiv);

    body.appendChild(makeField('Local REST API Key', 'password', 'setObsidianApiKey', obsidianApiKey, '', '在 Obsidian 设置 → Local REST API → 点 (copy) 复制'));
    body.appendChild(makeField('端口', 'text', 'setObsidianPort', obsidianPort, '27123', 'HTTP 用 27123，HTTPS 用 27124'));
    body.appendChild(makeField('词典路径', 'text', 'setObsidianPath', obsidianPath, 'Languages/Vocabulary', '笔记存储路径，按语言自动分子文件夹'));

    // Test connection button
    var testBtn = document.createElement('button');
    testBtn.textContent = '🔗 测试连接';
    testBtn.style.cssText = 'width:100%;height:34px;border-radius:8px;border:1px solid var(--border-bright);background:var(--surface-2);color:var(--text);font-size:13px;font-weight:500;cursor:pointer;margin-bottom:14px;';
    testBtn.addEventListener('click', async function () {
      var key = document.getElementById('setObsidianApiKey').value.trim();
      var port = document.getElementById('setObsidianPort').value.trim() || '27123';
      if (!key) { showNotification('请先填入 API Key', 'error'); return; }
      try {
        testBtn.textContent = '连接中...';
        var protocol = (port === '27123') ? 'http' : 'https';
        var resp = await fetch(protocol + '://127.0.0.1:' + port + '/', {
          headers: { 'Authorization': 'Bearer ' + key }
        });
        if (resp.ok) {
          var info = await resp.json().catch(function () { return {}; });
          showNotification('✓ 连接成功! Vault: ' + (info.vault || 'OK'), 'success');
        } else {
          showNotification('连接失败: HTTP ' + resp.status, 'error');
        }
      } catch (e) {
        showNotification('无法连接，请确认 Obsidian 已打开且插件已启用', 'error');
      }
      testBtn.textContent = '🔗 测试连接';
    });
    body.appendChild(testBtn);

    // Save button
    var saveBtn = document.createElement('button');
    saveBtn.textContent = '保存设置';
    saveBtn.style.cssText = 'width:100%;height:34px;border-radius:8px;border:none;background:var(--accent);color:#fff;font-size:13px;font-weight:500;cursor:pointer;';
    saveBtn.addEventListener('click', async function () {
      // Collect current provider config
      allProviders[currentProvider] = collectCurrentConfig();

      await chrome.storage.local.set({
        provider: currentProvider,
        providers: allProviders,
        obsidianApiKey: document.getElementById('setObsidianApiKey').value.trim(),
        obsidianPort: document.getElementById('setObsidianPort').value.trim() || '27123',
        obsidianPath: document.getElementById('setObsidianPath').value.trim() || 'Languages/Vocabulary',
        obsidianSync: document.getElementById('setObsidianSync').checked
      });
      panel.remove();
      showNotification('✓ 设置已保存 (' + PROVIDER_DEFS[currentProvider].label + ')', 'success');
      showState(currentResult ? 'result' : 'idle');
    });
    body.appendChild(saveBtn);

    card.appendChild(body);
    panel.appendChild(card);

    showState('none');
    analysisResult.style.display = 'none';
    document.getElementById('tab-analysis').appendChild(panel);
  }

  // ==== Core Analysis ====
  async function analyzeWord(word, context) {
    context = context || '';
    showState('loading');
    searchBtn.disabled = true;

    try {
      const response = await new Promise(function (resolve, reject) {
        chrome.runtime.sendMessage(
          { type: 'CALL_LLM_API', word: word, context: context },
          function (resp) {
            if (chrome.runtime.lastError) {
              reject(new Error(chrome.runtime.lastError.message));
            } else if (resp && resp.success) {
              resolve(resp.data);
            } else {
              reject(new Error((resp && resp.error) || 'Unknown error'));
            }
          }
        );
      });

      currentResult = response;
      renderAnalysis(response);
      showState('result');
      saveToDictionary(response);
      syncToObsidian(response);
    } catch (err) {
      console.error('Analysis error:', err);
      if (err.message === 'NO_API_KEY') {
        showError('未设置 API Key', '点击右上角 ⚙ 设置你的 AI 服务 API Key');
      } else if (err.message === 'PARSE_ERROR') {
        showError('解析失败', '无法解析分析结果，请重试');
      } else {
        showError('分析出错', err.message);
      }
    } finally {
      searchBtn.disabled = false;
    }
  }

  // ==== Render Analysis ====
  function renderAnalysis(data) {
    const langNames = { ru: '俄语', es: '西语', ko: '韩语', en: '英语' };
    const langFlags = { ru: '🇷🇺', es: '🇪🇸', ko: '🇰🇷', en: '🇬🇧' };
    const langName = langNames[data.language] || data.language;
    const langFlag = langFlags[data.language] || '🌐';
    const langClass = 'lang-' + data.language;

    let html = '<div class="fade-in">';

    // Word header
    html += '<div class="word-header">';
    html += '<div class="word-main">' + esc(data.word) + '</div>';
    if (data.pronunciation) html += '<div class="word-pronunciation">' + esc(data.pronunciation) + '</div>';
    html += '<div><span class="word-pos">' + esc(data.pos) + '</span>';
    html += '<span class="lang-badge ' + langClass + '">' + langFlag + ' ' + esc(langName) + '</span></div></div>';

    // Morphemes visual
    if (data.morphemes && data.morphemes.length > 0) {
      html += '<div class="morpheme-display">';
      data.morphemes.forEach(function (m) {
        html += '<div class="morpheme-block">';
        html += '<span class="morpheme-text" style="background:' + m.color + '22;border:1.5px solid ' + m.color + '44;color:' + m.color + ';">' + esc(m.text) + '</span>';
        html += '<span class="morpheme-label" style="color:' + m.color + ';">' + esc(m.label_zh || m.type) + '</span>';
        html += '</div>';
      });
      html += '</div>';
    }

    // Definition card
    html += '<div class="detail-card"><div class="detail-card-header"><span class="detail-card-title">📖 释义</span></div>';
    html += '<div class="detail-card-body">';
    html += '<div style="font-size:15px;font-weight:600;margin-bottom:4px;">' + esc(data.definition_zh) + '</div>';
    html += '<div style="color:var(--text-dim);font-size:12px;">' + esc(data.definition_en) + '</div>';
    if (data.lemma && data.lemma !== data.word) html += '<div style="margin-top:6px;font-size:12px;color:var(--text-dim);">原形: <strong style="color:var(--text);">' + esc(data.lemma) + '</strong></div>';
    html += '</div></div>';

    // Morpheme details
    if (data.morphemes && data.morphemes.length > 0) {
      html += '<div class="detail-card"><div class="detail-card-header collapsible"><span class="detail-card-title">🧬 词素详解</span><span class="detail-card-arrow" style="color:var(--text-muted);font-size:12px;"></span></div>';
      html += '<div class="detail-card-body">';
      data.morphemes.forEach(function (m) {
        html += '<div class="morpheme-detail-row">';
        html += '<span class="morpheme-detail-type" style="background:' + m.color + ';">' + esc(m.label_zh || m.type) + '</span>';
        html += '<span class="morpheme-detail-text">' + esc(m.text) + '</span>';
        html += '<span class="morpheme-detail-meaning">' + esc(m.meaning_zh) + (m.meaning_en ? ' · ' + esc(m.meaning_en) : '') + '</span>';
        html += '</div>';
      });
      html += '</div></div>';
    }

    // Grammar
    if (data.grammar && data.grammar.details) {
      html += '<div class="detail-card"><div class="detail-card-header collapsible"><span class="detail-card-title">📐 语法信息</span><span class="detail-card-arrow" style="color:var(--text-muted);font-size:12px;"></span></div>';
      html += '<div class="detail-card-body"><div>';
      data.grammar.details.split(/[,，;；]/).forEach(function (t) {
        html += '<span class="grammar-tag">' + esc(t.trim()) + '</span>';
      });
      html += '</div></div></div>';
    }

    // Etymology
    if (data.etymology) {
      html += '<div class="detail-card"><div class="detail-card-header collapsible"><span class="detail-card-title">💡 记忆提示</span><span class="detail-card-arrow" style="color:var(--text-muted);font-size:12px;"></span></div>';
      html += '<div class="detail-card-body"><div class="etymology-text">' + esc(data.etymology) + '</div></div></div>';
    }

    // Nuance / Synonym discrimination
    if (data.nuance && data.nuance.length > 0) {
      html += '<div class="detail-card"><div class="detail-card-header collapsible"><span class="detail-card-title">⚖️ 近义辨析</span><span class="detail-card-arrow" style="color:var(--text-muted);font-size:12px;"></span></div>';
      html += '<div class="detail-card-body">';
      data.nuance.forEach(function (n) {
        html += '<div style="margin-bottom:10px;padding:8px 12px;background:var(--surface-2);border-radius:8px;border-left:3px solid var(--purple);">';
        html += '<div style="font-weight:600;font-size:14px;margin-bottom:4px;">';
        html += '<span class="related-word" data-word="' + esc(n.word) + '" style="cursor:pointer;">' + esc(n.word) + '</span>';
        html += ' <span style="color:var(--text-muted);font-size:11px;">vs ' + esc(data.word) + '</span></div>';
        html += '<div style="font-size:12px;color:var(--text-dim);line-height:1.7;">' + esc(n.difference) + '</div>';
        html += '</div>';
      });
      html += '</div></div>';
    }

    // Example
    if (data.example) {
      html += '<div class="detail-card"><div class="detail-card-header collapsible"><span class="detail-card-title">💬 例句</span><span class="detail-card-arrow" style="color:var(--text-muted);font-size:12px;"></span></div>';
      html += '<div class="detail-card-body"><div class="example-block"><div class="example-original">' + esc(data.example) + '</div>';
      if (data.example_zh) html += '<div class="example-translation">' + esc(data.example_zh) + '</div>';
      html += '</div></div></div>';
    }

    // Related words
    if (data.related && data.related.length > 0) {
      html += '<div class="detail-card"><div class="detail-card-header"><span class="detail-card-title">🔗 相关词</span></div>';
      html += '<div class="detail-card-body"><div class="related-words">';
      data.related.forEach(function (w) {
        html += '<span class="related-word" data-word="' + esc(w) + '">' + esc(w) + '</span>';
      });
      html += '</div></div></div>';
    }

    html += '</div>';
    analysisResult.innerHTML = html;
  }

  // ==== Dictionary ====
  async function loadDictionary() {
    const result = await chrome.storage.local.get('dict');
    dictionary = result.dict || [];
    updateDictCount();
  }

  async function saveDictionary() {
    await chrome.storage.local.set({ dict: dictionary });
    updateDictCount();
  }

  function updateDictCount() {
    dictCount.textContent = dictionary.length;
  }

  function saveToDictionary(data) {
    const key = data.word + '__' + data.language;
    const existing = dictionary.findIndex(function (d) { return d.word + '__' + d.language === key; });

    const entry = {
      word: data.word, lemma: data.lemma, language: data.language,
      pos: data.pos, definition_zh: data.definition_zh, definition_en: data.definition_en,
      morphemes: data.morphemes, grammar: data.grammar, etymology: data.etymology,
      nuance: data.nuance,
      example: data.example, example_zh: data.example_zh, related: data.related,
      pronunciation: data.pronunciation, timestamp: Date.now()
    };

    if (existing >= 0) {
      dictionary[existing] = entry;
    } else {
      dictionary.unshift(entry);
      savedIndicator.classList.add('show');
      setTimeout(function () { savedIndicator.classList.remove('show'); }, 1500);
    }
    saveDictionary();
  }

  // ==== Obsidian Auto-Sync ====
  async function syncToObsidian(data) {
    const settings = await chrome.storage.local.get(['obsidianApiKey', 'obsidianSync']);
    if (!settings.obsidianApiKey || settings.obsidianSync === false) return;

    try {
      const response = await new Promise(function (resolve, reject) {
        chrome.runtime.sendMessage(
          { type: 'SYNC_TO_OBSIDIAN', entry: data },
          function (resp) {
            if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
            else if (resp && resp.success) resolve(resp.data);
            else reject(new Error((resp && resp.error) || 'Sync failed'));
          }
        );
      });
      showNotification('✓ 已同步到 Obsidian: ' + response.path.split('/').pop(), 'success');
    } catch (err) {
      console.warn('Obsidian sync failed:', err.message);
      if (err.message !== 'NO_OBSIDIAN_KEY') {
        showNotification('Obsidian 同步失败: ' + err.message, 'error');
      }
    }
  }

  function renderDictionary() {
    const lang = dictFilterLang.value;
    const search = dictSearch.value.toLowerCase().trim();
    let filtered = dictionary;
    if (lang !== 'all') filtered = filtered.filter(function (d) { return d.language === lang; });
    if (search) filtered = filtered.filter(function (d) {
      return (d.word.toLowerCase().indexOf(search) >= 0) || (d.lemma && d.lemma.toLowerCase().indexOf(search) >= 0) || (d.definition_zh && d.definition_zh.indexOf(search) >= 0);
    });

    if (filtered.length === 0) {
      dictList.innerHTML = '<div class="dict-empty"><div class="dict-empty-icon">📖</div><div>' + (dictionary.length === 0 ? '词典还是空的<br/>划词查询后会自动收录' : '没有匹配的结果') + '</div></div>';
      return;
    }

    const flags = { ru: '🇷🇺', es: '🇪🇸', ko: '🇰🇷', en: '🇬🇧' };
    const colors = { ru: 'background:rgba(231,76,60,0.15);color:#E74C3C;', es: 'background:rgba(243,156,18,0.15);color:#F39C12;', ko: 'background:rgba(26,188,156,0.15);color:#1ABC9C;', en: 'background:rgba(52,152,219,0.15);color:#3498DB;' };

    dictList.innerHTML = filtered.map(function (d) {
      const idx = dictionary.indexOf(d);
      return '<div class="dict-item" data-idx="' + idx + '"><span class="dict-lang" style="' + (colors[d.language] || '') + '">' + (flags[d.language] || '🌐') + '</span><span class="dict-word">' + esc(d.word) + '</span><span class="dict-lemma">' + (d.lemma && d.lemma !== d.word ? esc(d.lemma) : '') + '</span><span class="dict-def">' + esc(d.definition_zh || '') + '</span><button class="dict-delete" data-idx="' + idx + '" title="删除">✕</button></div>';
    }).join('');
  }

  function dictItemClick(idx) {
    const entry = dictionary[idx];
    if (!entry) return;
    currentResult = entry;
    renderAnalysis(entry);
    document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); });
    document.querySelectorAll('.tab-content').forEach(function (c) { c.classList.remove('active'); });
    document.querySelector('[data-tab="analysis"]').classList.add('active');
    document.getElementById('tab-analysis').classList.add('active');
    exportArea.style.display = 'none';
    showState('result');
    searchInput.value = entry.word;
  }

  function dictDeleteItem(idx) {
    dictionary.splice(idx, 1);
    saveDictionary();
    renderDictionary();
  }

  dictFilterLang.addEventListener('change', renderDictionary);
  dictSearch.addEventListener('input', renderDictionary);

  // ==== Export ====
  exportBtn.addEventListener('click', exportToObsidian);

  async function exportToObsidian() {
    if (dictionary.length === 0) { showNotification('词典为空', 'error'); return; }
    const groups = { ru: [], es: [], ko: [], en: [] };
    dictionary.forEach(function (d) { if (groups[d.language]) groups[d.language].push(d); });
    const names = { ru: 'Russian', es: 'Spanish', ko: 'Korean', en: 'English' };
    const zh = { ru: '俄语', es: '西语', ko: '韩语', en: '英语' };

    for (const lang in groups) {
      if (groups[lang].length === 0) continue;
      let md = '# ' + zh[lang] + '词汇表\n\n> ' + new Date().toLocaleString('zh-CN') + ' · ' + groups[lang].length + ' 词\n\n---\n\n';
      groups[lang].forEach(function (w) {
        md += '## ' + w.word + '\n\n';
        if (w.pronunciation) md += '*' + w.pronunciation + '*\n\n';
        md += '**' + w.pos + '** · ' + w.definition_zh + (w.definition_en ? ' · ' + w.definition_en : '') + '\n\n';
        if (w.lemma && w.lemma !== w.word) md += '原形: **' + w.lemma + '**\n\n';
        if (w.morphemes && w.morphemes.length) {
          md += '| 词素 | 类型 | 含义 |\n|---|---|---|\n';
          w.morphemes.forEach(function (m) { md += '| ' + m.text + ' | ' + (m.label_zh || m.type) + ' | ' + m.meaning_zh + ' |\n'; });
          md += '\n';
        }
        if (w.grammar && w.grammar.details) md += '语法: ' + w.grammar.details + '\n\n';
        if (w.etymology) md += '💡 ' + w.etymology + '\n\n';
        if (w.example) { md += '> ' + w.example + '\n'; if (w.example_zh) md += '> *' + w.example_zh + '*\n'; md += '\n'; }
        md += '---\n\n';
      });
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = zh[lang] + '词汇表.md';
      a.click();
    }
    showNotification('✓ 已导出 ' + dictionary.length + ' 个词汇', 'success');
  }

  // ==== UI Helpers ====
  function showState(state) {
    stateIdle.style.display = state === 'idle' ? 'flex' : 'none';
    stateLoading.style.display = state === 'loading' ? 'flex' : 'none';
    stateError.style.display = state === 'error' ? 'flex' : 'none';
    analysisResult.style.display = state === 'result' ? 'block' : 'none';
    const sp = document.getElementById('settingsPanel');
    if (sp && state !== 'none') sp.remove();
  }

  function showError(text, hint) {
    document.getElementById('errorText').textContent = text;
    document.getElementById('errorHint').textContent = hint || '';
    showState('error');
  }

  function showNotification(text, type) {
    notification.textContent = text;
    notification.className = 'notification ' + (type || '') + ' show';
    setTimeout(function () { notification.classList.remove('show'); }, 2500);
  }

  function esc(str) {
    if (!str) return '';
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

})();
