#!/bin/bash
# Polyglot Scalpel — 一键更新脚本
# 从 GitHub pull 最新代码并提示刷新 Chrome 扩展

set -e

EXTENSION_DIR="$HOME/projects/polyglot-scalpel"
EXTENSION_ID="pnfoeehfgiahaglaibnepgcodhadmhmh"

cd "$EXTENSION_DIR"

echo "📦 正在从 GitHub 拉取最新代码..."
git pull origin main

echo ""
echo "✅ 代码已更新！"
echo ""
echo "🔄 请在 Chrome 中刷新扩展："
echo "   方法1: 访问 chrome://extensions → 点击 Polyglot Scalpel 的刷新按钮 ↻"
echo "   方法2: 直接访问以下链接："
echo "   chrome://extensions/?id=$EXTENSION_ID"
echo ""

# 尝试用 AppleScript 打开 Chrome 扩展管理页面
if [[ "$(uname)" == "Darwin" ]]; then
    read -p "是否自动打开 Chrome 扩展页面？(y/n) " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        open "chrome://extensions/?id=$EXTENSION_ID" 2>/dev/null || \
        osascript -e 'tell application "Google Chrome" to open location "chrome://extensions/"' 2>/dev/null || \
        echo "⚠️  无法自动打开，请手动访问 chrome://extensions/"
    fi
fi

echo "🎉 更新完成！记得在扩展页面点击刷新按钮。"
