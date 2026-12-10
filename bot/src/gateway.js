
import { sendWelcome } from "./welcome.js";

export class DiscordGateway {
    constructor(ctx, env) {
        this.ctx = ctx;
        this.env = env;
        this.socket = null;
        this.connecting = false;
        this.seq = null;
        this.session = null;
        this.resumeUrl = null;
        this.retryAt = 0;
        this.failures = 0;
        this.lastAck = true;
        this.heartbeat = null;
        this.helloTimeout = null;
    }

    async fetch() {
        await this.ensure();
        return new Response("Gateway watchdog started");
    }

    async alarm() {
        await this.ensure();
    }

    async ensure() {
        await this.ctx.storage.setAlarm(
            Date.now() + 60000
        );

        if (
            this.socket ||
            this.connecting ||
            Date.now() < this.retryAt
        ) return;

        if (!this.env.DISCORD_BOT_TOKEN) {
            console.error(
                "Gateway: missing DISCORD_BOT_TOKEN"
            );
            return;
        }

        this.connecting = true;

        try {
            if (!this.session) {
                const saved = await this.ctx.storage.get(
                    "gateway-session-members-v1"
                );

                if (saved) {
                    this.session = saved.id;
                    this.seq = saved.seq;
                    this.resumeUrl = saved.url;
                }
            }

            const url = new URL(
                this.resumeUrl ||
                "wss://gateway.discord.gg"
            );

            if (
                url.hostname !== "gateway.discord.gg" &&
                !url.hostname.endsWith(".discord.gg")
            ) {
                throw new Error("Unexpected Gateway host");
            }

            url.protocol = "https:";
            url.search = "?v=10&encoding=json";

            const response = await fetch(url, {
                headers: {
                    Upgrade: "websocket"
                },
                signal: AbortSignal.timeout(15000)
            });

            const ws = response.webSocket;

            if (!ws) {
                throw new Error(
                    "Gateway upgrade failed: " +
                    response.status
                );
            }

            this.socket = ws;

            ws.addEventListener("message", event => {
                if (this.socket !== ws) return;

                this.onMessage(ws, event).catch(err => {
                    console.error(
                        "Gateway message:",
                        err.message
                    );

                    this.disconnect(ws);
                });
            });

            ws.addEventListener("close", event => {
                if (this.socket !== ws) return;

                console.log(
                    "Gateway closed:",
                    event.code
                );

                this.disconnect(ws, false);

                if (
                    [4004, 4010, 4011, 4012, 4013, 4014]
                    .includes(event.code)
                ) {
                    this.retryAt =
                        Date.now() + 15 * 60000;
                }

                if ([4007, 4009].includes(event.code)) {
                    this.clearSession().catch(console.error);
                }
            });

            ws.addEventListener("error", () => {
                this.disconnect(ws);
            });

            ws.accept();

            this.helloTimeout = setTimeout(
                () => this.disconnect(ws),
                15000
            );

        } catch (err) {
            console.error(
                "Gateway connect:",
                err.message
            );

            if (this.socket) {
                this.disconnect(this.socket);
            } else {
                this.backoff();
            }

        } finally {
            this.connecting = false;
        }
    }

    backoff() {
        this.retryAt =
            Date.now() +
            Math.min(
                300000,
                5000 * 2 ** Math.min(
                    this.failures++,
                    6
                )
            ) +
            Math.random() * 5000;
    }

    disconnect(ws, close = true) {
        if (this.socket !== ws) return;

        this.socket = null;

        clearTimeout(this.heartbeat);
        clearTimeout(this.helloTimeout);

        this.backoff();

        if (close) {
            try {
                ws.close(4000, "Reconnect");
            } catch {}
        }
    }

    async clearSession() {
        this.session = null;
        this.resumeUrl = null;
        this.seq = null;

        await this.ctx.storage.delete(
            "gateway-session-members-v1"
        );
    }

    send(ws, op, d) {
        if (this.socket === ws) {
            ws.send(JSON.stringify({ op, d }));
        }
    }

    beat(ws, interval) {
        if (this.socket !== ws) return;

        if (!this.lastAck) {
            return this.disconnect(ws);
        }

        this.lastAck = false;

        try {
            this.send(ws, 1, this.seq);
        } catch {
            return this.disconnect(ws);
        }

        this.heartbeat = setTimeout(
            () => this.beat(ws, interval),
            interval
        );
    }

    async onMessage(ws, event) {
        const p = JSON.parse(event.data);

        if (p.s != null) {
            this.seq = p.s;
        }

        switch (p.op) {

            // HELLO
            case 10: {
                clearTimeout(this.helloTimeout);
                clearTimeout(this.heartbeat);

                this.lastAck = true;

                const interval = p.d.heartbeat_interval;

                this.heartbeat = setTimeout(
                    () => this.beat(ws, interval),
                    Math.random() * interval
                );

                if (this.session && this.seq != null) {
                    this.send(ws, 6, {
                        token: this.env.DISCORD_BOT_TOKEN,
                        session_id: this.session,
                        seq: this.seq
                    });

                } else {
                    this.send(ws, 2, {
                        token: this.env.DISCORD_BOT_TOKEN,

                        // GUILDS + GUILD_MEMBERS
                        intents: 1 | 2,

                        properties: {
                            os: "linux",
                            browser: "sunnybasin",
                            device: "sunnybasin"
                        },

                        presence: {
                            since: null,

                            activities: [{
                                name:
                                    this.env.DISCORD_ACTIVITY ||
                                    "sunnybasin.pp.ua",
                                type: 3
                            }],

                            status: "online",
                            afk: false
                        }
                    });
                }

                break;
            }

            // HEARTBEAT ACK
            case 11:
                this.lastAck = true;
                break;

            // HEARTBEAT REQUEST
            case 1:
                this.send(ws, 1, this.seq);
                break;

            // RECONNECT
            case 7:
                this.disconnect(ws);
                break;

            // INVALID SESSION
            case 9:
                if (!p.d) {
                    await this.clearSession();
                }

                this.disconnect(ws);
                break;

            // DISCORD EVENTS
            case 0:

                if (p.t === "READY") {
                    this.session = p.d.session_id;
                    this.resumeUrl = p.d.resume_gateway_url;
                    this.failures = 0;

                    console.log("Discord Gateway READY");

                } else if (p.t === "RESUMED") {
                    this.failures = 0;

                    console.log("Discord Gateway RESUMED");
                }

                if (this.session) {
                    await this.ctx.storage.put(
                        "gateway-session-members-v1",
                        {
                            id: this.session,
                            seq: this.seq,
                            url: this.resumeUrl
                        }
                    );
                }

                // WELCOME SYSTEM
                if (p.t === "GUILD_MEMBER_ADD") {
                    try {
                        await sendWelcome(
                            this.env,
                            p.d
                        );
                    } catch (err) {
                        console.error(
                            "Welcome:",
                            err.message
                        );
                    }
                }

                break;
        }
    }
}
