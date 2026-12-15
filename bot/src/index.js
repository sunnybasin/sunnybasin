import { makeDmDraft, sendBulkDM } from "./dm.js";
import { isQuota, handleQuota } from "./quota.js";
export { DiscordGateway } from "./gateway.js";
import { preview, consume } from "./confirmation.js";
import rsvp, { canCreateEvents } from "./rsvp.js";
import {
    extraCommands,
    rsvpCommands,
    commands
} from "./commands.js";

const api = "https://discord.com/api/v10";

const json = (x, status = 200) =>
    Response.json(x, { status });

const msg = (content) => ({
    content: String(content).slice(0, 2000),
    allowed_mentions: { parse: [] }
});

const hex = s =>
    Uint8Array.from(
        s.match(/../g) || [],
        x => parseInt(x, 16)
    );

const db = (e, q, ...a) =>
    e.DB.prepare(q).bind(...a);

// ======================================================
// DISCORD API
// ======================================================

async function discord(e, path, method = "GET", body) {
    const r = await fetch(api + path, {
        method,
        headers: {
            Authorization: "Bot " + e.DISCORD_BOT_TOKEN,
            "Content-Type": "application/json"
        },
        body: body === undefined
            ? undefined
            : JSON.stringify(body)
    });

    if (!r.ok) {
        throw Error("Discord API " + r.status);
    }

    return r.status === 204 ? null : r.json();
}

const admin = p =>
    (BigInt(p || 0) & 40n) !== 0n;

const date = s => {
    const t = Date.parse(s);

    if (!Number.isFinite(t) || t <= Date.now()) {
        throw Error(
            "Provide a future ISO date with timezone."
        );
    }

    return Math.floor(t / 1000);
};

const esc = s =>
    String(s ?? "").replace(
        /[&<>"']/g,
        c => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        }[c])
    );

// ======================================================
// DATABASE SESSIONS
// ======================================================

async function session(e, data, ttl = 600) {
    const id = crypto.randomUUID();

    await db(
        e,
        "INSERT INTO sessions VALUES (?,?,?)",
        id,
        JSON.stringify(data),
        Math.floor(Date.now() / 1000) + ttl
    ).run();

    return id;
}

async function getSession(e, id, consume = false) {
    if (!id) return null;

    const row = await db(
        e,
        "SELECT data FROM sessions WHERE id=? AND expires>unixepoch()",
        id
    ).first();

    if (consume && row) {
        const r = await db(
            e,
            "DELETE FROM sessions WHERE id=?",
            id
        ).run();

        if (!r.meta.changes) return null;
    }

    return row ? JSON.parse(row.data) : null;
}

// ======================================================
// RSVP STORAGE
// ======================================================

function scopedRsvp(e, g) {
    return {
        ...e,

        PLAYTEST_KV: {
            async get(k) {
                const r = await db(
                    e,
                    `SELECT value FROM rsvp_storage
                     WHERE guild=? AND key=?
                     AND (expires IS NULL OR expires>unixepoch())`,
                    g,
                    k
                ).first();

                return r?.value ?? null;
            },

            async put(k, v, o = {}) {
                await db(
                    e,
                    "INSERT OR REPLACE INTO rsvp_storage VALUES (?,?,?,?)",
                    g,
                    k,
                    v,
                    o.expirationTtl
                        ? Math.floor(Date.now() / 1000)
                            + o.expirationTtl
                        : null
                ).run();
            },

            async delete(k) {
                await db(
                    e,
                    "DELETE FROM rsvp_storage WHERE guild=? AND key=?",
                    g,
                    k
                ).run();
            }
        }
    };
}

const extraNames = extraCommands.map(c => c.name);
const rsvpNames = rsvpCommands.map(c => c.name);

// ======================================================
// INTERACTION HELPERS
// ======================================================

const modal = (id, title, fields) =>
    json({
        type: 9,
        data: {
            custom_id: id,
            title,

            components: fields.map(
                ([key, label, value, style = 1, required = true]) => ({
                    type: 1,

                    components: [{
                        type: 4,
                        custom_id: key,
                        label,
                        style,
                        required,

                        ...(value
                            ? {
                                value: String(value).slice(
                                    0,
                                    style === 2 ? 4000 : 100
                                )
                            }
                            : {})
                    }]
                })
            )
        }
    });

const ephemeral = s =>
    json({
        type: 4,
        data: {
            ...msg(s),
            flags: 64
        }
    });

const options = i =>
    Object.fromEntries(
        (i.data.options || []).map(x => [
            x.name,
            x.value
        ])
    );

const fields = i =>
    Object.fromEntries(
        (i.data.components || [])
            .flatMap(x => x.components || [])
            .map(x => [x.custom_id, x.value])
    );

const eventPath = g =>
    `/guilds/${g}/scheduled-events`;

// ======================================================
// DISCORD EVENTS
// ======================================================

async function findEvent(e, g, name) {
    const matches = (
        await discord(e, eventPath(g))
    ).filter(
        x => x.name.toLowerCase() ===
            String(name).toLowerCase()
    );

    if (matches.length !== 1) {
        throw Error(
            matches.length
                ? "Multiple events share that name. Use /event with ID."
                : "Event not found"
        );
    }

    return matches[0];
}

function eventModal(id, x = {}) {
    return modal(id, "Discord event", [
        [
            "name",
            "Event name",
            x.name
        ],
        [
            "location",
            "Location",
            x.entity_metadata?.location
        ],
        [
            "start_time",
            "Start (YYYY-MM-DD HH:MM UTC)",
            x.scheduled_start_time
                ?.slice(0, 16)
                .replace("T", " ")
        ],
        [
            "end_time",
            "End (YYYY-MM-DD HH:MM UTC)",
            x.scheduled_end_time
                ?.slice(0, 16)
                .replace("T", " ")
        ],
        [
            "description",
            "Description",
            x.description,
            2,
            false
        ]
    ]);
}

// ======================================================
// DIRECT MESSAGES
// ======================================================

async function direct(e, u, message) {
    const c = await discord(
        e,
        "/users/@me/channels",
        "POST",
        {
            recipient_id: u
        }
    );

    await discord(
        e,
        `/channels/${c.id}/messages`,
        "POST",
        msg(message)
    );
}

// ======================================================
// EXTRA COMMANDS
// ======================================================

async function extra(e, i) {
    const g = i.guild_id;
    const u = i.member.user.id;
    const n = i.data.name;
    const o = options(i);

    if (!admin(i.member.permissions)) {
        throw Error("Manage Server required");
    }

    if (n === "delete_event") {
        const x = await findEvent(e, g, o.name);

        await discord(
            e,
            eventPath(g) + "/" + x.id,
            "DELETE"
        );

        return msg("Deleted " + x.name);
    }

    if (n === "notify_admins" || n === "admin_help") {
        const guild = await discord(
            e,
            "/guilds/" + g
        );

        const ids = [
            ...new Set([
                guild.owner_id,

                ...(e.ADMIN_USER_IDS || "")
                    .split(",")
                    .map(x => x.trim())
                    .filter(x => /^\d+$/.test(x))
            ])
        ];

        const text = n === "admin_help"
            ? "Commands: " +
                commands.map(c => "/" + c.name).join(", ")
            : o.message;

        return preview(e, i, {
            name: n,
            ids,
            body: msg(text)
        });
    }

    throw Error("Unknown command");
}

// ======================================================
// MODAL HANDLING
// ======================================================

async function extraModal(e, i) {
    const g = i.guild_id;
    const f = fields(i);
    const id = i.data.custom_id;

    if (!admin(i.member.permissions)) {
        throw Error("Manage Server required");
    }

    if (id.startsWith("talk_modal:")) {
        const c = id.split(":")[1];

        const info = await discord(
            e,
            "/channels/" + c
        );

        if (info.guild_id !== g) {
            throw Error("Invalid channel");
        }

        return preview(e, i, {
            name: "talk",
            channel: c,
            body: msg(f.message)
        });
    }

    const parse = x =>
        date(
            x.trim().replace(" ", "T") +
            (/Z$|[+-]\d\d:\d\d$/.test(x) ? "" : "Z")
        );

    const start = parse(f.start_time);
    const end = parse(f.end_time);

    if (end <= start) {
        throw Error("End must follow start");
    }

    const body = {
        name: f.name,
        description: f.description || "",
        privacy_level: 2,
        entity_type: 3,

        entity_metadata: {
            location: f.location
        },

        scheduled_start_time:
            new Date(start * 1000).toISOString(),

        scheduled_end_time:
            new Date(end * 1000).toISOString()
    };

    const edit = id.startsWith("edit_event_modal:");

    const event = await discord(
        e,
        eventPath(g) +
            (edit ? "/" + id.split(":")[1] : ""),
        edit ? "PATCH" : "POST",
        body
    );

    return msg(
        "Event saved: https://discord.com/events/" +
        g + "/" + event.id
    );
}

// ======================================================
// MAIN COMMAND HANDLER
// ======================================================

async function command(e, i) {
    const g = i.guild_id;
    const u = i.member?.user?.id;
    const n = i.data.name;

    const sub = i.data.options?.[0]?.type === 1
        ? i.data.options[0]
        : null;

    const o = Object.fromEntries(
        (sub?.options || i.data.options || [])
            .map(x => [x.name, x.value])
    );

    const a = sub?.name;

    if (!g || !u) {
        throw Error("Server only");
    }

    const isAdmin = admin(i.member.permissions);

    const settings = await db(
        e,
        "SELECT * FROM settings WHERE guild=?",
        g
    ).first();

    if (
        JSON.parse(settings?.disabled || "[]")
            .includes(n)
    ) {
        throw Error("Module disabled");
    }

    if (
        [
            "dm",
            "send",
            "say",
            "embed",
            "event",
            "schedule"
        ].includes(n) ||

        (
            n === "loa" &&
            ["approve", "deny", "list"].includes(a)
        )
    ) {
        if (!isAdmin) {
            throw Error("Manage Server required");
        }

        await db(
            e,
            "INSERT INTO logs(guild,user,action) VALUES (?,?,?)",
            g,
            u,
            n + " " + (a || "")
        ).run();
    }

    if (extraNames.includes(n)) {
        return extra(e, i);
    }

    // ==================================================
    // /DM
    // ==================================================

    if (n === "dm") {
        return preview(e, i, makeDmDraft(i, o));
    }

    // ==================================================
    // /SEND, /SAY, /EMBED
    // ==================================================

    if (["send", "say", "embed"].includes(n)) {
        const c = o.channel || i.channel_id;

        const info = await discord(
            e,
            `/channels/${c}`
        );

        if (info.guild_id !== g) {
            throw Error("Invalid channel");
        }

        return preview(e, i, {
            name: n,
            channel: c,

            body: n === "embed"
                ? {
                    embeds: [{
                        title: o.title.slice(0, 256),
                        description: o.message.slice(0, 4096)
                    }],

                    allowed_mentions: {
                        parse: []
                    }
                }
                : msg(o.message)
        });
    }

    // ==================================================
    // /CAT
    // ==================================================

    if (n === "cat") {
        const r = await fetch(
            "https://api.thecatapi.com/v1/images/search"
        );

        const x = await r.json();

        return {
            embeds: [{
                image: {
                    url: x[0].url
                }
            }]
        };
    }

    // ==================================================
    // /ROBLOX
    // ==================================================

    if (n === "roblox") {
        const r = await fetch(
            "https://users.roblox.com/v1/usernames/users",
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    usernames: [o.username],
                    excludeBannedUsers: false
                })
            }
        );

        if (!r.ok) {
            throw Error("Roblox lookup unavailable");
        }

        const x = (await r.json()).data?.[0];

        if (!x) {
            throw Error("User not found");
        }

        const get = async url => {
            try {
                const r = await fetch(url);

                return r.ok
                    ? await r.json()
                    : null;
            } catch {
                return null;
            }
        };

        const [
            profile,
            friends,
            followers,
            following,
            avatar
        ] = await Promise.all([
            get(
                `https://users.roblox.com/v1/users/${x.id}`
            ),

            get(
                `https://friends.roblox.com/v1/users/${x.id}/friends/count`
            ),

            get(
                `https://friends.roblox.com/v1/users/${x.id}/followers/count`
            ),

            get(
                `https://friends.roblox.com/v1/users/${x.id}/followings/count`
            ),

            get(
                `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${x.id}&size=150x150&format=Png&isCircular=false`
            )
        ]);

        const url =
            `https://www.roblox.com/users/${x.id}/profile`;

        return {
            embeds: [{
                title:
                    x.displayName + " (@" + x.name + ")",

                url,

                description:
                    profile?.description?.slice(0, 4000) ||
                    "No biography available",

                fields: [
                    ["User ID", x.id],
                    ["Created", profile?.created?.slice(0, 10)],
                    ["Friends", friends?.count],
                    ["Followers", followers?.count],
                    ["Following", following?.count],
                    [
                        "Banned",
                        profile
                            ? String(profile.isBanned)
                            : null
                    ]
                ].map(([name, value]) => ({
                    name,
                    value: String(value ?? "Unavailable"),
                    inline: true
                })),

                ...(avatar?.data?.[0]?.imageUrl
                    ? {
                        thumbnail: {
                            url: avatar.data[0].imageUrl
                        }
                    }
                    : {})
            }],

            components: [{
                type: 1,

                components: [{
                    type: 2,
                    style: 5,
                    label: "View Roblox profile",
                    url
                }]
            }],

            allowed_mentions: {
                parse: []
            }
        };
    }

    // ==================================================
    // /LOA
    // ==================================================

    if (n === "loa") {
        if (a === "request") {
            await db(
                e,
                "INSERT INTO loa(guild,user,reason,until) VALUES (?,?,?,?)",
                g,
                u,
                o.reason,
                date(o.time)
            ).run();

            return msg("Request submitted.");
        }

        if (a === "list") {
            const x = await db(
                e,
                "SELECT * FROM loa WHERE guild=? ORDER BY id DESC LIMIT 20",
                g
            ).all();

            return msg(
                x.results.map(
                    x =>
                        `#${x.id} ${x.user}: ${x.status} — ${x.reason}`
                ).join("\n") || "No requests"
            );
        }

        const status = {
            approve: "approved",
            deny: "denied",
            end: "ended"
        }[a];

        const r = await db(
            e,
            `UPDATE loa SET status=?
             WHERE guild=? AND id=?
             AND (?=1 OR user=?)`,
            status,
            g,
            o.id,
            isAdmin ? 1 : 0,
            u
        ).run();

        return msg(
            r.meta.changes
                ? "Updated."
                : "Not found or unauthorized."
        );
    }

    // ==================================================
    // /EVENT
    // ==================================================

    if (n === "event") {
        const p = `/guilds/${g}/scheduled-events`;

        if (a === "create") {
            const start = date(o.time);
            const end = date(o.end);

            if (end <= start) {
                throw Error("End must follow start");
            }

            const x = await discord(
                e,
                p,
                "POST",
                {
                    name: o.name,
                    privacy_level: 2,
                    entity_type: 3,

                    entity_metadata: {
                        location: o.location
                    },

                    scheduled_start_time:
                        new Date(start * 1000).toISOString(),

                    scheduled_end_time:
                        new Date(end * 1000).toISOString()
                }
            );

            return msg("Created " + x.id);
        }

        if (a === "edit") {
            await discord(
                e,
                p + "/" + o.event_id,
                "PATCH",
                {
                    name: o.name
                }
            );
        }

        if (a === "delete") {
            await discord(
                e,
                p + "/" + o.event_id,
                "DELETE"
            );
        }

        if (a === "list") {
            const x = await discord(e, p);

            return msg(
                x.map(
                    x => x.id + " " + x.name
                ).join("\n") || "No events"
            );
        }

        return msg("Updated.");
    }

    // ==================================================
    // /SCHEDULE
    // ==================================================

    if (n === "schedule") {
        if (a === "create") {
            const c = await discord(
                e,
                "/channels/" + o.channel
            );

            if (c.guild_id !== g) {
                throw Error("Invalid channel");
            }

            await db(
                e,
                `INSERT INTO jobs(guild,channel,message,due)
                 VALUES (?,?,?,?)`,
                g,
                o.channel,
                o.message,
                date(o.time)
            ).run();

            return msg("Message scheduled.");
        }

        if (a === "cancel") {
            await db(
                e,
                `UPDATE jobs
                 SET status='cancelled',message=''
                 WHERE guild=? AND id=?
                 AND status='pending'`,
                g,
                o.id
            ).run();

            return msg("Cancelled if pending.");
        }

        const x = await db(
            e,
            "SELECT * FROM jobs WHERE guild=? ORDER BY id DESC LIMIT 20",
            g
        ).all();

        return msg(
            x.results.map(
                x =>
                    `#${x.id} ${x.status} <t:${x.due}:F> ${x.message}`
            ).join("\n") || "No jobs"
        );
    }

    throw Error("Unknown command");
}

// ======================================================
// DISCORD OAUTH2
// UPDATED ERROR HANDLING
// ======================================================

async function oauth(url, params) {
    const r = await fetch(url, {
        method: "POST",

        headers: {
            "Content-Type":
                "application/x-www-form-urlencoded"
        },

        body: new URLSearchParams(params)
    });

    const data = await r.json().catch(() => null);

    if (!r.ok) {
        console.error(
            "Discord OAuth exchange failed:",
            {
                status: r.status,
                error: data?.error,
                description: data?.error_description
            }
        );

        throw new Error("OAuth exchange failed");
    }

    if (!data?.access_token) {
        throw new Error(
            "Discord OAuth response missing access token"
        );
    }

    return data;
}

// ======================================================
// DASHBOARD HTML
// ======================================================

const html = s =>
    new Response(
        `<!doctype html>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width">

        <style>
            body {
                background: #181a20;
                color: #eee;
                font: 16px system-ui;
                max-width: 900px;
                margin: 40px auto;
                padding: 20px;
            }

            a {
                color: #aabaff;
            }

            input, button {
                padding: 10px;
                margin: 5px;
                background: #30343e;
                color: white;
                border: 1px solid #666;
            }

            section {
                padding: 16px;
                border: 1px solid #444;
                margin: 12px 0;
                border-radius: 10px;
            }
        </style>` + s,

        {
            headers: {
                "Content-Type":
                    "text/html; charset=utf-8",

                "Cache-Control": "no-store",

                "Referrer-Policy": "no-referrer"
            }
        }
    );

// ======================================================
// HTTP ROUTING
// ======================================================

async function route(req, e, ctx) {
    const url = new URL(req.url);
    const p = url.pathname;

    // ==================================================
    // DISCORD INTERACTIONS ENDPOINT
    // ==================================================

    if (
        p === "/api/interactions" &&
        req.method === "POST"
    ) {
        const raw = await req.text();

        const sig = req.headers.get(
            "X-Signature-Ed25519"
        );

        const ts = req.headers.get(
            "X-Signature-Timestamp"
        );

        // Verify Discord signature.

        try {
            if (
                !sig ||
                !ts ||
                Math.abs(
                    Date.now() / 1000 - Number(ts)
                ) > 300
            ) {
                throw Error();
            }

            const key = await crypto.subtle.importKey(
                "raw",
                hex(e.DISCORD_PUBLIC_KEY),
                "Ed25519",
                false,
                ["verify"]
            );

            const valid = await crypto.subtle.verify(
                "Ed25519",
                key,
                hex(sig),
                new TextEncoder().encode(ts + raw)
            );

            if (!valid) {
                throw Error();
            }
        } catch {
            return new Response(
                "Invalid signature",
                {
                    status: 401
                }
            );
        }

        const i = JSON.parse(raw);

        // Discord endpoint verification.

        if (i.type === 1) {
            return json({
                type: 1
            });
        }

        if (!i.guild_id || !i.member) {
            return ephemeral("Server only");
        }

        const n = i.data?.name;
        const id = i.data?.custom_id || "";

        if (isQuota(i)) return handleQuota(e, i, ctx);

        let settingsNow;

        try {
            settingsNow = await db(
                e,
                "SELECT disabled FROM settings WHERE guild=?",
                i.guild_id
            ).first();
        } catch (err) {
            console.error(
                "Interaction database:",
                err
            );

            return ephemeral(
                "Bot database unavailable. Please contact an administrator."
            );
        }

        if (
            n &&
            JSON.parse(
                settingsNow?.disabled || "[]"
            ).includes(n)
        ) {
            return ephemeral("Module disabled");
        }

        // ==============================================
        // CONFIRMATION BUTTONS
        // ==============================================

        if (
            i.type === 3 &&
            id.startsWith("confirm:")
        ) {
            const parts = id.split(":");

            const record = await consume(
                e,
                i,
                parts[2]
            );

            if (!record) {
                return ephemeral(
                    "Confirmation expired or already used."
                );
            }

            if (parts[1] === "cancel") {
                return json({
                    type: 7,

                    data: {
                        ...msg("Cancelled. Nothing sent."),
                        embeds: [],
                        components: []
                    }
                });
            }

            ctx.waitUntil(
                (async () => {
                    let result;

                    try {
                        if (
                            JSON.parse(
                                settingsNow?.disabled || "[]"
                            ).includes(record.name)
                        ) {
                            throw Error("Module disabled");
                        }

                        const permitted =
                            record.name === "announce"
                                ? await canCreateEvents(
                                    i,
                                    scopedRsvp(e, i.guild_id)
                                )
                                : admin(i.member.permissions);

                        if (!permitted) {
                            throw Error("Permission denied");
                        }

                        if (record.name === "dm") {
                            result = await sendBulkDM(e, i, record);
                        } else if (record.channel) {
                            const channel = await discord(
                                e,
                                "/channels/" + record.channel
                            );

                            if (
                                channel.guild_id !== i.guild_id
                            ) {
                                throw Error("Invalid channel");
                            }

                            await discord(
                                e,
                                `/channels/${record.channel}/messages`,
                                "POST",
                                record.body
                            );

                            result = "Message sent.";
                        } else {
                            let sent = 0;

                            for (const target of record.ids) {
                                try {
                                    await discord(
                                        e,
                                        `/guilds/${i.guild_id}/members/${target}`
                                    );

                                    await direct(
                                        e,
                                        target,
                                        record.body.content
                                    );

                                    sent++;
                                } catch {
                                    // Recipient unavailable.
                                }
                            }

                            result =
                                `Sent to ${sent}/${record.ids.length} recipients.`;
                        }
                    } catch (err) {
                        result = err.message;
                    }

                    await fetch(
                        `${api}/webhooks/${i.application_id}/${i.token}/messages/@original`,
                        {
                            method: "PATCH",

                            headers: {
                                "Content-Type": "application/json"
                            },

                            body: JSON.stringify({
                                ...msg(result),
                                embeds: [],
                                components: []
                            })
                        }
                    );
                })()
            );

            return json({
                type: 6
            });
        }

        // ==============================================
        // RSVP INTERACTIONS
        // ==============================================

        const isRsvp =
            rsvpNames.includes(n) ||
            /^(rsvp_|ev_in:|ev_out:|announce_modal)/.test(id);

        if (isRsvp) {
            const settings = await db(
                e,
                "SELECT disabled FROM settings WHERE guild=?",
                i.guild_id
            ).first();

            if (
                n &&
                JSON.parse(
                    settings?.disabled || "[]"
                ).includes(n)
            ) {
                return ephemeral("Module disabled");
            }

            return rsvp.fetch(
                new Request(req.url, {
                    method: "POST",
                    headers: req.headers,
                    body: raw
                }),

                scopedRsvp(e, i.guild_id),
                ctx
            );
        }

        // ==============================================
        // MODAL COMMANDS
        // ==============================================

        if (
            i.type === 2 &&
            [
                "create_event",
                "edit_event",
                "talk"
            ].includes(n)
        ) {
            if (!admin(i.member.permissions)) {
                return ephemeral(
                    "Manage Server required"
                );
            }

            try {
                const o = options(i);

                if (n === "talk") {
                    return modal(
                        "talk_modal:" + o.channel,
                        "Send a message",
                        [
                            ["message", "Message", null, 2]
                        ]
                    );
                }

                if (n === "create_event") {
                    return eventModal(
                        "create_event_modal"
                    );
                }

                const x = await findEvent(
                    e,
                    i.guild_id,
                    o.name
                );

                return eventModal(
                    "edit_event_modal:" + x.id,
                    x
                );
            } catch (err) {
                return ephemeral(err.message);
            }
        }

        if (
            i.type !== 2 &&
            !(
                i.type === 5 &&
                /^(talk_modal:|create_event_modal$|edit_event_modal:)/.test(id)
            )
        ) {
            return ephemeral(
                "Unsupported interaction"
            );
        }

        // ==============================================
        // DEFERRED COMMAND RESPONSE
        // ==============================================

        ctx.waitUntil(
            (async () => {
                let result;

                try {
                    result = i.type === 5
                        ? await extraModal(e, i)
                        : await command(e, i);
                } catch (err) {
                    result = msg(err.message);
                }

                await fetch(
                    `${api}/webhooks/${i.application_id}/${i.token}/messages/@original`,
                    {
                        method: "PATCH",

                        headers: {
                            "Content-Type": "application/json"
                        },

                        body: JSON.stringify(result)
                    }
                );
            })()
        );

        return json({
            type: 5,

            data: {
                flags: 64
            }
        });
    }

    // ==================================================
    // HEALTH CHECK
    // ==================================================

    if (
        p === "/api/health" &&
        req.method === "GET"
    ) {
        try {
            await db(
                e,
                "SELECT disabled FROM settings LIMIT 1"
            ).first();

            return json({
                ok: true,
                database: true,

configured: [
    "DISCORD_APPLICATION_ID",
    "DISCORD_PUBLIC_KEY",
    "DISCORD_BOT_TOKEN",
    "DISCORD_CLIENT_SECRET",
    "BASE_URL"
].every(k => !!e[k]),

missing: [
    "DISCORD_APPLICATION_ID",
    "DISCORD_PUBLIC_KEY",
    "DISCORD_BOT_TOKEN",
    "DISCORD_CLIENT_SECRET",
    "BASE_URL"
].filter(k => !e[k])
            });
        } catch (err) {
            console.error(
                "Health check:",
                err
            );

            return json({
                ok: false,
                database: false
            }, 503);
        }
    }

    // ==================================================
    // DISCORD LOGIN
    // ==================================================

    if (p === "/login") {
        const state = await session(e, {
            kind: "discord"
        });

        return new Response(null, {
            status: 302,

            headers: {
                Location:
                    "https://discord.com/oauth2/authorize?" +
                    new URLSearchParams({
                        client_id: e.DISCORD_APPLICATION_ID,
                        response_type: "code",
                        scope: "identify guilds",

                        redirect_uri:
                            e.BASE_URL + "/api/auth/callback",

                        state
                    }),

                "Set-Cookie":
                    `oauthstate=${state}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`
            }
        });
    }

    // ==================================================
    // DISCORD OAUTH CALLBACK
    // ==================================================

    if (p === "/api/auth/callback") {
        const browserState = req.headers
            .get("Cookie")
            ?.match(
                /(?:^|; )oauthstate=([^;]+)/
            )?.[1];

        if (
            browserState !== url.searchParams.get("state")
        ) {
            throw Error("Invalid browser state");
        }

        const s = await getSession(
            e,
            url.searchParams.get("state"),
            true
        );

        if (s?.kind !== "discord") {
            throw Error("Invalid state");
        }

        const t = await oauth(
            api + "/oauth2/token",
            {
                client_id: e.DISCORD_APPLICATION_ID,

                client_secret: e.DISCORD_CLIENT_SECRET,

                grant_type: "authorization_code",

                code: url.searchParams.get("code"),

                redirect_uri: e.BASE_URL + p
            }
        );

        const h = {
            Authorization: "Bearer " + t.access_token
        };

        const user = await (
            await fetch(
                api + "/users/@me",
                {
                    headers: h
                }
            )
        ).json();

        const guilds = await (
            await fetch(
                api + "/users/@me/guilds",
                {
                    headers: h
                }
            )
        ).json();

        const id = await session(
            e,
            {
                kind: "dashboard",

                user: user.id,

                guilds: guilds
                    .filter(x => admin(x.permissions))
                    .map(x => ({
                        id: x.id,
                        name: x.name
                    }))
            },
            900
        );

        return new Response(null, {
            status: 302,

            headers: {
                Location: "/",

                "Set-Cookie":
                    `sid=${id}; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=900`
            }
        });
    }

    // ==================================================
    // DASHBOARD SESSION
    // ==================================================

    const sid = req.headers
        .get("Cookie")
        ?.match(
            /(?:^|; )sid=([^;]+)/
        )?.[1];

    const s = await getSession(e, sid);

    if (s?.kind !== "dashboard") {
        return html(`
            <h1>Sunny Basin Bot</h1>

            <a href="/login">
                Sign in with Discord
            </a>
        `);
    }

    // ==================================================
    // SERVER SELECTION
    // ==================================================

    const g = url.searchParams.get("guild");

    if (!g) {
        return html(
            "<h1>Select a server</h1>" +

            s.guilds.map(x => `
                <section>
                    <a href="/?guild=${x.id}">
                        ${esc(x.name)}
                    </a>
                </section>
            `).join("")
        );
    }

    if (!s.guilds.some(x => x.id === g)) {
        return new Response(
            "Forbidden",
            {
                status: 403
            }
        );
    }

    // ==================================================
    // LIVE PERMISSION VERIFICATION
    // ==================================================

    const member = await discord(
        e,
        `/guilds/${g}/members/${s.user}`
    );

    const guild = await discord(
        e,
        "/guilds/" + g
    );

    const roles = await discord(
        e,
        `/guilds/${g}/roles`
    );

    const permissions = roles
        .filter(
            r =>
                r.id === g ||
                member.roles.includes(r.id)
        )
        .reduce(
            (p, r) => p | BigInt(r.permissions),
            0n
        );

    if (
        guild.owner_id !== s.user &&
        !admin(permissions)
    ) {
        return new Response(
            "Forbidden",
            {
                status: 403
            }
        );
    }

    // ==================================================
    // SAVE DASHBOARD SETTINGS
    // ==================================================

    if (req.method === "POST") {
        if (
            req.headers.get("Origin") !== e.BASE_URL
        ) {
            return new Response(
                "Forbidden",
                {
                    status: 403
                }
            );
        }

        const f = await req.formData();

        const disabled = f.getAll("disabled");

        await db(
            e,
            `INSERT INTO settings(guild,disabled)
             VALUES (?,?)
             ON CONFLICT(guild)
             DO UPDATE SET disabled=excluded.disabled`,
            g,
            JSON.stringify(disabled)
        ).run();

        return Response.redirect(
            e.BASE_URL + "/?guild=" + g,
            303
        );
    }

    // ==================================================
    // LOAD DASHBOARD DATA
    // ==================================================

    const settings = await db(
        e,
        "SELECT * FROM settings WHERE guild=?",
        g
    ).first();

    const logs = await db(
        e,
        "SELECT * FROM logs WHERE guild=? ORDER BY id DESC LIMIT 30",
        g
    ).all();

    const loa = await db(
        e,
        "SELECT * FROM loa WHERE guild=? ORDER BY id DESC LIMIT 30",
        g
    ).all();

    const jobs = await db(
        e,
        "SELECT * FROM jobs WHERE guild=? ORDER BY id DESC LIMIT 30",
        g
    ).all();

    // ==================================================
    // RENDER DASHBOARD
    // ==================================================

    return html(`
        <a href="/">Servers</a>

        <h1>Bot management</h1>

        <form method="post">
            <section>
                <h2>Disable commands</h2>

                ${
                    commands
                        .map(c => c.name)
                        .map(n => `
                            <label>
                                <input
                                    type="checkbox"
                                    name="disabled"
                                    value="${n}"
                                    ${
                                        JSON.parse(
                                            settings?.disabled || "[]"
                                        ).includes(n)
                                            ? "checked"
                                            : ""
                                    }
                                >

                                ${n}
                            </label>
                        `).join("")
                }
            </section>

            <button>Save settings</button>
        </form>

        ${
            [
                ["Leave requests", loa],
                ["Scheduled messages", jobs],
                ["Action logs", logs]
            ].map(([n, x]) => `
                <section>
                    <h2>${n}</h2>

                    <pre style="white-space:pre-wrap">${
                        esc(
                            JSON.stringify(
                                x.results,
                                null,
                                2
                            )
                        )
                    }</pre>
                </section>
            `).join("")
        }
    `);
}

// ======================================================
// CLOUDFLARE WORKER EXPORT
// ======================================================

export default {
    // ==================================================
    // HTTP REQUESTS
    // ==================================================

    async fetch(req, e, ctx) {
        try {
            return await route(req, e, ctx);
        } catch (err) {
            console.error(
                "Request failed:",
                err
            );

            if (
                new URL(req.url).pathname ===
                "/api/interactions"
            ) {
                return json({
                    error: "Interaction processing failed"
                }, 500);
            }

            return new Response(
                "Request failed. Check Worker logs.",
                {
                    status: 500
                }
            );
        }
    },

    // ==================================================
    // SCHEDULED TASKS
    // ==================================================

    async scheduled(event, e, ctx) {
        // Start/recover presence independently of scheduled database jobs.
        ctx.waitUntil(e.DISCORD_GATEWAY.get(e.DISCORD_GATEWAY.idFromName("presence")).fetch("https://gateway.internal/start").catch(err => console.error("Gateway watchdog:", err.message)));
        // Expire old leave requests.

        await db(
            e,
            `UPDATE loa
             SET status='expired'
             WHERE status IN ('approved','pending')
             AND until<=unixepoch()`
        ).run();

        // Remove expired sessions.

        await db(
            e,
            "DELETE FROM sessions WHERE expires<=unixepoch()"
        ).run();

        // Retrieve pending scheduled messages.

        const x = await db(
            e,
            `SELECT * FROM jobs
             WHERE status='pending'
             AND due<=unixepoch()
             LIMIT 20`
        ).all();

        for (const j of x.results) {
            const r = await db(
                e,
                `UPDATE jobs
                 SET status='sending'
                 WHERE id=?
                 AND status='pending'`,
                j.id
            ).run();

            if (!r.meta.changes) {
                continue;
            }

            try {
                await discord(
                    e,
                    `/channels/${j.channel}/messages`,
                    "POST",
                    msg(j.message)
                );

                await db(
                    e,
                    "DELETE FROM jobs WHERE id=?",
                    j.id
                ).run();
            } catch {
                await db(
                    e,
                    `UPDATE jobs
                     SET status='failed',message=''
                     WHERE id=?`,
                    j.id
                ).run();
            }
        }
    }
};
