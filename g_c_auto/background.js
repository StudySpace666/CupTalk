let socket = null;
let isConnecting = false; // 显式连接锁
let lastReportedStatus = ""; // 状态防抖：记录上次上报的平台组合

const PLATFORMS_CONFIG = {
    chatgpt: {
        domain: "chatgpt.com",
        newChatUrl: "https://chatgpt.com/",
        downloadFolder: "ChatGPT_Results"
    },
    gemini: {
        domain: "gemini.google.com",
        newChatUrl: "https://gemini.google.com/",
        downloadFolder: "Gemini_Results"
    }
};

function connect() {
    // 增加严格的连接状态判断
    if (isConnecting) return;
    if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;

    isConnecting = true;
    socket = new WebSocket('ws://127.0.0.1:6789');

    socket.onopen = () => {
        isConnecting = false;
        console.log("✅ WebSocket 已连接");
        // 连接成功后，清除防抖缓存，确保强制上报一次当前状态
        lastReportedStatus = "";
        reportOnlineStatus();
    };

    socket.onmessage = async (event) => {
        try {
            const data = JSON.parse(event.data);
            if (data.type === 'ping' || data.type === 'pong' || data.type === 'ping_response') return;

            const config = PLATFORMS_CONFIG[data.platform];
            if (!config) return;

            const tabs = await chrome.tabs.query({});
            const targetTabs = tabs.filter(t => t.url && t.url.includes(config.domain));

            if (targetTabs.length === 0) {
                console.warn(`🚩 未找到 ${data.platform} 标签页`);
                return;
            }

            if (data.type === 'refresh') {
                targetTabs.forEach(tab => chrome.tabs.update(tab.id, { url: config.newChatUrl }));
                console.log(`✨ ${data.platform} 已跳转至新对话`);
            } else if (data.type === 'task') {
                const activeTab = targetTabs.find(t => t.active) || targetTabs[0];
                chrome.tabs.sendMessage(activeTab.id, data, () => {
                    if (chrome.runtime.lastError) console.warn("发送任务失败:", chrome.runtime.lastError.message);
                });
            }
        } catch (e) {
            console.error("解析消息失败:", e);
        }
    };

    socket.onclose = () => {
        isConnecting = false;
        socket = null;
        console.log("❌ 连接断开，3秒后重连...");
        // 延迟重连，给系统喘息时间
        setTimeout(connect, 3000);
    };

    socket.onerror = () => {
        isConnecting = false;
    };
}

// 优化后的状态上报：增加差异化检查
async function reportOnlineStatus() {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;

    const tabs = await chrome.tabs.query({});
    const activePlatforms = new Set();

    tabs.forEach(tab => {
        Object.keys(PLATFORMS_CONFIG).forEach(key => {
            if (tab.url && tab.url.includes(PLATFORMS_CONFIG[key].domain)) activePlatforms.add(key);
        });
    });

    // --- 核心防抖逻辑 ---
    // 将当前在线平台转为字符串，对比上次上报的内容
    const currentStatus = Array.from(activePlatforms).sort().join(',');
    if (currentStatus === lastReportedStatus && currentStatus !== "") {
        return; // 如果平台状态没变，就不重复发送 identify 消息
    }
    lastReportedStatus = currentStatus;
    // ------------------

    activePlatforms.forEach(platform => {
        socket.send(JSON.stringify({ type: 'identify', platform: platform, time: Date.now() }));
    });
}

// 保持原有的消息监听逻辑不变
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const platformKey = Object.keys(PLATFORMS_CONFIG).find(key => sender.url.includes(PLATFORMS_CONFIG[key].domain)) || "unknown";
    const config = PLATFORMS_CONFIG[platformKey] || { downloadFolder: "Misc_Results" };

    if (message.type === 'force_download') {
        let ext = ".png";
        if (message.url.includes(".mp4") || message.url.includes("video")) ext = ".mp4";
        else if (message.url.includes(".webp")) ext = ".webp";

        chrome.downloads.download({
            url: message.url,
            filename: `${config.downloadFolder}/media_${Date.now()}${ext}`,
            conflictAction: 'uniquify',
            saveAs: false
        });
        sendResponse({ status: "processing" });
    }

    if (message.type === 'result') {
        if (socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ ...message, platform: platformKey }));
            sendResponse({ status: "ok" });
        } else {
            connect();
            sendResponse({ status: "error", reason: "ws_closed" });
        }
    }
    return true;
});

// 下载监听逻辑不变
chrome.downloads.onChanged.addListener((delta) => {
    if (delta.state && delta.state.current === 'complete') {
        chrome.downloads.search({ id: delta.id }, (items) => {
            if (items?.[0] && socket?.readyState === WebSocket.OPEN) {
                let dlPlatform = "unknown";
                if (items[0].filename.includes("ChatGPT")) dlPlatform = "chatgpt";
                if (items[0].filename.includes("Gemini")) dlPlatform = "gemini";

                socket.send(JSON.stringify({
                    type: 'download_complete',
                    platform: dlPlatform,
                    filename: items[0].filename
                }));
            }
        });
    }
});

// 维持心跳，但 connect 内部已有状态检查
chrome.alarms.create('heartbeat', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => {
    connect();
    reportOnlineStatus();
});

connect();