// 1. 创建定时闹钟
chrome.alarms.create('keepAlive', { periodInMinutes: 0.5 }); // 每30秒触发一次

// 2. 监听闹钟事件（即使回调里什么都不做，SW 也会因为事件触发而重启/保持活跃）
chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === 'keepAlive') {
        console.log('⏰ 闹钟唤醒: 保持 WebSocket 连接活性');
        // 这里可以顺便检查一下 socket 状态
        if (!socket || socket.readyState !== WebSocket.OPEN) {
            connect();
        }
    }
});

let socket = null;

const PLATFORMS_CONFIG = {
    deepseek: { domain: "chat.deepseek.com", newChatUrl: "https://chat.deepseek.com/" },
    kimi: { domain: "kimi.com", newChatUrl: "https://kimi.com/" },
    doubao: { domain: "doubao.com", newChatUrl: "https://www.doubao.com/" },
    qwen: { domain: "qianwen.com", newChatUrl: "https://www.qianwen.com/" }
};

function connect() {
    socket = new WebSocket('ws://127.0.0.1:6789');

    socket.onopen = () => {
        console.log("✅ Universal Bridge 已连接");
        reportOnlineStatus();
    };

    socket.onmessage = async (event) => {
        try {
            const data = JSON.parse(event.data);
            if (data.type === 'ping') return;

            const config = PLATFORMS_CONFIG[data.platform];
            if (!config) return;

            const tabs = await chrome.tabs.query({});
            for (const tab of tabs) {
                if (tab.url && tab.url.includes(config.domain)) {
                    if (data.type === 'refresh') {
                        chrome.tabs.update(tab.id, { url: config.newChatUrl });
                    } else if (data.type === 'task') {
                        chrome.tabs.sendMessage(tab.id, data);
                    }
                }
            }
        } catch (e) {
            console.error("Bridge Error:", e);
        }
    };

    socket.onclose = () => {
        console.log("❌ WebSocket 已断开，3秒后重连...");
        setTimeout(connect, 3000);
    };
}

async function reportOnlineStatus() {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    const tabs = await chrome.tabs.query({});
    const activePlatforms = new Set();

    for (const tab of tabs) {
        for (const [key, cfg] of Object.entries(PLATFORMS_CONFIG)) {
            if (tab.url && tab.url.includes(cfg.domain)) {
                activePlatforms.add(key);
            }
        }
    }

    activePlatforms.forEach(p => {
        socket.send(JSON.stringify({ type: 'identify', platform: p }));
    });
}

chrome.runtime.onMessage.addListener((message) => {
    if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(message));
    }
});

setInterval(reportOnlineStatus, 15000);
connect();