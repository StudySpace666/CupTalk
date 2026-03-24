/**
 * AI Media Bridge - Content Script
 * 深度整合 ChatGPT 与 Gemini 的媒体提取逻辑
 */

const host = window.location.host;
const PLATFORM = host.includes('chatgpt.com') ? 'chatgpt' :
                 host.includes('gemini.google') ? 'gemini' : null;

console.log(`🚀 [${PLATFORM ? PLATFORM.toUpperCase() : 'UNKNOWN'}] Media Bridge 脚本已注入`);

chrome.runtime.onMessage.addListener((data, sender, sendResponse) => {
    if (data.type === 'task' && PLATFORM) {
        console.log("📩 收到任务:", data.text || "Media Task");
        executeTask(data.text);
        sendResponse({ status: "received" });
    }
    return true;
});

async function executeTask(text) {
    if (PLATFORM === 'chatgpt') {
        executeChatGPTTask(text);
    } else if (PLATFORM === 'gemini') {
        executeGeminiTask(text);
    }
}

// ==========================================
// 策略1：ChatGPT 专属输入与提取逻辑
// ==========================================
function executeChatGPTTask(text) {
    const selectors = ['#prompt-textarea', '.ProseMirror', 'textarea[name="prompt-textarea"]', 'div[contenteditable="true"]'];
    let inputField = null;
    for (let s of selectors) {
        inputField = document.querySelector(s);
        if (inputField) break;
    }
    if (!inputField) return console.error("❌ 找不到 ChatGPT 输入框");

    inputField.focus();
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
    document.execCommand('insertText', false, text);
    inputField.dispatchEvent(new Event('input', { bubbles: true }));

    setTimeout(() => {
        const sendBtn = document.querySelector('button[data-testid="send-button"]') || document.querySelector('button[aria-label*="发送"]');
        if (sendBtn && !sendBtn.disabled) {
            sendBtn.click();
        } else {
            inputField.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
        }
        monitorChatGPTResponse();
    }, 600);
}

function monitorChatGPTResponse() {
    let checkInterval = setInterval(() => {
        const isStreaming = document.querySelector('button[data-testid="stop-button"]') || document.querySelector('.result-streaming');
        if (!isStreaming) {
            clearInterval(checkInterval);
            setTimeout(() => {
                const articles = document.querySelectorAll('article');
                const lastArticle = articles[articles.length - 1];
                if (!lastArticle) return;

                const contentArea = lastArticle.querySelector('.markdown') || lastArticle;

                // --- 已注释：图片下载逻辑 ---
                /*
                const imageUrls = [];
                lastArticle.querySelectorAll('img').forEach(img => {
                    if (img.src.startsWith('http') && img.naturalWidth > 150) {
                        imageUrls.push(img.src);
                        chrome.runtime.sendMessage({ type: 'force_download', url: img.src });
                    }
                });
                */

                chrome.runtime.sendMessage({
                    type: 'result',
                    text: contentArea.innerText.trim(),
                    imageCount: 0 // 已禁用下载，计数设为 0
                });
            }, 2000);
        }
    }, 1500);
}

// ==========================================
// 策略2：Gemini 专属输入与提取逻辑
// ==========================================
function executeGeminiTask(text) {
    const inputField = document.querySelector('.ql-editor[contenteditable="true"]') || document.querySelector('div[contenteditable="true"]') || document.querySelector('textarea');
    if (!inputField) return console.error("❌ 找不到 Gemini 输入框");

    inputField.focus();
    document.execCommand('selectAll', false, null);
    document.execCommand('delete', false, null);
    document.execCommand('insertText', false, text);

    setTimeout(() => {
        const sendBtn = document.querySelector('button[aria-label*="发送"], button[aria-label*="Send"]');
        if (sendBtn && !sendBtn.disabled) sendBtn.click();
        else inputField.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, keyCode: 13, key: 'Enter' }));

        monitorGeminiResponse();
    }, 1000);
}

function monitorGeminiResponse() {
    const fallbackTimeout = setTimeout(() => extractGeminiContent(), 60000);

    const observer = new MutationObserver((mutations, obs) => {
        const stopBtn = document.querySelector('button[aria-label*="停止"], button[aria-label*="Stop"]');
        if (!stopBtn) {
            const lastMessage = document.querySelector('message-content:last-of-type');
            if (lastMessage && lastMessage.innerText.trim().length > 0) {
                clearTimeout(fallbackTimeout);
                obs.disconnect();
                setTimeout(() => extractGeminiContent(), 4000);
            }
        }
    });
    observer.observe(document.body, { childList: true, subtree: true });
}

function extractGeminiContent() {
    const messages = document.querySelectorAll('message-content');
    const lastMessage = messages[messages.length - 1];
    if (!lastMessage) return;

    // --- 已注释：多媒体提取与下载逻辑 ---
    /*
    let capturedUrls = new Set();
    lastMessage.querySelectorAll('[data-full-size-image-uri]').forEach(container => {
        const fullUrl = container.getAttribute('data-full-size-image-uri');
        if (fullUrl) capturedUrls.add(fullUrl);
    });

    lastMessage.querySelectorAll('img').forEach(img => {
        if (img.src && !img.src.includes('favicon') && img.clientWidth > 100) capturedUrls.add(img.src);
    });

    lastMessage.querySelectorAll('video').forEach(video => {
        if (video.src) capturedUrls.add(video.src);
    });

    capturedUrls.forEach(url => {
        chrome.runtime.sendMessage({ type: 'force_download', url: url });
    });
    */

    chrome.runtime.sendMessage({
        type: 'result',
        text: lastMessage.innerText.trim(),
        imageCount: 0 // 已禁用下载，计数设为 0
    });
}