const { Plugin, ItemView, Notice, PluginSettingTab, Setting } = require("obsidian");

const VIEW_TYPE_HERMES = "hermes-chat-view";

// ── Profile configuration ──────────────────────────────────────────
const PROFILES = {
    general:             { port: 8641, name: "General",             emoji: "🏠" },
    hermes1525:          { port: 8640, name: "Hermes 1525",         emoji: "🤖" },
    accent_avondschool:  { port: 8645, name: "Accent Avondschool",  emoji: "🏫" },
    skvr:                { port: 8644, name: "SKVR",                emoji: "🎨" },
    onderwijshuis:       { port: 8646, name: "Onderwijshuis",       emoji: "📚" },
    cultuurschool:       { port: 8647, name: "Cultuurschool",       emoji: "🎭" },
    urlwatch_hermes:     { port: 8648, name: "URL Watch",           emoji: "🔍" },
    "article-writer":    { port: 8649, name: "Article Writer",      emoji: "✍️" },
};

const DEFAULT_API_KEY = "hermes-local-dev-key";

// ── View ────────────────────────────────────────────────────────────
class HermesChatView extends ItemView {
    constructor(leaf) {
        super(leaf);
        this.messages = [];
        this.sessionId = null;
        this.isStreaming = false;
    }

    getViewType() { return VIEW_TYPE_HERMES; }
    getDisplayText() { return "Hermes Chat"; }
    getIcon() { return "message-square"; }

    async onOpen() {
        const container = this.containerEl.children[1];
        container.empty();
        container.addClass("hermes-chat-container");

        // ── Header ──
        const header = container.createEl("div", { cls: "hermes-header" });
        header.createEl("span", { cls: "hermes-title", text: "⚕ Hermes" });

        // Host + port row
        const hostRow = header.createEl("div", { cls: "hermes-host-row" });
        this.hostInput = hostRow.createEl("input", {
            cls: "hermes-host-input",
            attr: { type: "text", placeholder: "host" },
        });
        this.hostInput.value = this.plugin?.settings?.host || "localhost";
        this.hostInput.addEventListener("change", () => {
            if (this.plugin) {
                this.plugin.settings.host = this.hostInput.value.trim();
                this.plugin.saveSettings();
            }
        });

        // Profile dropdown
        this.profileSelect = hostRow.createEl("select", { cls: "hermes-profile-select" });
        const saved = this.plugin?.settings?.profile || "general";
        for (const [key, info] of Object.entries(PROFILES)) {
            const opt = this.profileSelect.createEl("option", {
                text: `${info.emoji} ${info.name}`,
                value: key,
            });
            if (key === saved) opt.selected = true;
        }
        this.profileSelect.addEventListener("change", () => {
            if (this.plugin) {
                this.plugin.settings.profile = this.profileSelect.value;
                this.plugin.saveSettings();
            }
            this.sessionId = null;
            new Notice(`Switched to ${PROFILES[this.profileSelect.value]?.name}`);
        });

        // API key row
        const keyRow = header.createEl("div", { cls: "hermes-key-row" });
        this.keyInput = keyRow.createEl("input", {
            cls: "hermes-key-input",
            attr: { type: "password", placeholder: "API key" },
        });
        this.keyInput.value = this.plugin?.settings?.apiKey || DEFAULT_API_KEY;
        this.keyInput.addEventListener("change", () => {
            if (this.plugin) {
                this.plugin.settings.apiKey = this.keyInput.value.trim();
                this.plugin.saveSettings();
            }
        });

        // ── Chat area ──
        this.chatEl = container.createEl("div", { cls: "hermes-chat" });

        // ── Welcome message ──
        const profile = PROFILES[saved];
        this.addSystemMessage(
            `Connected to **${profile?.name}** ` +
            `(${this.hostInput.value}:${profile?.port})\n` +
            `Type a message to start.`
        );

        // ── Input area ──
        const inputRow = container.createEl("div", { cls: "hermes-input-row" });
        this.inputEl = inputRow.createEl("textarea", {
            cls: "hermes-input",
            attr: { placeholder: "Type your message...", rows: 1 },
        });
        this.sendBtn = inputRow.createEl("button", {
            cls: "hermes-send-btn",
            text: "Send",
        });

        this.sendBtn.addEventListener("click", () => this.sendMessage());
        this.inputEl.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                this.sendMessage();
            }
        });
        this.inputEl.addEventListener("input", () => {
            this.inputEl.style.height = "auto";
            this.inputEl.style.height = Math.min(this.inputEl.scrollHeight, 150) + "px";
        });
    }

    async onClose() {
        this.isStreaming = false;
    }

    getCurrentProfile() {
        return this.profileSelect?.value || "general";
    }

    getBaseUrl() {
        const host = this.hostInput?.value?.trim() || this.plugin?.settings?.host || "localhost";
        const profile = PROFILES[this.getCurrentProfile()];
        return `http://${host}:${profile.port}`;
    }

    getAuthHeaders() {
        const key = this.keyInput?.value?.trim() || this.plugin?.settings?.apiKey || DEFAULT_API_KEY;
        const headers = { "Content-Type": "application/json" };
        if (key) {
            headers["Authorization"] = `Bearer ${key}`;
        }
        if (this.sessionId) {
            headers["X-Hermes-Session-Id"] = this.sessionId;
        }
        return headers;
    }

    // ── Message helpers ──
    addSystemMessage(text) {
        const div = this.chatEl.createEl("div", { cls: "hermes-message hermes-system" });
        div.innerHTML = this.renderMarkdown(text);
        this.scrollToBottom();
    }

    addUserMessage(text) {
        const div = this.chatEl.createEl("div", { cls: "hermes-message hermes-user" });
        const bubble = div.createEl("div", { cls: "hermes-bubble hermes-bubble-user" });
        bubble.createEl("div", { cls: "hermes-role-label", text: "You" });
        const content = bubble.createEl("div", { cls: "hermes-content" });
        content.setText(text);
        this.messages.push({ role: "user", content: text });
        this.scrollToBottom();
    }

    addAssistantPlaceholder() {
        const div = this.chatEl.createEl("div", {
            cls: "hermes-message hermes-assistant hermes-streaming",
        });
        const bubble = div.createEl("div", { cls: "hermes-bubble hermes-bubble-assistant" });
        const profile = PROFILES[this.getCurrentProfile()];
        bubble.createEl("div", { cls: "hermes-role-label", text: profile?.name || "Hermes" });
        const content = bubble.createEl("div", { cls: "hermes-content" });
        this.currentAssistantEl = content;
        this.currentAssistantDiv = div;
        this.currentAssistantBubble = bubble;
        this.scrollToBottom();
        return content;
    }

    finalizeAssistant() {
        if (this.currentAssistantDiv) {
            this.currentAssistantDiv.removeClass("hermes-streaming");
        }
        const text = this.currentAssistantEl?.getText() || "";
        this.messages.push({ role: "assistant", content: text });
        this.currentAssistantEl = null;
        this.currentAssistantDiv = null;
        this.currentAssistantBubble = null;
    }

    renderMarkdown(text) {
        return text
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/\*(.+?)\*/g, "<em>$1</em>")
            .replace(/`([^`]+)`/g, "<code>$1</code>")
            .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>')
            .replace(/\n/g, "<br>");
    }

    scrollToBottom() {
        requestAnimationFrame(() => {
            this.chatEl?.scrollTo({ top: this.chatEl.scrollHeight, behavior: "smooth" });
        });
    }

    // ── Send ──
    async sendMessage() {
        if (this.isStreaming) {
            new Notice("Already waiting for a response...");
            return;
        }
        const text = this.inputEl.value.trim();
        if (!text) return;

        this.inputEl.value = "";
        this.inputEl.style.height = "auto";

        this.addUserMessage(text);

        this.isStreaming = true;
        this.sendBtn.disabled = true;
        this.sendBtn.setText("...");

        try {
            await this.streamChat(text);
        } catch (e) {
            console.error("Hermes Chat error:", e);
            this.addSystemMessage("⚠️ **Error:** " + e.message);
        } finally {
            this.isStreaming = false;
            this.sendBtn.disabled = false;
            this.sendBtn.setText("Send");
        }
    }

    async streamChat(userMessage) {
        const baseUrl = this.getBaseUrl();
        const contentEl = this.addAssistantPlaceholder();
        let fullResponse = "";

        const body = {
            model: this.getCurrentProfile(),
            messages: [
                ...this.messages,
                { role: "user", content: userMessage },
            ],
            stream: true,
        };

        const resp = await fetch(`${baseUrl}/v1/chat/completions`, {
            method: "POST",
            headers: this.getAuthHeaders(),
            body: JSON.stringify(body),
        });

        if (!resp.ok) {
            const errBody = await resp.text().catch(() => "");
            throw new Error(`HTTP ${resp.status}: ${errBody}`);
        }

        // Capture session ID from response headers
        const respSessionId = resp.headers.get("X-Hermes-Session-Id");
        if (respSessionId) this.sessionId = respSessionId;

        // Read SSE stream
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";

            for (const line of lines) {
                if (line.startsWith("data: ")) {
                    const data = line.slice(6).trim();
                    if (data === "[DONE]") continue;
                    try {
                        const chunk = JSON.parse(data);
                        const delta = chunk?.choices?.[0]?.delta?.content;
                        if (delta) {
                            fullResponse += delta;
                            contentEl.setText(fullResponse);
                            this.scrollToBottom();
                        }
                    } catch (_) {}
                }
            }
        }

        this.finalizeAssistant();
    }
}

// ── Settings Tab ────────────────────────────────────────────────────
class HermesChatSettingsTab extends PluginSettingTab {
    constructor(app, plugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    display() {
        const { containerEl } = this;
        containerEl.empty();
        containerEl.createEl("h2", { text: "Hermes Chat Settings" });

        new Setting(containerEl)
            .setName("Host")
            .setDesc("Hermes agent host (localhost or Tailscale IP)")
            .addText((text) =>
                text
                    .setPlaceholder("localhost")
                    .setValue(this.plugin.settings.host)
                    .onChange(async (value) => {
                        this.plugin.settings.host = value.trim() || "localhost";
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("API Key")
            .setDesc("Shared API key for Hermes API server authentication")
            .addText((text) =>
                text
                    .setPlaceholder(DEFAULT_API_KEY)
                    .setValue(this.plugin.settings.apiKey)
                    .onChange(async (value) => {
                        this.plugin.settings.apiKey = value.trim();
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName("Default profile")
            .setDesc("Which Hermes profile to use by default")
            .addDropdown((dropdown) => {
                for (const [key, info] of Object.entries(PROFILES)) {
                    dropdown.addOption(key, `${info.emoji} ${info.name}`);
                }
                dropdown
                    .setValue(this.plugin.settings.profile)
                    .onChange(async (value) => {
                        this.plugin.settings.profile = value;
                        await this.plugin.saveSettings();
                    });
            });
    }
}

// ── Plugin ──────────────────────────────────────────────────────────
class HermesChatPlugin extends Plugin {
    settings = {
        host: "localhost",
        apiKey: DEFAULT_API_KEY,
        profile: "general",
    };

    async onload() {
        await this.loadSettings();

        this.registerView(VIEW_TYPE_HERMES, (leaf) => {
            const view = new HermesChatView(leaf);
            view.plugin = this;
            return view;
        });

        this.addRibbonIcon("message-square", "Open Hermes Chat", () => {
            this.activateView();
        });

        this.addCommand({
            id: "open-hermes-chat",
            name: "Open Hermes Chat",
            callback: () => this.activateView(),
        });

        this.app.workspace.onLayoutReady(() => {
            const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_HERMES);
            if (leaves.length > 0) {
                this.app.workspace.revealLeaf(leaves[0]);
            }
        });

        this.addSettingTab(new HermesChatSettingsTab(this.app, this));
    }

    async onunload() {
        this.app.workspace.detachLeavesOfType(VIEW_TYPE_HERMES);
    }

    async activateView() {
        const { workspace } = this.app;
        let leaf = workspace.getLeavesOfType(VIEW_TYPE_HERMES)[0];
        if (!leaf) {
            leaf = workspace.getRightLeaf(false);
            await leaf.setViewState({ type: VIEW_TYPE_HERMES, active: true });
        }
        workspace.revealLeaf(leaf);
    }

    async loadSettings() {
        const data = await this.loadData();
        if (data) {
            this.settings = Object.assign(this.settings, data);
        }
    }

    async saveSettings() {
        await this.saveData(this.settings);
    }
}

module.exports = HermesChatPlugin;
