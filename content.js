// content.js - Injected into every page

(function () {
  'use strict';

  let floatingBtn = null;
  let lastSelection = '';

  // Create floating lookup button
  function createFloatingButton() {
    if (floatingBtn) return floatingBtn;
    const btn = document.createElement('div');
    btn.id = 'polyglot-scalpel-btn';
    btn.innerHTML = '🔬';
    btn.title = '词法拆解';
    document.body.appendChild(btn);
    floatingBtn = btn;

    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (lastSelection) {
        // Get surrounding context (the sentence containing the word)
        const context = getSelectionContext();
        chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' });
        setTimeout(() => {
          chrome.runtime.sendMessage({
            type: 'ANALYZE_WORD',
            word: lastSelection,
            context: context
          });
        }, 300);
      }
      hideButton();
    });

    return btn;
  }

  function showButton(x, y) {
    const btn = createFloatingButton();
    // Position near the selection, but keep within viewport
    const bx = Math.min(x + 8, window.innerWidth - 48);
    const by = Math.max(y - 44, 8);
    btn.style.left = bx + 'px';
    btn.style.top = by + 'px';
    btn.classList.add('visible');
  }

  function hideButton() {
    if (floatingBtn) {
      floatingBtn.classList.remove('visible');
    }
  }

  // Get the context sentence around the selection
  function getSelectionContext() {
    const sel = window.getSelection();
    if (!sel.rangeCount) return '';
    try {
      const range = sel.getRangeAt(0);
      const container = range.startContainer.parentElement;
      if (container) {
        const text = container.textContent || '';
        // Return up to 200 chars of context
        return text.substring(0, 200).trim();
      }
    } catch (e) { }
    return '';
  }

  // Detect text selection
  document.addEventListener('mouseup', (e) => {
    // Ignore clicks on our own button
    if (e.target.id === 'polyglot-scalpel-btn') return;

    setTimeout(() => {
      const sel = window.getSelection();
      const text = sel?.toString().trim();

      if (text && text.length > 0 && text.length < 80) {
        lastSelection = text;
        // Get position from selection range
        const range = sel.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        showButton(rect.right + window.scrollX, rect.top + window.scrollY);
      } else {
        lastSelection = '';
        hideButton();
      }
    }, 10);
  });

  // Alt+Click for instant lookup (no button needed)
  document.addEventListener('click', (e) => {
    if (e.altKey) {
      const sel = window.getSelection();
      const text = sel?.toString().trim();
      if (text && text.length > 0) {
        e.preventDefault();
        const context = getSelectionContext();
        chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' });
        setTimeout(() => {
          chrome.runtime.sendMessage({
            type: 'ANALYZE_WORD',
            word: text,
            context: context
          });
        }, 300);
      }
    }
  });

  // Also handle double-click for quick word selection
  document.addEventListener('dblclick', (e) => {
    setTimeout(() => {
      const sel = window.getSelection();
      const text = sel?.toString().trim();
      if (text && text.length > 0 && text.length < 40) {
        lastSelection = text;
        const range = sel.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        showButton(rect.right + window.scrollX, rect.top + window.scrollY);
      }
    }, 10);
  });

  // Hide button on scroll or click elsewhere
  document.addEventListener('mousedown', (e) => {
    if (e.target.id !== 'polyglot-scalpel-btn') {
      hideButton();
    }
  });

  // Keyboard shortcut: Ctrl+Shift+L to look up selected text
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'L') {
      const sel = window.getSelection();
      const text = sel?.toString().trim();
      if (text) {
        e.preventDefault();
        const context = getSelectionContext();
        chrome.runtime.sendMessage({ type: 'OPEN_SIDE_PANEL' });
        setTimeout(() => {
          chrome.runtime.sendMessage({
            type: 'ANALYZE_WORD',
            word: text,
            context: context
          });
        }, 300);
      }
    }
  });

})();
