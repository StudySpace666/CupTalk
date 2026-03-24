/**
 * Universal AI Bridge - Content Script
 * 深度整合版：保留所有平台独立专用的 DOM 破解和监控逻辑
 */

// --- 1. 平台判定与配置映射 ---
const host = window.location.host;
const PLATFORM = host.includes('deepseek.com') ? 'deepseek' :
                 host.includes('kimi.com') ? 'kimi' :
                 host.includes('doubao.com') ? 'doubao' :
                 host.includes('qianwen.com') ? 'qwen' : null;

const SELECTORS = {
    deepseek: {
        input: 'textarea[placeholder*="DeepSeek"]',
        sendBtn: 'button.ds-icon-button:has(svg path[d^="M8.3125"])',
        segmentBox: '.ds-markdown',
        thoughtArea: '.ds-think-content',
        copyIcon: '.ds-icon-button:has(svg path[d^="M6.14923"])',
        stopIcon: '.ds-icon-button:has(svg rect)',
        messageWrapper: '._4f9bf79'
    },
    kimi: {
        input: '.chat-input-editor[contenteditable="true"]',
        sendBtn: '.send-button-container',
        segmentBox: '.segment-content-box',
        actionsArea: '.segment-assistant-actions',
        copyIcon: 'svg[name="Copy"], .iconify[name="Copy"]',
        stopIcon: 'svg[name="Stop"], .stop-button'
    },
    doubao: {
        input: 'textarea[data-testid="chat_input_input"], textarea',
        sendBtn: '[data-testid="chat_input_send_button"]',
        segmentBox: '[data-testid="receive_message"] [data-testid="message_text_content"]',
        actionsArea: '[data-testid="message_action_bar"]',
        copyIcon: '[data-testid="message_action_copy"]',
        stopIcon: '[data-testid="chat_input_stop_button"]'
    },
    qwen: {
        input: 'div[data-slate-editor="true"]',
        sendBtn: '.operateBtn-ehxNOr',
        stopIcon: 'img[src*="stopChat"], svg:has(use[*|href*="stopChat"]), .stopChatIcon',
        messageWrapper: '.answerItem-sQ6QT6',
        thoughtArea: '.thinkingContent-u_jpDq',
        segmentBox: '.qk-markdown, .markdown-pc-special-class, [class*="markdown-"]',
    }
};

let lastCapturedResult = "";

if (PLATFORM) {
    chrome.runtime.sendMessage({ type: 'identify', platform: PLATFORM });
}

// --- 2. 任务入口 ---
chrome.runtime.onMessage.addListener((data) => {
    if (data.type === 'task' && PLATFORM) {
        console.log(`📥 [${PLATFORM.toUpperCase()}] 开始处理任务...`);
        executeTask(data.text);
    }
});

// --- 3. 分发控制逻辑 ---
async function executeTask(text) {
    const config = SELECTORS[PLATFORM];
    const inputField = document.querySelector(config.input);
    if (!inputField) return console.error("❌ 未找到输入框");

    inputField.focus();

    // 根据平台特性注入文本
    if (PLATFORM === 'qwen') {
        document.execCommand('selectAll', false, null);
        document.execCommand('delete', false, null);
        const dt = new DataTransfer();
        dt.setData('text/plain', text);
        inputField.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        await new Promise(r => setTimeout(r, 600));
    } else if (inputField.tagName === 'TEXTAREA') {
        const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value").set;
        nativeSetter.call(inputField, text);
        inputField.dispatchEvent(new Event('input', { bubbles: true }));
        if (PLATFORM === 'doubao') inputField.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
        document.execCommand('selectAll', false, null);
        document.execCommand('delete', false, null);
        document.execCommand('insertText', false, text);
    }

    const initialCount = document.querySelectorAll(config.segmentBox).length;

    // 发送与监控分发
    setTimeout(() => {
        const sendBtn = document.querySelector(config.sendBtn);
        if (PLATFORM === 'qwen') {
            ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(t => {
                sendBtn?.dispatchEvent(new MouseEvent(t, { view: window, bubbles: true, cancelable: true }));
            });
            setTimeout(() => {
                if (!document.querySelector(config.stopIcon)) {
                    ['keydown', 'keyup'].forEach(t => inputField.dispatchEvent(new KeyboardEvent(t, {key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true})));
                }
                observeQwen();
            }, 1000);
        } else {
            const isDisabled = sendBtn?.disabled || sendBtn?.classList.contains('ds-icon-button--disabled') || sendBtn?.hasAttribute('disabled') || sendBtn?.getAttribute('data-disabled') === 'true';
            if (sendBtn && !isDisabled) {
                sendBtn.click();
            } else {
                inputField.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
            }

            if (PLATFORM === 'deepseek') observeDeepSeek(initialCount);
            if (PLATFORM === 'kimi' || PLATFORM === 'doubao') observeKimiDoubao(initialCount);
        }
    }, PLATFORM === 'qwen' ? 0 : 600);
}

// ==========================================
// 策略1：DeepSeek 专属监控与处理 (含链接处理)
// ==========================================
function observeDeepSeek(initialCount) {
    const config = SELECTORS.deepseek;
    let stableTimer = null;
    const observer = new MutationObserver(() => {
        clearTimeout(stableTimer);
        stableTimer = setTimeout(() => {
            const allAIEntries = document.querySelectorAll(config.messageWrapper);
            const lastAIEntry = allAIEntries[allAIEntries.length - 1];
            if (!lastAIEntry) return;

            const stopBtn = document.querySelector(config.stopIcon);
            const isGenerating = stopBtn && (stopBtn.offsetWidth > 0 || stopBtn.offsetHeight > 0);
            const hasCopyBtn = lastAIEntry.querySelector(config.copyIcon);

            if (isGenerating || !hasCopyBtn) return;
            observer.disconnect();

            const referenceMap = new Map();
            lastAIEntry.querySelectorAll('a[href]').forEach(link => {
                const citeEl = link.querySelector('.ds-markdown-cite');
                if (citeEl) {
                    const numMatch = citeEl.innerText.match(/\d+/);
                    if (numMatch) referenceMap.set(numMatch[0], link.href);
                }
            });

            const thoughtEl = lastAIEntry.querySelector(config.thoughtArea);
            let thoughtText = "";
            if (thoughtEl) {
                const clone = thoughtEl.cloneNode(true);
                clone.querySelector('._5255ff8, ._74c0879')?.remove();
                thoughtText = `[Thought]\n${extractDeepSeekClean(clone)}\n\n`;
            }

            let fullAnswer = "";
            lastAIEntry.querySelectorAll(config.segmentBox).forEach(node => {
                fullAnswer += extractDeepSeekClean(node.cloneNode(true)) + "\n";
            });

            let referenceText = "";
            if (referenceMap.size > 0) {
                referenceText = "\n\n--- 参考资料 ---\n";
                Array.from(referenceMap.keys()).sort((a, b) => parseInt(a) - parseInt(b)).forEach(key => {
                    referenceText += `[${key}] ${referenceMap.get(key)}\n`;
                });
            }

            sendBack((thoughtText + fullAnswer + referenceText).trim());
        }, 1500);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

function extractDeepSeekClean(rootNode) {
    rootNode.querySelectorAll('.ds-markdown-cite').forEach(cite => {
        const match = cite.innerText.match(/\d+/);
        cite.textContent = match ? ` [${match[0]}] ` : "";
    });
    rootNode.querySelectorAll('p, li, div, h1, h2, h3, h4, table, tr').forEach(block => block.append(document.createTextNode('\n')));
    return rootNode.innerText.split('\n').map(line => line.trim()).filter((line, i, arr) => line !== '' || (arr[i-1] !== '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}


// ==========================================
// 策略2：Kimi & 豆包 专属监控与处理 (正则清洗)
// ==========================================
function observeKimiDoubao(initialCount) {
    const config = SELECTORS[PLATFORM];
    let stableTimer = null;
    const observer = new MutationObserver(() => {
        clearTimeout(stableTimer);
        stableTimer = setTimeout(() => {
            const segments = document.querySelectorAll(config.segmentBox);
            if (segments.length <= initialCount) return;

            const currentSegment = segments[segments.length - 1];
            const content = currentSegment.innerText.trim();

            const container = PLATFORM === 'kimi' ? currentSegment.closest('.segment-container') : currentSegment.closest('[data-testid="message-block-container"]');
            const actionsBar = container ? container.querySelector(config.actionsArea) : null;
            const hasCopy = actionsBar && actionsBar.querySelector(config.copyIcon);
            const stopBtn = document.querySelector(config.stopIcon);
            const noStop = !stopBtn || stopBtn.offsetParent === null;

            if (content.length > 1 && hasCopy && noStop) {
                observer.disconnect();
                let cleanText = content.replace(/I'll search for.*/gi, '').replace(/正在为您搜索.*/g, '').replace(/已为您搜索.*/g, '').replace(/搜索网页/g, '').replace(/\d+ 个结果/g, '').replace(/引用/g, '').replace(/复制/g, '').replace(/分享/g, '').replace(/\n\s*\n/g, '\n').trim();
                sendBack(cleanText);
            }
        }, 800);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}


// ==========================================
// 策略3：通义千问 (Qwen) 主动轮询与深度节点扫描
// ==========================================
function observeQwen() {
    const config = SELECTORS.qwen;
    let lastText = "";
    let stableTicks = 0;

    const poller = setInterval(() => {
        const items = document.querySelectorAll(config.messageWrapper);
        const lastItem = items[items.length - 1];
        if (!lastItem) return;

        const md = lastItem.querySelector(config.segmentBox);
        const currentText = md ? md.innerText : "";
        const isStopping = !!document.querySelector(config.stopIcon);

        if (currentText.length > 0) {
            if (!isStopping && currentText === lastText) stableTicks++;
            else stableTicks = 0;
        }

        if (stableTicks >= 3 && currentText.length > 10) {
            clearInterval(poller);

            // Qwen 深度提取
            function deepScan(node) {
                if (node.nodeType === 3) return node.nodeValue;
                if (node.nodeType !== 1) return "";
                if (node.matches('button, .suggestWrap-KlCQPu, .answerToolsContent-Hm5JYg, .answerMeta-vxvt0Z')) return "";
                let content = "";
                const isBlock = /^(P|DIV|LI|H\d|BR)$/.test(node.tagName);
                if (isBlock) content += "\n";
                node.childNodes.forEach(child => content += deepScan(child));
                if (isBlock) content += "\n";
                return content;
            }

            const thought = lastItem.querySelector(config.thoughtArea);
            let thoughtTxt = thought ? `> 【思考过程】\n> ${thought.innerText.trim().replace(/\n/g, '\n> ')}\n\n` : "";
            let bodyTxt = md ? deepScan(md).trim() : "";
            if (bodyTxt.length < 5 && md) bodyTxt = md.innerText.trim();

            sendBack((thoughtTxt + bodyTxt).trim());
        }
        lastText = currentText;
    }, 500);

    setTimeout(() => clearInterval(poller), 120000); // 120s 兜底
}

// --- 公共回传接口 ---
function sendBack(text) {
    if (text && text !== lastCapturedResult) {
        lastCapturedResult = text;
        chrome.runtime.sendMessage({
            type: 'result',
            platform: PLATFORM,
            text: text,
            timestamp: Date.now()
        });
    }
}