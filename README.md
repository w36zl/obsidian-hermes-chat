# Hermes Chat — Obsidian Plugin

Chat with your [Hermes Agent](https://github.com/NousResearch/hermes-agent) profiles directly from an Obsidian sidebar panel. Supports multiple profiles, streaming responses via SSE, and works over Tailscale.

## Features

- **Sidebar panel** — opens in the right sidebar via ribbon icon or command palette
- **Multi-profile support** — switch between all your Hermes profiles from a dropdown
- **Streaming responses** — real-time SSE streaming with a blinking cursor
- **Session continuity** — conversations persist across messages via `X-Hermes-Session-Id`
- **Tailscale-ready** — configurable host for connecting over Tailscale
- **Dark & light mode** — uses Obsidian CSS variables

## Setup

1. Install the plugin (copy to `.obsidian/plugins/hermes-chat/`)
2. Enable it in Settings → Community plugins
3. Configure your Hermes host (default: `localhost`, or your Tailscale IP like `100.75.110.121`)
4. Enter your API key (default: `hermes-local-dev-key`)
5. Select your default profile from the dropdown
6. Click the 💬 ribbon icon to open the chat panel

## Profiles

Profiles and ports are defined in `main.js`. The defaults match the standard Hermes profile ports (8640–8649). Edit the `PROFILES` object to add or change profiles.
