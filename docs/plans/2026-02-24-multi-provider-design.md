# Multi-Provider LLM Support Design

## Goal
Make Polyglot Scalpel support multiple AI backends: Claude, OpenAI, DeepSeek, Gemini, and custom OpenAI-compatible endpoints.

## Architecture

### Two API formats
- **Anthropic format**: Claude only (`/v1/messages`)
- **OpenAI-compatible format**: OpenAI, DeepSeek, Gemini, custom (`/v1/chat/completions`)

### Files changed
- `background.js` — API call logic
- `sidepanel.js` — settings UI

### Files unchanged
- `content.js`, `content.css`, `manifest.json`, `popup.html`, `sidepanel.html`

## background.js changes

### New unified entry: `callLLM(word, context)`
- Reads `provider` and `providers[provider]` from storage
- Routes to `callAnthropicAPI()` or `callOpenAICompatAPI()`

### `callAnthropicAPI(word, context, apiKey, model)`
- Existing `callClaudeAPI()` renamed, logic unchanged
- POST `https://api.anthropic.com/v1/messages`
- Response: `data.content[0].text`

### `callOpenAICompatAPI(word, context, apiKey, model, endpoint)`
- New function for OpenAI-compatible APIs
- POST `{endpoint}/v1/chat/completions`
- Header: `Authorization: Bearer {apiKey}`
- Body: `{ model, max_tokens: 4000, messages: [{role:"system",...}, {role:"user",...}] }`
- Response: `data.choices[0].message.content`
- Special case: Gemini endpoint already includes path, no `/v1/chat/completions` suffix needed

### Endpoint mapping
| Provider | Endpoint |
|----------|----------|
| claude | https://api.anthropic.com (Anthropic format) |
| openai | https://api.openai.com |
| deepseek | https://api.deepseek.com |
| gemini | https://generativelanguage.googleapis.com/v1beta/openai |
| custom | user-provided |

### Shared logic (unchanged)
- `buildSystemPrompt()` — same prompt for all providers
- `buildUserPrompt()` — same
- JSON parse with 3-layer fallback — shared after text extraction

### Message type
- New: `CALL_LLM_API`
- Old `CALL_CLAUDE_API` still accepted, maps to `CALL_LLM_API`

## sidepanel.js changes

### Settings UI
Replace Claude-specific section with universal provider config:
- Provider dropdown: Claude / OpenAI / DeepSeek / Gemini / Custom
- API Key input (per-provider, independent storage)
- Model dropdown (preset options per provider)
- Endpoint input (shown only for non-Claude providers)

### Preset models per provider
| Provider | Models |
|----------|--------|
| Claude | claude-sonnet-4-5-20250929 (rec), claude-haiku-4-5-20251001 |
| OpenAI | gpt-4o (rec), gpt-4o-mini |
| DeepSeek | deepseek-chat (rec), deepseek-reasoner |
| Gemini | gemini-2.0-flash (rec), gemini-2.5-pro |
| Custom | free text input |

### Storage format
```json
{
  "provider": "claude",
  "providers": {
    "claude": { "apiKey": "sk-ant-...", "model": "claude-sonnet-4-5-20250929" },
    "openai": { "apiKey": "sk-...", "model": "gpt-4o", "endpoint": "https://api.openai.com" },
    "deepseek": { "apiKey": "sk-...", "model": "deepseek-chat", "endpoint": "https://api.deepseek.com" },
    "gemini": { "apiKey": "...", "model": "gemini-2.0-flash", "endpoint": "https://generativelanguage.googleapis.com/v1beta/openai" },
    "custom": { "apiKey": "...", "model": "...", "endpoint": "..." }
  }
}
```

### Migration
On load, detect old format `{ apiKey, model }` → migrate to new format with `provider: 'claude'`.

### Provider switch behavior
- Switching provider auto-saves current config first
- Then loads the new provider's saved config
- API keys never lost when switching
